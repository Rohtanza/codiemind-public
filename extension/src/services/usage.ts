// v0.4 F5: how often each memory is retrieved into a prompt and cited in a reply (per workspace).
import * as vscode from 'vscode';

export interface Usage { retrieved: number; cited: number; lastUsed: string }
const KEY = 'codiemind.usage';

export function readUsage(state: vscode.Memento): Record<string, Usage> {
  return state.get<Record<string, Usage>>(KEY, {});
}

export async function recordUsage(state: vscode.Memento, used: { id: string; cited: boolean }[]): Promise<void> {
  if (!used.length) { return; }
  const all = { ...readUsage(state) };
  const at = new Date().toISOString();
  for (const u of used) {
    const prev = all[u.id] ?? { retrieved: 0, cited: 0, lastUsed: at };
    all[u.id] = { retrieved: prev.retrieved + 1, cited: prev.cited + (u.cited ? 1 : 0), lastUsed: at };
  }
  await state.update(KEY, all);
}
