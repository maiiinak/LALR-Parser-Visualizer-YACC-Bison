# =============================================================================
# Makefile — Flex + GNU Bison LALR(1) Compiler Project
# =============================================================================
# Requirements:
#   Windows (WinFlexBison + MinGW): winget install WinFlexBison.win_flex_bison
#   Debian / Ubuntu:                sudo apt install flex bison gcc make
#   macOS (Homebrew):               brew install flex bison gcc make
#
# Usage:
#   make            -> build ./compiler
#   make reports    -> generate Bison LALR(1) parser.output and parser.dot
#   make run        -> run with example input
#   make clean      -> remove generated files
# =============================================================================

CC      = gcc
CFLAGS  = -Wall -Wextra -g
TARGET  = compiler

BISON   := $(shell command -v win_bison 2>/dev/null || echo bison)
FLEX    := $(shell command -v win_flex  2>/dev/null || echo flex)

LEX_SRC = lex.yy.c
PAR_SRC = parser.tab.c
PAR_HDR = parser.tab.h
PAR_OUT = parser.output
PAR_DOT = parser.dot

.PHONY: all reports run clean

all: $(TARGET)

## Step 1 — Bison generates LALR(1) parser.tab.c, parser.tab.h, parser.output, parser.dot
$(PAR_SRC) $(PAR_HDR) $(PAR_OUT) $(PAR_DOT): parser.y
	$(BISON) -d -v --graph=$(PAR_DOT) parser.y

reports: $(PAR_OUT) $(PAR_DOT)
	@echo "Generated LALR(1) state report: $(PAR_OUT) and graph: $(PAR_DOT)"

## Step 2 — Flex generates lex.yy.c (uses %option noyywrap, no -lfl required)
$(LEX_SRC): lexer.l $(PAR_HDR)
	$(FLEX) -o $(LEX_SRC) lexer.l

## Step 3 — Compile everything together
$(TARGET): $(LEX_SRC) $(PAR_SRC)
	$(CC) $(CFLAGS) -o $@ $(LEX_SRC) $(PAR_SRC)

## Run a quick test
run: $(TARGET)
	@printf "p = i + r * 60\n" | ./$(TARGET)

## Remove all generated files
clean:
	rm -f $(LEX_SRC) $(PAR_SRC) $(PAR_HDR) $(PAR_OUT) $(PAR_DOT) $(TARGET) $(TARGET).exe
