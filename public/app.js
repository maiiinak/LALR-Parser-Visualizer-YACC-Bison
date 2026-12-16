/**
 * public/app.js
 * Frontend application logic for LALR Parser Visualizer using YACC/Bison.
 */

const state = {
  toolchain: null,
  samples: [],
  activeSampleId: 'arithmetic',
  analysis: null,
  simPayload: null,
  selectedStateNum: 0,
  activeArtifact: 'parserY',
  simStepIndex: 0,
  playTimer: null,
  svgViewport: {
    automaton: { tx: 20, ty: 20, scale: 1, contentW: 900, contentH: 500 },
    tree: { tx: 20, ty: 20, scale: 1, contentW: 900, contentH: 500 }
  }
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ========================================================================== */
/* Navigation                                                                 */
/* ========================================================================== */
function switchView(viewName) {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  document.querySelectorAll('.view-section').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${viewName}`);
  });
  if (viewName === 'automaton') {
    requestAnimationFrame(() => fitSvg('automaton'));
  } else if (viewName === 'parsetree') {
    requestAnimationFrame(() => fitSvg('tree'));
  }
}

document.getElementById('navbar').addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-btn');
  if (btn && btn.dataset.view) {
    switchView(btn.dataset.view);
  }
});

document.getElementById('artifact-tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.subtab');
  if (!tab) return;
  state.activeArtifact = tab.dataset.art;
  document.querySelectorAll('#artifact-tabs .subtab').forEach((t) => {
    t.classList.toggle('active', t === tab);
  });
  renderArtifactCode();
});

/* ========================================================================== */
/* API Calls & Boot                                                           */
/* ========================================================================== */
async function initApp() {
  setupSvgPanZoom('automaton-svg', 'automaton');
  setupSvgPanZoom('tree-svg', 'tree');

  try {
    const [statusRes, samplesRes] = await Promise.all([
      fetch('/api/status').then((r) => r.json()),
      fetch('/api/samples').then((r) => r.json())
    ]);
    state.toolchain = statusRes.toolchain;
    state.samples = samplesRes.samples || [];
    renderToolchainBadges();
    renderSampleControls();

    const firstSample = state.samples[0];
    if (firstSample) {
      loadSample(firstSample.id, true);
    }
  } catch (err) {
    document.getElementById('home-toolchain-alert').innerHTML =
      `<div class="alert alert-error">Failed to connect to backend server: ${escapeHtml(err.message)}</div>`;
  }
}

function renderToolchainBadges() {
  const tc = state.toolchain;
  const el = document.getElementById('toolchain-badges');
  const alertEl = document.getElementById('home-toolchain-alert');
  if (!tc) return;

  const bisonPill = tc.bisonAvailable
    ? `<span class="status-pill ok"><span class="dot"></span>${escapeHtml(tc.bisonVersion || 'GNU Bison')} · LALR(1)</span>`
    : `<span class="status-pill err"><span class="dot"></span>GNU Bison Not Found</span>`;

  const flexPill = tc.flexAvailable
    ? `<span class="status-pill ok"><span class="dot"></span>${escapeHtml(tc.flexVersion || 'Flex')}</span>`
    : `<span class="status-pill err"><span class="dot"></span>Flex Not Found</span>`;

  el.innerHTML = bisonPill + flexPill;

  if (!tc.bisonAvailable) {
    alertEl.innerHTML = `
      <div class="alert alert-error">
        <strong>GNU Bison is not installed on this system.</strong> Real LALR(1) state generation requires GNU Bison.<br/>
        Windows: <code>winget install WinFlexBison.win_flex_bison</code> ·
        Ubuntu/Debian: <code>sudo apt install bison flex</code> ·
        macOS: <code>brew install bison flex</code>
      </div>`;
  } else {
    alertEl.innerHTML = '';
  }
}

function renderSampleControls() {
  const select = document.getElementById('sample-select');
  select.innerHTML = '<option value="">Load a sample grammar…</option>';
  const grid = document.getElementById('home-samples-grid');
  grid.innerHTML = '';

  state.samples.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = `${s.name} (${s.category})`;
    select.appendChild(opt);

    const card = document.createElement('div');
    card.className = 'sample-card';
    card.innerHTML = `
      <span class="sample-tag">${escapeHtml(s.category)}</span>
      <h4 style="font-family:var(--sans); font-size:14px;">${escapeHtml(s.name)}</h4>
      <p style="font-size:12px; color:var(--muted); flex:1;">${escapeHtml(s.description)}</p>
      <pre>${escapeHtml(s.grammar)}</pre>
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:4px;">
        <span style="font-family:var(--mono); font-size:11px; color:var(--muted);">Input: <code>${escapeHtml(s.validInput)}</code></span>
        <button class="btn btn-sm btn-primary" onclick="loadSample('${escapeHtml(s.id)}', true)">Load &amp; Run</button>
      </div>`;
    grid.appendChild(card);
  });

  select.addEventListener('change', () => {
    if (select.value) loadSample(select.value, true);
  });
}

async function loadSample(sampleId, autoRun = true) {
  const sample = state.samples.find((s) => s.id === sampleId);
  if (!sample) return;
  state.activeSampleId = sample.id;
  document.getElementById('grammar-input').value = sample.grammar;
  document.getElementById('sim-input').value = sample.validInput;
  document.getElementById('sample-select').value = sample.id;
  renderSimPresets(sample);
  if (autoRun) {
    await analyzeCurrentGrammar(sample.validInput);
  }
}

function renderSimPresets(sample) {
  const box = document.getElementById('sim-presets');
  if (!sample) {
    box.innerHTML = '';
    return;
  }
  const btns = [];
  btns.push(
    `<button class="btn btn-sm btn-teal" onclick="runPreset('${escapeHtml(sample.validInput)}')">Valid: ${escapeHtml(sample.validInput)}</button>`
  );
  (sample.invalidInputs || []).forEach((inv) => {
    btns.push(
      `<button class="btn btn-sm" style="border-color:rgba(239,68,68,0.35); color:#fca5a5;" onclick="runPreset('${escapeHtml(inv)}')">Invalid: ${escapeHtml(inv)}</button>`
    );
  });
  box.innerHTML = btns.join('');
}

async function runPreset(inputStr) {
  document.getElementById('sim-input').value = inputStr;
  await runSimulation();
}

function clearGrammar() {
  document.getElementById('grammar-input').value = '';
  document.getElementById('grammar-validation-box').innerHTML = '';
}

async function analyzeCurrentGrammar(optionalInput) {
  const grammarText = document.getElementById('grammar-input').value;
  const inputText =
    typeof optionalInput === 'string'
      ? optionalInput
      : document.getElementById('sim-input').value;

  const btn = document.getElementById('btn-analyze');
  btn.disabled = true;
  btn.textContent = 'Running GNU Bison…';

  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grammar: grammarText, input: inputText })
    });
    const data = await res.json();
    state.analysis = data;
    state.selectedStateNum = 0;

    if (data.simPayload) {
      state.simPayload = data.simPayload;
      state.simStepIndex = 0;
    } else {
      state.simPayload = null;
    }

    renderAllViews();
  } catch (err) {
    document.getElementById('grammar-validation-box').innerHTML =
      `<div class="alert alert-error">Request error: ${escapeHtml(err.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Compile & Analyze with Bison';
  }
}

async function runSimulation() {
  const grammarText = document.getElementById('grammar-input').value;
  const inputText = document.getElementById('sim-input').value;
  const btn = document.getElementById('btn-simulate');
  btn.disabled = true;
  btn.textContent = 'Simulating…';
  stopPlay();

  try {
    const res = await fetch('/api/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grammar: grammarText, input: inputText })
    });
    const data = await res.json();
    if (!data.ok && data.analysis) {
      state.analysis = data.analysis;
      state.simPayload = null;
      renderAllViews();
    } else {
      state.simPayload = data;
      state.simStepIndex = 0;
      renderSimulationView();
      renderParseTree();
      updateDashboardStats();
    }
  } catch (err) {
    document.getElementById('sim-result-banner').innerHTML =
      `<div class="alert alert-error">Simulation request failed: ${escapeHtml(err.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Tokenize & Simulate Parse';
  }
}

/* ========================================================================== */
/* Master Render                                                              */
/* ========================================================================== */
function renderAllViews() {
  renderGrammarView();
  renderFirstFollowView();
  renderAutomatonView();
  renderTablesView();
  renderSimulationView();
  renderParseTree();
  updateDashboardStats();
}

function updateDashboardStats() {
  const a = state.analysis;
  const statesBadge = document.getElementById('nav-states-badge');
  const conflictsBadge = document.getElementById('nav-conflicts-badge');
  const simBadge = document.getElementById('nav-sim-badge');

  if (!a || !a.ok) {
    document.getElementById('stat-start').textContent = '—';
    document.getElementById('stat-rules').textContent = 'Grammar invalid or not compiled';
    document.getElementById('stat-states').textContent = '—';
    document.getElementById('stat-syms').textContent = '—';
    document.getElementById('stat-conflicts').textContent = '—';
    statesBadge.textContent = '0';
    conflictsBadge.textContent = '0';
    conflictsBadge.className = 'nav-badge';
    return;
  }

  const g = a.grammar;
  const b = a.bison;
  const cCount = b.conflicts.length;

  document.getElementById('stat-start').textContent = g.startSymbol;
  document.getElementById('stat-rules').textContent = `${g.productions.length} productions (+1 augmented)`;
  document.getElementById('stat-states').textContent = String(b.states.length);

  if (b.clrMergeInfo && b.clrMergeInfo.statesSaved > 0) {
    document.getElementById('stat-clr-merge').textContent =
      `Merged from ${b.clrMergeInfo.clrStateCount} CLR(1) states (-${b.clrMergeInfo.statesSaved})`;
  } else if (b.clrMergeInfo) {
    document.getElementById('stat-clr-merge').textContent =
      `CLR(1): ${b.clrMergeInfo.clrStateCount} states · LALR(1): ${b.states.length}`;
  } else {
    document.getElementById('stat-clr-merge').textContent = 'Bison %define lr.type lalr';
  }

  document.getElementById('stat-syms').textContent = `${g.terminals.length} / ${g.nonTerminals.length}`;
  document.getElementById('stat-conflicts').textContent = String(cCount);
  document.getElementById('stat-conflicts').style.color = cCount > 0 ? 'var(--danger)' : 'var(--success)';
  document.getElementById('stat-conflict-sub').textContent =
    cCount === 0 ? 'Conflict-free LALR(1)' : `${cCount} conflict(s) reported by Bison`;

  statesBadge.textContent = String(b.states.length);
  conflictsBadge.textContent = String(cCount);
  conflictsBadge.className = cCount > 0 ? 'nav-badge warn' : 'nav-badge ok';

  if (state.simPayload && state.simPayload.simulation) {
    const sim = state.simPayload.simulation;
    document.getElementById('stat-sim').textContent = sim.accepted ? 'ACCEPT' : sim.status;
    document.getElementById('stat-sim').style.color = sim.accepted ? 'var(--success)' : 'var(--danger)';
    document.getElementById('stat-sim-input').textContent = `"${state.simPayload.input}" (${sim.steps.length} steps)`;
    simBadge.textContent = sim.accepted ? 'ACCEPT' : 'ERROR';
    simBadge.className = sim.accepted ? 'nav-badge ok' : 'nav-badge warn';
  } else {
    document.getElementById('stat-sim').textContent = '—';
    simBadge.textContent = '—';
    simBadge.className = 'nav-badge';
  }
}

/* ========================================================================== */
/* 2. Grammar Input View                                                      */
/* ========================================================================== */
function renderGrammarView() {
  const a = state.analysis;
  const valBox = document.getElementById('grammar-validation-box');
  const sumBody = document.getElementById('grammar-summary-body');
  const cmdBadge = document.getElementById('grammar-command-badge');

  if (!a) return;

  if (!a.grammar.valid) {
    const errsHtml = (a.grammar.errors || [])
      .map((er) => `<li>${escapeHtml(er.message)}</li>`)
      .join('');
    valBox.innerHTML = `<div class="alert alert-error"><strong>Grammar Validation Failed:</strong><ul style="padding-left:18px; margin-top:6px;">${errsHtml}</ul></div>`;
    sumBody.innerHTML = `<p style="color:var(--muted);">Fix the grammar validation errors on the left and click Compile &amp; Analyze.</p>`;
    cmdBadge.textContent = '';
    renderArtifactCode();
    return;
  }

  let valHtml = `<div class="alert alert-success"><strong>Valid CFG!</strong> Start Symbol: <code>${escapeHtml(a.grammar.startSymbol)}</code> · ${a.grammar.productions.length} rules.</div>`;
  if (a.grammar.warnings && a.grammar.warnings.length > 0) {
    valHtml += `<div class="alert alert-warn"><strong>Warnings:</strong><ul style="padding-left:18px; margin-top:4px;">${a.grammar.warnings
      .map((w) => `<li>${escapeHtml(w)}</li>`)
      .join('')}</ul></div>`;
  }
  if (!a.ok && a.bison && a.bison.error) {
    valHtml += `<div class="alert alert-error"><strong>GNU Bison Error:</strong><pre style="white-space:pre-wrap; font-family:var(--mono); margin-top:6px;">${escapeHtml(a.bison.error)}</pre></div>`;
  }
  valBox.innerHTML = valHtml;

  if (!a.ok) {
    renderArtifactCode();
    return;
  }

  cmdBadge.textContent = a.bison.command || '';

  const ntChips = a.grammar.nonTerminals
    .map((nt) => `<span class="chip nt">${escapeHtml(nt)}${nt === a.grammar.startSymbol ? ' (start)' : ''}</span>`)
    .join('');
  const tChips = a.grammar.terminals
    .map((t) => `<span class="chip term">${escapeHtml(t)}</span>`)
    .join('');

  const rulesRows = a.bison.rules
    .map(
      (r) => `
      <tr>
        <td style="color:var(--muted);">(${r.number})</td>
        <td style="color:#c4b5fd; font-weight:700;">${escapeHtml(r.lhs)}</td>
        <td style="color:var(--muted);">→</td>
        <td>${r.isEpsilon ? '<span class="chip eps">ε</span>' : escapeHtml(r.rhs.join(' '))}</td>
        <td style="color:var(--muted); font-size:11px;">${r.number === 0 ? 'augmented' : escapeHtml(r.usefulness)}</td>
      </tr>`
    )
    .join('');

  sumBody.innerHTML = `
    <div style="margin-bottom:12px;">
      <div class="spot-label">Non-Terminals (${a.grammar.nonTerminals.length})</div>
      <div class="chip-list">${ntChips}</div>
    </div>
    <div style="margin-bottom:14px;">
      <div class="spot-label">Terminals (${a.grammar.terminals.length}) + Endmarker ($)</div>
      <div class="chip-list">${tChips}<span class="chip">$</span></div>
    </div>
    <div class="spot-label">Numbered Productions (used in ACTION reduce entries)</div>
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Rule #</th><th>LHS</th><th></th><th>RHS</th><th>Status</th></tr></thead>
        <tbody>${rulesRows}</tbody>
      </table>
    </div>`;

  renderArtifactCode();
}

function renderArtifactCode() {
  const el = document.getElementById('artifact-code-view');
  const a = state.analysis;
  if (!a || !a.bison || !a.bison.artifacts) {
    el.textContent = 'No Bison/Flex artifacts available yet.';
    return;
  }
  const map = {
    parserY: a.bison.artifacts.parserY,
    lexerL: a.flex ? a.flex.lexerL : '',
    parserOutput: a.bison.artifacts.parserOutput,
    parserDot: a.bison.artifacts.parserDot,
    parserTabH: a.bison.artifacts.parserTabH,
    parserXml: a.bison.artifacts.parserXml
  };
  el.textContent = map[state.activeArtifact] || 'Artifact empty or unavailable.';
}

/* ========================================================================== */
/* 3. FIRST & FOLLOW View                                                     */
/* ========================================================================== */
function renderFirstFollowView() {
  const ntBody = document.getElementById('ff-nonterminals-body');
  const tBody = document.getElementById('ff-terminals-body');
  const a = state.analysis;

  if (!a || !a.grammar || !a.grammar.valid) {
    ntBody.innerHTML = '<p style="color:var(--muted);">Enter and compile a valid grammar to compute FIRST &amp; FOLLOW sets.</p>';
    tBody.innerHTML = '';
    return;
  }

  const ff = a.grammar.firstFollow;
  const nullableSet = new Set(ff.nullable || []);

  const ntRows = a.grammar.nonTerminals
    .map((nt) => {
      const firstChips = (ff.first[nt] || [])
        .map((s) => `<span class="chip ${s === 'ε' ? 'eps' : 'term'}">${escapeHtml(s)}</span>`)
        .join('');
      const followChips = (ff.follow[nt] || [])
        .map((s) => `<span class="chip">${escapeHtml(s)}</span>`)
        .join('');
      return `
        <tr>
          <td style="color:#c4b5fd; font-weight:700;">${escapeHtml(nt)}${nt === a.grammar.startSymbol ? ' <span style="font-size:10px; color:var(--muted);">(start)</span>' : ''}</td>
          <td>${nullableSet.has(nt) ? '<span class="chip eps">Yes (ε)</span>' : '<span style="color:var(--muted);">No</span>'}</td>
          <td><div class="chip-list">${firstChips || '∅'}</div></td>
          <td><div class="chip-list">${followChips || '∅'}</div></td>
        </tr>`;
    })
    .join('');

  ntBody.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Non-Terminal</th><th>Nullable</th><th>FIRST(X)</th><th>FOLLOW(X)</th></tr></thead>
        <tbody>${ntRows}</tbody>
      </table>
    </div>`;

  const tRows = a.grammar.terminals
    .map((t) => {
      const chips = (ff.first[t] || [t])
        .map((s) => `<span class="chip term">${escapeHtml(s)}</span>`)
        .join('');
      return `
        <tr>
          <td style="color:var(--accent2); font-weight:700;">${escapeHtml(t)}</td>
          <td><div class="chip-list">${chips}</div></td>
        </tr>`;
    })
    .join('');

  tBody.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Terminal</th><th>FIRST(t)</th></tr></thead>
        <tbody>${tRows}</tbody>
      </table>
    </div>`;
}

/* ========================================================================== */
/* 4. LALR Automaton View                                                     */
/* ========================================================================== */
function selectAutomatonState(stateNum) {
  state.selectedStateNum = stateNum;
  renderAutomatonView();
}

function renderAutomatonView() {
  const a = state.analysis;
  const strip = document.getElementById('state-list-strip');
  const insp = document.getElementById('state-inspector-body');
  const badge = document.getElementById('inspector-state-badge');
  const mergeBanner = document.getElementById('clr-merge-banner');
  const mergeBody = document.getElementById('clr-merge-body');

  if (!a || !a.ok) {
    strip.innerHTML = '';
    insp.innerHTML = '<p style="color:var(--muted);">Compile a grammar with GNU Bison to view the LALR(1) automaton.</p>';
    document.getElementById('automaton-svg').innerHTML = '';
    mergeBanner.innerHTML = '';
    mergeBody.innerHTML = '';
    return;
  }

  const states = a.bison.states;
  if (state.selectedStateNum >= states.length) state.selectedStateNum = 0;

  // CLR merge summary
  const mergeInfo = a.bison.clrMergeInfo;
  if (mergeInfo) {
    if (mergeInfo.statesSaved > 0) {
      mergeBanner.innerHTML = `
        <div class="alert alert-success">
          <strong>LALR(1) Core Compression Verified:</strong> Canonical LR(1) produced <strong>${mergeInfo.clrStateCount} states</strong>,
          and GNU Bison LALR(1) merged <strong>${mergeInfo.mergedGroups.length} compatible core group(s)</strong> down to
          <strong>${mergeInfo.lalrStateCount} states</strong> (saving ${mergeInfo.statesSaved} states).
        </div>`;
    } else {
      mergeBanner.innerHTML = `
        <div class="alert alert-info">
          <strong>CLR(1) vs LALR(1):</strong> For this grammar, Canonical LR(1) and LALR(1) both have <strong>${mergeInfo.lalrStateCount} states</strong> (each LR(0) core had a unique lookahead context). Try the <em>CLR(1) vs LALR(1) State Merge Demo</em> sample to observe multi-state merging!
        </div>`;
    }

    if (mergeInfo.mergedGroups.length > 0) {
      mergeBody.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>LALR(1) State</th><th>Merged CLR(1) States</th><th>Shared LR(0) Core Items</th></tr></thead>
            <tbody>
              ${mergeInfo.mergedGroups
                .map(
                  (g) => `
                  <tr onclick="selectAutomatonState(${g.lalrState})" style="cursor:pointer;">
                    <td><span class="chip nt">State ${g.lalrState}</span></td>
                    <td>${g.clrStates.map((c) => `<span class="chip">CLR ${c}</span>`).join(' ')}</td>
                    <td style="font-size:11.5px;">${g.coreItems.map((ci) => escapeHtml(ci)).join('<br/>')}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>`;
    } else {
      mergeBody.innerHTML = `<p style="color:var(--muted);">No multi-state LR(1) merges occurred for this grammar (1-to-1 correspondence between CLR(1) and LALR(1) states).</p>`;
    }
  } else {
    mergeBanner.innerHTML = '';
    mergeBody.innerHTML = '<p style="color:var(--muted);">Canonical LR(1) comparison unavailable for this run.</p>';
  }

  // State pill selector
  strip.innerHTML = states
    .map((st) => {
      const hasConf = st.conflicts && st.conflicts.length > 0;
      return `<button class="state-pill ${st.number === state.selectedStateNum ? 'active' : ''} ${hasConf ? 'conflict' : ''}" onclick="selectAutomatonState(${st.number})">I${st.number}</button>`;
    })
    .join('');

  // Inspector details for selectedStateNum
  const curState = states.find((s) => s.number === state.selectedStateNum) || states[0];
  badge.textContent = `State ${curState.number}`;

  let html = '';
  if (curState.mergedFromClr && curState.mergedFromClr.length > 1) {
    html += `<div class="alert alert-info" style="padding:8px 11px; font-size:12px;">Merged from CLR(1) States: <strong>{ ${curState.mergedFromClr.join(', ')} }</strong></div>`;
  }

  if (curState.conflicts && curState.conflicts.length > 0) {
    html += `<div class="alert alert-error" style="padding:9px 11px; font-size:12px;"><strong>Conflicts in State ${curState.number}:</strong><br/>${curState.conflicts
      .map((c) => escapeHtml(c.message))
      .join('<br/>')}</div>`;
  }

  html += `<div class="spot-label" style="margin-bottom:6px;">LR Items (${curState.formattedItems.length})</div>`;
  html += curState.formattedItems
    .map((it) => {
      const before = it.rhsDisplay.slice(0, it.rhsDisplay.indexOf('•'));
      const after = it.rhsDisplay.slice(it.rhsDisplay.indexOf('•') + 1);
      const itemText = `${escapeHtml(it.lhs)} → ${escapeHtml(before.join(' '))} <span class="dot-marker">•</span> ${escapeHtml(after.join(' '))}`;
      const laBadges =
        it.lookaheads && it.lookaheads.length > 0
          ? `<div class="la-row">Lookahead: ${it.lookaheads.map((l) => `<span class="la-badge">${escapeHtml(l)}</span>`).join('')}</div>`
          : '';
      return `<div class="lr-item-box"><span style="color:var(--muted); font-size:11px;">[${it.ruleNumber}]</span> ${itemText}${laBadges}</div>`;
    })
    .join('');

  html += `<div class="spot-label" style="margin:12px 0 6px;">Outgoing Transitions (${curState.transitions.length})</div>`;
  if (curState.transitions.length === 0) {
    html += `<p style="font-size:12px; color:var(--muted);">No outgoing shift/goto transitions (reduce/accept state).</p>`;
  } else {
    html += `<div class="chip-list">${curState.transitions
      .map(
        (tr) =>
          `<button class="btn btn-sm" onclick="selectAutomatonState(${tr.targetState})">${escapeHtml(tr.symbol)} → State ${tr.targetState} (${tr.type})</button>`
      )
      .join('')}</div>`;
  }

  html += `<div class="spot-label" style="margin:12px 0 6px;">Reductions</div>`;
  const rowActions = a.bison.actionTable[curState.number] || {};
  const redEntries = Object.entries(rowActions).filter(([, cell]) =>
    cell.entries.some((e) => e.type === 'reduce' || e.type === 'accept')
  );
  if (redEntries.length === 0) {
    html += `<p style="font-size:12px; color:var(--muted);">No reductions in this state.</p>`;
  } else {
    html += `<div class="chip-list">${redEntries
      .map(([sym, cell]) => `<span class="chip term">on ${escapeHtml(sym)}: ${escapeHtml(cell.display)}</span>`)
      .join('')}</div>`;
  }

  insp.innerHTML = html;
  renderAutomatonSvg(states);
}

function renderAutomatonSvg(states) {
  const svg = document.getElementById('automaton-svg');
  if (!states || states.length === 0) {
    svg.innerHTML = '';
    return;
  }

  // BFS layering from state 0
  const layer = { 0: 0 };
  const queue = [0];
  while (queue.length > 0) {
    const u = queue.shift();
    const st = states.find((s) => s.number === u);
    if (!st) continue;
    for (const tr of st.transitions) {
      if (layer[tr.targetState] === undefined) {
        layer[tr.targetState] = layer[u] + 1;
        queue.push(tr.targetState);
      }
    }
  }
  states.forEach((s) => {
    if (layer[s.number] === undefined) layer[s.number] = 0;
  });

  const byLayer = {};
  states.forEach((s) => {
    const l = layer[s.number];
    if (!byLayer[l]) byLayer[l] = [];
    byLayer[l].push(s);
  });

  const nodeW = 165;
  const nodeH = 74;
  const colGap = 245;
  const rowGap = 112;
  const positions = {};
  let maxX = 400;
  let maxY = 300;

  Object.keys(byLayer)
    .map(Number)
    .sort((a, b) => a - b)
    .forEach((l) => {
      const col = byLayer[l];
      col.forEach((st, idx) => {
        const x = 60 + l * colGap;
        const y = 50 + idx * rowGap;
        positions[st.number] = { x, y, cx: x + nodeW / 2, cy: y + nodeH / 2 };
        maxX = Math.max(maxX, x + nodeW + 80);
        maxY = Math.max(maxY, y + nodeH + 80);
      });
    });

  state.svgViewport.automaton.contentW = maxX;
  state.svgViewport.automaton.contentH = maxY;

  let defs = `
    <defs>
      <marker id="arrow-shift" markerWidth="9" markerHeight="7" refX="8" refY="3.5" orient="auto">
        <polygon points="0 0, 9 3.5, 0 7" fill="#00d4aa" />
      </marker>
      <marker id="arrow-goto" markerWidth="9" markerHeight="7" refX="8" refY="3.5" orient="auto">
        <polygon points="0 0, 9 3.5, 0 7" fill="#8b83ff" />
      </marker>
    </defs>`;

  // Group parallel edges between same (u, v)
  const edgeMap = {};
  states.forEach((st) => {
    st.transitions.forEach((tr) => {
      const key = `${st.number}->${tr.targetState}`;
      if (!edgeMap[key]) edgeMap[key] = { from: st.number, to: tr.targetState, labels: [], type: tr.type };
      edgeMap[key].labels.push(tr.symbol);
    });
  });

  let edgesSvg = '';
  Object.values(edgeMap).forEach((e) => {
    const p1 = positions[e.from];
    const p2 = positions[e.to];
    if (!p1 || !p2) return;
    const isGoto = e.type === 'goto';
    const stroke = isGoto ? '#8b83ff' : '#00d4aa';
    const marker = isGoto ? 'url(#arrow-goto)' : 'url(#arrow-shift)';
    const labelText = e.labels.join(', ');

    if (e.from === e.to) {
      // Self-loop above the node
      const lx = p1.cx;
      const ly = p1.y;
      const pathD = `M ${lx - 18} ${ly} C ${lx - 35} ${ly - 48}, ${lx + 35} ${ly - 48}, ${lx + 18} ${ly - 2}`;
      edgesSvg += `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="1.8" marker-end="${marker}" opacity="0.88" />`;
      edgesSvg += `<rect x="${lx - 20}" y="${ly - 50}" width="40" height="17" rx="4" fill="#151821" stroke="${stroke}" stroke-opacity="0.4" />`;
      edgesSvg += `<text x="${lx}" y="${ly - 38}" text-anchor="middle" fill="${stroke}" font-family="JetBrains Mono, monospace" font-size="11" font-weight="700">${escapeHtml(labelText)}</text>`;
      return;
    }

    const dx = p2.cx - p1.cx;
    const dy = p2.cy - p1.cy;
    const isBackward = dx < 0;
    const startX = isBackward ? p1.cx : p1.x + nodeW;
    const startY = p1.cy;
    const endX = isBackward ? p2.cx : p2.x;
    const endY = p2.cy;
    const curveOffset = isBackward ? -55 : Math.abs(dy) < 10 ? 0 : 24;
    const ctrlX = (startX + endX) / 2;
    const ctrlY = (startY + endY) / 2 + curveOffset;

    const pathD = `M ${startX} ${startY} Q ${ctrlX} ${ctrlY}, ${endX} ${endY}`;
    const midX = 0.25 * startX + 0.5 * ctrlX + 0.25 * endX;
    const midY = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY;
    const boxW = Math.max(26, labelText.length * 7.5 + 12);

    edgesSvg += `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="1.7" marker-end="${marker}" opacity="0.82" />`;
    edgesSvg += `<rect x="${midX - boxW / 2}" y="${midY - 10}" width="${boxW}" height="18" rx="4" fill="#151821" stroke="${stroke}" stroke-opacity="0.45" />`;
    edgesSvg += `<text x="${midX}" y="${midY + 3}" text-anchor="middle" fill="${stroke}" font-family="JetBrains Mono, monospace" font-size="11" font-weight="700">${escapeHtml(labelText)}</text>`;
  });

  let nodesSvg = '';
  states.forEach((st) => {
    const pos = positions[st.number];
    const isSelected = st.number === state.selectedStateNum;
    const isAccept = st.reductions && st.reductions.some((r) => r.rule === 'accept');
    const isConflict = st.conflicts && st.conflicts.length > 0;
    const isStart = st.number === 0;

    let borderCol = 'rgba(255,255,255,0.18)';
    let headerFill = '#1c2030';
    if (isStart) borderCol = '#6c63ff';
    if (isAccept) borderCol = '#22c55e';
    if (isConflict) borderCol = '#ef4444';
    if (isSelected) {
      borderCol = '#00d4aa';
      headerFill = 'rgba(0,212,170,0.18)';
    }

    const previewItem = st.formattedItems[0] ? st.formattedItems[0].text : '';
    const trimmedPreview = previewItem.length > 20 ? previewItem.slice(0, 19) + '…' : previewItem;
    const mergeTag = st.mergedFromClr && st.mergedFromClr.length > 1 ? ` · CLR{${st.mergedFromClr.join(',')}}` : '';

    nodesSvg += `
      <g class="svg-state-node" data-state="${st.number}" style="cursor:pointer;">
        <rect x="${pos.x}" y="${pos.y}" width="${nodeW}" height="${nodeH}" rx="10" fill="#151821" stroke="${borderCol}" stroke-width="${isSelected ? 2.6 : 1.6}" />
        <rect x="${pos.x}" y="${pos.y}" width="${nodeW}" height="24" rx="10" fill="${headerFill}" />
        <text x="${pos.x + 10}" y="${pos.y + 16}" fill="#e8eaf0" font-family="JetBrains Mono, monospace" font-size="11.5" font-weight="700">State ${st.number}${escapeHtml(mergeTag)}</text>
        <text x="${pos.x + 10}" y="${pos.y + 43}" fill="#00d4aa" font-family="JetBrains Mono, monospace" font-size="11">${escapeHtml(trimmedPreview)}</text>
        <text x="${pos.x + 10}" y="${pos.y + 61}" fill="#8b92a5" font-family="JetBrains Mono, monospace" font-size="10">${st.formattedItems.length} item(s)${isAccept ? ' · ACCEPT' : ''}${isConflict ? ' · CONFLICT' : ''}</text>
      </g>`;
  });

  const vp = state.svgViewport.automaton;
  svg.innerHTML = `${defs}<g id="automaton-viewport" transform="translate(${vp.tx},${vp.ty}) scale(${vp.scale})">${edgesSvg}${nodesSvg}</g>`;

  svg.querySelectorAll('.svg-state-node').forEach((g) => {
    g.addEventListener('click', (ev) => {
      ev.stopPropagation();
      selectAutomatonState(parseInt(g.dataset.state, 10));
    });
  });
}

/* ========================================================================== */
/* 5. Parsing Tables View                                                     */
/* ========================================================================== */
function renderTablesView() {
  const banner = document.getElementById('tables-conflict-banner');
  const body = document.getElementById('parsing-tables-body');
  const ceCard = document.getElementById('counterexamples-card');
  const ceBody = document.getElementById('counterexamples-body');
  const a = state.analysis;

  if (!a || !a.ok) {
    banner.innerHTML = '';
    body.innerHTML = '<p style="color:var(--muted);">Compile a grammar with GNU Bison to view the ACTION and GOTO tables.</p>';
    ceCard.style.display = 'none';
    return;
  }

  const { actionCols, gotoCols, actionTable, gotoTable, states, conflicts, bisonWarnings, counterexamples } = a.bison;

  if (conflicts.length === 0) {
    banner.innerHTML = `
      <div class="alert alert-success">
        <strong>No Conflicts Detected:</strong> GNU Bison confirmed this grammar is strictly <strong>LALR(1)</strong> (0 Shift/Reduce, 0 Reduce/Reduce conflicts).
      </div>`;
  } else {
    banner.innerHTML = `
      <div class="alert alert-error">
        <strong>${conflicts.length} Parser Conflict(s) Detected by GNU Bison!</strong>
        Conflicting cells are highlighted in red below. Bison resolves Shift/Reduce conflicts in favor of Shift and Reduce/Reduce conflicts in favor of the earlier rule, but the grammar is ambiguous or non-LALR(1).
        <ul style="padding-left:18px; margin-top:6px;">
          ${conflicts.map((c) => `<li>${escapeHtml(c.message)}</li>`).join('')}
        </ul>
      </div>`;
  }

  const actionHeaders = actionCols.map((c) => `<th class="pt-cell">${escapeHtml(c)}</th>`).join('');
  const gotoHeaders = gotoCols.map((c) => `<th class="pt-cell">${escapeHtml(c)}</th>`).join('');

  const rowsHtml = states
    .map((st) => {
      const sNum = st.number;
      const aCells = actionCols
        .map((col) => {
          const cell = actionTable[sNum] && actionTable[sNum][col];
          if (!cell) return `<td class="pt-cell pt-empty">—</td>`;
          if (cell.hasConflict) {
            return `<td class="pt-cell pt-conflict" title="${escapeHtml(cell.display)}">${escapeHtml(cell.display)}</td>`;
          }
          const e = cell.entries[0];
          const cls = e.type === 'shift' ? 'pt-shift' : e.type === 'accept' ? 'pt-accept' : 'pt-reduce';
          return `<td class="pt-cell ${cls}">${escapeHtml(cell.display)}</td>`;
        })
        .join('');

      const gCells = gotoCols
        .map((col) => {
          const target = gotoTable[sNum] && gotoTable[sNum][col];
          if (target === undefined) return `<td class="pt-cell pt-empty">—</td>`;
          return `<td class="pt-cell pt-goto">${target}</td>`;
        })
        .join('');

      return `
        <tr onclick="selectAutomatonState(${sNum}); switchView('automaton');" style="cursor:pointer;" title="Click to inspect State ${sNum}">
          <td style="font-weight:700; color:var(--text);">I${sNum}</td>
          ${aCells}
          ${gCells}
        </tr>`;
    })
    .join('');

  body.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th rowspan="2">State</th>
            <th colspan="${actionCols.length}" style="text-align:center; border-left:1px solid var(--border2); color:var(--accent2);">ACTION (Terminals + $)</th>
            <th colspan="${gotoCols.length}" style="text-align:center; border-left:1px solid var(--border2); color:#c4b5fd;">GOTO (Non-Terminals)</th>
          </tr>
          <tr>${actionHeaders}${gotoHeaders}</tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`;

  if ((counterexamples && counterexamples.length > 0) || (bisonWarnings && bisonWarnings.length > 0)) {
    ceCard.style.display = 'block';
    let ceHtml = '';
    if (bisonWarnings.length > 0) {
      ceHtml += `<div style="margin-bottom:12px;"><div class="spot-label">Bison Diagnostic Output</div><pre class="code-view" style="max-height:180px;">${escapeHtml(bisonWarnings.join('\n'))}</pre></div>`;
    }
    if (counterexamples.length > 0) {
      ceHtml += counterexamples
        .map(
          (ce) => `<div style="margin-bottom:10px;"><div class="spot-label">${escapeHtml(ce.header)}</div><pre class="code-view" style="max-height:180px;">${escapeHtml(ce.details.join('\n'))}</pre></div>`
        )
        .join('');
    }
    ceBody.innerHTML = ceHtml;
  } else {
    ceCard.style.display = 'none';
  }
}

/* ========================================================================== */
/* 6. Parsing Simulator View                                                  */
/* ========================================================================== */
function renderSimulationView() {
  const banner = document.getElementById('sim-result-banner');
  const tokensBody = document.getElementById('sim-tokens-body');
  const symBody = document.getElementById('sim-symtab-body');
  const tbody = document.getElementById('sim-trace-tbody');
  const flexLabel = document.getElementById('flex-status-label');

  const a = state.analysis;
  if (a && a.flex) {
    flexLabel.textContent = a.flex.flexExecuted ? `${a.flex.flexCommand} ✓` : 'Flex-aligned rules';
  }

  const sp = state.simPayload;
  if (!sp || !sp.ok) {
    banner.innerHTML = '';
    tokensBody.innerHTML = '<p style="color:var(--muted);">Run a simulation to inspect Flex tokens.</p>';
    symBody.innerHTML = '<p style="color:var(--muted);">No identifiers yet.</p>';
    tbody.innerHTML = '';
    updateStepSpotlight();
    return;
  }

  const { lexical, simulation } = sp;

  // Render tokens
  if (!lexical.tokens || lexical.tokens.length === 0) {
    tokensBody.innerHTML = '<p style="color:var(--muted);">Empty input (only $ endmarker).</p>';
  } else {
    tokensBody.innerHTML = lexical.tokens
      .map((t) => {
        const display = t.symbolId ? `${t.lexeme} (${t.symbolId})` : t.lexeme;
        return `<span class="tok t-${t.category}" title="Terminal: ${escapeHtml(t.grammarTerminal)} | Col: ${t.position + 1}"><span class="tok-type">${escapeHtml(t.category)}</span><span>${escapeHtml(display)}</span></span>`;
      })
      .join('');
    if (lexical.lexicalErrors && lexical.lexicalErrors.length > 0) {
      tokensBody.innerHTML += `<div class="alert alert-error" style="margin-top:10px; margin-bottom:0;">${lexical.lexicalErrors
        .map((e) => escapeHtml(e.message))
        .join('<br/>')}</div>`;
    }
  }

  // Render symbol table
  if (!lexical.symbolTable || lexical.symbolTable.length === 0) {
    symBody.innerHTML = '<p style="color:var(--muted);">No identifiers registered in Symbol Table.</p>';
  } else {
    symBody.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>#</th><th>Name</th><th>Internal ID</th><th>Type</th></tr></thead>
          <tbody>
            ${lexical.symbolTable
              .map(
                (s) => `
              <tr>
                <td style="color:var(--muted);">${s.index}</td>
                <td>${escapeHtml(s.name)}</td>
                <td style="color:#c4b5fd; font-weight:700;">${escapeHtml(s.id)}</td>
                <td><span class="chip term">${escapeHtml(s.type)}</span></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`;
  }

  // Result Banner
  if (simulation.accepted) {
    banner.innerHTML = `
      <div class="alert alert-success">
        <strong>ACCEPT:</strong> Input <code>${escapeHtml(sp.input)}</code> was successfully parsed in <strong>${simulation.steps.length} steps</strong> using GNU Bison LALR(1) tables!
      </div>`;
  } else {
    banner.innerHTML = `
      <div class="alert alert-error">
        <strong>${escapeHtml(simulation.status)}:</strong> ${escapeHtml(simulation.error)}
      </div>`;
  }

  // Render 4-column trace table
  if (state.simStepIndex >= simulation.steps.length) {
    state.simStepIndex = Math.max(0, simulation.steps.length - 1);
  }

  tbody.innerHTML = simulation.steps
    .map((st, idx) => {
      const actCls =
        st.actionType === 'SHIFT'
          ? 'pt-shift'
          : st.actionType === 'REDUCE'
            ? 'pt-reduce'
            : st.actionType === 'ACCEPT'
              ? 'pt-accept'
              : 'pt-conflict';
      return `
        <tr class="${idx === state.simStepIndex ? 'active-row' : ''}" onclick="setSimStep(${idx})" style="cursor:pointer;">
          <td style="color:var(--muted);">${st.step}</td>
          <td>${escapeHtml(st.stackDisplay)}</td>
          <td style="color:var(--muted);">${escapeHtml(st.remainingInput)}</td>
          <td class="${actCls}">${escapeHtml(st.actionLabel)}${st.conflictNote ? `<div style="font-size:10.5px; color:#fca5a5;">⚠ ${escapeHtml(st.conflictNote)}</div>` : ''}</td>
        </tr>`;
    })
    .join('');

  updateStepSpotlight();
}

function updateStepSpotlight() {
  const sp = state.simPayload;
  const counterEl = document.getElementById('sim-step-counter');
  const stackEl = document.getElementById('spot-stack');
  const inputEl = document.getElementById('spot-input');
  const actEl = document.getElementById('spot-action');

  if (!sp || !sp.simulation || !sp.simulation.steps.length) {
    counterEl.textContent = 'Step 0 / 0';
    stackEl.textContent = '—';
    inputEl.textContent = '—';
    actEl.textContent = '—';
    return;
  }

  const steps = sp.simulation.steps;
  const cur = steps[state.simStepIndex] || steps[0];
  counterEl.textContent = `Step ${cur.step} / ${steps.length}`;
  stackEl.textContent = cur.stackDisplay;
  inputEl.textContent = cur.remainingInput;
  actEl.textContent = cur.detail || cur.actionLabel;

  document.querySelectorAll('#sim-trace-tbody tr').forEach((tr, idx) => {
    tr.classList.toggle('active-row', idx === state.simStepIndex);
  });
}

function setSimStep(idx) {
  const steps = state.simPayload?.simulation?.steps || [];
  if (!steps.length) return;
  state.simStepIndex = Math.max(0, Math.min(idx, steps.length - 1));
  updateStepSpotlight();
}

function simFirst() { stopPlay(); setSimStep(0); }
function simLast() { stopPlay(); const s = state.simPayload?.simulation?.steps || []; setSimStep(s.length - 1); }
function simPrev() { stopPlay(); setSimStep(state.simStepIndex - 1); }
function simNext() { stopPlay(); setSimStep(state.simStepIndex + 1); }

function stopPlay() {
  if (state.playTimer) {
    clearInterval(state.playTimer);
    state.playTimer = null;
    document.getElementById('btn-sim-play').textContent = '▶ Play';
  }
}

function simTogglePlay() {
  if (state.playTimer) {
    stopPlay();
    return;
  }
  const steps = state.simPayload?.simulation?.steps || [];
  if (!steps.length) return;
  if (state.simStepIndex >= steps.length - 1) state.simStepIndex = 0;
  document.getElementById('btn-sim-play').textContent = '⏸ Pause';
  state.playTimer = setInterval(() => {
    if (state.simStepIndex >= steps.length - 1) {
      stopPlay();
      return;
    }
    state.simStepIndex++;
    updateStepSpotlight();
  }, 650);
}

/* ========================================================================== */
/* 7. Parse Tree View                                                         */
/* ========================================================================== */
function renderParseTree() {
  const svg = document.getElementById('tree-svg');
  const noteEl = document.getElementById('parsetree-status-note');
  const sp = state.simPayload;

  if (!sp || !sp.simulation || !sp.simulation.parseTree) {
    svg.innerHTML = '';
    noteEl.textContent = 'Run a simulation to generate the Parse Tree.';
    return;
  }

  const root = sp.simulation.parseTree;
  noteEl.textContent = sp.simulation.accepted
    ? `Complete Parse Tree for "${sp.input}"`
    : `Partial Parse Forest (parsing stopped due to ${sp.simulation.status})`;

  // Bottom-up leaf X assignment
  let leafX = 50;
  const xGap = 112;
  const yGap = 96;
  const nodeW = 96;
  const nodeH = 44;

  function layoutNode(node, depth) {
    node._depth = depth;
    if (!node.children || node.children.length === 0) {
      node._cx = leafX;
      node._cy = 48 + depth * yGap;
      leafX += xGap;
      return;
    }
    node.children.forEach((ch) => layoutNode(ch, depth + 1));
    const first = node.children[0];
    const last = node.children[node.children.length - 1];
    node._cx = (first._cx + last._cx) / 2;
    node._cy = 48 + depth * yGap;
  }

  layoutNode(root, 0);

  let maxX = 400;
  let maxY = 300;
  let edges = '';
  let nodes = '';

  function drawRec(node) {
    maxX = Math.max(maxX, node._cx + nodeW);
    maxY = Math.max(maxY, node._cy + nodeH + 40);

    if (node.children) {
      node.children.forEach((ch) => {
        const x1 = node._cx;
        const y1 = node._cy + nodeH / 2;
        const x2 = ch._cx;
        const y2 = ch._cy - nodeH / 2;
        const midY = (y1 + y2) / 2;
        edges += `<path d="M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.8" />`;
        drawRec(ch);
      });
    }

    const x = node._cx - nodeW / 2;
    const y = node._cy - nodeH / 2;
    let stroke = '#6c63ff';
    let fill = '#1c2030';
    let sub = node.ruleNumber ? `rule ${node.ruleNumber}` : '';

    if (node.isEpsilon) {
      stroke = '#f59e0b';
      fill = 'rgba(245,158,11,0.12)';
      sub = 'epsilon';
    } else if (node.isTerminal) {
      stroke = '#00d4aa';
      fill = 'rgba(0,212,170,0.1)';
      sub = node.lexeme && node.lexeme !== node.symbol ? `"${node.lexeme}"` : 'terminal';
    } else if (node.isPartial) {
      stroke = '#ef4444';
      sub = 'incomplete';
    }

    nodes += `
      <g>
        <rect x="${x}" y="${y}" width="${nodeW}" height="${nodeH}" rx="9" fill="${fill}" stroke="${stroke}" stroke-width="1.8" />
        <text x="${node._cx}" y="${node._cy - 2}" text-anchor="middle" fill="#e8eaf0" font-family="JetBrains Mono, monospace" font-size="12.5" font-weight="700">${escapeHtml(node.symbol)}</text>
        <text x="${node._cx}" y="${node._cy + 14}" text-anchor="middle" fill="#8b92a5" font-family="JetBrains Mono, monospace" font-size="10">${escapeHtml(sub)}</text>
      </g>`;
  }

  drawRec(root);
  state.svgViewport.tree.contentW = maxX + 40;
  state.svgViewport.tree.contentH = maxY + 40;

  const vp = state.svgViewport.tree;
  svg.innerHTML = `<g id="tree-viewport" transform="translate(${vp.tx},${vp.ty}) scale(${vp.scale})">${edges}${nodes}</g>`;
  requestAnimationFrame(() => fitSvg('tree'));
}

/* ========================================================================== */
/* SVG Pan & Zoom                                                             */
/* ========================================================================== */
function applySvgTransform(key) {
  const vp = state.svgViewport[key];
  const g = document.getElementById(`${key}-viewport`);
  if (g) {
    g.setAttribute('transform', `translate(${vp.tx},${vp.ty}) scale(${vp.scale})`);
  }
}

function zoomSvg(key, factor) {
  const vp = state.svgViewport[key];
  vp.scale = Math.max(0.2, Math.min(2.5, vp.scale * factor));
  applySvgTransform(key);
}

function fitSvg(key) {
  const svg = document.getElementById(`${key}-svg`);
  const vp = state.svgViewport[key];
  if (!svg) return;
  const rect = svg.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const sx = (rect.width - 40) / Math.max(200, vp.contentW);
  const sy = (rect.height - 40) / Math.max(200, vp.contentH);
  vp.scale = Math.max(0.25, Math.min(1.15, Math.min(sx, sy)));
  vp.tx = Math.max(20, (rect.width - vp.contentW * vp.scale) / 2);
  vp.ty = 20;
  applySvgTransform(key);
}

function setupSvgPanZoom(svgId, key) {
  const svg = document.getElementById(svgId);
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  svg.addEventListener('mousedown', (e) => {
    if (e.target.closest('.svg-state-node')) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const vp = state.svgViewport[key];
    vp.tx += e.clientX - lastX;
    vp.ty += e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    applySvgTransform(key);
  });

  window.addEventListener('mouseup', () => {
    dragging = false;
  });

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    zoomSvg(key, factor);
  });
}

window.addEventListener('DOMContentLoaded', initApp);
