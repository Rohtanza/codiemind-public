// v0.4 Code Memory: how source files are split into chunks.
// Run: npm run compile && node test/test_code_memory.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

// codeIndexer.js imports 'vscode' (for the indexer class); the chunkers do not use it
const origLoad = Module._load;
Module._load = function (req, ...rest) { return req === 'vscode' ? {} : origLoad.call(this, req, ...rest); };
const { chunkTypeScript, chunkPython } = require('../out/services/codeIndexer');
const ts = require(path.join(__dirname, '..', 'verifiers', 'node_modules', 'typescript'));

const TF = path.join(__dirname, 'fixtures', 'taskflow');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('  ok ' + name); };

t('a TypeScript service splits into one chunk per top-level declaration', () => {
  const code = fs.readFileSync(path.join(TF, 'services', 'taskService.ts'), 'utf8');
  const c = chunkTypeScript(ts, code, 'taskService.ts');
  assert.deepStrictEqual(c.map(x => `${x.kind} ${x.name}`), ['function createTask', 'function changeStatus', 'function sendOverdueReminders']);
  const cs = c.find(x => x.name === 'changeStatus');
  assert.strictEqual(cs.start, 10);
  assert.strictEqual(cs.end, 20);
  assert.ok(cs.text.startsWith('export async function changeStatus'));
});

t('interfaces, type aliases and plain consts are chunks; imports are not', () => {
  const c = chunkTypeScript(ts, fs.readFileSync(path.join(TF, 'models', 'task.ts'), 'utf8'), 'task.ts');
  assert.deepStrictEqual(c.map(x => `${x.kind} ${x.name}`), ['type TaskStatus', 'interface Task', 'interface Project']);
  const r = chunkTypeScript(ts, fs.readFileSync(path.join(TF, 'db', 'prisma.ts'), 'utf8'), 'prisma.ts');
  assert.deepStrictEqual(r.map(x => `${x.kind} ${x.name}`), ['const prisma']);
});

t('every TaskFlow file chunks without error and chunks stay within their file', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  let total = 0;
  for (const f of walk(TF).filter(f => f.endsWith('.ts') && !f.endsWith('.d.ts'))) {
    const code = fs.readFileSync(f, 'utf8');
    const lines = code.split('\n').length;
    for (const c of chunkTypeScript(ts, code, f)) {
      assert.ok(c.start >= 1 && c.end <= lines && c.start <= c.end, `${f}: ${c.name} lines ${c.start}-${c.end}`);
      assert.ok(code.includes(c.text));
      total++;
    }
  }
  assert.ok(total >= 25, `expected the project to give at least 25 chunks, got ${total}`);
});

t('Python splits on top-level def and class, decorators going with the declaration below them', () => {
  const py = `import os

def load(path):
    with open(path) as f:
        return f.read()


class Repo:
    def get(self, id):
        return id

@dataclass
class Task:
    id: str
`;
  const c = chunkPython(py);
  assert.deepStrictEqual(c.map(x => `${x.kind} ${x.name} ${x.start}-${x.end}`), ['function load 3-5', 'class Repo 8-10', 'class Task 12-14']);
});

console.log(`${n} passed`);
