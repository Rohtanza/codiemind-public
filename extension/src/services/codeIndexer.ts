// v0.4 Code Memory (extension side): split the workspace's code into chunks and keep the backend's
// index up to date. One chunk per top-level function, class, interface, type, enum or exported
// const (TypeScript/JavaScript, parsed with the TypeScript compiler), or per top-level def/class
// (Python). Saving a file re-indexes just that file; unchanged chunks are not re-embedded.
import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import * as api from '../api/client';

type TS = typeof import('typescript');

export interface Chunk { name: string; kind: string; start: number; end: number; text: string }

const GLOB = '**/*.{ts,tsx,js,jsx,mts,cts,py}';
const EXCLUDE = '{**/node_modules/**,**/dist/**,**/out/**,**/build/**,**/.git/**,**/*.d.ts,**/*.min.js,**/.venv/**,**/__pycache__/**}';
const MAX_FILE = 200_000;
const MAX_CHUNK = 6_000;

export function chunkTypeScript(ts: TS, code: string, fileName: string): Chunk[] {
  const kind = /\.(tsx|jsx)$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, kind);
  const line = (pos: number) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const out: Chunk[] = [];
  const push = (name: string, k: string, node: import('typescript').Node) => {
    const text = node.getText(sf);
    out.push({ name, kind: k, start: line(node.getStart(sf)), end: line(node.getEnd()), text: text.length > MAX_CHUNK ? text.slice(0, MAX_CHUNK) + '\n// …' : text });
  };
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) { push(st.name.text, 'function', st); }
    else if (ts.isClassDeclaration(st) && st.name) { push(st.name.text, 'class', st); }
    else if (ts.isInterfaceDeclaration(st)) { push(st.name.text, 'interface', st); }
    else if (ts.isTypeAliasDeclaration(st)) { push(st.name.text, 'type', st); }
    else if (ts.isEnumDeclaration(st)) { push(st.name.text, 'enum', st); }
    else if (ts.isVariableStatement(st)) {
      const d = st.declarationList.declarations[0];
      if (d && ts.isIdentifier(d.name)) {
        const fn = d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer));
        push(d.name.text, fn ? 'function' : 'const', st);
      }
    }
  }
  return out;
}

export function chunkPython(code: string): Chunk[] {
  const lines = code.split('\n');
  const out: Chunk[] = [];
  let cur: { name: string; kind: string; start: number } | null = null;
  const close = (endIdx: number) => {
    if (!cur) { return; }
    let e = endIdx;
    while (e > cur.start && !lines[e - 1].trim()) { e--; }
    const text = lines.slice(cur.start - 1, e).join('\n');
    out.push({ ...cur, end: e, text: text.length > MAX_CHUNK ? text.slice(0, MAX_CHUNK) + '\n# …' : text });
    cur = null;
  };
  let deco: number | null = null;             // first line of decorators above the next def/class
  lines.forEach((l, i) => {
    const m = l.match(/^(?:async\s+)?(def|class)\s+([A-Za-z_]\w*)/);
    if (/^@/.test(l)) { if (deco === null) { close(i); deco = i + 1; } return; }
    if (m) { close(deco !== null ? deco - 1 : i); cur = { name: m[2], kind: m[1] === 'def' ? 'function' : 'class', start: deco ?? i + 1 }; deco = null; }
    else if (cur && l.trim() && !/^[\s#)\]}]/.test(l)) { close(i); }
  });
  close(lines.length);
  return out;
}

export class CodeIndexer implements vscode.Disposable {
  private ts: TS | undefined;
  private _chunks = 0;
  private _files = 0;
  private timer: NodeJS.Timeout | undefined;
  private readonly pending = new Set<string>();
  private readonly _onDidChange = new vscode.EventEmitter<{ chunks: number; files: number }>();
  readonly onDidChange = this._onDidChange.event;
  private readonly subs: vscode.Disposable[] = [];

  constructor(private readonly verifierDir: string) {
    this.subs.push(vscode.workspace.onDidSaveTextDocument(d => this.queue(d.uri)));
    this.subs.push(vscode.workspace.onDidDeleteFiles(e => void this.removed(e.files)));
  }

  get chunks(): number { return this._chunks; }
  get files(): number { return this._files; }

  /** A stable id for this workspace folder, so two projects never share one index. */
  get workspace(): string | undefined {
    const f = vscode.workspace.workspaceFolders?.[0];
    if (!f) { return undefined; }
    return `${f.name}-${crypto.createHash('sha1').update(f.uri.fsPath).digest('hex').slice(0, 8)}`;
  }

  private typescript(): TS {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    this.ts ??= require(path.join(this.verifierDir, 'node_modules', 'typescript')) as TS;
    return this.ts;
  }

  chunk(text: string, fileName: string): Chunk[] {
    return /\.py$/.test(fileName) ? chunkPython(text) : chunkTypeScript(this.typescript(), text, fileName);
  }

  async refreshStats(): Promise<void> {
    const ws = this.workspace;
    if (!ws) { return; }
    try {
      const s = await api.codeStats(ws);
      this._chunks = s.chunks; this._files = s.files;
      this._onDidChange.fire(s);
    } catch { /* backend offline */ }
  }

  /** Index every code file of the workspace, with a progress notification. */
  async indexWorkspace(): Promise<void> {
    const ws = this.workspace;
    if (!ws) { vscode.window.showInformationMessage('Open a folder to build its Code Memory.'); return; }
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'CodieMind: building Code Memory', cancellable: false }, async (p) => {
      const uris = await vscode.workspace.findFiles(GLOB, EXCLUDE, 1500);
      p.report({ message: `${uris.length} files` });
      let added = 0;
      for (let i = 0; i < uris.length; i += 40) {
        const files = await this.read(uris.slice(i, i + 40));
        const r = await api.codeIndex(ws, files);
        added += r.added;
        this._chunks = r.chunks_total ?? r.chunks; this._files = r.files;
        p.report({ message: `${Math.min(i + 40, uris.length)} of ${uris.length} files`, increment: (40 / Math.max(1, uris.length)) * 100 });
      }
      await this.refreshStats();
      vscode.window.setStatusBarMessage(`$(check) Code Memory: ${this._chunks} chunks from ${this._files} files (${added} embedded)`, 5000);
    });
  }

  private async read(uris: vscode.Uri[]): Promise<api.CodeFile[]> {
    const out: api.CodeFile[] = [];
    for (const u of uris) {
      try {
        const bytes = await vscode.workspace.fs.readFile(u);
        if (bytes.byteLength > MAX_FILE) { continue; }
        const rel = vscode.workspace.asRelativePath(u, false);
        out.push({ path: rel, language: path.extname(rel).slice(1), chunks: this.chunk(Buffer.from(bytes).toString('utf8'), rel) });
      } catch { /* unreadable: skip */ }
    }
    return out;
  }

  private queue(uri: vscode.Uri): void {
    if (!this._chunks || uri.scheme !== 'file' || !/\.(tsx?|jsx?|mts|cts|py)$/.test(uri.fsPath) || /node_modules|\.d\.ts$/.test(uri.fsPath)) { return; }
    this.pending.add(uri.toString());
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 800);
  }

  private async flush(): Promise<void> {
    const ws = this.workspace;
    const uris = [...this.pending].map(u => vscode.Uri.parse(u));
    this.pending.clear();
    if (!ws || !uris.length) { return; }
    try {
      const r = await api.codeIndex(ws, await this.read(uris));
      await this.refreshStats();
      if (r.added || r.removed) {
        vscode.window.setStatusBarMessage(`$(sync) Code Memory updated: ${r.added} chunks re-embedded`, 3000);
      }
    } catch { /* backend offline: next save retries */ }
  }

  private async removed(files: readonly vscode.Uri[]): Promise<void> {
    const ws = this.workspace;
    if (!ws || !this._chunks) { return; }
    try { await api.codeRemove(ws, files.map(f => vscode.workspace.asRelativePath(f, false))); await this.refreshStats(); } catch { /* ignore */ }
  }

  dispose(): void { clearTimeout(this.timer); this.subs.forEach(s => s.dispose()); this._onDidChange.dispose(); }
}
