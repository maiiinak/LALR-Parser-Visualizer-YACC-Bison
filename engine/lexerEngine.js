/**
 * engine/lexerEngine.js
 * Generates a real Flex (.l) specification for the active grammar's terminals,
 * invokes win_flex / flex to produce lex.yy.c, and executes Flex-equivalent
 * tokenization with Symbol Table tracking and lexical error detection.
 */

const fs = require('fs');
const path = require('path');
const { detectToolchain, execFileAsync } = require('./bisonRunner');

const ID_TERMINAL_NAMES = new Set(['id', 'ID', 'ident', 'IDENT', 'identifier', 'IDENTIFIER']);
const NUM_TERMINAL_NAMES = new Set(['num', 'NUM', 'number', 'NUMBER', 'int', 'INT', 'float', 'FLOAT']);

function escapeFlexLiteral(str) {
  return str.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Generate a real Flex .l file aligned with the grammar's terminals & parser.tab.h.
 */
function buildFlexSource(grammar) {
  const { terminals, displayToBison } = grammar;
  const lines = [];

  lines.push('%{');
  lines.push('/* Auto-generated Flex specification for the active grammar */');
  lines.push('#include "parser.tab.h"');
  lines.push('#include <stdio.h>');
  lines.push('#include <string.h>');
  lines.push('%}');
  lines.push('');
  lines.push('%option noyywrap');
  lines.push('%option yylineno');
  lines.push('');
  lines.push('DIGIT    [0-9]');
  lines.push('LETTER   [a-zA-Z_]');
  lines.push('NUMBER   {DIGIT}+("."{DIGIT}+)?');
  lines.push('ID       {LETTER}({LETTER}|{DIGIT})*');
  lines.push('WS       [ \\t\\r\\n]+');
  lines.push('');
  lines.push('%%');
  lines.push('');
  lines.push('{WS}        { /* ignore whitespace */ }');

  // Sort terminals longest-first so multi-char operators match before single-char ones
  const sortedTerms = [...terminals].sort((a, b) => b.length - a.length);
  let idTok = null;
  let numTok = null;

  for (const t of sortedTerms) {
    if (ID_TERMINAL_NAMES.has(t)) idTok = t;
    if (NUM_TERMINAL_NAMES.has(t)) numTok = t;
    const bTok = displayToBison[t];
    lines.push(`"${escapeFlexLiteral(t)}"\t{ printf("<${t}> "); return ${bTok}; }`);
  }

  if (numTok) {
    lines.push(`{NUMBER}\t{ printf("<NUMBER:%s> ", yytext); return ${displayToBison[numTok]}; }`);
  }
  if (idTok) {
    lines.push(`{ID}\t\t{ printf("<ID:%s> ", yytext); return ${displayToBison[idTok]}; }`);
  }

  lines.push('.           { fprintf(stderr, "Lexical Error: invalid character \'%s\'\\n", yytext); }');
  lines.push('');
  lines.push('%%');
  lines.push('');

  return lines.join('\n');
}

/**
 * Run win_flex / flex on the generated lexer.l file.
 */
async function runFlexGeneration(grammar, workDir) {
  const toolchain = await detectToolchain();
  const lexerL = buildFlexSource(grammar);
  const lexerLPath = path.join(workDir, 'lexer.l');
  fs.mkdirSync(workDir, { recursive: true });
  fs.writeFileSync(lexerLPath, lexerL, { encoding: 'utf8' });

  if (!toolchain.flexAvailable) {
    return {
      flexAvailable: false,
      flexExecuted: false,
      lexerL,
      error: 'Flex (flex / win_flex) not found on PATH.'
    };
  }

  const res = await execFileAsync(toolchain.flexPath, ['-o', 'lex.yy.c', 'lexer.l'], workDir);
  const lexCPath = path.join(workDir, 'lex.yy.c');
  const flexExecuted = fs.existsSync(lexCPath);

  return {
    flexAvailable: true,
    flexExecuted,
    flexCommand: `${path.basename(toolchain.flexPath)} -o lex.yy.c lexer.l`,
    flexVersion: toolchain.flexVersion,
    lexerL,
    stderr: res.stderr
  };
}

/**
 * Classify a token category for readable UI display.
 */
function classifyTokenCategory(lexeme, grammarTerminal) {
  if (grammarTerminal === 'INVALID') return 'INVALID';
  if (ID_TERMINAL_NAMES.has(grammarTerminal)) return 'IDENTIFIER';
  if (NUM_TERMINAL_NAMES.has(grammarTerminal) || /^[0-9]+(\.[0-9]+)?$/.test(lexeme)) return 'NUMBER';
  if (/^[()[\]{}]$/.test(lexeme)) return 'PAREN';
  if (/^[+\-*/%^=<>!&|:;,]+$/.test(lexeme)) {
    return lexeme === '=' || lexeme === ':=' ? 'ASSIGN' : 'OPERATOR';
  }
  return 'KEYWORD';
}

/**
 * Tokenize an input string against the grammar's terminals using Flex-equivalent rules.
 */
function tokenizeInput(inputText, grammar) {
  const tokens = [];
  const lexicalErrors = [];
  const symbolTable = [];
  const symMap = {};
  let symCounter = 1;

  const termSet = new Set(grammar.terminals);
  const idTerminal = grammar.terminals.find((t) => ID_TERMINAL_NAMES.has(t)) || null;
  const numTerminal = grammar.terminals.find((t) => NUM_TERMINAL_NAMES.has(t)) || null;

  // Non-alphanumeric operator/delimiter terminals sorted longest-first
  const symbolTerminals = grammar.terminals
    .filter((t) => !/^[A-Za-z0-9_]+$/.test(t))
    .sort((a, b) => b.length - a.length);

  // Alphanumeric exact terminals sorted longest-first (for keyword / literal matching)
  const wordTerminals = grammar.terminals
    .filter((t) => /^[A-Za-z0-9_]+$/.test(t))
    .sort((a, b) => b.length - a.length);

  const src = inputText || '';
  let i = 0;
  let tokIndex = 1;

  while (i < src.length) {
    if (/\s/.test(src[i])) {
      i++;
      continue;
    }

    const startPos = i;

    // 1. Try matching a symbol/operator terminal (longest match)
    let matchedOp = null;
    for (const op of symbolTerminals) {
      if (src.startsWith(op, i)) {
        matchedOp = op;
        break;
      }
    }
    if (matchedOp) {
      tokens.push({
        index: tokIndex++,
        lexeme: matchedOp,
        category: classifyTokenCategory(matchedOp, matchedOp),
        grammarTerminal: matchedOp,
        symbolId: null,
        position: startPos,
        valid: true
      });
      i += matchedOp.length;
      continue;
    }

    // 2. Number literal
    if (/[0-9]/.test(src[i])) {
      let j = i;
      while (j < src.length && /[0-9]/.test(src[j])) j++;
      if (j < src.length && src[j] === '.' && j + 1 < src.length && /[0-9]/.test(src[j + 1])) {
        j++;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      }
      const lexeme = src.slice(i, j);
      const exactTerm = termSet.has(lexeme) ? lexeme : null;
      const gTerm = exactTerm || numTerminal;

      if (gTerm) {
        tokens.push({
          index: tokIndex++,
          lexeme,
          category: 'NUMBER',
          grammarTerminal: gTerm,
          symbolId: null,
          position: startPos,
          valid: true
        });
      } else {
        const msg = `Lexical/Token Error at column ${startPos + 1}: unexpected number "${lexeme}" (grammar has no numeric terminal like "num" or "${lexeme}").`;
        lexicalErrors.push({ position: startPos + 1, char: lexeme, message: msg });
        tokens.push({
          index: tokIndex++,
          lexeme,
          category: 'INVALID',
          grammarTerminal: 'INVALID',
          symbolId: null,
          position: startPos,
          valid: false,
          error: msg
        });
      }
      i = j;
      continue;
    }

    // 3. Identifier or keyword terminal
    if (/[A-Za-z_]/.test(src[i])) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      const lexeme = src.slice(i, j);

      // Exact terminal match first (e.g. 'id', 'if', 'else', 'a', 'b', 'c', 'd')
      const exactTerm = wordTerminals.includes(lexeme) ? lexeme : null;
      if (exactTerm) {
        let symId = null;
        if (ID_TERMINAL_NAMES.has(exactTerm)) {
          if (!symMap[lexeme]) {
            symMap[lexeme] = { index: symCounter, name: lexeme, id: `id${symCounter}`, type: 'identifier' };
            symCounter++;
            symbolTable.push(symMap[lexeme]);
          }
          symId = symMap[lexeme].id;
        }
        tokens.push({
          index: tokIndex++,
          lexeme,
          category: classifyTokenCategory(lexeme, exactTerm),
          grammarTerminal: exactTerm,
          symbolId: symId,
          position: startPos,
          valid: true
        });
      } else if (idTerminal) {
        if (!symMap[lexeme]) {
          symMap[lexeme] = { index: symCounter, name: lexeme, id: `id${symCounter}`, type: 'int' };
          symCounter++;
          symbolTable.push(symMap[lexeme]);
        }
        tokens.push({
          index: tokIndex++,
          lexeme,
          category: 'IDENTIFIER',
          grammarTerminal: idTerminal,
          symbolId: symMap[lexeme].id,
          position: startPos,
          valid: true
        });
      } else {
        const msg = `Lexical Error at column ${startPos + 1}: unknown token "${lexeme}" (not defined in grammar terminals).`;
        lexicalErrors.push({ position: startPos + 1, char: lexeme, message: msg });
        tokens.push({
          index: tokIndex++,
          lexeme,
          category: 'INVALID',
          grammarTerminal: 'INVALID',
          symbolId: null,
          position: startPos,
          valid: false,
          error: msg
        });
      }
      i = j;
      continue;
    }

    // 4. Unrecognized character (e.g. '@', '#', '$', '~', '?')
    const badChar = src[i];
    const msg = `Lexical Error at column ${startPos + 1}: invalid character '${badChar}'.`;
    lexicalErrors.push({ position: startPos + 1, char: badChar, message: msg });
    tokens.push({
      index: tokIndex++,
      lexeme: badChar,
      category: 'INVALID',
      grammarTerminal: 'INVALID',
      symbolId: null,
      position: startPos,
      valid: false,
      error: msg
    });
    i++;
  }

  return {
    tokens,
    symbolTable,
    lexicalErrors
  };
}

module.exports = {
  buildFlexSource,
  runFlexGeneration,
  tokenizeInput
};
