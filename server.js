/**
 * server.js
 * Zero-dependency HTTP server & REST API for the LALR Parser Visualizer using YACC/Bison.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { parseAndValidateGrammar } = require('./engine/grammar');
const { detectToolchain, runBisonAnalysis } = require('./engine/bisonRunner');
const { runFlexGeneration, tokenizeInput } = require('./engine/lexerEngine');
const { simulateLalrParse } = require('./engine/simulator');
const { SAMPLE_GRAMMARS } = require('./samples/grammars');

const PORT = parseInt(process.env.PORT || '3000', 10);
const PUBLIC_DIR = path.join(__dirname, 'public');
const GENERATED_BASE = path.join(__dirname, 'generated');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

// In-memory LRU cache keyed by grammar text hash so simulate requests are instant
const analysisCache = new Map();

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
      if (body.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (e) {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const data = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(data);
}

async function analyzeGrammarPipeline(grammarText) {
  const normalized = (grammarText || '').trim();
  const hash = crypto.createHash('sha1').update(normalized).digest('hex').slice(0, 12);

  if (analysisCache.has(hash)) {
    return analysisCache.get(hash);
  }

  const grammar = parseAndValidateGrammar(grammarText);
  if (!grammar.valid) {
    const toolchain = await detectToolchain();
    return {
      ok: false,
      stage: 'GRAMMAR_VALIDATION',
      toolchain,
      grammar
    };
  }

  const workDir = path.join(GENERATED_BASE, hash);
  const [bisonResult, flexResult] = await Promise.all([
    runBisonAnalysis(grammar, workDir),
    runFlexGeneration(grammar, workDir)
  ]);

  const result = {
    ok: bisonResult.success,
    stage: bisonResult.success ? 'READY' : 'BISON_ERROR',
    hash,
    toolchain: bisonResult.toolchain,
    grammar: {
      valid: grammar.valid,
      warnings: grammar.warnings,
      startSymbol: grammar.startSymbol,
      nonTerminals: grammar.nonTerminals,
      terminals: grammar.terminals,
      productions: grammar.productions,
      displayToBison: grammar.displayToBison,
      firstFollow: grammar.firstFollow
    },
    bison: bisonResult.success
      ? {
          command: bisonResult.bisonCommand,
          lrType: bisonResult.lrType,
          rules: bisonResult.rules,
          states: bisonResult.states,
          actionCols: bisonResult.actionCols,
          gotoCols: bisonResult.gotoCols,
          actionTable: bisonResult.actionTable,
          gotoTable: bisonResult.gotoTable,
          conflicts: bisonResult.conflicts,
          bisonWarnings: bisonResult.bisonWarnings,
          counterexamples: bisonResult.counterexamples,
          clrMergeInfo: bisonResult.clrMergeInfo,
          artifacts: bisonResult.artifacts
        }
      : {
          bisonMissing: bisonResult.bisonMissing,
          error: bisonResult.error,
          artifacts: bisonResult.artifacts || {}
        },
    flex: flexResult
  };

  if (bisonResult.success) {
    if (analysisCache.size > 25) {
      const oldestKey = analysisCache.keys().next().value;
      analysisCache.delete(oldestKey);
    }
    analysisCache.set(hash, result);
  }

  return result;
}

function runSimulationPipeline(analysis, inputText) {
  if (!analysis || !analysis.ok) {
    return {
      ok: false,
      error: 'Valid compiled grammar required before simulation.'
    };
  }
  const grammarForLex = {
    terminals: analysis.grammar.terminals,
    nonTerminals: analysis.grammar.nonTerminals
  };
  const lexResult = tokenizeInput(inputText, grammarForLex);
  const simResult = simulateLalrParse(
    {
      success: true,
      actionTable: analysis.bison.actionTable,
      gotoTable: analysis.bison.gotoTable,
      rules: analysis.bison.rules
    },
    lexResult.tokens,
    lexResult.lexicalErrors
  );

  return {
    ok: true,
    input: inputText,
    lexical: lexResult,
    simulation: simResult
  };
}

function serveStaticFile(reqPath, res) {
  let cleanPath = decodeURIComponent(reqPath.split('?')[0]);
  if (cleanPath === '/') cleanPath = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, cleanPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

function createServer() {
  return http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    try {
      if (req.method === 'GET' && urlPath === '/api/status') {
        const toolchain = await detectToolchain();
        return sendJson(res, 200, { ok: true, toolchain });
      }

      if (req.method === 'GET' && urlPath === '/api/samples') {
        return sendJson(res, 200, { ok: true, samples: SAMPLE_GRAMMARS });
      }

      if (req.method === 'POST' && urlPath === '/api/analyze') {
        const body = await readJsonBody(req);
        const analysis = await analyzeGrammarPipeline(body.grammar || '');
        let simPayload = null;
        if (analysis.ok && typeof body.input === 'string') {
          simPayload = runSimulationPipeline(analysis, body.input);
        }
        return sendJson(res, 200, { ...analysis, simPayload });
      }

      if (req.method === 'POST' && urlPath === '/api/simulate') {
        const body = await readJsonBody(req);
        const analysis = await analyzeGrammarPipeline(body.grammar || '');
        if (!analysis.ok) {
          return sendJson(res, 200, { ok: false, analysis });
        }
        const simPayload = runSimulationPipeline(analysis, body.input || '');
        return sendJson(res, 200, simPayload);
      }

      if (req.method === 'GET') {
        return serveStaticFile(urlPath, res);
      }

      res.writeHead(405);
      res.end('Method Not Allowed');
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message || 'Internal server error' });
    }
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, () => {
    console.log(`LALR Parser Visualizer (YACC/Bison) running at http://localhost:${PORT}`);
  });
}

module.exports = {
  createServer,
  analyzeGrammarPipeline,
  runSimulationPipeline
};
