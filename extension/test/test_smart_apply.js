// v0.4 F8: planning how a reply's code block is applied to a file.
// Run: npm run compile && node test/test_smart_apply.js
'use strict';
const assert = require('assert');
const path = require('path');
const { planApply } = require('../out/services/smartApply');

const DIR = path.join(__dirname, '..', 'verifiers');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('  ok ' + name); };

const FILE = `import { Task } from '../models/task';
import { findTaskById } from '../repositories/taskRepository';

/** Create a task. */
export const createTask = async (title: string): Promise<Task> => {
  return insert(title);
};

export async function changeStatus(id: string) {
  const task = await findTaskById(id);
  if (task) {
    console.log('changing', id);
  }
  return task;
}

export const countTasks = (tasks: Task[]): number => tasks.length;
`;

t('a redefined function replaces the old one; the rest of the file is untouched', () => {
  const block = `export const changeStatus = async (id: string): Promise<Task | null> => {
  const task = await findTaskById(id);
  if (!task) {
    return null;
  }
  logger.info({ id }, 'changing');
  return task;
};`;
  const p = planApply(DIR, FILE, block, null, 0);
  assert.strictEqual(p.mode, 'declarations');
  assert.deepStrictEqual(p.replaced, ['changeStatus']);
  assert.ok(!p.text.includes('export async function changeStatus'));
  assert.ok(p.text.includes("logger.info({ id }, 'changing');"));
  assert.ok(p.text.includes('/** Create a task. */\nexport const createTask'), 'other declarations and their comments stay');
  assert.ok(p.text.includes('export const countTasks'));
  assert.strictEqual(p.text.split('changeStatus').length - 1, 1, 'exactly one definition');
});

t('a replacement without export keeps the export of the declaration it replaces', () => {
  const p = planApply(DIR, FILE, 'const changeStatus = async (id: string) => null;', null, 0);
  assert.ok(p.text.includes('export const changeStatus = async (id: string) => null;'));
  const q = planApply(DIR, FILE, '/** Count. */\nconst countTasks = (tasks: Task[]): number => 0;', null, 0);
  assert.ok(q.text.includes('/** Count. */\nexport const countTasks'));
});

t('new declarations are appended and missing imports added after the last import', () => {
  const block = `import { logger } from '../utils/logger';

export const countTasks = (tasks: Task[]): number => tasks.filter(Boolean).length;

export const archiveTask = async (id: string): Promise<void> => {
  logger.info({ id }, 'archived');
};`;
  const p = planApply(DIR, FILE, block, null, 0);
  assert.deepStrictEqual(p.replaced, ['countTasks']);
  assert.deepStrictEqual(p.added, ['archiveTask', "import '../utils/logger'"]);
  assert.ok(p.text.includes("import { findTaskById } from '../repositories/taskRepository';\nimport { logger } from '../utils/logger';"));
  assert.ok(p.text.trimEnd().endsWith("logger.info({ id }, 'archived');\n};"));
  assert.ok(p.text.includes('tasks.filter(Boolean).length'));
});

t('an import of names the file already imports (from a made-up path) is skipped', () => {
  const block = `import { findTaskById } from './taskHelpers';
import { logger } from '../utils/logger';
export const countTasks = (tasks: Task[]): number => 0;`;
  const p = planApply(DIR, FILE, block, null, 0);
  assert.ok(!p.text.includes('./taskHelpers'), 'findTaskById is already imported from the repository');
  assert.ok(p.text.includes("import { logger } from '../utils/logger';"), 'a new name is still imported');
});

t('an import the file already has is not duplicated', () => {
  const block = `import { Task } from '../models/task';
export const countTasks = (tasks: Task[]): number => 0;`;
  const p = planApply(DIR, FILE, block, null, 0);
  assert.strictEqual(p.text.split("from '../models/task'").length - 1, 1);
});

t('code that declares nothing the file has goes into the selection', () => {
  const block = 'const total = tasks.length;';
  const start = FILE.indexOf("console.log('changing', id);");
  const end = start + "console.log('changing', id);".length;
  const p = planApply(DIR, FILE, block, { start, end }, start);
  assert.strictEqual(p.mode, 'selection');
  assert.ok(p.text.includes('    const total = tasks.length;\n  }'));
  assert.ok(!p.text.includes("console.log('changing'"));
});

t('without a selection it is inserted at the cursor', () => {
  const p = planApply(DIR, FILE, '// note\n', null, 0);
  assert.strictEqual(p.mode, 'cursor');
  assert.ok(p.text.startsWith('// note\nimport { Task }'));
});

t('a block of brand-new declarations only (no overlap) goes to the cursor, not merged', () => {
  const p = planApply(DIR, FILE, 'export const isDone = (x: Task): boolean => true;\n', null, FILE.length);
  assert.strictEqual(p.mode, 'cursor');
  assert.ok(p.text.endsWith('export const isDone = (x: Task): boolean => true;\n'));
});

console.log(`${n} passed`);
