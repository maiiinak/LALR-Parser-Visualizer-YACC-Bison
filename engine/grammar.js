/**
 * engine/grammar.js
 * Context-Free Grammar (CFG) parser, validator, symbol mapper,
 * and mathematical FIRST / FOLLOW set calculator.
 */

const EPSILON_TOKENS = new Set(['ε', 'eps', 'epsilon', 'EPS', 'EPSILON', 'λ']);

const TOKEN_NAME_MAP = {
  '+': 'TOK_PLUS',
  '-': 'TOK_MINUS',
  '*': 'TOK_MUL',
  '/': 'TOK_DIV',
  '%': 'TOK_MOD',
  '^': 'TOK_POW',
  '=': 'TOK_ASSIGN',
  '==': 'TOK_EQ',
  '!=': 'TOK_NEQ',
  '<': 'TOK_LT',
  '>': 'TOK_GT',
  '<=': 'TOK_LE',
  '>=': 'TOK_GE',
  ':=': 'TOK_COLON_ASSIGN',
  '(': 'TOK_LPAREN',
  ')': 'TOK_RPAREN',
  '[': 'TOK_LBRACK',
  ']': 'TOK_RBRACK',
  '{': 'TOK_LBRACE',
  '}': 'TOK_RBRACE',
  ';': 'TOK_SEMI',
  ',': 'TOK_COMMA',
  ':': 'TOK_COLON',
  '.': 'TOK_DOT',
  '!': 'TOK_BANG',
  '&': 'TOK_AMP',
  '|': 'TOK_PIPE',
  '&&': 'TOK_AND',
  '||': 'TOK_OR'
};

const BISON_RESERVED = new Set([
  'error', 'YYEOF', 'YYerror', 'YYUNDEF', 'YYEMPTY',
  'token', 'left', 'right', 'nonassoc', 'type', 'start', 'define', 'union'
]);

/**
 * Strip surrounding single/double quotes if user entered quoted terminal like '+'
 */
function normalizeSymbol(sym) {
  if (
    sym.length >= 3 &&
    ((sym.startsWith("'") && sym.endsWith("'")) ||
      (sym.startsWith('"') && sym.endsWith('"')))
  ) {
    return sym.slice(1, -1);
  }
  return sym;
}

/**
 * Convert an arbitrary terminal display symbol to a valid Bison C identifier.
 */
function toBisonIdentifier(sym, usedNames, isNonTerminal = false) {
  let candidate;
  if (!isNonTerminal && TOKEN_NAME_MAP[sym]) {
    candidate = TOKEN_NAME_MAP[sym];
  } else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(sym)) {
    candidate = isNonTerminal ? `nt_${sym}` : `T_${sym}`;
    if (!isNonTerminal && sym === sym.toUpperCase() && !BISON_RESERVED.has(sym)) {
      candidate = `T_${sym}`;
    }
    if (isNonTerminal && !BISON_RESERVED.has(sym) && !usedNames.has(sym)) {
      candidate = sym;
    }
  } else {
    const hex = Array.from(sym)
      .map((ch) => ch.charCodeAt(0).toString(16).toUpperCase())
      .join('_');
    candidate = isNonTerminal ? `nt_${hex}` : `TOK_${hex}`;
  }

  let finalName = candidate;
  let suffix = 2;
  while (usedNames.has(finalName) || BISON_RESERVED.has(finalName)) {
    finalName = `${candidate}_${suffix++}`;
  }
  usedNames.add(finalName);
  return finalName;
}

/**
 * Split a line by '|' outside quotes.
 */
function splitAlternatives(rhsRaw) {
  const parts = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < rhsRaw.length; i++) {
    const ch = rhsRaw[i];
    if (quote) {
      cur += ch;
      if (ch === quote && rhsRaw[i - 1] !== '\\') quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
    } else if (ch === '|') {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur);
  return parts;
}

/**
 * Tokenize the RHS of a single production alternative into symbols.
 */
function splitRhsSymbols(altRaw) {
  const tokens = [];
  let i = 0;
  const s = altRaw.trim();
  while (i < s.length) {
    if (/\s/.test(s[i])) {
      i++;
      continue;
    }
    if (s[i] === "'" || s[i] === '"') {
      const q = s[i];
      let j = i + 1;
      while (j < s.length && (s[j] !== q || s[j - 1] === '\\')) j++;
      if (j >= s.length) {
        return { error: `Unterminated quoted symbol starting at ${s.slice(i)}` };
      }
      tokens.push(normalizeSymbol(s.slice(i, j + 1)));
      i = j + 1;
    } else {
      let j = i;
      while (j < s.length && !/\s/.test(s[j])) j++;
      tokens.push(s.slice(i, j));
      i = j;
    }
  }
  return { tokens };
}

/**
 * Parse and validate a Context-Free Grammar string.
 * Supported format:
 *   LHS -> alt1 | alt2
 *   (also accepts '→' or '::=', and continuation lines starting with '|')
 */
function parseAndValidateGrammar(rawText) {
  const errors = [];
  const warnings = [];

  if (!rawText || typeof rawText !== 'string' || !rawText.trim()) {
    return {
      valid: false,
      errors: [{ line: 1, message: 'Grammar input is empty. Enter at least one production rule (e.g. E -> E + T | T).' }],
      warnings
    };
  }

  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const rawProductions = [];
  let currentLhs = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const rawLine = lines[idx];
    const trimmed = rawLine.trim();

    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
      continue;
    }

    // Continuation line starting with '|'
    if (trimmed.startsWith('|')) {
      if (!currentLhs) {
        errors.push({
          line: lineNum,
          message: `Line ${lineNum}: Continuation '|' found before any production rule.`
        });
        continue;
      }
      const alts = splitAlternatives(trimmed.slice(1));
      for (const alt of alts) {
        if (!alt.trim()) {
          errors.push({
            line: lineNum,
            message: `Line ${lineNum}: Empty alternative after '|'. Use 'eps' or 'ε' for an epsilon production.`
          });
          continue;
        }
        const splitRes = splitRhsSymbols(alt);
        if (splitRes.error) {
          errors.push({ line: lineNum, message: `Line ${lineNum}: ${splitRes.error}` });
          continue;
        }
        rawProductions.push({ line: lineNum, lhs: currentLhs, rhs: splitRes.tokens });
      }
      continue;
    }

    // Match separator '->', '→', or '::='
    const arrowMatch = trimmed.match(/^(.*?)(->|→|::=)(.*)$/);
    if (!arrowMatch) {
      errors.push({
        line: lineNum,
        message: `Line ${lineNum}: Malformed production "${trimmed}". Expected "LHS -> RHS" syntax.`
      });
      continue;
    }

    const lhsRaw = arrowMatch[1].trim();
    const rhsRaw = arrowMatch[3];

    if (/->|→|::=/.test(rhsRaw)) {
      errors.push({
        line: lineNum,
        message: `Line ${lineNum}: Multiple production arrows on one line. Put each rule on its own line.`
      });
      continue;
    }

    if (!lhsRaw) {
      errors.push({
        line: lineNum,
        message: `Line ${lineNum}: Missing left-hand side (LHS) non-terminal before "${arrowMatch[2]}".`
      });
      continue;
    }

    if (!/^[A-Za-z_][A-Za-z0-9_']*$/.test(lhsRaw)) {
      errors.push({
        line: lineNum,
        message: `Line ${lineNum}: Invalid non-terminal "${lhsRaw}". LHS must be a single identifier (e.g. E, stmt, expr_1).`
      });
      continue;
    }

    if (!rhsRaw.trim()) {
      errors.push({
        line: lineNum,
        message: `Line ${lineNum}: Missing right-hand side (RHS) for "${lhsRaw}". Use 'eps' or 'ε' for an empty production.`
      });
      continue;
    }

    currentLhs = lhsRaw;
    const alts = splitAlternatives(rhsRaw);
    for (const alt of alts) {
      if (!alt.trim()) {
        errors.push({
          line: lineNum,
          message: `Line ${lineNum}: Empty alternative in rule for "${lhsRaw}". Use 'eps' or 'ε' for an epsilon production.`
        });
        continue;
      }
      const splitRes = splitRhsSymbols(alt);
      if (splitRes.error) {
        errors.push({ line: lineNum, message: `Line ${lineNum}: ${splitRes.error}` });
        continue;
      }
      rawProductions.push({ line: lineNum, lhs: lhsRaw, rhs: splitRes.tokens });
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings };
  }

  if (rawProductions.length === 0) {
    return {
      valid: false,
      errors: [{ line: 1, message: 'No valid productions found in grammar.' }],
      warnings
    };
  }

  // Identify non-terminals (all LHS symbols in order of appearance)
  const nonTerminals = [];
  const ntSet = new Set();
  for (const prod of rawProductions) {
    if (!ntSet.has(prod.lhs)) {
      ntSet.add(prod.lhs);
      nonTerminals.push(prod.lhs);
    }
  }

  const startSymbol = nonTerminals[0];

  // Normalize epsilon productions and collect terminals
  const terminals = [];
  const termSet = new Set();
  const productions = rawProductions.map((prod, index) => {
    let rhs = prod.rhs;
    let isEpsilon = false;
    if (rhs.length === 1 && EPSILON_TOKENS.has(rhs[0])) {
      rhs = [];
      isEpsilon = true;
    } else if (rhs.some((sym) => EPSILON_TOKENS.has(sym))) {
      errors.push({
        line: prod.line,
        message: `Line ${prod.line}: Epsilon symbol cannot be mixed with other symbols in an alternative.`
      });
    }

    for (const sym of rhs) {
      if (!ntSet.has(sym) && !termSet.has(sym)) {
        termSet.add(sym);
        terminals.push(sym);
      }
    }

    return {
      number: index + 1, // 1-based; 0 is augmented $accept -> startSymbol $end
      line: prod.line,
      lhs: prod.lhs,
      rhs,
      isEpsilon
    };
  });

  if (errors.length > 0) {
    return { valid: false, errors, warnings };
  }

  if (terminals.length === 0 && productions.every((p) => p.isEpsilon)) {
    warnings.push('Grammar derives only the empty string ε.');
  }

  // Check reachability from startSymbol
  const reachable = new Set([startSymbol]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const prod of productions) {
      if (reachable.has(prod.lhs)) {
        for (const sym of prod.rhs) {
          if (ntSet.has(sym) && !reachable.has(sym)) {
            reachable.add(sym);
            changed = true;
          }
        }
      }
    }
  }
  for (const nt of nonTerminals) {
    if (!reachable.has(nt)) {
      warnings.push(`Unreachable non-terminal "${nt}" cannot be reached from start symbol "${startSymbol}".`);
    }
  }

  // Check productivity (can derive a terminal string)
  const productive = new Set();
  changed = true;
  while (changed) {
    changed = false;
    for (const prod of productions) {
      if (productive.has(prod.lhs)) continue;
      const allOk = prod.rhs.every((sym) => termSet.has(sym) || productive.has(sym));
      if (allOk) {
        productive.add(prod.lhs);
        changed = true;
      }
    }
  }
  for (const nt of nonTerminals) {
    if (!productive.has(nt)) {
      warnings.push(`Non-terminal "${nt}" does not derive any finite string of terminals (unproductive cycle).`);
    }
  }

  // Build Bison symbol mapping
  const usedBisonNames = new Set();
  const displayToBison = {};
  const bisonToDisplay = { '$end': '$', '$accept': `${startSymbol}'` };

  for (const nt of nonTerminals) {
    const bName = toBisonIdentifier(nt, usedBisonNames, true);
    displayToBison[nt] = bName;
    bisonToDisplay[bName] = nt;
  }
  for (const t of terminals) {
    const bName = toBisonIdentifier(t, usedBisonNames, false);
    displayToBison[t] = bName;
    bisonToDisplay[bName] = t;
  }

  const firstFollow = computeFirstAndFollow({
    startSymbol,
    nonTerminals,
    terminals,
    productions
  });

  return {
    valid: true,
    errors: [],
    warnings,
    startSymbol,
    nonTerminals,
    terminals,
    productions,
    displayToBison,
    bisonToDisplay,
    firstFollow
  };
}

/**
 * Compute FIRST and FOLLOW sets for all symbols in the CFG.
 */
function computeFirstAndFollow({ startSymbol, nonTerminals, terminals, productions }) {
  const EPS = 'ε';
  const EOF = '$';
  const ntSet = new Set(nonTerminals);

  const first = {};
  const follow = {};
  const nullable = new Set();

  for (const t of terminals) {
    first[t] = new Set([t]);
  }
  for (const nt of nonTerminals) {
    first[nt] = new Set();
    follow[nt] = new Set();
  }

  // Fixed-point computation for FIRST and nullable
  let changed = true;
  while (changed) {
    changed = false;
    for (const prod of productions) {
      const lhsFirst = first[prod.lhs];
      if (prod.rhs.length === 0) {
        if (!lhsFirst.has(EPS)) {
          lhsFirst.add(EPS);
          nullable.add(prod.lhs);
          changed = true;
        }
        continue;
      }

      let allNullable = true;
      for (const sym of prod.rhs) {
        if (!ntSet.has(sym)) {
          if (!lhsFirst.has(sym)) {
            lhsFirst.add(sym);
            changed = true;
          }
          allNullable = false;
          break;
        } else {
          for (const item of first[sym]) {
            if (item !== EPS && !lhsFirst.has(item)) {
              lhsFirst.add(item);
              changed = true;
            }
          }
          if (!first[sym].has(EPS)) {
            allNullable = false;
            break;
          }
        }
      }
      if (allNullable && !lhsFirst.has(EPS)) {
        lhsFirst.add(EPS);
        nullable.add(prod.lhs);
        changed = true;
      }
    }
  }

  // Helper: compute FIRST of a symbol sequence beta
  function firstOfSequence(seq) {
    const res = new Set();
    if (seq.length === 0) {
      res.add(EPS);
      return res;
    }
    let allNull = true;
    for (const sym of seq) {
      const symFirst = first[sym];
      if (!symFirst) {
        res.add(sym);
        allNull = false;
        break;
      }
      for (const item of symFirst) {
        if (item !== EPS) res.add(item);
      }
      if (!symFirst.has(EPS)) {
        allNull = false;
        break;
      }
    }
    if (allNull) res.add(EPS);
    return res;
  }

  // FOLLOW(startSymbol) includes $
  follow[startSymbol].add(EOF);

  changed = true;
  while (changed) {
    changed = false;
    for (const prod of productions) {
      for (let i = 0; i < prod.rhs.length; i++) {
        const B = prod.rhs[i];
        if (!ntSet.has(B)) continue;
        const beta = prod.rhs.slice(i + 1);
        const firstBeta = firstOfSequence(beta);
        for (const item of firstBeta) {
          if (item !== EPS && !follow[B].has(item)) {
            follow[B].add(item);
            changed = true;
          }
        }
        if (firstBeta.has(EPS)) {
          for (const item of follow[prod.lhs]) {
            if (!follow[B].has(item)) {
              follow[B].add(item);
              changed = true;
            }
          }
        }
      }
    }
  }

  const sortSet = (set) =>
    Array.from(set).sort((a, b) => {
      if (a === EPS) return 1;
      if (b === EPS) return -1;
      if (a === EOF) return 1;
      if (b === EOF) return -1;
      return a.localeCompare(b);
    });

  const firstObj = {};
  for (const t of terminals) firstObj[t] = sortSet(first[t]);
  for (const nt of nonTerminals) firstObj[nt] = sortSet(first[nt]);

  const followObj = {};
  for (const nt of nonTerminals) followObj[nt] = sortSet(follow[nt]);

  return {
    first: firstObj,
    follow: followObj,
    nullable: Array.from(nullable)
  };
}

module.exports = {
  parseAndValidateGrammar,
  computeFirstAndFollow,
  EPSILON_TOKENS
};
