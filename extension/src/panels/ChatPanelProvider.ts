import * as vscode from 'vscode';
import * as api from '../api/client';
import { guessCategory, parseCommand, COMMANDS } from '../commands/commandParser';
import { MemoryService } from '../services/memoryService';
import { ChatMessage, CheckRow, ConflictFinding, MemoryItem, PendingMemory, UsedMemory } from '../types';
import { CheckRun, LibraryRule, RuleChecker, kindFor } from '../services/ruleChecker';
import { recordUsage } from '../services/usage';
import { Pins } from '../services/pins';
import { CodeIndexer } from '../services/codeIndexer';
import { generateId, toMemoryItems, webviewHtml } from '../utils/helpers';

const SESSION_KEY = 'codiemind.sessionId';
const MAX_QUERY_CHARS = 4000; // backend ChatRequest.query limit
const MEMORY_TAG = /\[(pref|dec):([a-f0-9-]{36})\]/g; // the assembler's and the model's id tags

export class ChatPanelProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'codiemind.chatPanel';

  private _view?: vscode.WebviewView;
  private _ready = false;
  private _pending: unknown[] = [];
  private _sessionId: string;
  private readonly _conflicts = new Map<string, ChatMessage>();
  private readonly _usage: vscode.Memento;

  constructor(
    private readonly _extensionUri: vscode.Uri,
    private readonly _state: vscode.Memento,
    private readonly _memory: MemoryService,
    private readonly _rules: RuleChecker,
    private readonly _pins: Pins,
    private readonly _code: CodeIndexer,
    private readonly _activeFile: () => string | null,
  ) {
    this._sessionId = _state.get<string>(SESSION_KEY) ?? this._newSessionId();
    this._usage = _state;
    _memory.onDidChangeConnection(state => this._post({ type: 'connection', state }));
  }

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this._view = webviewView;
    this._ready = false;
    webviewView.webview.options = { enableScripts: true, localResourceRoots: [this._extensionUri] };
    webviewView.webview.html = this._getHtml(webviewView.webview);
    webviewView.onDidDispose(() => { this._view = undefined; this._ready = false; });

    webviewView.webview.onDidReceiveMessage(async (data) => {
      switch (data.type) {
        case 'ready':
          this._ready = true;
          this._post({ type: 'init', state: this._memory.connection, commands: COMMANDS });
          for (const m of this._pending.splice(0)) { this._view?.webview.postMessage(m); }
          void this._memory.checkHealth();
          break;
        case 'send':
          await this._handleUserMessage(String(data.text ?? ''));
          break;
        case 'insertCode':
          await this._insertCode(String(data.code ?? ''));
          break;
        case 'newFile':
          await this._openInNewFile(String(data.code ?? ''), String(data.lang ?? ''));
          break;
        case 'copy':
          await vscode.env.clipboard.writeText(String(data.text ?? ''));
          break;
        case 'openMemories':
          await vscode.commands.executeCommand('codiemind.openMemories', data.id);
          break;
        case 'openCode': {
          const root = vscode.workspace.workspaceFolders?.[0]?.uri;
          if (root) {
            const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, String(data.path ?? '')));
            const line = Math.max(0, Number(data.line ?? 1) - 1);
            await vscode.window.showTextDocument(doc, { selection: new vscode.Range(line, 0, line, 0), preview: true });
          }
          break;
        }
        case 'applyCode':
          await vscode.commands.executeCommand('codiemind.applyCode', String(data.code ?? ''));
          break;
        case 'checkCode': {
          const kind = kindFor(String(data.lang ?? '')) ?? 'ts';
          await this.checkCode(String(data.code ?? ''), kind, 'Code block from the reply');
          break;
        }
        case 'runCommand': {
          const allowed = ['codiemind.ruleLibrary', 'codiemind.checkFile', 'codiemind.insights', 'codiemind.importRules', 'codiemind.exportRules'];
          if (allowed.includes(String(data.command))) { await vscode.commands.executeCommand(String(data.command)); }
          break;
        }
        case 'resolveConflict':
          await this._resolveConflict(String(data.id ?? ''), String(data.action ?? ''));
          break;
        case 'checkConnection':
          await this._memory.checkHealth();
          this._post({ type: 'connection', state: this._memory.connection });
          break;
      }
    });
  }

  /** Start a new conversation: clears the panel and opens a fresh backend session. */
  public newChat(): void {
    this._sessionId = this._newSessionId();
    this._post({ type: 'reset' });
  }

  /** Send a prepared query (used by "Ask CodieMind About Selection"). */
  public async ask(text: string): Promise<void> {
    await vscode.commands.executeCommand(`${ChatPanelProvider.viewType}.focus`);
    this._post({ type: 'echoUser', text });
    await this._handleUserMessage(text);
  }

  private _newSessionId(): string {
    const id = `vscode-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    void this._state.update(SESSION_KEY, id);
    return id;
  }

  private async _handleUserMessage(text: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) { return; }
    const parsed = parseCommand(trimmed);
    const label = parsed.type === 'chat' ? 'Retrieving your memories and generating a reply' : 'Working';
    this._post({ type: 'thinking', on: true, label });
    try {
      switch (parsed.type) {
        case 'remember': await this._remember(parsed.text); break;
        case 'decide': await this._decide(parsed.text, parsed.rationale); break;
        case 'forget': await this._forget(parsed.text); break;
        case 'memories': await this._showMemories(); break;
        case 'context': await this._showContext(); break;
        case 'help': this._add({ id: generateId(), role: 'help', timestamp: now() }); break;
        case 'chat': await this._chat(trimmed); break;
      }
    } catch (err) {
      this._addError(err, trimmed);
    } finally {
      this._post({ type: 'thinking', on: false });
    }
  }

  private async _remember(content: string): Promise<void> {
    if (!content) {
      this._notice('Add the preference after the command, for example: @remember Always use arrow functions in TypeScript', 'warning');
      return;
    }
    // v0.4 scopes: "@remember [src/web/**] Use fetch" applies only to matching files
    const scoped = content.match(/^\[([^\]]+)\]\s*(.+)$/s);
    const text = scoped ? scoped[2].trim() : content;
    const pending: PendingMemory = { kind: 'preference', content: text, rationale: null, category: guessCategory(text),
                                     scopePath: scoped ? scoped[1].trim() : null };
    if (!pending.scopePath && await this._conflictFound(pending)) { return; }
    await this._store(pending);
  }

  /**
   * v0.4 F1: ask the backend whether the new memory contradicts or repeats a stored one. If it
   * does, show a conflict card and wait for the developer; nothing is stored until they choose.
   * A failed check never blocks saving (it is logged and the memory is stored as before).
   */
  private async _conflictFound(p: PendingMemory): Promise<boolean> {
    let findings: ConflictFinding[] = [];
    try {
      const rationale = p.rationale && p.rationale !== p.content ? p.rationale : undefined;
      const res = await api.checkMemory({ content: p.content, kind: p.kind, rationale });
      findings = res.findings.map(f => ({
        id: f.id, kind: f.kind, content: f.content, rationale: f.rationale,
        relation: f.relation, reason: f.reason, source: f.source,
      }));
    } catch (err) {
      console.warn('CodieMind: conflict check unavailable, saving without it', err);
      return false;
    }
    if (!findings.length) { return false; }
    const msg: ChatMessage = { id: generateId(), role: 'conflict', timestamp: now(), pending: p, findings, resolved: null };
    this._conflicts.set(msg.id, msg);
    this._add(msg);
    return true;
  }

  private async _resolveConflict(id: string, action: string): Promise<void> {
    const msg = this._conflicts.get(id);
    if (!msg || msg.role !== 'conflict' || msg.resolved) { return; }
    this._post({ type: 'thinking', on: true, label: 'Updating your memories' });
    try {
      if (action === 'replace') {
        for (const f of msg.findings) {
          if (f.relation === 'conflict' || f.relation === 'duplicate') { await api.forget(f.id); }
        }
        msg.resolved = 'replaced';
      } else if (action === 'keep') {
        msg.resolved = 'kept';
      } else if (action === 'scope') {
        const file = this._activeFile();
        const guess = file && file.includes('/') ? file.slice(0, file.lastIndexOf('/')) + '/**' : 'src/**';
        const glob = await vscode.window.showInputBox({
          title: 'Scope the new preference to part of the project',
          prompt: `"${msg.pending.content}" will apply only to files matching this pattern, and there it overrides the conflicting memory. Elsewhere the existing memory still applies.`,
          value: guess, valueSelection: [0, guess.length],
          validateInput: v => v.trim() ? null : 'Enter a path pattern such as src/web/**',
        });
        if (!glob) { this._post({ type: 'thinking', on: false }); return; }
        msg.pending.scopePath = glob.trim();
        msg.resolved = 'scoped';
      } else {
        msg.resolved = 'cancelled';
      }
      this._post({ type: 'update', message: msg });
      this._conflicts.delete(id);
      if (msg.resolved !== 'cancelled') { await this._store(msg.pending); }
      else { await this._memory.refresh(false); }
    } catch (err) {
      this._addError(err, msg.pending.content);
    } finally {
      this._post({ type: 'thinking', on: false });
    }
  }

  /** v0.4 F3: add rules from the library; each goes through the conflict check like @remember. */
  public async addFromLibrary(rules: LibraryRule[]): Promise<void> {
    await this.addMany(
      rules.map(r => ({ kind: 'preference', content: r.title, rationale: null, category: r.category, ruleId: r.id })),
      `Add ${rules.length} ${rules.length === 1 ? 'rule' : 'rules'} from the rule library`,
      'from the rule library',
    );
  }

  /**
   * Store several memories at once (rule library, rule-file import). All are checked against the
   * stored memories first, five at a time; the clean ones are saved, each conflicting one gets
   * its own card and waits for the developer.
   */
  public async addMany(items: PendingMemory[], echo: string, from: string): Promise<{ saved: number; held: number }> {
    await vscode.commands.executeCommand(`${ChatPanelProvider.viewType}.focus`);
    this._post({ type: 'echoUser', text: echo });
    this._post({ type: 'thinking', on: true, label: `Checking ${items.length} rules against your memories` });
    let saved = 0;
    let held = 0;
    try {
      const flags = new Array<boolean>(items.length);
      let next = 0;
      const worker = async () => {
        while (next < items.length) {
          const i = next++;
          flags[i] = await this._conflictFound(items[i]);
        }
      };
      await Promise.all(Array.from({ length: Math.min(5, items.length) }, worker));
      for (let i = 0; i < items.length; i++) {
        if (flags[i]) { held++; continue; }
        await this._store(items[i], true);
        saved++;
      }
      await this._memory.refresh(false);
      const checkable = items.filter(p => p.ruleId).length;
      this._notice(`${saved} of ${items.length} rules saved ${from}${held ? `; ${held} conflict with your memories and wait for your choice above` : ''}.`
        + (checkable ? ` ${checkable} can be checked in the editor with "Check file".` : ''), 'info');
    } catch (err) {
      this._addError(err, '');
    } finally {
      this._post({ type: 'thinking', on: false });
    }
    return { saved, held };
  }

  /** v0.4 F2: run the verifiers of every checkable preference on some code and show a check card. */
  public async checkCode(code: string, kind: 'ts' | 'tsx' | 'js' | 'jsx', title: string): Promise<CheckRun | undefined> {
    await this._memory.refresh(false);
    if (!this._rules.checkable(this._memory.items).length) {
      this._add({ id: generateId(), role: 'check', timestamp: now(), title, ms: 0, rows: [], malformed: null, noRules: true });
      return undefined;
    }
    this._post({ type: 'thinking', on: true, label: 'Running your rules through the verifiers' });
    try {
      const run = await this._rules.check(code, kind, this._memory.items);
      const rows: CheckRow[] = run.results.map(r => ({
        memoryId: r.memory.id, title: r.memory.content, tier: r.rule.tier, outcome: r.outcome,
        lines: r.evidence.filter(e => e.violates).map(e => ({ line: e.line, text: e.text.split('\n')[0].slice(0, 90) })),
      }));
      this._add({ id: generateId(), role: 'check', timestamp: now(), title, ms: run.ms, rows, malformed: run.malformed, noRules: false });
      return run;
    } catch (err) {
      this._addError(err, '');
      return undefined;
    } finally {
      this._post({ type: 'thinking', on: false });
    }
  }

  /** Store a preference or decision and show the saved card. */
  private async _store(p: PendingMemory, quiet = false): Promise<void> {
    if (p.kind === 'decision') {
      const resp = await api.decide({ content: p.content, rationale: p.rationale || p.content });
      await this._memory.refresh(false);
      this._add({
        id: generateId(), role: 'event', kind: 'decided', timestamp: now(),
        item: this._memory.find(resp.id) ?? {
          id: resp.id, kind: 'decision', content: resp.content, rationale: resp.rationale, category: 'architecture',
          scopeType: resp.scope_type, importance: resp.importance, source: 'explicit', createdAt: resp.created_at,
        },
      });
      return;
    }
    const resp = await api.remember({
      content: p.content, category: p.category,
      ...(p.scopePath ? { scope_type: 'path', scope_path: p.scopePath } : { scope_type: 'project' }),
    });
    if (p.ruleId) { await this._rules.link(resp.id, p.ruleId); }
    if (quiet) { return; }
    await this._memory.refresh(false);
    this._add({
      id: generateId(), role: 'event', kind: 'remembered', timestamp: now(),
      item: this._memory.find(resp.id) ?? {
        id: resp.id, kind: 'preference', content: resp.content, rationale: null, category: resp.category,
        scopeType: resp.scope_type, importance: resp.importance, source: 'explicit', createdAt: resp.created_at,
      },
    });
  }

  private async _decide(content: string, rationale?: string): Promise<void> {
    if (!content) {
      this._notice('Add the decision after the command, for example: @decide Use axios for HTTP requests because it supports interceptors', 'warning');
      return;
    }
    const pending: PendingMemory = { kind: 'decision', content, rationale: rationale || content, category: 'architecture' };
    if (await this._conflictFound(pending)) { return; }
    await this._store(pending);
  }

  private async _forget(keyword: string): Promise<void> {
    if (!keyword) {
      this._notice('Add a keyword after the command, for example: @forget arrow functions', 'warning');
      return;
    }
    const items = toMemoryItems(await api.listMemories('all'));
    const match = items.find(m => m.content.toLowerCase().includes(keyword.toLowerCase()));
    if (!match) {
      this._notice(`No stored memory contains "${keyword}".`, 'info');
      return;
    }
    const resp = await api.forget(match.id);
    if (!resp.deleted) {
      this._notice(`No stored memory contains "${keyword}".`, 'info');
      return;
    }
    await this._memory.refresh(false);
    this._add({ id: generateId(), role: 'event', kind: 'forgotten', item: match, timestamp: now() });
  }

  private async _showMemories(): Promise<void> {
    const items = toMemoryItems(await api.listMemories('all'));
    void this._memory.refresh(false);
    this._add({ id: generateId(), role: 'memories', items, timestamp: now() });
  }

  private async _showContext(): Promise<void> {
    try {
      const bd = await api.getLastContext();
      this._add({
        id: generateId(), role: 'context', timestamp: now(),
        context: {
          query: bd.user_query, assembledAt: bd.assembled_at, totalTokens: bd.total_tokens,
          budget: bd.budget, slots: bd.slots.map(s => ({ name: s.name, tokens: s.tokens, content: s.content })),
        },
      });
    } catch (err) {
      if (err instanceof api.BackendError && err.status === 404) {
        this._notice('No prompt has been assembled yet. Ask a question first, then use @context.', 'info');
        return;
      }
      throw err;
    }
  }

  private async _chat(query: string): Promise<void> {
    const prefIds = new Set(this._memory.items.filter(m => m.kind === 'preference').map(m => m.id));
    const pinned = this._pins.ids().filter(id => prefIds.has(id));
    const filePath = this._activeFile();
    const useCode = this._code.chunks > 0 && vscode.workspace.getConfiguration('codiemind').get<boolean>('codeMemory.enabled', true);
    const resp = await api.chat({
      query: query.slice(0, MAX_QUERY_CHARS), session_id: this._sessionId,
      ...(filePath ? { file_path: filePath } : {}),
      ...(pinned.length ? { pinned_preference_ids: pinned } : {}),
      ...(useCode && this._code.workspace ? { code_workspace: this._code.workspace } : {}),
    });
    const why = new Map((resp.retrieval ?? []).map(r => [r.id, r]));
    // Retrieved = every memory id the assembler wrote into the prompt slots.
    // Cited = the ids the model echoed back in its reply (the backend's applied_*_ids).
    const retrieved = new Set<string>();
    for (const slot of resp.prompt_breakdown.slots) {
      if (/Conversation|Query/.test(slot.name)) { continue; } // earlier replies may quote ids
      for (const m of slot.content.matchAll(MEMORY_TAG)) { retrieved.add(m[2]); }
    }
    const cited = new Set([...resp.applied_preference_ids, ...resp.applied_decision_ids]);
    const ids = [...new Set([...retrieved, ...cited])];
    if (ids.some(id => !this._memory.find(id))) { await this._memory.refresh(false); }
    const used: UsedMemory[] = ids
      .map(id => this._memory.find(id))
      .filter((m): m is MemoryItem => !!m)
      .map(m => {
        const w = why.get(m.id);
        return { ...m, cited: cited.has(m.id), ...(w ? { why: { score: w.score, relevance: w.relevance, importance: w.importance, recency: w.recency, pinned: w.pinned } } : {}) };
      })
      .sort((x, y) => Number(y.cited) - Number(x.cited));
    this._add({
      id: generateId(), role: 'assistant', text: resp.text, usedMemories: used, timestamp: now(), filePath,
      code: (resp.code_chunks ?? []).map(c => ({ path: c.path, name: c.name, kind: c.kind, start: c.start, end: c.end, similarity: c.similarity })),
      overridden: (resp.overridden ?? []).map(o => ({ content: o.content, byContent: o.by_content, scopePath: o.scope_path })),
    });
    await recordUsage(this._usage, used.map(u => ({ id: u.id, cited: u.cited })));
  }

  private _notice(text: string, tone: 'info' | 'warning'): void {
    this._add({ id: generateId(), role: 'notice', tone, text, timestamp: now() });
  }

  private _addError(err: unknown, retryText: string): void {
    const offline = err instanceof api.BackendError && err.status === 0;
    if (offline) { this._memory.markOffline(); }
    const detail = err instanceof Error ? err.message : String(err);
    this._add({
      id: generateId(), role: 'error', timestamp: now(), offline,
      title: offline ? 'CodieMind backend is not running' : 'Something went wrong',
      detail: offline
        ? `Start it in codiemind/backend with: uv run uvicorn app.main:app --port 8000 (current URL: ${api.backendUrl()})`
        : detail,
      retryText,
    });
  }

  private _add(message: ChatMessage): void {
    this._post({ type: 'message', message });
  }

  private _post(message: unknown): void {
    if (this._view && this._ready) {
      void this._view.webview.postMessage(message);
    } else {
      this._pending.push(message);
    }
  }

  private async _insertCode(code: string): Promise<void> {
    const editor = vscode.window.activeTextEditor ?? vscode.window.visibleTextEditors[0];
    if (!editor) {
      await this._openInNewFile(code, '');
      return;
    }
    await editor.edit(b => {
      for (const sel of editor.selections) { b.replace(sel, code); }
    });
    await vscode.window.showTextDocument(editor.document, editor.viewColumn);
  }

  private async _openInNewFile(code: string, lang: string): Promise<void> {
    const language = LANGUAGE_IDS[lang.toLowerCase()] ?? (lang || undefined);
    const doc = await vscode.workspace.openTextDocument({ content: code, language });
    await vscode.window.showTextDocument(doc, { preview: false });
  }

  private _getHtml(webview: vscode.Webview): string {
    return webviewHtml(webview, this._extensionUri, {
      styles: ['chat.css'],
      scripts: ['vendor/highlight.min.js', 'markdown.js', 'chat.js'],
      body: `
  <main class="messages" id="messages" aria-live="polite"></main>
  <footer class="composer-wrap">
    <div class="command-menu" id="command-menu" role="listbox" hidden></div>
    <div class="quick" id="quick" role="toolbar" aria-label="Quick actions" hidden>
      <button class="quick-chip" data-cmd="@remember "><span class="codicon codicon-bookmark"></span>Remember</button>
      <button class="quick-chip" data-cmd="@decide "><span class="codicon codicon-law"></span>Decide</button>
      <button class="quick-chip" data-cmd="@memories"><span class="codicon codicon-database"></span>Memories</button>
      <button class="quick-chip" data-run="codiemind.ruleLibrary"><span class="codicon codicon-library"></span>Rule library</button>
      <button class="quick-chip" data-run="codiemind.checkFile"><span class="codicon codicon-pass"></span>Check file</button>
      <button class="quick-chip" data-run="codiemind.insights"><span class="codicon codicon-graph"></span>Insights</button>
      <button class="quick-chip" data-cmd="@context"><span class="codicon codicon-layers"></span>Last prompt</button>
      <button class="quick-chip" data-cmd="@help"><span class="codicon codicon-question"></span>Help</button>
    </div>
    <div class="composer" id="composer">
      <textarea id="input" rows="1" placeholder="Ask CodieMind, or type @ for commands" aria-label="Message"></textarea>
      <div class="composer-bar">
        <button class="icon-btn" id="at-btn" title="Commands (@)" aria-label="Show commands"><span class="codicon codicon-mention"></span></button>
        <button class="status-pill" id="status" title="Backend status" aria-live="polite">
          <span class="dot"></span><span class="label">Connecting</span>
        </button>
        <span class="spacer"></span>
        <button class="send-btn" id="send" title="Send (Enter) · Shift+Enter for a new line" aria-label="Send" disabled><span class="codicon codicon-send"></span></button>
      </div>
    </div>
  </footer>`,
    });
  }
}

function now(): string { return new Date().toISOString(); }

const LANGUAGE_IDS: Record<string, string> = {
  ts: 'typescript', typescript: 'typescript', tsx: 'typescriptreact', js: 'javascript', javascript: 'javascript',
  jsx: 'javascriptreact', py: 'python', python: 'python', sh: 'shellscript', bash: 'shellscript', shell: 'shellscript',
  json: 'json', html: 'html', css: 'css', sql: 'sql', java: 'java', go: 'go', rust: 'rust', md: 'markdown',
  yaml: 'yaml', yml: 'yaml', cpp: 'cpp', c: 'c', csharp: 'csharp', cs: 'csharp', php: 'php', ruby: 'ruby',
};
