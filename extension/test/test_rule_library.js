// v0.4 F2/F3: the rule library against every fixture of its verifiers.
//
// For each library rule, runs its (copied) verifier on all of its research fixtures (dev and
// held-out) through the extension's own bridge, and checks:
//   1. the copy is byte-identical to the frozen original (sha256 in library.json)
//   2. a VIOLATED fixture has at least one evidence item picked by the rule's violation matcher
//      (so Check File can always point at a line)
//   3. a SATISFIED or NOT_APPLICABLE fixture has none
// Run: node test/test_rule_library.js   (from codiemind/extension; needs verifiers/node_modules)
'use strict';
const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const EXT = path.resolve(__dirname, '..');
const DIR = path.join(EXT, 'verifiers');
const FIX = path.resolve(EXT, '..', 'verifiers', 'fixtures');
const lib = JSON.parse(fs.readFileSync(path.join(DIR, 'library.json'), 'utf8')).rules;

let failures = 0;
let checked = 0;
const fail = (m) => { failures++; console.log('  FAIL ' + m); };

const jobs = [];
const meta = [];
for (const r of lib) {
  const mod = path.join(DIR, r.module);
  const sha = crypto.createHash('sha256').update(fs.readFileSync(mod, 'utf8')).digest('hex');
  if (sha !== r.sha256) { fail(`${r.id}: copied verifier differs from the frozen original`); }
  for (const split of ['dev', 'heldout']) {
    const d = path.join(FIX, r.id, split);
    if (!fs.existsSync(d)) { continue; }
    for (const f of fs.readdirSync(d).filter(x => /\.(ts|tsx|js|jsx)$/.test(x))) {
      const kind = path.extname(f).slice(1);
      jobs.push({ op: 'verify', module: mod, tier: r.tier, code: fs.readFileSync(path.join(d, f), 'utf8'), kind });
      meta.push({ rule: r, file: `${r.id}/${split}/${f}` });
    }
  }
}

const p = spawnSync('node', ['--permission', `--allow-fs-read=${DIR}${path.sep}*`, path.join(DIR, 'bridge.js')],
  { input: JSON.stringify({ jobs }), cwd: DIR, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (p.status !== 0) { console.log(p.stderr); process.exit(2); }
const results = JSON.parse(p.stdout).results;

const counts = { SATISFIED: 0, VIOLATED: 0, NOT_APPLICABLE: 0 };
results.forEach((res, i) => {
  const { rule, file } = meta[i];
  checked++;
  if (!res.ok) { fail(`${file}: ${res.error}`); return; }
  counts[res.outcome] = (counts[res.outcome] || 0) + 1;
  const re = new RegExp(rule.violation.pattern);
  const picked = res.evidence.filter(e => re.test(e[rule.violation.field]));
  if (res.outcome === 'VIOLATED' && picked.length === 0) { fail(`${file}: VIOLATED but the matcher picks no line`); }
  if (res.outcome !== 'VIOLATED' && picked.length > 0) {
    fail(`${file}: ${res.outcome} but the matcher picks ${picked.length} (${picked[0].node_kind} | ${picked[0].text.slice(0, 50)})`);
  }
});

console.log(`${lib.length} rules, ${checked} fixtures (${counts.VIOLATED} violated, ${counts.SATISFIED} satisfied, `
  + `${counts.NOT_APPLICABLE} not applicable): ${failures} failed`);
process.exit(failures ? 1 : 0);
