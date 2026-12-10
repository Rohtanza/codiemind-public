// CodieMind chat panel (webview side). Renders messages sent by the extension host and keeps
// the conversation in webview state so it survives the panel being hidden or reloaded.
(function () {
  'use strict';

  const vscode = acquireVsCodeApi();
  const md = window.CMMarkdown;
  const esc = md.escapeHtml;

  const messagesEl = document.getElementById('messages');
  const inputEl = document.getElementById('input');
  const sendBtn = document.getElementById('send');
  const atBtn = document.getElementById('at-btn');
  const menuEl = document.getElementById('command-menu');
  const statusEl = document.getElementById('status');
  const quickEl = document.getElementById('quick');

  const saved = vscode.getState() || {};
  let messages = Array.isArray(saved.messages) ? saved.messages : [];
  let commands = [];
  let thinking = false;
  let menuIndex = 0;
  let menuItems = [];
  let connection = null;

  const STARTERS = [
    { icon: 'bookmark', title: 'Remember a preference', text: '@remember Always use arrow functions in TypeScript' },
    { icon: 'law', title: 'Record a decision', text: '@decide Use axios for HTTP requests because it supports interceptors' },
    { icon: 'code', title: 'Ask for code', text: 'Write a TypeScript function that fetches a user by id from /api/users' },
    { icon: 'layers', title: 'See the last prompt', text: '@context' },
  ];
  const SLOT_COLORS = ['#4f8fe8', '#1b891b', '#b26edc', '#d69628', '#e0605b', '#3fb6b0'];

  // ── State ─────────────────────────────────────────────────
  function save() {
    vscode.setState({ messages: messages.slice(-200), draft: inputEl.value });
  }

  function time(ts) {
    try { return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }

  // ── Rendering ─────────────────────────────────────────────
  function renderAll() {
    messagesEl.innerHTML = '';
    if (messages.length === 0) {
      messagesEl.appendChild(welcome());
    } else {
      for (const m of messages) messagesEl.appendChild(renderMessage(m));
    }
    if (thinking) messagesEl.appendChild(thinkingEl(thinkingLabel));
    if (messages.length === 0) messagesEl.scrollTop = 0; else scrollToEnd();
    updateQuick();
  }

  // Quick actions stay available once the welcome cards are gone.
  function updateQuick() {
    quickEl.hidden = messages.length === 0 || !menuEl.hidden;
  }

  function append(m) {
    const w = messagesEl.querySelector('.welcome');
    if (w) w.remove();
    const t = document.getElementById('thinking');
    const el = renderMessage(m);
    if (t) messagesEl.insertBefore(el, t); else messagesEl.appendChild(el);
    scrollToEnd();
    updateQuick();
  }

  function scrollToEnd() {
    requestAnimationFrame(() => { messagesEl.scrollTop = messagesEl.scrollHeight; });
  }

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function head(kind, name, ts) {
    const avatar = kind === 'user'
      ? '<span class="avatar user"><span class="codicon codicon-account"></span></span>'
      : '<span class="avatar bot"><span class="mark"></span></span>';
    return '<div class="turn-head">' + avatar + '<span class="who">' + name + '</span>'
      + (ts ? '<span class="time">' + time(ts) + '</span>' : '') + '</div>';
  }

  function renderMessage(m) {
    switch (m.role) {
      case 'user':
        return el('<section class="turn user">' + head('user', 'You', m.timestamp)
          + '<div class="turn-body md">' + md.render(m.text, []) + '</div></section>');
      case 'assistant':
        return el('<section class="turn assistant">' + head('bot', 'CodieMind', m.timestamp)
          + '<div class="turn-body md">' + md.render(m.text, m.usedMemories || []) + '</div>'
          + usedMemories(m.usedMemories || [])
          + overriddenNotes(m.overridden || [])
          + codeUsed(m.code || [])
          + '<div class="turn-actions"><button class="icon-btn" data-action="copy-reply" data-text="' + esc(m.text)
          + '" title="Copy reply" aria-label="Copy reply"><span class="codicon codicon-copy"></span></button></div>'
          + '</section>');
      case 'event':
        return el('<section class="turn assistant">' + head('bot', 'CodieMind', m.timestamp)
          + '<div class="turn-body">' + eventCard(m) + '</div></section>');
      case 'memories':
        return el('<section class="turn assistant">' + head('bot', 'CodieMind', m.timestamp)
          + '<div class="turn-body">' + memoriesCard(m.items) + '</div></section>');
      case 'context':
        return el('<section class="turn assistant">' + head('bot', 'CodieMind', m.timestamp)
          + '<div class="turn-body">' + contextCard(m.context) + '</div></section>');
      case 'help':
        return el('<section class="turn assistant">' + head('bot', 'CodieMind', m.timestamp)
          + '<div class="turn-body">' + helpCard() + '</div></section>');
      case 'check':
        return el('<section class="turn assistant">' + head('bot', 'CodieMind', m.timestamp)
          + '<div class="turn-body">' + checkCard(m) + '</div></section>');
      case 'conflict':
        return el('<section class="turn assistant" data-mid="' + esc(m.id) + '">' + head('bot', 'CodieMind', m.timestamp)
          + '<div class="turn-body">' + conflictCard(m) + '</div></section>');
      case 'notice':
        return el('<div class="notice ' + m.tone + '"><span class="codicon codicon-'
          + (m.tone === 'warning' ? 'warning' : 'info') + '"></span><span>' + esc(m.text) + '</span></div>');
      case 'error':
        return el('<div class="card error-card"><div class="card-title"><span class="codicon codicon-'
          + (m.offline ? 'debug-disconnect' : 'error') + '"></span>' + esc(m.title) + '</div>'
          + '<div class="card-detail">' + esc(m.detail) + '</div><div class="card-actions">'
          + (m.retryText ? '<button class="btn" data-action="retry" data-text="' + esc(m.retryText) + '"><span class="codicon codicon-refresh"></span>Retry</button>' : '')
          + (m.offline ? '<button class="btn secondary" data-action="check">Check connection</button>' : '')
          + '</div></div>');
      default:
        return el('<div></div>');
    }
  }

  function categoryChip(cat) {
    return '<span class="chip cat-' + esc(cat) + '">' + esc(cat) + '</span>';
  }

  function importance(n) {
    const v = Math.max(0, Math.min(10, Number(n) || 0));
    return '<span class="importance" title="Importance ' + v + ' of 10"><span class="bar"><i style="width:'
      + (v * 10) + '%"></i></span>' + v + '/10</span>';
  }

  function usedMemories(items) {
    if (!items.length) {
      return '<div class="used none"><span class="codicon codicon-info"></span>No stored memory was retrieved for this request</div>';
    }
    const cited = items.filter(i => i.cited).length;
    const chips = items.map(i => '<span class="chip-wrap"><button class="mem-chip' + (i.cited ? ' cited' : '') + (i.why && i.why.pinned ? ' pinned' : '')
      + '" data-action="open-memory" data-id="' + esc(i.id) + '">'
      + '<span class="codicon codicon-' + (i.why && i.why.pinned ? 'pinned' : (i.cited ? 'check' : (i.kind === 'decision' ? 'law' : 'bookmark')))
      + '"></span><span class="txt">' + esc(i.content) + '</span></button>' + whyPop(i) + '</span>').join('');
    const label = items.length + ' ' + (items.length === 1 ? 'memory' : 'memories') + ' in context'
      + (cited ? ' · ' + cited + ' cited' : '');
    return '<div class="used"><div class="used-label">' + label + '</div><div class="chips">' + chips + '</div></div>';
  }

  // v0.4 scopes: project-wide memories a scoped one replaced for the file being worked on
  function overriddenNotes(list) {
    if (!list.length) return '';
    return '<div class="overrides">' + list.map(o => '<div class="override"><span class="codicon codicon-folder-active"></span>'
      + '<span><b>' + esc(o.byContent) + '</b> applies in <code>' + esc(o.scopePath) + '</code>, so it overrides <s>' + esc(o.content) + '</s> here.</span></div>').join('') + '</div>';
  }

  // v0.4 Code Memory: project code that was placed in the prompt
  function codeUsed(list) {
    if (!list.length) return '';
    return '<div class="used code"><div class="used-label">' + list.length + ' code ' + (list.length === 1 ? 'snippet' : 'snippets')
      + ' from your project in context (Code Memory)</div><div class="chips">'
      + list.map(c => '<button class="mem-chip code" data-action="open-code" data-path="' + esc(c.path) + '" data-line="' + c.start
        + '" title="' + esc(c.path + ', lines ' + c.start + '-' + c.end + ', similarity ' + c.similarity.toFixed(2)) + '">'
        + '<span class="codicon codicon-symbol-' + (c.kind === 'class' ? 'class' : c.kind === 'interface' ? 'interface' : c.kind === 'type' ? 'structure' : c.kind === 'const' ? 'constant' : 'method')
        + '"></span><span class="txt">' + esc(c.path.split('/').pop()) + ' › ' + esc(c.name) + '</span></button>').join('')
      + '</div></div>';
  }

  // v0.4 F6: why this memory was chosen. The weights are fixed a priori (0.5 / 0.3 / 0.2), never tuned.
  function whyPop(i) {
    const head = '<div class="why-head">' + (i.cited ? 'Applied and cited in the reply' : 'Retrieved into the prompt') + '</div>';
    if (i.kind === 'decision') {
      return '<span class="why">' + head + '<div class="why-note">Decisions are matched by meaning: the 3 closest to the request are included.</div></span>';
    }
    if (!i.why) { return '<span class="why">' + head + '</span>'; }
    const w = i.why;
    const row = (label, v, weight) => '<div class="why-row"><span>' + label + '</span><span class="why-bar"><i style="width:' + Math.round(v * 100)
      + '%"></i></span><span class="why-num">' + v.toFixed(2) + ' × ' + weight + '</span></div>';
    return '<span class="why">' + head
      + (w.pinned ? '<div class="why-note pin"><span class="codicon codicon-pinned"></span>Pinned: always included, whatever its score.</div>' : '')
      + row('Relevance', w.relevance, '0.5') + row('Importance', w.importance, '0.3') + row('Recency', w.recency, '0.2')
      + '<div class="why-total">Score ' + w.score.toFixed(2) + ' <span>(top 5 of your preferences are used)</span></div></span>';
  }

  function eventCard(m) {
    const it = m.item;
    const cfg = {
      remembered: { icon: 'pass-filled', title: 'Preference saved', tone: 'ok' },
      decided: { icon: 'pass-filled', title: 'Decision recorded', tone: 'ok' },
      forgotten: { icon: 'trash', title: 'Memory removed', tone: 'muted' },
    }[m.kind];
    return '<div class="card event-card ' + cfg.tone + '"><div class="card-title"><span class="codicon codicon-' + cfg.icon
      + '"></span>' + cfg.title + '</div><blockquote class="quote">' + esc(it.content) + '</blockquote>'
      + (it.rationale && it.rationale !== it.content ? '<div class="rationale"><span>Because</span> ' + esc(it.rationale) + '</div>' : '')
      + (m.kind === 'forgotten' ? '' : '<div class="meta">' + categoryChip(it.category) + importance(it.importance)
        + '<span class="scope"><span class="codicon codicon-folder"></span>' + esc(it.scopePath || it.scopeType) + '</span>'
        + '<button class="link-btn" data-action="open-memory" data-id="' + esc(it.id) + '">View in Memories</button></div>')
      + '</div>';
  }

  // v0.4 F2: verifier results for each checkable preference.
  function checkCard(m) {
    if (m.noRules) {
      return '<div class="card"><div class="card-title"><span class="codicon codicon-info"></span>No checkable preferences yet</div>'
        + '<div class="card-detail">Add rules from the rule library: each one comes with a verifier that reads the code\'s syntax tree.</div>'
        + '<div class="card-actions"><button class="btn" data-action="run" data-cmd="codiemind.ruleLibrary"><span class="codicon codicon-library"></span>Open rule library</button></div></div>';
    }
    if (m.malformed) {
      return '<div class="card check-card"><div class="card-title"><span class="codicon codicon-error"></span>' + esc(m.title) + ' does not parse</div>'
        + '<div class="card-detail">Line ' + esc(m.malformed[0] && m.malformed[0].line) + ': ' + esc(m.malformed[0] && m.malformed[0].message)
        + '. No rule was checked: verifiers only read code that compiles.</div></div>';
    }
    const n = (o) => m.rows.filter(r => r.outcome === o).length;
    const icon = { SATISFIED: 'pass-filled', VIOLATED: 'error', NOT_APPLICABLE: 'circle-slash', ERROR: 'warning' };
    const label = { SATISFIED: 'followed', VIOLATED: 'broken', NOT_APPLICABLE: 'not applicable', ERROR: 'error' };
    const order = { VIOLATED: 0, SATISFIED: 1, NOT_APPLICABLE: 2, ERROR: 3 };
    const rows = m.rows.slice().sort((a, b) => order[a.outcome] - order[b.outcome]).map(r => '<div class="check-row ' + r.outcome.toLowerCase() + '">'
      + '<span class="codicon codicon-' + icon[r.outcome] + '"></span><div class="cr-body"><div class="cr-title">' + esc(r.title)
      + ' <span class="tier">' + esc(r.tier) + '</span></div>'
      + (r.lines.length ? r.lines.slice(0, 3).map(l => '<div class="cr-line"><span>line ' + l.line + '</span><code>' + esc(l.text) + '</code></div>').join('')
        + (r.lines.length > 3 ? '<div class="cr-more">+' + (r.lines.length - 3) + ' more</div>' : '') : '')
      + '</div><span class="cr-out">' + label[r.outcome] + '</span></div>').join('');
    return '<div class="card check-card"><div class="card-title"><span class="codicon codicon-checklist"></span>Checked ' + esc(m.title)
      + '<span class="count">' + m.rows.length + ' rules</span></div>'
      + '<div class="check-sum"><span class="ok">' + n('SATISFIED') + ' followed</span><span class="bad">' + n('VIOLATED') + ' broken</span><span class="na">'
      + n('NOT_APPLICABLE') + ' not applicable</span><span class="ms">' + m.ms + ' ms · program analysis, no model</span></div>' + rows + '</div>';
  }

  // v0.4 F1: the new memory contradicts or repeats stored ones; nothing is saved until the developer chooses.
  function conflictCard(m) {
    const conflicts = m.findings.filter(f => f.relation === 'conflict');
    const dupOnly = conflicts.length === 0;
    const what = m.pending.kind === 'decision' ? 'decision' : 'preference';
    const title = dupOnly ? 'You already have this ' + what
      : 'This ' + what + ' contradicts ' + (conflicts.length === 1 ? 'a stored memory' : conflicts.length + ' stored memories');
    const rows = m.findings.map(f => '<div class="conflict-row ' + f.relation + '">'
      + '<div class="cr-head"><span class="codicon codicon-' + (f.kind === 'decision' ? 'law' : 'bookmark') + '"></span>'
      + '<span class="cr-kind">' + (f.relation === 'conflict' ? 'Conflicts with your ' : 'Same as your ') + f.kind + '</span>'
      + '<button class="link-btn" data-action="open-memory" data-id="' + esc(f.id) + '">View</button></div>'
      + '<blockquote class="quote">' + esc(f.content) + '</blockquote>'
      + (f.rationale && f.rationale !== f.content ? '<div class="rationale"><span>Because</span> ' + esc(f.rationale) + '</div>' : '')
      + '<div class="cr-reason"><span class="codicon codicon-lightbulb"></span>' + esc(f.reason) + '</div></div>').join('');
    let foot;
    if (m.resolved) {
      const done = {
        replaced: ['pass-filled', 'Replaced: the old ' + (m.findings.length === 1 ? 'memory was' : 'memories were') + ' removed and the new ' + what + ' saved.'],
        kept: ['pass-filled', 'Kept both. CodieMind will retrieve whichever is more relevant to each request.'],
        scoped: ['folder-active', 'Saved for ' + (m.pending.scopePath || '') + ' only. There it overrides the conflicting memory; everywhere else the existing one still applies.'],
        cancelled: ['circle-slash', 'Cancelled. Nothing was saved.'],
      }[m.resolved];
      foot = '<div class="conflict-done ' + m.resolved + '"><span class="codicon codicon-' + done[0] + '"></span>' + done[1] + '</div>';
    } else {
      foot = '<div class="card-actions">'
        + (dupOnly
          ? '<button class="btn" data-action="conflict" data-act="cancel" data-id="' + esc(m.id) + '">Keep existing</button>'
            + '<button class="btn secondary" data-action="conflict" data-act="keep" data-id="' + esc(m.id) + '">Save anyway</button>'
          : '<button class="btn" data-action="conflict" data-act="replace" data-id="' + esc(m.id) + '"><span class="codicon codicon-replace"></span>Replace</button>'
            + (m.pending.kind === 'preference' ? '<button class="btn secondary" data-action="conflict" data-act="scope" data-id="' + esc(m.id) + '"><span class="codicon codicon-folder"></span>Scope it…</button>' : '')
            + '<button class="btn secondary" data-action="conflict" data-act="keep" data-id="' + esc(m.id) + '">Keep both</button>'
            + '<button class="btn secondary" data-action="conflict" data-act="cancel" data-id="' + esc(m.id) + '">Cancel</button>')
        + '</div>';
    }
    return '<div class="card conflict-card' + (dupOnly ? ' dup' : '') + '"><div class="card-title"><span class="codicon codicon-'
      + (dupOnly ? 'copy' : 'warning') + '"></span>' + title + '</div>'
      + '<div class="cr-new"><span>New ' + what + '</span><blockquote class="quote">' + esc(m.pending.content) + '</blockquote></div>'
      + rows + foot + '</div>';
  }

  function memoriesCard(items) {
    if (!items.length) {
      return '<div class="card"><div class="card-title"><span class="codicon codicon-database"></span>No memories yet</div>'
        + '<div class="card-detail">Store one with <code>@remember</code> or <code>@decide</code>.</div></div>';
    }
    const group = (kind, label) => {
      const list = items.filter(i => i.kind === kind);
      if (!list.length) return '';
      return '<div class="group-label">' + label + ' <span class="count">' + list.length + '</span></div>'
        + list.map(i => '<div class="mem-row"><span class="codicon codicon-' + (kind === 'decision' ? 'law' : 'bookmark')
          + '"></span><span class="mem-text">' + esc(i.content) + '</span>' + categoryChip(i.category) + '</div>').join('');
    };
    return '<div class="card"><div class="card-title"><span class="codicon codicon-database"></span>Stored memories'
      + ' <span class="count">' + items.length + '</span></div>' + group('preference', 'Preferences') + group('decision', 'Decisions')
      + '<div class="card-actions"><button class="btn secondary" data-action="open-memory"><span class="codicon codicon-link-external"></span>Open Memories view</button></div></div>';
  }

  function contextCard(c) {
    const total = c.totalTokens || c.slots.reduce((a, s) => a + s.tokens, 0);
    const budget = c.budget || total || 1;
    const bar = c.slots.map((s, i) => s.tokens > 0
      ? '<i style="width:' + (100 * s.tokens / budget).toFixed(2) + '%;background:' + SLOT_COLORS[i % 6] + '" title="'
        + esc(s.name) + ': ' + s.tokens + ' tokens"></i>' : '').join('');
    const rows = c.slots.map((s, i) => '<details class="slot' + (s.tokens ? '' : ' empty') + '"><summary>'
      + '<span class="swatch" style="background:' + SLOT_COLORS[i % 6] + '"></span><span class="slot-name">'
      + (i + 1) + '. ' + esc(s.name) + '</span><span class="slot-tokens">' + s.tokens.toLocaleString() + '</span>'
      + '<span class="codicon codicon-chevron-right chev"></span></summary><pre class="slot-content">'
      + esc(s.content || '(empty)') + '</pre></details>').join('');
    return '<div class="card context-card"><div class="card-title"><span class="codicon codicon-layers"></span>Prompt assembly</div>'
      + '<div class="card-detail ellipsis">For: ' + esc(c.query) + '</div>'
      + '<div class="token-bar" role="img" aria-label="' + total + ' of ' + budget + ' tokens used">' + bar + '</div>'
      + '<div class="token-total"><strong>' + total.toLocaleString() + '</strong> of ' + budget.toLocaleString()
      + ' tokens · ' + Math.round(100 * total / budget) + '% of budget</div><div class="slots">' + rows + '</div></div>';
  }

  function helpCard() {
    const rows = commands.map(c => '<div class="help-row"><code>' + esc(c.name) + '</code><span class="args">' + esc(c.args)
      + '</span><span class="desc">' + esc(c.description) + '</span></div>').join('');
    return '<div class="card"><div class="card-title"><span class="codicon codicon-question"></span>What CodieMind can do</div>'
      + '<div class="help">' + rows + '</div>'
      + '<div class="card-detail">Also: <b>Rule library</b>, <b>Check file</b> (verifiers check your code), <b>Import / Export</b> rule files, '
      + '<b>Insights</b>, <b>Code Memory</b> (status bar), pin a preference in the Memories view, hover a memory chip to see why it was chosen, '
      + 'and Apply a code block with a diff.</div>'
      + '<div class="card-detail">Any other message is a coding question. Your stored '
      + 'preferences and decisions are retrieved and added to the prompt. Select code in the editor and choose '
      + '<strong>Ask CodieMind About Selection</strong> from the right-click menu to ask about it.</div></div>';
  }

  function welcome() {
    const offline = connection && !connection.connected;
    return el('<div class="welcome"><div class="welcome-mark"></div><h1>CodieMind</h1>'
      + '<p class="lead">Your coding preferences and project decisions, remembered across sessions and applied to every answer.</p>'
      + (offline ? '<div class="notice warning"><span class="codicon codicon-debug-disconnect"></span><span>Backend offline. '
        + 'Start it in <code>codiemind/backend</code>: <code>uv run uvicorn app.main:app</code></span></div>' : '')
      + '<div class="starters">' + STARTERS.map(s => '<button class="starter" data-action="starter" data-text="' + esc(s.text)
        + '"><span class="codicon codicon-' + s.icon + '"></span><span class="starter-title">' + esc(s.title)
        + '</span><span class="starter-text">' + esc(s.text) + '</span></button>').join('') + '</div>'
      + '<p class="foot"><span class="codicon codicon-lightbulb"></span>Select code, right-click, and choose '
      + '<strong>Ask CodieMind About Selection</strong>.</p></div>');
  }

  let thinkingLabel = 'Thinking';
  function thinkingEl(label) {
    return el('<section class="turn assistant" id="thinking">' + head('bot', 'CodieMind', null)
      + '<div class="thinking"><span class="spinner"></span><span class="shimmer">' + esc(label) + '</span></div></section>');
  }

  function setThinking(on, label) {
    thinking = on;
    thinkingLabel = label || 'Thinking';
    const t = document.getElementById('thinking');
    if (t) t.remove();
    if (on) { messagesEl.appendChild(thinkingEl(thinkingLabel)); scrollToEnd(); }
    updateSend();
  }

  function setConnection(state) {
    connection = state;
    statusEl.classList.toggle('ok', !!state.connected);
    statusEl.classList.toggle('off', !state.connected);
    statusEl.querySelector('.label').textContent = state.connected ? (state.chatModel || 'Connected') : 'Offline';
    statusEl.title = state.connected
      ? 'Connected to ' + state.url + (state.chatModel ? ' · model ' + state.chatModel : '')
      : 'Cannot reach ' + state.url + '. Click to check again.';
    if (messages.length === 0) renderAll();
  }

  // ── Sending ───────────────────────────────────────────────
  function updateSend() {
    sendBtn.disabled = thinking || inputEl.value.trim() === '';
  }

  function autosize() {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 200) + 'px';
  }

  function addUser(text) {
    const m = { id: 'u' + Date.now(), role: 'user', text, timestamp: new Date().toISOString() };
    messages.push(m);
    append(m);
    save();
  }

  function send(text) {
    const t = (text != null ? text : inputEl.value).trim();
    if (!t || thinking) return;
    addUser(t);
    vscode.postMessage({ type: 'send', text: t });
    if (text == null) { inputEl.value = ''; autosize(); }
    hideMenu();
    updateSend();
    save();
  }

  // ── Command menu ──────────────────────────────────────────
  function showMenu(filter) {
    const f = (filter || '').toLowerCase();
    menuItems = commands.filter(c => c.name.startsWith(f));
    if (!menuItems.length) { hideMenu(); return; }
    menuIndex = Math.min(menuIndex, menuItems.length - 1);
    menuEl.innerHTML = menuItems.map((c, i) => '<div class="cmd' + (i === menuIndex ? ' active' : '') + '" role="option" data-index="' + i
      + '"><span class="cmd-name">' + esc(c.name) + '</span><span class="cmd-args">' + esc(c.args)
      + '</span><span class="cmd-desc">' + esc(c.description) + '</span></div>').join('');
    menuEl.hidden = false;
    updateQuick();
  }

  function hideMenu() { menuEl.hidden = true; menuIndex = 0; updateQuick(); }

  function pickCommand(i) {
    const c = menuItems[i];
    if (!c) return;
    inputEl.value = c.name + (c.args ? ' ' : '');
    hideMenu();
    inputEl.focus();
    autosize();
    updateSend();
    if (!c.args) send();
  }

  function menuFilter() {
    const v = inputEl.value;
    return /^@\S*$/.test(v) ? v : null;
  }

  inputEl.addEventListener('input', () => {
    autosize();
    updateSend();
    const f = menuFilter();
    if (f !== null) { menuIndex = 0; showMenu(f); } else hideMenu();
    save();
  });

  inputEl.addEventListener('keydown', (e) => {
    if (!menuEl.hidden) {
      if (e.key === 'ArrowDown') { e.preventDefault(); menuIndex = (menuIndex + 1) % menuItems.length; showMenu(menuFilter() || '@'); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); menuIndex = (menuIndex - 1 + menuItems.length) % menuItems.length; showMenu(menuFilter() || '@'); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickCommand(menuIndex); return; }
      if (e.key === 'Escape') { e.preventDefault(); hideMenu(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });

  menuEl.addEventListener('mousedown', (e) => {
    const item = e.target.closest('.cmd');
    if (item) { e.preventDefault(); pickCommand(Number(item.dataset.index)); }
  });

  sendBtn.addEventListener('click', () => send());
  atBtn.addEventListener('click', () => {
    inputEl.value = '@';
    inputEl.focus();
    menuIndex = 0;
    showMenu('@');
    updateSend();
  });
  statusEl.addEventListener('click', () => vscode.postMessage({ type: 'checkConnection' }));
  quickEl.addEventListener('click', (e) => {
    const r = e.target.closest('[data-run]');
    if (r) { vscode.postMessage({ type: 'runCommand', command: r.dataset.run }); return; }
    const b = e.target.closest('[data-cmd]');
    if (!b || thinking) return;
    const cmd = b.dataset.cmd;
    if (cmd.endsWith(' ')) {
      inputEl.value = cmd;
      inputEl.focus();
      inputEl.setSelectionRange(cmd.length, cmd.length);
      autosize();
      updateSend();
    } else {
      send(cmd);
    }
  });

  // ── Delegated clicks inside messages ──────────────────────
  messagesEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'starter') {
      const text = btn.dataset.text;
      if (text === '@context') { send(text); return; }
      inputEl.value = text;
      inputEl.focus();
      autosize();
      updateSend();
      return;
    }
    if (action === 'retry') { send(btn.dataset.text); return; }
    if (action === 'check') { vscode.postMessage({ type: 'checkConnection' }); return; }
    if (action === 'open-memory') { vscode.postMessage({ type: 'openMemories', id: btn.dataset.id }); return; }
    if (action === 'open-code') { vscode.postMessage({ type: 'openCode', path: btn.dataset.path, line: Number(btn.dataset.line) }); return; }
    if (action === 'run') { vscode.postMessage({ type: 'runCommand', command: btn.dataset.cmd }); return; }
    if (action === 'conflict') {
      btn.closest('.card-actions').querySelectorAll('button').forEach(b => { b.disabled = true; });
      vscode.postMessage({ type: 'resolveConflict', id: btn.dataset.id, action: btn.dataset.act });
      return;
    }
    if (action === 'copy-reply') { vscode.postMessage({ type: 'copy', text: btn.dataset.text }); flash(btn); return; }
    const blockEl = btn.closest('.code-block');
    const block = blockEl && md.blocks.get(blockEl.dataset.block);
    if (!block) return;
    if (action === 'copy') { vscode.postMessage({ type: 'copy', text: block.code }); flash(btn); }
    if (action === 'insert') vscode.postMessage({ type: 'insertCode', code: block.code });
    if (action === 'newfile') vscode.postMessage({ type: 'newFile', code: block.code, lang: block.lang });
    if (action === 'checkcode') vscode.postMessage({ type: 'checkCode', code: block.code, lang: block.lang });
    if (action === 'apply') vscode.postMessage({ type: 'applyCode', code: block.code });
  });

  // v0.4 F6: open the why-popover below the chip when there is no room above it
  messagesEl.addEventListener('mouseover', (e) => {
    const w = e.target.closest('.chip-wrap');
    if (!w) return;
    const pop = w.querySelector('.why');
    if (!pop) return;
    const room = w.getBoundingClientRect().top - messagesEl.getBoundingClientRect().top;
    w.classList.toggle('below', room < 190);
  });

  function flash(btn) {
    const icon = btn.querySelector('.codicon');
    if (!icon) return;
    icon.classList.replace('codicon-copy', 'codicon-check');
    btn.classList.add('done');
    setTimeout(() => { icon.classList.replace('codicon-check', 'codicon-copy'); btn.classList.remove('done'); }, 1400);
  }

  // ── Messages from the extension host ──────────────────────
  window.addEventListener('message', (event) => {
    const data = event.data;
    switch (data.type) {
      case 'init':
        commands = data.commands || [];
        setConnection(data.state);
        break;
      case 'connection':
        setConnection(data.state);
        break;
      case 'message':
        messages.push(data.message);
        append(data.message);
        save();
        break;
      case 'update': {
        const i = messages.findIndex(x => x.id === data.message.id);
        if (i >= 0) { messages[i] = data.message; save(); renderAll(); }
        break;
      }
      case 'echoUser':
        addUser(data.text);
        break;
      case 'thinking':
        setThinking(!!data.on, data.label);
        break;
      case 'reset':
        messages = [];
        setThinking(false);
        save();
        renderAll();
        inputEl.focus();
        break;
    }
  });

  // ── Start ─────────────────────────────────────────────────
  inputEl.value = saved.draft || '';
  autosize();
  renderAll();
  updateSend();
  vscode.postMessage({ type: 'ready' });
})();
