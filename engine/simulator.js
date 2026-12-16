/**
 * engine/simulator.js
 * Step-by-step LALR(1) shift-reduce simulator and bottom-up Parse Tree builder,
 * driven strictly by GNU Bison's generated ACTION/GOTO tables and rules.
 */

function formatStackDisplay(stateStack, symbolStack) {
  const parts = [String(stateStack[0])];
  for (let i = 0; i < symbolStack.length; i++) {
    parts.push(symbolStack[i]);
    parts.push(String(stateStack[i + 1]));
  }
  return parts.join(' ');
}

function simulateLalrParse(bisonResult, tokens, lexicalErrors) {
  if (!bisonResult || !bisonResult.success) {
    return {
      accepted: false,
      status: 'NO_PARSER',
      error: 'Parser tables are not available. Ensure grammar compiled cleanly with GNU Bison.',
      steps: [],
      parseTree: null
    };
  }

  if (lexicalErrors && lexicalErrors.length > 0) {
    return {
      accepted: false,
      status: 'LEXICAL_ERROR',
      error: lexicalErrors.map((e) => e.message).join('\n'),
      steps: [],
      parseTree: null
    };
  }

  const { actionTable, gotoTable, rules } = bisonResult;
  const inputStream = [
    ...tokens.map((t) => ({
      terminal: t.grammarTerminal,
      lexeme: t.lexeme,
      position: t.position
    })),
    { terminal: '$', lexeme: '$', position: -1 }
  ];

  const stateStack = [0];
  const symbolStack = [];
  const nodeStack = [];
  let nextNodeId = 1;
  const mkId = () => `n${nextNodeId++}`;

  const steps = [];
  let pos = 0;
  let accepted = false;
  let status = 'RUNNING';
  let errorDetail = null;
  const MAX_STEPS = 500;

  while (steps.length < MAX_STEPS) {
    const stepNum = steps.length + 1;
    const currentState = stateStack[stateStack.length - 1];
    const currentTok = inputStream[pos] || { terminal: '$', lexeme: '$', position: -1 };
    const lookahead = currentTok.terminal;
    const remainingArr = (pos < inputStream.length ? inputStream.slice(pos) : [{ terminal: '$', lexeme: '$' }]).map((t) =>
      t.lexeme && t.lexeme !== t.terminal && t.terminal !== '$'
        ? `${t.terminal}(${t.lexeme})`
        : t.terminal
    );
    const remainingInput = remainingArr.join(' ');
    const stackDisplay = formatStackDisplay(stateStack, symbolStack);

    const stateActions = actionTable[currentState] || {};
    const cell = stateActions[lookahead];

    if (!cell || !cell.entries || cell.entries.length === 0) {
      const expected = Object.keys(stateActions);
      status = 'SYNTAX_ERROR';
      const tokenDesc =
        lookahead === '$'
          ? 'end of input ($)'
          : `"${currentTok.lexeme}" (token ${lookahead}) at column ${currentTok.position + 1}`;
      errorDetail = {
        step: stepNum,
        state: currentState,
        unexpectedToken: currentTok.lexeme,
        unexpectedTerminal: lookahead,
        position: currentTok.position + 1,
        expected,
        message: `Syntax Error at ${tokenDesc} in State ${currentState}. Expected one of: ${
          expected.length > 0 ? expected.join(', ') : '(none)'
        }.`
      };
      steps.push({
        step: stepNum,
        stateStack: [...stateStack],
        symbolStack: [...symbolStack],
        stackDisplay,
        remainingInput,
        lookahead,
        actionType: 'ERROR',
        actionLabel: `Syntax Error (unexpected ${lookahead})`,
        detail: errorDetail.message,
        gotoState: null,
        conflictNote: null
      });
      break;
    }

    // Choose the Bison-enabled action (or first entry)
    const chosen = cell.entries.find((e) => e.enabled) || cell.entries[0];
    const conflictNote = cell.hasConflict
      ? `Conflict in State ${currentState} on "${lookahead}" (${cell.display}); Bison chose ${chosen.label}.`
      : null;

    if (chosen.type === 'shift') {
      const nextState = chosen.target;
      steps.push({
        step: stepNum,
        stateStack: [...stateStack],
        symbolStack: [...symbolStack],
        stackDisplay,
        remainingInput,
        lookahead,
        actionType: 'SHIFT',
        actionLabel: `Shift ${nextState}`,
        detail: `Shift "${currentTok.lexeme}" (${lookahead}) and push State ${nextState}`,
        gotoState: null,
        conflictNote
      });

      const leafNode = {
        id: mkId(),
        symbol: lookahead,
        lexeme: currentTok.lexeme,
        isTerminal: true,
        isEpsilon: false,
        children: []
      };
      nodeStack.push(leafNode);
      symbolStack.push(lookahead);
      stateStack.push(nextState);
      if (lookahead !== '$') pos++;
    } else if (chosen.type === 'reduce') {
      const rule = rules.find((r) => r.number === chosen.rule);
      if (!rule) {
        status = 'INTERNAL_ERROR';
        errorDetail = { message: `Rule ${chosen.rule} not found.` };
        break;
      }

      const popCount = rule.isEpsilon ? 0 : rule.rhs.length;
      const children = [];
      for (let k = 0; k < popCount; k++) {
        stateStack.pop();
        symbolStack.pop();
        children.unshift(nodeStack.pop());
      }
      if (rule.isEpsilon) {
        children.push({
          id: mkId(),
          symbol: 'ε',
          lexeme: 'ε',
          isTerminal: true,
          isEpsilon: true,
          children: []
        });
      }

      const newNode = {
        id: mkId(),
        symbol: rule.lhs,
        ruleNumber: rule.number,
        isTerminal: false,
        isEpsilon: false,
        children
      };

      const stateAfterPop = stateStack[stateStack.length - 1];
      const gotoState = gotoTable[stateAfterPop] ? gotoTable[stateAfterPop][rule.lhs] : undefined;

      const rhsText = rule.isEpsilon ? 'ε' : rule.rhs.join(' ');
      steps.push({
        step: stepNum,
        stateStack: [...stateStack], // Note: capture stack BEFORE or AT reduction? Better: capture stack BEFORE pop in stackDisplay (already saved above!), and show GOTO in actionLabel!
        symbolStack: [...symbolStack],
        stackDisplay,
        remainingInput,
        lookahead,
        actionType: 'REDUCE',
        actionLabel: `Reduce ${rule.number} (${rule.lhs} -> ${rhsText})${gotoState !== undefined ? `, GOTO ${gotoState}` : ''}`,
        detail: `Reduce by Rule ${rule.number}: ${rule.lhs} -> ${rhsText}; GOTO[${stateAfterPop}, ${rule.lhs}] = ${gotoState}`,
        gotoState: gotoState !== undefined ? gotoState : null,
        ruleNumber: rule.number,
        conflictNote
      });

      if (gotoState === undefined) {
        status = 'SYNTAX_ERROR';
        errorDetail = {
          step: stepNum,
          state: stateAfterPop,
          message: `GOTO failure after reducing ${rule.lhs} in State ${stateAfterPop}.`
        };
        break;
      }

      nodeStack.push(newNode);
      symbolStack.push(rule.lhs);
      stateStack.push(gotoState);
    } else if (chosen.type === 'accept') {
      steps.push({
        step: stepNum,
        stateStack: [...stateStack],
        symbolStack: [...symbolStack],
        stackDisplay,
        remainingInput,
        lookahead,
        actionType: 'ACCEPT',
        actionLabel: 'ACCEPT',
        detail: 'Input string successfully parsed and accepted by LALR(1) parser!',
        gotoState: null,
        conflictNote
      });
      accepted = true;
      status = 'ACCEPTED';
      break;
    }
  }

  if (steps.length >= MAX_STEPS && !accepted && status === 'RUNNING') {
    status = 'STEP_LIMIT';
    errorDetail = { message: `Simulation exceeded ${MAX_STEPS} steps and was halted.` };
  }

  // Final parse tree (root when accepted, or top partial forest root if error)
  const parseTree = accepted
    ? nodeStack[0] || null
    : nodeStack.length === 1
      ? nodeStack[0]
      : nodeStack.length > 1
        ? { id: 'partial-root', symbol: 'Partial Forest', isTerminal: false, isPartial: true, children: nodeStack }
        : null;

  return {
    accepted,
    status,
    error: errorDetail ? errorDetail.message : null,
    errorDetail,
    steps,
    parseTree,
    finalStack: formatStackDisplay(stateStack, symbolStack)
  };
}

module.exports = {
  simulateLalrParse
};
