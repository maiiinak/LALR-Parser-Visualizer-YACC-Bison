/**
 * samples/grammars.js
 * Curated sample Context-Free Grammars compatible with the LALR(1) Bison engine.
 */

const SAMPLE_GRAMMARS = [
  {
    id: 'arithmetic',
    name: 'Arithmetic Expression Grammar',
    category: 'Standard (Conflict-Free)',
    description:
      'Classic unambiguous expression grammar enforcing operator precedence (* higher than +) and left-associativity.',
    grammar: [
      'E -> E + T | T',
      'T -> T * F | F',
      'F -> ( E ) | id'
    ].join('\n'),
    validInput: 'id + id * id',
    invalidInputs: ['id + * id', '( id + id', 'id + @']
  },
  {
    id: 'assignment',
    name: 'Simple Assignment Grammar (LexiTAC)',
    category: 'LexiTAC Classic',
    description:
      'Assignment and full arithmetic expressions (+, -, *, /, parentheses, identifiers, numbers) evolved from the LexiTAC project.',
    grammar: [
      'S -> id = E',
      'E -> E + T | E - T | T',
      'T -> T * F | T / F | F',
      'F -> ( E ) | id | num'
    ].join('\n'),
    validInput: 'p = i + r * 60',
    invalidInputs: ['p = + * 60', '= i + r', 'p = i + #']
  },
  {
    id: 'parens',
    name: 'Parentheses & Nested Expressions',
    category: 'Epsilon & Nesting',
    description:
      'Demonstrates nested parentheses, epsilon (empty) productions, and recursive list structure.',
    grammar: [
      'S -> ( L ) | id',
      'L -> L , S | S'
    ].join('\n'),
    validInput: '( id , ( id , id ) )',
    invalidInputs: ['( id , )', '( id id )']
  },
  {
    id: 'balanced-eps',
    name: 'Balanced Parentheses (Epsilon Rules)',
    category: 'Epsilon Production',
    description:
      'Demonstrates nullable non-terminals, ε-transitions in FIRST/FOLLOW, and balanced parenthesis nesting.',
    grammar: [
      'S -> ( S ) S | eps'
    ].join('\n'),
    validInput: '( ( ) ( ) )',
    invalidInputs: ['( ( )', ') (']
  },
  {
    id: 'lalr-merge',
    name: 'CLR(1) vs LALR(1) State Merge Demo',
    category: 'LALR Theory',
    description:
      'Classic Dragon Book grammar (S -> C C; C -> c C | d) where Canonical LR(1) produces 11 states and LALR(1) merges compatible cores into 8 states.',
    grammar: [
      'S -> C C',
      'C -> c C | d'
    ].join('\n'),
    validInput: 'c d d',
    invalidInputs: ['c d', 'd d d', 'c']
  },
  {
    id: 'ambiguous-conflict',
    name: 'Ambiguous Grammar (Conflict Demo)',
    category: 'Conflict Diagnostics',
    description:
      'Intentionally ambiguous expression grammar without precedence declarations, demonstrating GNU Bison Shift/Reduce conflict detection and counterexamples.',
    grammar: [
      'E -> E + E | E * E | ( E ) | id'
    ].join('\n'),
    validInput: 'id + id * id',
    invalidInputs: ['+ id']
  }
];

module.exports = { SAMPLE_GRAMMARS };
