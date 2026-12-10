// v0.4 F7: pinned preferences (per workspace). A pinned preference is sent with every chat request
// and always placed in the prompt, whatever its score.
import * as vscode from 'vscode';

const KEY = 'codiemind.pinned';

export class Pins implements vscode.Disposable {
  private readonly _onDidChange = new vscode.EventEmitter<string[]>();
  readonly onDidChange = this._onDidChange.event;

  constructor(private readonly state: vscode.Memento) {}

  ids(): string[] { return this.state.get<string[]>(KEY, []); }
  has(id: string): boolean { return this.ids().includes(id); }

  async toggle(id: string): Promise<boolean> {
    const now = this.has(id) ? this.ids().filter(x => x !== id) : [...this.ids(), id];
    await this.state.update(KEY, now);
    this._onDidChange.fire(now);
    return now.includes(id);
  }

  /** Drop pins whose memory no longer exists (deleted or replaced). */
  async prune(existing: Set<string>): Promise<void> {
    const keep = this.ids().filter(id => existing.has(id));
    if (keep.length !== this.ids().length) { await this.state.update(KEY, keep); this._onDidChange.fire(keep); }
  }

  dispose(): void { this._onDidChange.dispose(); }
}
