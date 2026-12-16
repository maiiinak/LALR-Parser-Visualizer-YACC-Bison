/**
 * tests/verify.js
 * End-to-end verification suite for grammar validation, FIRST/FOLLOW,
 * GNU Bison LALR(1) artifact generation, Flex generation, ACTION/GOTO tables,
 * CLR(1)->LALR(1) merging, conflict reporting, and step-by-step parsing simulation.
 */

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { parseAndValidateGrammar } = require('../engine/grammar');
const { detectToolchain, execFileAsync } = require('../engine/bisonRunner');
const { analyzeGrammarPipeline, runSimulationPipeline } = require('../server');
const { SAMPLE_GRAMMARS } = require('../samples/grammars');

function sameSet(actualArr, expectedArr) {
  const a = [...actualArr].sort();
  const b = [...expectedArr].sort();
  assert.deepStrictEqual(a, b);
}

async function runTests() {
  console.log('=== LALR Parser Visualizer Verification Suite ===\n');

  // 1. Toolchain check
  const tc = await detectToolchain(true);
  console.log('Toolchain:', {
    bisonAvailable: tc.bisonAvailable,
    bisonVersion: tc.bisonVersion,
    flexAvailable: tc.flexAvailable,
    flexVersion: tc.flexVersion
  });
  assert.strictEqual(tc.bisonAvailable, true, 'GNU Bison must be available for verification');
  assert.strictEqual(tc.flexAvailable, true, 'Flex must be available for verification');

  // 2. Grammar validation tests
  const bad1 = parseAndValidateGrammar('');
  assert.strictEqual(bad1.valid, false);

  const bad2 = parseAndValidateGrammar('E + T\nT -> id');
  assert.strictEqual(bad2.valid, false);
  assert.strictEqual(bad2.errors[0].line, 1);

  const bad3 = parseAndValidateGrammar('E -> E + T | ');
  assert.strictEqual(bad3.valid, false);

  console.log('[PASS] Grammar validation catches empty, missing-arrow, and empty-alternative errors.');

  // 3. FIRST & FOLLOW verification on Arithmetic grammar
  const arithGrammar = parseAndValidateGrammar('E -> E + T | T\nT -> T * F | F\nF -> ( E ) | id');
  assert.strictEqual(arithGrammar.valid, true);
  assert.strictEqual(arithGrammar.startSymbol, 'E');
  sameSet(arithGrammar.firstFollow.first['E'], ['(', 'id']);
  sameSet(arithGrammar.firstFollow.first['T'], ['(', 'id']);
  sameSet(arithGrammar.firstFollow.first['F'], ['(', 'id']);
  sameSet(arithGrammar.firstFollow.follow['E'], ['$', ')', '+']);
  sameSet(arithGrammar.firstFollow.follow['T'], ['$', ')', '+', '*']);
  sameSet(arithGrammar.firstFollow.follow['F'], ['$', ')', '+', '*']);
  console.log('[PASS] FIRST and FOLLOW sets verified for Arithmetic Expression Grammar.');

  // 4. FIRST & FOLLOW verification on Epsilon grammar
  const epsGrammar = parseAndValidateGrammar('S -> ( S ) S | eps');
  assert.strictEqual(epsGrammar.valid, true);
  sameSet(epsGrammar.firstFollow.first['S'], ['(', 'ε']);
  sameSet(epsGrammar.firstFollow.follow['S'], ['$', ')']);
  assert.strictEqual(epsGrammar.firstFollow.nullable.includes('S'), true);
  console.log('[PASS] FIRST and FOLLOW sets verified for Nullable/Epsilon Grammar.');

  // 5. Full GNU Bison + Flex + Simulator verification across ALL sample grammars
  for (const sample of SAMPLE_GRAMMARS) {
    const analysis = await analyzeGrammarPipeline(sample.grammar);
    assert.strictEqual(analysis.ok, true, `Sample "${sample.id}" failed Bison compilation`);
    assert.strictEqual(analysis.bison.lrType, 'lalr');
    assert.ok(analysis.bison.states.length > 0, `Sample "${sample.id}" has 0 states`);
    assert.ok(analysis.flex.flexExecuted, `Sample "${sample.id}" failed Flex execution`);
    assert.ok(analysis.bison.artifacts.parserY.includes('%define lr.type lalr'));
    assert.ok(analysis.bison.artifacts.parserDot.includes('digraph'));

    if (sample.id === 'ambiguous-conflict') {
      assert.ok(analysis.bison.conflicts.length > 0, 'Ambiguous grammar must report Bison conflicts');
      console.log(`[PASS] ${sample.name}: ${analysis.bison.states.length} states, ${analysis.bison.conflicts.length} conflicts detected & reported.`);
    } else {
      assert.strictEqual(analysis.bison.conflicts.length, 0, `Sample "${sample.id}" unexpectedly had conflicts`);
      console.log(`[PASS] ${sample.name}: ${analysis.bison.states.length} states, 0 conflicts.`);
    }

    if (sample.id === 'lalr-merge') {
      assert.ok(analysis.bison.clrMergeInfo, 'CLR merge info should be computed');
      assert.strictEqual(analysis.bison.clrMergeInfo.clrStateCount, 11);
      assert.strictEqual(analysis.bison.clrMergeInfo.lalrStateCount, 8);
      assert.strictEqual(analysis.bison.clrMergeInfo.statesSaved, 3);
      console.log('[PASS] CLR(1) (11 states) -> LALR(1) (8 states) state merging verified.');
    }

    // Valid input test
    const validRun = runSimulationPipeline(analysis, sample.validInput);
    assert.strictEqual(validRun.ok, true);
    assert.strictEqual(
      validRun.simulation.accepted,
      true,
      `Valid input "${sample.validInput}" for "${sample.id}" failed: ${validRun.simulation.error}`
    );
    assert.ok(validRun.simulation.parseTree, 'Accepted parse must produce a Parse Tree');

    // Verify operator precedence on Arithmetic grammar: id + id * id
    if (sample.id === 'arithmetic') {
      const tree = validRun.simulation.parseTree;
      // Top-level E -> E + T, where right child T -> T * F
      assert.strictEqual(tree.symbol, 'E');
      assert.strictEqual(tree.children.length, 3);
      assert.strictEqual(tree.children[1].symbol, '+');
      assert.strictEqual(tree.children[2].symbol, 'T');
      assert.strictEqual(tree.children[2].children.length, 3);
      assert.strictEqual(tree.children[2].children[1].symbol, '*');
      console.log('[PASS] Operator precedence (* binds tighter than +) verified in Parse Tree for "id + id * id".');
    }

    // Verify LexiTAC symbol table on assignment grammar
    if (sample.id === 'assignment') {
      assert.strictEqual(validRun.lexical.symbolTable.length, 3);
      assert.strictEqual(validRun.lexical.symbolTable[0].name, 'p');
      assert.strictEqual(validRun.lexical.symbolTable[0].id, 'id1');
      console.log('[PASS] LexiTAC assignment "p = i + r * 60" accepted with Symbol Table (id1, id2, id3).');
    }

    // Invalid inputs test
    for (const badInput of sample.invalidInputs) {
      const badRun = runSimulationPipeline(analysis, badInput);
      assert.strictEqual(badRun.ok, true);
      assert.strictEqual(
        badRun.simulation.accepted,
        false,
        `Invalid input "${badInput}" for "${sample.id}" was unexpectedly accepted!`
      );
      assert.ok(
        badRun.simulation.status === 'SYNTAX_ERROR' || badRun.simulation.status === 'LEXICAL_ERROR',
        `Expected error status, got ${badRun.simulation.status}`
      );
    }
    console.log(`[PASS] All valid/invalid simulations verified for "${sample.name}".`);
  }

  // 6. Verify root parser.y & lexer.l with Bison & Flex directly in a temp dir
  const rootDir = path.resolve(__dirname, '..');
  const tmpRootCheck = path.join(rootDir, 'generated', '_root_cli_check');
  fs.mkdirSync(tmpRootCheck, { recursive: true });
  fs.copyFileSync(path.join(rootDir, 'parser.y'), path.join(tmpRootCheck, 'parser.y'));
  fs.copyFileSync(path.join(rootDir, 'lexer.l'), path.join(tmpRootCheck, 'lexer.l'));

  const bRes = await execFileAsync(tc.bisonPath, ['-d', '-v', '--graph=parser.dot', 'parser.y'], tmpRootCheck);
  assert.strictEqual(bRes.code, 0, `Root parser.y Bison check failed: ${bRes.stderr}`);
  const fRes = await execFileAsync(tc.flexPath, ['-o', 'lex.yy.c', 'lexer.l'], tmpRootCheck);
  assert.strictEqual(fRes.code, 0, `Root lexer.l Flex check failed: ${fRes.stderr}`);
  console.log('[PASS] Root CLI parser.y (%define lr.type lalr) and lexer.l compiled cleanly via Bison and Flex.');

  console.log('\nALL VERIFICATION TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
