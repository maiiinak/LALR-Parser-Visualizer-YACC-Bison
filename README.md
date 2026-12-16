# LALR Parser Visualizer using YACC/Bison

An interactive, full-stack university Compiler Design Project-Based Learning (PBL) workbench for visualizing **Look-Ahead LR (`LALR(1)`) parsing** powered by real **GNU Bison**, **Flex**, and **Node.js**.

> Evolved and extended from the open-source **LexiTAC** project by Md. Emon Hossain (CSE314 — Compiler Design).

---

## 1. Project Overview

Understanding how bottom-up shift-reduce parsers transform a Context-Free Grammar (CFG) into an automaton and parsing tables is one of the core challenges of Compiler Design. **LALR Parser Visualizer using YACC/Bison** bridges textbook theory and industry compiler tools by compiling user-submitted grammars through **GNU Bison** (`%define lr.type lalr`) and **Flex**, extracting the real automaton states, lookaheads, and parsing tables, and letting students step through every Shift, Reduce, GOTO, Accept, and Error action interactively.

---

## 2. Problem Statement

Traditional parser generators like YACC/Bison output dense C source files (`parser.tab.c`) and plain-text state dumps (`parser.output`) that are difficult for students to trace manually. Conversely, purely client-side educational simulators often hardcode recursive-descent logic or fabricate states for fixed grammars rather than invoking an actual LR parser generator. There is a need for an interactive, authentic educational tool backed by real GNU Bison and Flex artifacts that visualizes the complete LALR(1) pipeline.

---

## 3. Objectives

1. Provide a live Context-Free Grammar editor with strict syntax validation and clear error diagnostics.
2. Compute mathematically accurate **FIRST** and **FOLLOW** sets for all terminal and non-terminal symbols.
3. Integrate real **GNU Bison** (`%define lr.type lalr`) to generate authentic parser source, headers, state reports, DOT graphs, and XML reports.
4. Visualize the **LALR(1) automaton** interactively, including LR items with dot positions, lookaheads, transitions, and **CLR(1) → LALR(1) core state merging**.
5. Construct and display **ACTION** and **GOTO** parsing tables directly from Bison's automaton, highlighting Shift/Reduce and Reduce/Reduce conflicts.
6. Simulate **Flex** tokenization and **step-by-step LALR(1) stack parsing** with Next/Previous/Play controls and **Parse Tree** rendering.

---

## 4. Features

- **CFG Grammar Editor & Validator**: Supports multiple productions, `|` alternatives, multi-line continuations, `eps`/`ε` epsilon productions, start-symbol detection, reachability/productivity warnings, and line-numbered validation errors.
- **Real GNU Bison & Flex Integration**: Runs `win_bison` / `bison` with `%define lr.type lalr` and `%define lr.default-reduction accepting` (`-d -v --report=all --graph=parser.dot --xml=parser.xml -Wcounterexamples`), plus `win_flex` / `flex` to emit `lex.yy.c`, `parser.tab.c`, `parser.tab.h`, `parser.output`, `parser.dot`, and `parser.xml`.
- **CLR(1) vs LALR(1) State Merging**: Runs an auxiliary `%define lr.type canonical-lr` pass to show exact LR(0) core merges (e.g., 11 CLR(1) states merging into 8 LALR(1) states).
- **FIRST & FOLLOW Sets**: Fixed-point computation displaying nullable non-terminals, `FIRST(X)`, and `FOLLOW(X)`.
- **Interactive LALR Automaton Graph**: Pan/zoom SVG state graph with clickable state inspection (items, lookaheads, transitions, reductions, conflicts).
- **ACTION & GOTO Parsing Tables**: Color-coded `sN`, `rK`, `acc`, and `GOTO` entries with highlighted conflict cells and Bison counterexample diagnostics.
- **Flex Tokenization & Symbol Table**: Recognizes identifiers (registering `id1`, `id2`, … in the Symbol Table), numbers, operators, parentheses, keywords, and invalid characters.
- **Step-by-Step Simulator & Parse Tree**: 4-column trace (`Step #`, `Parsing Stack`, `Remaining Input`, `Action`), playback controls (`First`, `Prev`, `Play/Pause`, `Next`, `Last`), and interactive SVG Parse Tree visualization.

---

## 5. Technologies Used

| Component | Technology | Role |
|:----------|:-----------|:-----|
| **Parser Generator** | GNU Bison (`win_bison` 3.8.2 / `bison`) | Generates LALR(1) states, tables, `.dot`, `.xml`, `.output`, `.tab.c/h` |
| **Lexical Analyzer** | Flex (`win_flex` 2.6.4 / `flex`) | Generates `lex.yy.c` from grammar-aligned `.l` rules |
| **Backend Server** | Node.js (v18+, zero external npm deps) | REST API, Bison/Flex orchestration, XML parser, LALR simulator |
| **Frontend UI** | HTML5, CSS3, Vanilla ES6+ JavaScript, SVG | Interactive multi-view workbench, graph & parse tree visualizers |
| **CLI Compiler (Root)** | C, Flex (`lexer.l`), Bison (`parser.y`), Make | Standalone CLI TAC & Symbol Table compiler preserved from LexiTAC |

---

## 6. System Architecture

```
+-----------------------+      HTTP / JSON       +----------------------------------+
|   Browser Frontend    | <--------------------> |     Node.js Server (server.js)   |
|  (public/index.html,  |                        |                                  |
|   styles.css, app.js) |                        |  1. engine/grammar.js            |
+-----------------------+                        |     - CFG Parser & Validator     |
                                                 |     - FIRST & FOLLOW Calculator  |
                                                 |  2. engine/bisonRunner.js        |
                                                 |     - Runs win_bison / bison     |
                                                 |       (%define lr.type lalr)     |
                                                 |     - Runs canonical-lr compare  |
                                                 |     - Parses parser.xml & tables |
                                                 |  3. engine/lexerEngine.js        |
                                                 |     - Generates lexer.l + Flex   |
                                                 |     - Tokenizes & Symbol Table   |
                                                 |  4. engine/simulator.js          |
                                                 |     - Step-by-step LR Trace      |
                                                 |     - Bottom-up Parse Tree       |
                                                 +----------------------------------+
```

---

## 7. How LALR(1) Parsing Works

1. **Grammar Augmentation**: A new start rule `$accept -> S $end` is added so the parser knows when to accept.
2. **Canonical LR(0) / LR(1) Items**: An item `[A -> α • β, a]` records how much of a production has been seen (`α`) and what terminal lookahead (`a`) is expected after `A` completes.
3. **Core Merging (CLR(1) → LALR(1))**: Canonical LR(1) can create many states that have identical LR(0) item cores and differ only in lookaheads. LALR(1) merges states sharing the same LR(0) core by taking the union of their lookahead sets—dramatically reducing table size while retaining high lookahead precision.
4. **ACTION & GOTO Construction**: Shift transitions (`sN`), reductions on lookaheads (`rK`), accept (`acc`), and non-terminal `GOTO` entries populate the parsing table.
5. **Shift-Reduce Execution**: Starting in State `0`, the parser consults `ACTION[topState, lookahead]` to shift input tokens, reduce RHS handles into LHS non-terminals (following `GOTO[stateAfterPop, LHS]`), accept, or report a syntax error.

---

## 8. How YACC/Bison Is Used

For every submitted grammar, the backend writes a UTF-8 (no BOM) `parser.y` containing:

```yacc
%define lr.type lalr
%define lr.default-reduction accepting
```

It then executes:

```bash
bison -d -v --report=all --graph=parser.dot --xml=parser.xml -Wcounterexamples parser.y
```

- `-d`: Generates `parser.tab.h` token definitions.
- `-v --report=all`: Generates `parser.output` with full itemsets, transitions, and reductions.
- `--graph=parser.dot`: Generates Graphviz DOT automaton output.
- `--xml=parser.xml`: Generates structured XML consumed directly by the backend to construct authentic states, lookaheads, ACTION/GOTO tables, and conflict reports.
- `-Wcounterexamples`: Emits Bison's shift/reduce and reduce/reduce counterexample explanations.

---

## 9. Supported Grammar Syntax

- **Production format**: `LHS -> alt1 | alt2` (also accepts `→`, `::=`, and continuation lines starting with `|`).
- **Spacing**: Separate grammar symbols on the RHS with spaces (e.g., `F -> ( E ) | id`).
- **Start Symbol**: Automatically set to the LHS of the first production.
- **Non-Terminals vs Terminals**: Symbols appearing on any LHS are non-terminals; all other RHS symbols are terminals.
- **Epsilon (`ε`)**: Write `eps` or `ε` (mapped to Bison `%empty`).
- **Comments**: Lines beginning with `#` or `//` are ignored.

---

## 10. Installation & Windows Setup Instructions

### Prerequisites
- **Node.js** v18 or higher
- **GNU Bison** (3.x recommended) and **Flex**

### Windows Setup
1. Install Node.js from [https://nodejs.org/](https://nodejs.org/) or via WinGet:
   ```powershell
   winget install OpenJS.NodeJS.LTS
   ```
2. Install GNU Bison & Flex for Windows (**WinFlexBison**):
   ```powershell
   winget install WinFlexBison.win_flex_bison
   ```
   *(The server automatically detects `win_bison` and `win_flex` from `PATH` as well as WinGet/MSYS2/Chocolatey directories.)*

### Linux / macOS Setup
```bash
# Ubuntu / Debian
sudo apt update && sudo apt install -y nodejs bison flex

# macOS (Homebrew)
brew install node bison flex
```

---

## 11. How to Run the Application

1. Open a terminal inside the project directory:
   ```bash
   cd "LALR Parser Visualizer using YACC Bison"
   ```
2. Start the web server (no `npm install` needed—zero third-party runtime dependencies):
   ```bash
   npm start
   ```
3. Open your browser to:
   ```
   http://localhost:3000
   ```
4. Run the automated verification test suite:
   ```bash
   npm test
   ```

*(Optional CLI C Compiler)*: If `gcc` is installed, you can also build the standalone Flex+Bison TAC CLI compiler with `make` / `make reports` / `make run`.

---

## 12. Example Grammar & Input

**Arithmetic Expression Grammar:**
```text
E -> E + T | T
T -> T * F | F
F -> ( E ) | id
```

**Example Input:**
```text
id + id * id
```

- **Result**: `ACCEPT` in 13 LALR(1) states, 0 conflicts.
- **Precedence Check**: `id * id` is reduced via `T -> T * F` before `E -> E + T`, confirming `*` binds tighter than `+`.
- **Invalid Input Example**: `id + * id` → `SYNTAX_ERROR` (unexpected `*` in state expecting `id` or `(`); `id + @` → `LEXICAL_ERROR` (invalid character `'@'`).

---

## 13. Screenshots

> Place captured screenshots of the running views inside `docs/` and update the links below as needed:
> - `docs/original_LexiTac_interface.jpg` — Original LexiTAC web interface preserved for reference.
> - *(Placeholder)* `docs/lalr_automaton_view.png` — Interactive LALR(1) State Automaton & State Inspector.
> - *(Placeholder)* `docs/parsing_tables_view.png` — ACTION / GOTO Parsing Tables & Conflict Diagnostics.
> - *(Placeholder)* `docs/parsing_simulator_view.png` — Step-by-Step Stack Trace & Parse Tree.

---

## 14. Known Limitations

- **Unquoted Space-Separated RHS**: Grammar symbols on the RHS must be separated by whitespace (e.g., `( E )` rather than `(E)`).
- **Precedence Directives in UI**: The CFG editor intentionally omits `%left`/`%right` declarations so students observe conflicts directly in ambiguous grammars (like `E -> E + E | E * E | ( E ) | id`) and learn how to refactor grammars unambiguously.
- **No C Compilation Required in Web Mode**: The web visualizer uses real `win_bison` and `win_flex` to generate artifacts and drives the simulator from Bison's XML tables; compiling `parser.tab.c` + `lex.yy.c` into native `.exe` via `Makefile` additionally requires `gcc` (MinGW/GCC).

---

## 15. Credits & Attribution

- **Original Project**: [Compiler_Design_Project_LexiTAC](https://github.com/mohammademon10/Compiler_Design_Project_LexiTAC) by **Md. Emon Hossain** (CSE314 — Compiler Design).
- **Extended & Rebuilt For**: *LALR Parser Visualizer using YACC/Bison* (University Compiler Design PBL Submission).

---

## 16. License

Licensed under the **MIT License**. See [LICENSE](LICENSE) for full terms and original attribution.
