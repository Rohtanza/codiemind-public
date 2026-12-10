import * as path from 'path';
import * as vscode from 'vscode';
import * as api from './api/client';
import { ChatPanelProvider } from './panels/ChatPanelProvider';
import { MemoryPanelProvider } from './panels/MemoryPanelProvider';
import { InsightsPanel, saveLastCheck } from './panels/InsightsPanel';
import { MemoryService } from './services/memoryService';
import { RuleChecker, kindFor } from './services/ruleChecker';
import { Pins } from './services/pins';
import { CodeIndexer } from './services/codeIndexer';
import { planApply } from './services/smartApply';
import { ExportFormat, RULE_FILES, parseRuleFile, renderRuleFile } from './services/ruleFiles';
import { guessCategory } from './commands/commandParser';

let lastEditor: vscode.TextEditor | undefined;

/** v0.4 F8: holds the proposed text of a file so the diff view can show it (read-only). */
class Proposals implements vscode.TextDocumentContentProvider {
  private readonly texts = new Map<string, string>();
  private readonly _onDidChange = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this._onDidChange.event;
  set(uri: vscode.Uri, text: string): void { this.texts.set(uri.toString(), text); this._onDidChange.fire(uri); }
  provideTextDocumentContent(uri: vscode.Uri): string { return this.texts.get(uri.toString()) ?? ''; }
}
const proposals = new Proposals();

export function activate(context: vscode.ExtensionContext): void {
  lastEditor = vscode.window.activeTextEditor;
  const memory = new MemoryService();
  const rules = new RuleChecker(context.extensionPath, context.globalState);
  const pins = new Pins(context.workspaceState);
  const code = new CodeIndexer(rules.verifierDir);
  const activeFile = (): string | null => {
    const e = vscode.window.activeTextEditor?.document.uri.scheme === 'file' ? vscode.window.activeTextEditor : lastEditor;
    return e && !e.document.isClosed ? vscode.workspace.asRelativePath(e.document.uri, false) : null;
  };
  const chatProvider = new ChatPanelProvider(context.extensionUri, context.workspaceState, memory, rules, pins, code, activeFile);
  const diagnostics = vscode.languages.createDiagnosticCollection('codiemind');
  const memoryProvider = new MemoryPanelProvider(context.extensionUri, memory, pins, rules);

  context.subscriptions.push(
    memory,
    pins,
    code,
    vscode.commands.registerCommand('codiemind.indexWorkspace', () => code.indexWorkspace()),
    vscode.commands.registerCommand('codiemind.clearCodeMemory', async () => {
      if (code.workspace) { await api.codeRemove(code.workspace, null); await code.refreshStats(); }
      vscode.window.setStatusBarMessage('$(trash) Code Memory cleared', 3000);
    }),
    vscode.window.registerWebviewViewProvider(ChatPanelProvider.viewType, chatProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.window.registerWebviewViewProvider(MemoryPanelProvider.viewType, memoryProvider),

    vscode.commands.registerCommand('codiemind.newChat', () => chatProvider.newChat()),
    vscode.commands.registerCommand('codiemind.openMemories', (id?: string) => memoryProvider.reveal(id)),
    vscode.commands.registerCommand('codiemind.refreshMemories', () => memory.refresh()),
    vscode.commands.registerCommand('codiemind.askAboutSelection', () => askAboutSelection(chatProvider)),
    vscode.commands.registerCommand('codiemind.ruleLibrary', () => pickFromLibrary(rules, memory, chatProvider)),
    vscode.commands.registerCommand('codiemind.checkFile', () => checkFile(chatProvider, diagnostics, context.workspaceState)),
    vscode.commands.registerCommand('codiemind.applyCode', (code: string) => applyCode(code, rules.verifierDir, proposals)),
    vscode.workspace.registerTextDocumentContentProvider('codiemind-proposed', proposals),
    vscode.window.onDidChangeActiveTextEditor(e => { if (e && e.document.uri.scheme === 'file') { lastEditor = e; } }),
    vscode.commands.registerCommand('codiemind.insights', () => InsightsPanel.show(memory, rules, context.workspaceState, code)),
    vscode.commands.registerCommand('codiemind.importRules', (uri?: vscode.Uri) => importRules(chatProvider, rules, uri)),
    vscode.commands.registerCommand('codiemind.exportRules', () => exportRules(memory)),
    diagnostics,
    // results describe the text that was checked: drop them as soon as the file changes
    vscode.workspace.onDidChangeTextDocument(e => diagnostics.delete(e.document.uri)),
  );

  // Status bar: memory count and backend state, click to open the Memories view.
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.command = 'codiemind.openMemories';
  const render = () => {
    const c = memory.connection;
    if (c.connected) {
      const n = memory.items.length;
      status.text = `$(database) CodieMind · ${n} ${n === 1 ? 'memory' : 'memories'}`;
      status.tooltip = `CodieMind connected to ${c.url}${c.chatModel ? ` (${c.chatModel})` : ''}. Click to show memories.`;
      status.backgroundColor = undefined;
    } else {
      status.text = '$(debug-disconnect) CodieMind offline';
      status.tooltip = `CodieMind cannot reach the backend at ${c.url}.`;
      status.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    }
  };
  render();
  status.show();

  // v0.4 Code Memory status: chunks indexed for this workspace; click to re-index
  const codeStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  codeStatus.command = 'codiemind.indexWorkspace';
  const renderCode = () => {
    codeStatus.text = code.chunks ? `$(symbol-method) Code Memory · ${code.chunks}` : '$(symbol-method) Code Memory: not built';
    codeStatus.tooltip = code.chunks
      ? `${code.chunks} code chunks from ${code.files} files are indexed; the closest ones go into each prompt. Click to re-index.`
      : 'Build Code Memory so CodieMind sees this project\'s own functions and types.';
  };
  renderCode();
  codeStatus.show();
  context.subscriptions.push(codeStatus, code.onDidChange(renderCode));
  let offered = false;
  context.subscriptions.push(memory.onDidChangeConnection(async c => {
    if (!c.connected || offered) { return; }
    offered = true;
    await code.refreshStats();
    const asked = context.workspaceState.get<boolean>('codiemind.codeMemoryOffered');
    if (!code.chunks && !asked && vscode.workspace.workspaceFolders?.length) {
      await context.workspaceState.update('codiemind.codeMemoryOffered', true);
      const pick = await vscode.window.showInformationMessage(
        'Build Code Memory for this workspace? CodieMind indexes your functions and types so answers reuse your code.', 'Build', 'Not now');
      if (pick === 'Build') { await code.indexWorkspace(); }
    }
  }));
  context.subscriptions.push(
    status,
    memory.onDidChangeMemories(render),
    memory.onDidChangeConnection(render),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('codiemind.backendUrl')) { void memory.refresh(); }
    }),
  );

  memory.start();
}

async function askAboutSelection(chat: ChatPanelProvider): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.selection.isEmpty) {
    vscode.window.showInformationMessage('Select some code first, then ask CodieMind about it.');
    return;
  }
  const question = await vscode.window.showInputBox({
    title: 'Ask CodieMind about the selected code',
    prompt: 'Your stored preferences are applied to the answer.',
    value: 'Explain this code',
    valueSelection: [0, 'Explain this code'.length],
  });
  if (!question) { return; }
  const code = editor.document.getText(editor.selection);
  const lang = editor.document.languageId;
  const file = vscode.workspace.asRelativePath(editor.document.uri);
  // Keep the whole message inside the backend's 4,000-character query limit.
  const head = `${question}\n\nFrom ${file}:\n\`\`\`${lang}\n`;
  const tail = '\n```';
  const room = 4000 - head.length - tail.length;
  const body = code.length > room ? code.slice(0, Math.max(0, room - 20)) + '\n// … (truncated)' : code;
  await chat.ask(head + body + tail);
}

/** v0.4 F3: the rule library, a multi-select list of rules that a verifier can check. */
async function pickFromLibrary(rules: RuleChecker, memory: MemoryService, chat: ChatPanelProvider): Promise<void> {
  await memory.refresh(false);
  const have = new Set(rules.checkable(memory.items).map(x => x.rule.id));
  const picks = await vscode.window.showQuickPick(
    rules.rules.filter(r => !have.has(r.id)).map(r => ({
      label: r.title,
      description: `${r.tier} · ${r.category}`,
      detail: `Checks ${r.checks}`,
      rule: r,
    })),
    {
      canPickMany: true, matchOnDescription: true, matchOnDetail: true,
      title: `CodieMind rule library: ${rules.rules.length - have.size} verifiable rules (${have.size} already in your memory)`,
      placeHolder: 'Pick the rules to add as preferences; each one can then be checked in the editor',
    });
  if (picks?.length) { await chat.addFromLibrary(picks.map(p => p.rule)); }
}

/** v0.4 F4: import a rule file (.cursorrules, CLAUDE.md, AGENTS.md, ...) as preferences. */
async function importRules(chat: ChatPanelProvider, rules: RuleChecker, uri?: vscode.Uri): Promise<void> {
  if (!uri) {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    const found: vscode.Uri[] = [];
    if (root) {
      for (const f of RULE_FILES) {
        const u = vscode.Uri.joinPath(root, f);
        try { await vscode.workspace.fs.stat(u); found.push(u); } catch { /* not there */ }
      }
    }
    const pick = await vscode.window.showQuickPick(
      [...found.map(u => ({ label: vscode.workspace.asRelativePath(u), description: 'found in this workspace', uri: u as vscode.Uri | undefined })),
       { label: '$(folder-opened) Choose a file…', description: '', uri: undefined }],
      { title: 'CodieMind: import rules from a rule file', placeHolder: 'Each rule becomes a preference, checked for conflicts first' });
    if (!pick) { return; }
    uri = pick.uri ?? (await vscode.window.showOpenDialog({ canSelectMany: false, openLabel: 'Import rules' }))?.[0];
    if (!uri) { return; }
  }
  const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
  const parsed = parseRuleFile(text);
  const name = vscode.workspace.asRelativePath(uri);
  if (!parsed.length) { vscode.window.showInformationMessage(`No rules found in ${name}.`); return; }
  const items = parsed.map(p => {
    const r = rules.rules.find(x => x.title.toLowerCase() === p.text.toLowerCase().replace(/\.$/, '')
                               || x.rule_text.toLowerCase() === p.text.toLowerCase());
    return { kind: 'preference' as const, content: p.text, rationale: null, category: r?.category ?? guessCategory(p.text), ruleId: r?.id };
  });
  await chat.addMany(items, `Import ${items.length} rules from ${name}`, `from ${name}`);
}

/** v0.4 F4: write the stored memories as a rule file the team and other assistants can use. */
async function exportRules(memory: MemoryService): Promise<void> {
  const root = vscode.workspace.workspaceFolders?.[0];
  if (!root) { vscode.window.showInformationMessage('Open a folder first: the rule file is written to its root.'); return; }
  await memory.refresh(false);
  if (!memory.items.length) { vscode.window.showInformationMessage('No memories to export yet.'); return; }
  const fmt = await vscode.window.showQuickPick(
    [{ label: 'AGENTS.md', description: 'read by many coding agents' }, { label: 'CLAUDE.md', description: 'Claude Code' },
     { label: '.cursorrules', description: 'Cursor' }],
    { title: `Export ${memory.items.length} memories as a rule file` });
  if (!fmt) { return; }
  const uri = vscode.Uri.joinPath(root.uri, fmt.label);
  let exists = false;
  try { await vscode.workspace.fs.stat(uri); exists = true; } catch { /* new file */ }
  if (exists) {
    const ok = await vscode.window.showWarningMessage(`${fmt.label} already exists. Replace it?`, { modal: true }, 'Replace');
    if (ok !== 'Replace') { return; }
  }
  await vscode.workspace.fs.writeFile(uri, Buffer.from(renderRuleFile(memory.items, fmt.label as ExportFormat, root.name), 'utf8'));
  await vscode.window.showTextDocument(uri);
  vscode.window.showInformationMessage(`Exported ${memory.items.length} memories to ${fmt.label}.`);
}

/** v0.4 F8: show a reply's code as a diff against the open file, then apply it on request. */
async function applyCode(code: string, verifierDir: string, store: Proposals): Promise<void> {
  const editor = (vscode.window.activeTextEditor?.document.uri.scheme === 'file' ? vscode.window.activeTextEditor : undefined) ?? lastEditor;
  if (!editor || editor.document.isClosed) {
    vscode.window.showInformationMessage('Open the file the code belongs in, then click Apply again.');
    return;
  }
  const doc = editor.document;
  const sel = editor.selection.isEmpty ? null : { start: doc.offsetAt(editor.selection.start), end: doc.offsetAt(editor.selection.end) };
  let plan;
  try {
    plan = planApply(verifierDir, doc.getText(), code.replace(/\s+$/, '') + '\n', sel, doc.offsetAt(editor.selection.active));
  } catch (err) {
    vscode.window.showErrorMessage(`CodieMind could not plan the change: ${err instanceof Error ? err.message : err}`);
    return;
  }
  const file = vscode.workspace.asRelativePath(doc.uri);
  const proposed = vscode.Uri.from({ scheme: 'codiemind-proposed', path: doc.uri.path, query: String(Date.now()) });
  store.set(proposed, plan.text);
  await vscode.commands.executeCommand('vscode.diff', doc.uri, proposed, `${path.basename(doc.uri.fsPath)} ↔ CodieMind proposal`);
  const what = plan.mode === 'declarations'
    ? [plan.replaced.length ? `replaces ${plan.replaced.join(', ')}` : '', plan.added.length ? `adds ${plan.added.join(', ')}` : ''].filter(Boolean).join(' and ')
    : plan.mode === 'selection' ? 'replaces the selection' : 'inserts at the cursor';
  const choice = await vscode.window.showInformationMessage(`Apply CodieMind's code to ${file}? It ${what}.`, 'Apply', 'Discard');
  await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  if (choice !== 'Apply') { return; }
  const edit = new vscode.WorkspaceEdit();
  edit.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), plan.text);
  await vscode.workspace.applyEdit(edit);
  await vscode.window.showTextDocument(doc, editor.viewColumn);
  vscode.window.setStatusBarMessage(`$(check) Applied to ${file}: ${what}`, 4000);
}

/** v0.4 F2: check the open file against every checkable preference; violations become diagnostics. */
async function checkFile(chat: ChatPanelProvider, diagnostics: vscode.DiagnosticCollection, state: vscode.Memento): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const kind = editor && kindFor(editor.document.languageId);
  if (!editor || !kind) {
    vscode.window.showInformationMessage('Open a TypeScript or JavaScript file to check it against your preferences.');
    return;
  }
  const doc = editor.document;
  const file = vscode.workspace.asRelativePath(doc.uri);
  const run = await chat.checkCode(doc.getText(), kind, file);
  diagnostics.delete(doc.uri);
  if (!run) { return; }
  if (run.malformed) {
    vscode.window.showWarningMessage(`CodieMind: ${file} does not parse, so no rule was checked (line ${run.malformed[0]?.line}).`);
    return;
  }
  const list: vscode.Diagnostic[] = [];
  for (const r of run.results) {
    for (const e of r.evidence.filter(x => x.violates)) {
      const line = Math.max(0, Math.min(doc.lineCount - 1, e.line - 1));
      const start = Math.max(0, e.column - 1);
      const lineText = doc.lineAt(line).text;
      // underline the evidence itself when it is source text, otherwise the word the verifier points at
      const first = e.text.split('\n')[0];
      const word = doc.getWordRangeAtPosition(new vscode.Position(line, start));
      const range = lineText.startsWith(first, start)
        ? new vscode.Range(line, start, line, start + first.length)
        : word ?? new vscode.Range(line, start, line, Math.min(lineText.length, start + 1));
      const d = new vscode.Diagnostic(range, `Breaks your preference: "${r.memory.content}"`, vscode.DiagnosticSeverity.Warning);
      d.source = `CodieMind ${r.rule.tier} verifier`;
      d.code = r.rule.id;
      list.push(d);
    }
  }
  diagnostics.set(doc.uri, list);
  await saveLastCheck(state, {
    file, at: new Date().toISOString(), places: list.length,
    followed: run.results.filter(r => r.outcome === 'SATISFIED').length,
    broken: run.results.filter(r => r.outcome === 'VIOLATED').length,
    na: run.results.filter(r => r.outcome === 'NOT_APPLICABLE').length,
  });
  const v = run.results.filter(r => r.outcome === 'VIOLATED').length;
  const s = run.results.filter(r => r.outcome === 'SATISFIED').length;
  const msg = `CodieMind checked ${file} against ${run.results.length} preferences: ${s} followed, ${v} broken (${list.length} ${list.length === 1 ? 'place' : 'places'}).`;
  if (v) { vscode.window.showWarningMessage(msg, 'Show Problems').then(a => { if (a) { void vscode.commands.executeCommand('workbench.actions.view.problems'); } }); }
  else { vscode.window.showInformationMessage(msg); }
}

export function deactivate(): void {
  // Resources are disposed via context.subscriptions
}
