// Inline editing of stored memories: run the real compiled Memories panel handler against a live backend.
// The `vscode` module is replaced by a stub, so no VS Code instance is needed. Every check prints
// PASS or FAIL; the exit code is 1 on any FAIL. Started by run_edit_test.sh, which supplies a throwaway backend.
//   usage: node test_edit_handler.js <compiled extension out/ dir> <backend url>
const Module = require('module');
const path = require('path');

const out = process.argv[2];
let backend = process.argv[3];
const msgs = [];
const warnings = [];

class EventEmitter {
  constructor() { this.l = []; }
  get event() { return (f) => { this.l.push(f); return { dispose() {} }; }; }
  fire(x) { this.l.forEach((f) => f(x)); }
  dispose() {}
}
const vscodeStub = {
  EventEmitter,
  workspace: { getConfiguration: () => ({ get: (k, d) => (k === 'backendUrl' ? backend : d) }) },
  window: { showErrorMessage: (m) => warnings.push(m), showWarningMessage: (m) => warnings.push(m), setStatusBarMessage: () => {} },
  env: { clipboard: { writeText: async () => {} } },
  commands: { executeCommand: async () => {} },
  Uri: { joinPath: () => ({}) },
  Disposable: class {},
};
const load = Module._load;
Module._load = function (r, ...a) { return r === 'vscode' ? vscodeStub : load.call(this, r, ...a); };

const api = require(path.join(out, 'api/client.js'));
const { MemoryService } = require(path.join(out, 'services/memoryService.js'));
const { MemoryPanelProvider } = require(path.join(out, 'panels/MemoryPanelProvider.js'));

let failed = 0;
let n = 0;
const ok = (c, m) => { n += 1; console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) { failed += 1; } };

(async () => {
  const svc = new MemoryService();
  const p = new MemoryPanelProvider({}, svc);
  p._view = { webview: { postMessage: (m) => { msgs.push(m); return Promise.resolve(true); } } };
  p._ready = true;
  const a = await api.remember({ content: 'Use axios, not fetch', category: 'tool', importance: 7 });
  const d = await api.decide({ content: 'Use PostgreSQL', rationale: 'We need JSONB', importance: 6 });
  await svc.refresh(false);

  await p._edit({ id: a.id, content: 'Use axios for every HTTP call', importance: 9, category: 'constraint' });
  await svc.refresh(false);
  const prefs = svc.items.filter((i) => i.kind === 'preference');
  ok(prefs.length === 1 && prefs[0].content === 'Use axios for every HTTP call' && prefs[0].importance === 9
     && prefs[0].category === 'constraint' && prefs[0].source === 'explicit',
     'E1 preference edited: new text, importance and category stored, source kept');
  ok(prefs[0].id !== a.id && !svc.items.some((i) => i.id === a.id), 'E2 old preference deleted, new id assigned');
  ok(msgs.some((m) => m.type === 'editResult' && m.ok) && msgs.some((m) => m.type === 'data' && m.highlightId === prefs[0].id),
     'E3 panel told the edit succeeded and the new card is highlighted');

  await p._edit({ id: d.id, content: 'Use PostgreSQL 16', rationale: 'JSONB and row-level security', importance: 6 });
  await svc.refresh(false);
  const decs = svc.items.filter((i) => i.kind === 'decision');
  ok(decs.length === 1 && decs[0].content === 'Use PostgreSQL 16' && decs[0].rationale === 'JSONB and row-level security',
     'E4 decision edited with a new reason');

  const before = JSON.stringify(svc.items.map((i) => i.id).sort());
  msgs.length = 0;
  await p._edit({ id: decs[0].id, content: 'x', rationale: '  ', importance: 6 });
  await p._edit({ id: prefs[0].id, content: '  ', importance: 5 });
  await p._edit({ id: prefs[0].id, content: 'ok', importance: 11 });
  await svc.refresh(false);
  ok(msgs.filter((m) => m.type === 'editResult' && !m.ok).length === 3 && JSON.stringify(svc.items.map((i) => i.id).sort()) === before,
     'E5 empty text, empty reason and importance 11 rejected, store unchanged');

  msgs.length = 0;
  await p._edit({ id: 'no-such-id', content: 'a', importance: 5 });
  ok(msgs[0] && msgs[0].ok === false, 'E6 unknown memory id rejected');

  const live = backend;
  backend = 'http://127.0.0.1:1';           // nothing listens here: storing the new version fails
  msgs.length = 0;
  await p._edit({ id: prefs[0].id, content: 'Changed while offline', importance: 5 });
  backend = live;
  await svc.refresh(false);
  ok(msgs.some((m) => m.type === 'editResult' && !m.ok && /unchanged/.test(m.error))
     && svc.items.some((i) => i.id === prefs[0].id && i.content === 'Use axios for every HTTP call'),
     'E7 backend unreachable: error shown, memory unchanged');

  console.log(`${n} checks, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
