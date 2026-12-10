// v0.4 F5: Memory insights, an editor tab that shows the state and health of the memory store.
import * as vscode from 'vscode';
import * as api from '../api/client';
import { MemoryService } from '../services/memoryService';
import { RuleChecker } from '../services/ruleChecker';
import { CodeIndexer } from '../services/codeIndexer';
import { readUsage } from '../services/usage';
import { MemoryItem } from '../types';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const LAST_CHECK = 'codiemind.lastCheck';

export interface LastCheck { file: string; at: string; followed: number; broken: number; na: number; places: number }

export async function saveLastCheck(state: vscode.Memento, c: LastCheck): Promise<void> { await state.update(LAST_CHECK, c); }

export class InsightsPanel {
  private static current: InsightsPanel | undefined;
  private readonly panel: vscode.WebviewPanel;

  static show(memory: MemoryService, rules: RuleChecker, state: vscode.Memento, code: CodeIndexer): void {
    if (InsightsPanel.current) { InsightsPanel.current.panel.reveal(); void InsightsPanel.current.render(); return; }
    InsightsPanel.current = new InsightsPanel(memory, rules, state, code);
  }

  private constructor(private readonly memory: MemoryService, private readonly rules: RuleChecker,
                      private readonly state: vscode.Memento, private readonly code: CodeIndexer) {
    this.panel = vscode.window.createWebviewPanel('codiemind.insights', 'CodieMind Insights', vscode.ViewColumn.Active, { enableScripts: true });
    this.panel.iconPath = new vscode.ThemeIcon('graph');
    const sub = memory.onDidChangeMemories(() => void this.render());
    this.panel.onDidDispose(() => { sub.dispose(); InsightsPanel.current = undefined; });
    this.panel.webview.onDidReceiveMessage(async (m) => {
      if (m.type === 'refresh') { await this.memory.refresh(false); await this.render(); }
      if (m.type === 'forget' && typeof m.id === 'string') { await api.forget(m.id); await this.memory.refresh(false); }
      if (m.type === 'open' && typeof m.id === 'string') { await vscode.commands.executeCommand('codiemind.openMemories', m.id); }
      if (m.type === 'run' && ['codiemind.ruleLibrary', 'codiemind.checkFile', 'codiemind.importRules', 'codiemind.exportRules', 'codiemind.indexWorkspace'].includes(m.command)) {
        await vscode.commands.executeCommand(m.command);
      }
    });
    void this.render();
  }

  private async render(): Promise<void> {
    await this.memory.refresh(false);
    const items = this.memory.items;
    let scan: api.ConflictScan = { pairs: [], memories: items.length };
    try { scan = await api.scanConflicts(); } catch { /* backend offline: show the rest */ }
    await this.code.refreshStats();
    this.panel.webview.html = page(items, readUsage(this.state), scan, this.rules, this.state.get<LastCheck>(LAST_CHECK),
                                   { chunks: this.code.chunks, files: this.code.files });
  }
}

function page(items: MemoryItem[], usage: Record<string, { retrieved: number; cited: number; lastUsed: string }>,
              scan: api.ConflictScan, rules: RuleChecker, last: LastCheck | undefined, code: { chunks: number; files: number }): string {
  const prefs = items.filter(i => i.kind === 'preference');
  const decs = items.filter(i => i.kind === 'decision');
  const checkable = rules.checkable(items);
  const conflicts = scan.pairs.filter(p => p.relation === 'conflict');
  const dups = scan.pairs.filter(p => p.relation === 'duplicate');
  const u = (id: string) => usage[id] ?? { retrieved: 0, cited: 0, lastUsed: '' };
  const totalCited = items.reduce((s, i) => s + u(i.id).cited, 0);
  const totalRetrieved = items.reduce((s, i) => s + u(i.id).retrieved, 0);

  const cats = new Map<string, number>();
  for (const p of prefs) { cats.set(p.category, (cats.get(p.category) ?? 0) + 1); }
  if (decs.length) { cats.set('decision', decs.length); }
  const maxCat = Math.max(1, ...cats.values());
  const catRows = [...cats.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) =>
    `<div class="bar-row"><span class="bl">${esc(c)}</span><span class="bt"><i style="width:${(n / maxCat) * 100}%"></i></span><span class="bn">${n}</span></div>`).join('');

  const top = [...items].filter(i => u(i.id).retrieved > 0).sort((a, b) => u(b.id).cited - u(a.id).cited || u(b.id).retrieved - u(a.id).retrieved).slice(0, 6);
  const topRows = top.length ? top.map(i => `<div class="li"><span class="codicon">${i.kind === 'decision' ? '⚖' : '★'}</span><a data-open="${esc(i.id)}">${esc(i.content)}</a>`
    + `<span class="mut">${u(i.id).cited} cited · ${u(i.id).retrieved} retrieved</span></div>`).join('')
    : '<p class="mut">No replies yet in this workspace. Ask CodieMind for code and the memories it uses appear here.</p>';

  const unused = items.filter(i => u(i.id).retrieved === 0);
  const unusedRows = unused.slice(0, 8).map(i => `<div class="li"><a data-open="${esc(i.id)}">${esc(i.content)}</a><span class="mut">${esc(i.kind)}</span></div>`).join('');

  const pairRows = (list: api.ConflictScan['pairs'], rel: string) => list.map(p => `<div class="pair ${rel}">
      <div class="side"><div class="q">${esc(p.a_content)}</div><button data-forget="${esc(p.b_id)}">Keep this one</button></div>
      <div class="vs">${rel === 'conflict' ? 'vs' : '='}</div>
      <div class="side"><div class="q">${esc(p.b_content)}</div><button data-forget="${esc(p.a_id)}">Keep this one</button></div>
      <div class="why">${esc(p.reason)}</div></div>`).join('');

  const tile = (n: number | string, label: string, cls = '') => `<div class="tile ${cls}"><b>${n}</b><span>${label}</span></div>`;
  const lastHtml = last
    ? `<p><b>${esc(last.file)}</b> <span class="mut">${new Date(last.at).toLocaleString()}</span></p>
       <div class="chips"><span class="ok">${last.followed} followed</span><span class="bad">${last.broken} broken</span><span class="mut">${last.na} not applicable</span><span class="mut">${last.places} places flagged</span></div>`
    : '<p class="mut">No file checked yet.</p>';

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 22px 28px; max-width: 1100px; }
  h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 14px; text-transform: uppercase; letter-spacing: .06em; color: var(--vscode-descriptionForeground); margin: 0 0 10px; }
  .sub { color: var(--vscode-descriptionForeground); margin-bottom: 18px; }
  .tiles { display: grid; grid-template-columns: repeat(6, 1fr); gap: 12px; margin-bottom: 20px; }
  .tile { border: 1px solid var(--vscode-widget-border, #8884); border-radius: 10px; padding: 14px; background: var(--vscode-editorWidget-background); }
  .tile b { display: block; font-size: 28px; } .tile span { color: var(--vscode-descriptionForeground); font-size: 12px; }
  .tile.warn b { color: var(--vscode-editorWarning-foreground); } .tile.good b { color: #1b891b; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  section { border: 1px solid var(--vscode-widget-border, #8884); border-radius: 10px; padding: 16px; background: var(--vscode-editorWidget-background); margin-bottom: 16px; }
  .bar-row { display: grid; grid-template-columns: 110px 1fr 30px; gap: 8px; align-items: center; margin: 6px 0; }
  .bt { height: 10px; background: var(--vscode-input-background); border-radius: 6px; overflow: hidden; } .bt i { display: block; height: 100%; background: #1b891b; }
  .bn, .mut { color: var(--vscode-descriptionForeground); font-size: 12px; }
  .li { display: flex; gap: 8px; align-items: baseline; padding: 5px 0; border-top: 1px solid var(--vscode-widget-border, #8882); }
  .li a { flex: 1; cursor: pointer; color: var(--vscode-textLink-foreground); }
  .pair { display: grid; grid-template-columns: 1fr 36px 1fr; gap: 8px; padding: 10px 0; border-top: 1px solid var(--vscode-widget-border, #8882); }
  .pair .vs { align-self: center; text-align: center; font-weight: 700; color: var(--vscode-editorWarning-foreground); }
  .pair .why { grid-column: 1 / 4; font-size: 12px; color: var(--vscode-descriptionForeground); }
  .q { padding: 8px 10px; border-radius: 6px; background: var(--vscode-textBlockQuote-background); margin-bottom: 6px; }
  button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: 0; border-radius: 4px; padding: 4px 10px; cursor: pointer; }
  button.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  .chips span { margin-right: 12px; font-weight: 600; } .ok { color: #1b891b; } .bad { color: var(--vscode-errorForeground); }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 18px; }
  .rule { display: flex; gap: 8px; padding: 4px 0; } .tier { font-size: 10px; border: 1px solid var(--vscode-widget-border, #8886); border-radius: 8px; padding: 0 6px; }
  </style></head><body>
  <h1>Memory insights</h1>
  <div class="sub">What CodieMind remembers for this project, how it is used, and where it disagrees with itself.</div>
  <div class="actions">
    <button class="primary" data-run="codiemind.checkFile">Check current file</button>
    <button data-run="codiemind.ruleLibrary">Rule library</button>
    <button data-run="codiemind.importRules">Import rule file</button>
    <button data-run="codiemind.exportRules">Export as rule file</button>
    <button data-run="codiemind.indexWorkspace">Rebuild Code Memory</button>
    <button data-refresh>Refresh</button>
  </div>
  <div class="tiles">
    ${tile(prefs.length, 'preferences')}
    ${tile(decs.length, `decisions${prefs.some(p => p.scopePath) ? ` · ${prefs.filter(p => p.scopePath).length} scoped prefs` : ''}`)}
    ${tile(`${checkable.length}`, `checkable by a verifier (of ${prefs.length})`, 'good')}
    ${tile(conflicts.length, 'unresolved conflicts', conflicts.length ? 'warn' : 'good')}
    ${tile(totalCited, `citations in replies (${totalRetrieved} retrievals)`)}
    ${tile(code.chunks, `code chunks in Code Memory (${code.files} files)`, code.chunks ? 'good' : '')}
  </div>
  ${conflicts.length || dups.length ? `<section><h2>Conflicts and duplicates kept in memory</h2>${pairRows(conflicts, 'conflict')}${pairRows(dups, 'duplicate')}</section>` : ''}
  <div class="grid">
    <section><h2>By category</h2>${catRows || '<p class="mut">No memories yet.</p>'}</section>
    <section><h2>Last rule check</h2>${lastHtml}</section>
    <section><h2>Most used memories</h2>${topRows}</section>
    <section><h2>Never retrieved yet (${unused.length})</h2>${unusedRows || '<p class="mut">Every memory has been used at least once.</p>'}</section>
  </div>
  <section><h2>Checkable preferences</h2>${checkable.length ? checkable.map(c => `<div class="rule"><span class="tier">${esc(c.rule.tier)}</span><span>${esc(c.memory.content)}</span><span class="mut">checks ${esc(c.rule.checks.slice(0, 110))}…</span></div>`).join('') : '<p class="mut">Add rules from the rule library to check code against them.</p>'}</section>
  <script>
    const vscode = acquireVsCodeApi();
    document.addEventListener('click', e => {
      const t = e.target.closest('[data-run],[data-refresh],[data-forget],[data-open]');
      if (!t) return;
      if (t.dataset.run) vscode.postMessage({ type: 'run', command: t.dataset.run });
      else if (t.hasAttribute('data-refresh')) vscode.postMessage({ type: 'refresh' });
      else if (t.dataset.forget) vscode.postMessage({ type: 'forget', id: t.dataset.forget });
      else if (t.dataset.open) vscode.postMessage({ type: 'open', id: t.dataset.open });
    });
  </script></body></html>`;
}
