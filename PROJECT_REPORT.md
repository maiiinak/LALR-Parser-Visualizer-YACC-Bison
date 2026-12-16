# Project Report: LALR Parser Visualizer using YACC/Bison

---

## 1. Abstract

Syntax analysis is a foundational phase of compilation in which a stream of tokens is validated against a Context-Free Grammar (CFG) to produce a hierarchical derivation structure. Among bottom-up parsing techniques, Look-Ahead LR (`LALR(1)`) parsing—implemented by industry-standard parser generators such as **YACC** and **GNU Bison**—achieves a practical balance between expressive grammar coverage and compact parsing table size. However, the internal mechanics of LALR(1) state construction, lookahead propagation, core merging from Canonical LR(1), and shift-reduce stack execution remain abstract when inspected only through static text dumps.

This project, **LALR Parser Visualizer using YACC/Bison**, evolves an existing educational compiler front-end (**LexiTAC**) into a complete full-stack LALR(1) compiler visualization workbench. Rather than simulating fabricated states in client-side JavaScript, the system invokes **GNU Bison 3.8.2** (`%define lr.type lalr`) and **Flex 2.6.4** on user-entered grammars, parses Bison's generated XML automaton and diagnostic artifacts, computes mathematical `FIRST` and `FOLLOW` sets, visualizes the interactive LALR(1) state transition graph and `CLR(1) → LALR(1)` state merges, displays full `ACTION` and `GOTO` tables with conflict highlighting, and simulates step-by-step parsing with a live bottom-up Parse Tree.

---

## 2. Introduction

Compilers translate high-level source programs through sequential front-end phases: lexical analysis, syntax analysis (parsing), semantic validation, and intermediate code generation. Bottom-up shift-reduce parsers construct a rightmost derivation in reverse by scanning input left-to-right and recognizing grammar handles via a deterministic finite automaton over LR items.

While **GNU Bison** is one of the most widely deployed LALR(1) parser generators in real-world compilers and language runtimes, beginners often struggle to connect Bison's `.y` specifications and `.output` reports with textbook algorithms (`FIRST`, `FOLLOW`, `CLOSURE`, `GOTO`, `ACTION`/`GOTO` tables, and shift/reduce stack traces). This project provides a cohesive educational platform where students can enter arbitrary supported CFGs and immediately inspect both theoretical structures and genuine GNU Bison/Flex outputs side by side.

---

## 3. Problem Statement

1. **Gap between theory and tools**: Compiler courses teach `FIRST`/`FOLLOW`, LR itemsets, and `ACTION`/`GOTO` tables by hand, whereas YACC/Bison hides these internals inside generated C tables.
2. **Limitations of the existing baseline (`LexiTAC`)**: Inspection of the original LexiTAC repository showed that although its C/Flex/Bison CLI used Bison for a single hardcoded assignment grammar, its web interface (`index.html`) implemented a hardcoded recursive-descent parser in JavaScript with no grammar input, no `FIRST`/`FOLLOW` computation, no LALR(1) automaton, no `ACTION`/`GOTO` tables, no shift-reduce stack trace, and no parse tree.
3. **Need for authentic verification**: An educational parser visualizer must never fabricate parser states; every state, transition, lookahead, and conflict must originate from a real LALR(1) parser generator.

---

## 4. Objectives

- Design a clean Context-Free Grammar input and validation engine supporting multi-rule CFGs, alternatives, start symbol detection, and epsilon (`ε`) productions.
- Implement mathematically sound `FIRST` and `FOLLOW` set computation.
- Integrate real **GNU Bison** (`%define lr.type lalr`) and **Flex** execution into a Node.js backend without requiring third-party runtime packages.
- Visualize the LALR(1) automaton graph interactively, including LR items with dot markers, lookahead sets, transitions, and `CLR(1) → LALR(1)` core merging.
- Generate and render complete `ACTION` and `GOTO` tables with explicit Shift/Reduce and Reduce/Reduce conflict diagnostics.
- Provide a step-by-step LALR(1) parsing simulator with stack trace, lexical token stream, Symbol Table, and Parse Tree visualization.

---

## 5. Existing System

The baseline repository **Compiler_Design_Project_LexiTAC** (by Md. Emon Hossain) consisted of:
- `lexer.l` and `parser.y`: A C + Flex + Bison CLI program hardcoded to parse assignment arithmetic statements (`p = i + r * 60`) and emit Three-Address Code (TAC) alongside a Symbol Table (`id1`, `id2`, …).
- `c _code/leci.c`: A standalone recursive-descent C implementation.
- `index.html`: A dark-themed browser simulator that re-implemented the hardcoded recursive-descent parser in JavaScript.

**Observed Limitations of Existing System**:
- No user-editable grammar input.
- Web UI did not invoke Bison or Flex and did not implement LR/LALR parsing.
- No `FIRST` or `FOLLOW` sets, no state automaton graph, no `ACTION`/`GOTO` tables, no LR stack simulator, and no parse tree visualization.
- Running the original `parser.exe` on piped single-line input triggered a `Parse Error (line 3): syntax error` due to empty trailing newline handling.

---

## 6. Proposed System

The proposed system transforms LexiTAC into **LALR Parser Visualizer using YACC/Bison**:
- **Preserves & upgrades** the original Flex/Bison CLI (`lexer.l`, `parser.y` with explicit `%define lr.type lalr`, `Makefile`, and `c_code/leci.c` reference).
- **Introduces a Node.js backend (`server.js`)** orchestrating:
  1. `engine/grammar.js` — CFG parsing, validation, terminal/non-terminal classification, and `FIRST`/`FOLLOW` computation.
  2. `engine/bisonRunner.js` — Dynamic `parser.y` generation (`%define lr.type lalr` and `%define lr.default-reduction accepting`), execution of `win_bison` / `bison` (`-d -v --report=all --graph=parser.dot --xml=parser.xml -Wcounterexamples`), auxiliary `canonical-lr` comparison for state merging, and XML parsing into `ACTION`/`GOTO` tables.
  3. `engine/lexerEngine.js` — Dynamic `lexer.l` generation, `win_flex` / `flex` invocation, Flex-aligned tokenization, Symbol Table construction, and lexical error detection.
  4. `engine/simulator.js` — Authentic bottom-up LALR(1) shift-reduce simulator and Parse Tree builder.
- **Introduces a multi-view frontend (`public/`)** featuring 8 dedicated navigation views (`Home`, `Grammar Input`, `FIRST & FOLLOW`, `LALR Automaton`, `Parsing Tables`, `Parsing Simulator`, `Parse Tree`, and `About Project`).

---

## 7. System Requirements

### Software Requirements
- **Operating System**: Windows 10/11 (tested on Windows), Linux, or macOS.
- **Runtime**: Node.js v18.0.0 or higher (zero external `node_modules` required).
- **Compiler Tools**: GNU Bison 3.x (`win_bison` 3.8.2 via WinFlexBison 2.5.25 on Windows) and Flex 2.6.x (`win_flex` 2.6.4).
- **Web Browser**: Any modern Chromium, Firefox, or Edge browser with SVG support.

### Hardware Requirements
- Standard student laptop/PC (Dual-core CPU, 4 GB RAM, 50 MB free disk space).

---

## 8. Methodology

1. **Grammar Validation & Normalization**: Each line is parsed into `LHS -> alt1 | alt2`. Non-terminals are determined from LHS occurrences; remaining RHS symbols become terminals. Unreachable and unproductive non-terminals produce warnings; missing arrows, invalid LHS identifiers, or malformed empty alternatives produce line-numbered errors.
2. **FIRST & FOLLOW Computation**: Implemented via textbook iterative fixed-point algorithms over nullable prefixes (`ε` propagation) and suffix lookaheads (`FIRST(β)` and `FOLLOW(A)` propagation).
3. **Bison Compilation**: A deterministic mapping assigns safe C token identifiers (`TOK_PLUS`, `TOK_ID`, etc.) to grammar terminals. Bison compiles `parser.y` with `%define lr.type lalr` and `%define lr.default-reduction accepting`, ensuring every reduction item's exact lookahead set is emitted explicitly in `parser.xml` rather than collapsed into `$default`.
4. **Core Merge Extraction**: A second Bison pass using `%define lr.type canonical-lr` produces the unmerged CLR(1) automaton; states sharing identical sorted LR(0) `(ruleNumber, dot)` cores are grouped to prove which CLR(1) states merged into each LALR(1) state.
5. **Parsing Simulation & Tree Construction**: Using Bison's `ACTION` and `GOTO` tables, the simulator records every stack configuration, remaining input, and action, while maintaining a parallel syntax node stack that constructs the bottom-up Parse Tree.

---

## 9. System Architecture

The application follows a decoupled client-server architecture:
- **Presentation Layer (`public/index.html`, `public/styles.css`, `public/app.js`)**: Single-page multi-view UI with interactive SVG pan/zoom rendering for both the LALR state graph and the Parse Tree.
- **API Layer (`server.js`)**: Exposes `/api/status`, `/api/samples`, `/api/analyze`, and `/api/simulate`, caching compiled grammar analyses by SHA-1 hash for responsive simulation.
- **Compiler Engine (`engine/*.js`)**: Encapsulates CFG theory, GNU Bison/Flex subprocess orchestration, XML report extraction, and LR stack execution.

---

## 10. Implementation Details

- **Handling Bison UTF-8 & `$default` reductions**: Generated `.y` and `.l` files are written in UTF-8 without BOM (avoiding Windows BOM parse errors in Bison). Setting `%define lr.default-reduction accepting` instructs GNU Bison 3.8.2 to emit per-terminal reduction actions and explicit `<lookaheads>` tags in `parser.xml`, while `$default` is reserved cleanly for accepting or conflict-resolved fallback rules.
- **Handling `$end` Shift-to-Accept**: In Bison's automaton, the accept transition first shifts `$end` into an accepting state (e.g., `State 7: $accept: E $end .`) before executing `accept`. The simulator keeps the `$` endmarker available after shifting `$end` so the final step transitions cleanly to `ACCEPT`.
- **Conflict Reporting**: Disabled reductions (`enabled="false"`) and `-Wcounterexamples` stderr output from Bison are surfaced in both the `Parsing Tables` matrix (red conflict cells) and the `LALR Automaton` State Inspector.

---

## 11. Testing

An automated verification suite (`tests/verify.js`, executed via `npm test`) was created and executed against the live backend and real `win_bison` 3.8.2 + `win_flex` 2.6.4 executables.

### Test Cases Executed
1. **Toolchain Verification**: Confirmed detection and execution of `bison (GNU Bison) 3.8.2` and `win_flex.exe 2.6.4`.
2. **Grammar Validation**: Verified rejection of empty grammars, missing `->` arrows (with exact line numbers), and empty `|` alternatives.
3. **FIRST & FOLLOW Verification**: Verified exact `FIRST` and `FOLLOW` sets for both the Arithmetic Expression grammar and the nullable Balanced Parentheses (`S -> ( S ) S | eps`) grammar.
4. **End-to-End Sample Grammar Suite (6 Grammars)**:
   - *Arithmetic Expression Grammar* (`E -> E + T | T`, `T -> T * F | F`, `F -> ( E ) | id`)
   - *Simple Assignment Grammar (LexiTAC)* (`S -> id = E`, arithmetic operators, `id`, `num`)
   - *Parentheses & Nested Expressions* (`S -> ( L ) | id`, `L -> L , S | S`)
   - *Balanced Parentheses (Epsilon Rules)* (`S -> ( S ) S | eps`)
   - *CLR(1) vs LALR(1) State Merge Demo* (`S -> C C`, `C -> c C | d`)
   - *Ambiguous Grammar (Conflict Demo)* (`E -> E + E | E * E | ( E ) | id`)
5. **CLI Root Verification**: Compiled root `parser.y` (`%define lr.type lalr`) and `lexer.l` directly with `win_bison -d -v --graph=parser.dot` and `win_flex -o lex.yy.c lexer.l`.

---

## 12. Results

All automated checks in `tests/verify.js` passed:

| Sample Grammar | LALR(1) States | CLR(1) States | Conflicts | Valid Input Result | Invalid Inputs Result |
|:---|---:|---:|---:|:---|:---|
| Arithmetic Expression | 13 | 23 | 0 | `id + id * id` → **ACCEPT** (`*` over `+` verified) | `id + * id`, `( id + id`, `id + @` → **ERROR** |
| Simple Assignment (LexiTAC) | 21 | 21 | 0 | `p = i + r * 60` → **ACCEPT** (SymTab `id1..id3`) | `p = + * 60`, `= i + r`, `p = i + #` → **ERROR** |
| Parentheses & Nested Exprs | 10 | 10 | 0 | `( id , ( id , id ) )` → **ACCEPT** | `( id , )`, `( id id )` → **ERROR** |
| Balanced Parentheses (`ε`) | 7 | 7 | 0 | `( ( ) ( ) )` → **ACCEPT** | `( ( )`, `) (` → **ERROR** |
| CLR(1) vs LALR(1) Merge | 8 | 11 | 0 | `c d d` → **ACCEPT** (3 states saved) | `c d`, `d d d`, `c` → **ERROR** |
| Ambiguous Grammar Demo | 11 | 11 | 4 (S/R) | `id + id * id` → **ACCEPT** (conflict flagged) | `+ id` → **ERROR** |

Live end-to-end browser verification on `http://localhost:3000` confirmed that all 8 navigation views, interactive SVG automaton and parse tree graphs, tables, and simulator step controls render and function without console or network errors.

---

## 13. Limitations

- RHS grammar symbols must be whitespace-delimited.
- Operator precedence directives (`%left`, `%right`, `%nonassoc`) are omitted in the interactive CFG editor so students see raw grammar conflicts; resolving conflicts is demonstrated via grammar stratification (e.g., `E`, `T`, `F`).
- Native C binary compilation via `Makefile` requires a C compiler (`gcc`), whereas the full web visualizer runs with only Node.js + GNU Bison + Flex.

---

## 14. Conclusion

**LALR Parser Visualizer using YACC/Bison** successfully transforms the original LexiTAC codebase into a rigorous, interactive Compiler Design PBL application. By combining mathematical `FIRST`/`FOLLOW` computation with real **GNU Bison** (`%define lr.type lalr`) and **Flex** artifact generation, CLR(1)-to-LALR(1) state-merge analysis, conflict diagnostics, step-by-step stack simulation, and Parse Tree visualization, the project gives students transparent, hands-on insight into how real LALR(1) parsers operate.

---

## 15. Future Scope

- Optional `%left` / `%right` / `%nonassoc` precedence editor mode to demonstrate Bison's conflict-resolution directives interactively.
- Exportable SVG/PNG diagrams for the LALR(1) automaton and Parse Tree, plus downloadable `ACTION`/`GOTO` CSV tables.
- Optional integration of Three-Address Code (TAC) emission rules directly inside the web simulator for semantic-action visualization.

---

## 16. References

1. A. V. Aho, M. S. Lam, R. Sethi, and J. D. Ullman, *Compilers: Principles, Techniques, and Tools* (2nd ed., Dragon Book), Addison-Wesley, 2006.
2. Free Software Foundation, *GNU Bison 3.8 Manual* — LR Table Construction, `%define lr.type`, XML Reports, and Conflict Counterexamples (`https://www.gnu.org/software/bison/manual/`).
3. Vern Paxson et al., *Flex: The Fast Lexical Analyzer* (`https://github.com/westes/flex`).
4. WinFlexBison Project (`https://github.com/lexxmark/winflexbison`).
5. Md. Emon Hossain, *Compiler_Design_Project_LexiTAC* (Original Base Repository, CSE314 — Compiler Design).
