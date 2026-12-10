// v0.4 F2/F3: check code against the developer's stored preferences with the benchmark's verifiers.
//
// The verifiers and the Node bridge are copies of the research instrument
// (the repository's top-level `verifiers/`, correct-on-held-out verifiers only), shipped in `verifiers/`. The bridge
// runs each verifier in a sandbox (no network, clock or file writes) and returns an outcome
// (SATISFIED / VIOLATED / NOT_APPLICABLE) with evidence: line, column, node kind, text.
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { MemoryItem } from '../types';

export interface LibraryRule {
  id: string;
  verifier_id: string;
  tier: string;
  title: string;
  rule_text: string;
  category: string;
  checks: string;
  module: string;
  sha256: string;
  /** which pieces of this verifier's evidence are violations: a regex on one evidence field */
  violation: { field: 'node_kind' | 'text'; pattern: string };
}

export interface Evidence { line: number; column: number; node_kind: string; text: string; violates: boolean }

export interface RuleResult {
  rule: LibraryRule;
  memory: MemoryItem;
  outcome: 'SATISFIED' | 'VIOLATED' | 'NOT_APPLICABLE' | 'ERROR';
  evidence: Evidence[];
  error?: string;
}

export interface CheckRun {
  malformed: { line: number; message: string }[] | null;
  results: RuleResult[];
  ms: number;
}

const LINKS_KEY = 'codiemind.ruleLinks';
const norm = (s: string) => s.toLowerCase().replace(/[`'".]/g, '').replace(/\s+/g, ' ').trim();

export class RuleChecker {
  readonly rules: LibraryRule[];
  private readonly dir: string;
  get verifierDir(): string { return this.dir; }

  constructor(extensionPath: string, private readonly state: vscode.Memento) {
    // the real path: Node's permission model checks resolved paths, so a symlinked install must not
    // grant one spelling and read through another
    this.dir = fs.realpathSync(path.join(extensionPath, 'verifiers'));
    const lib = JSON.parse(fs.readFileSync(path.join(this.dir, 'library.json'), 'utf8'));
    this.rules = lib.rules as LibraryRule[];
  }

  rule(id: string): LibraryRule | undefined { return this.rules.find(r => r.id === id); }

  /** Remember that a stored memory was added from the library rule `ruleId`. */
  async link(memoryId: string, ruleId: string): Promise<void> {
    const links = { ...this.state.get<Record<string, string>>(LINKS_KEY, {}) };
    links[memoryId] = ruleId;
    await this.state.update(LINKS_KEY, links);
  }

  /**
   * The library rule behind a memory: an explicit link (added from the library), or a memory
   * whose wording is exactly a library rule's title or original text.
   */
  ruleFor(m: MemoryItem): LibraryRule | undefined {
    const id = this.state.get<Record<string, string>>(LINKS_KEY, {})[m.id];
    if (id) { return this.rule(id); }
    const t = norm(m.content);
    return this.rules.find(r => norm(r.title) === t || norm(r.rule_text) === t);
  }

  /** Stored preferences that a verifier can check, with their rule. */
  checkable(memories: MemoryItem[]): { memory: MemoryItem; rule: LibraryRule }[] {
    const seen = new Set<string>();
    const out: { memory: MemoryItem; rule: LibraryRule }[] = [];
    for (const m of memories) {
      const r = m.kind === 'preference' ? this.ruleFor(m) : undefined;
      if (r && !seen.has(r.id)) { seen.add(r.id); out.push({ memory: m, rule: r }); }
    }
    return out;
  }

  /** Gate the code, then run every checkable preference's verifier on it. */
  async check(code: string, kind: 'ts' | 'tsx' | 'js' | 'jsx', memories: MemoryItem[]): Promise<CheckRun> {
    const t0 = Date.now();
    const targets = this.checkable(memories);
    const jobs: unknown[] = [{ op: 'gate', code, kind }];
    for (const { rule } of targets) {
      jobs.push({ op: 'verify', module: path.join(this.dir, rule.module), tier: rule.tier, code, kind });
    }
    const out = await this.bridge(jobs);
    const gate = out[0] as { ok: boolean; malformed: boolean; diagnostics: { line: number; message: string }[] };
    if (gate.malformed) {
      return { malformed: gate.diagnostics, results: [], ms: Date.now() - t0 };
    }
    const results: RuleResult[] = targets.map(({ memory, rule }, i) => {
      const r = out[i + 1] as { ok: boolean; outcome?: RuleResult['outcome']; evidence?: Omit<Evidence, 'violates'>[]; error?: string };
      if (!r.ok) { return { rule, memory, outcome: 'ERROR', evidence: [], error: r.error }; }
      const outcome = r.outcome ?? 'ERROR';
      // evidence lists every instance the verifier inspected; the rule's matcher picks the violating ones
      const re = new RegExp(rule.violation.pattern);
      const ev = (r.evidence ?? []).map(e => ({ ...e, violates: outcome === 'VIOLATED' && re.test(e[rule.violation.field]) }));
      return { rule, memory, outcome, evidence: ev };
    });
    return { malformed: null, results, ms: Date.now() - t0 };
  }

  /** Run the sandboxed bridge: `node --permission`, read-only access to the verifier folder. */
  private bridge(jobs: unknown[]): Promise<unknown[]> {
    return new Promise((resolve, reject) => {
      const args = ['--permission', `--allow-fs-read=${this.dir}${path.sep}*`, path.join(this.dir, 'bridge.js')];
      const p = spawn('node', args, { cwd: this.dir });
      let out = '';
      let err = '';
      p.stdout.on('data', d => { out += d; });
      p.stderr.on('data', d => { err += d; });
      p.on('error', e => reject(new Error(`Could not start Node for the verifiers (${e.message}). Node 22 or later must be on PATH.`)));
      p.on('close', code => {
        if (code !== 0) { reject(new Error(`Verifier bridge failed: ${err.slice(-500)}`)); return; }
        try { resolve(JSON.parse(out).results); } catch (e) { reject(new Error(`Verifier bridge returned bad output: ${String(e)}`)); }
      });
      p.stdin.end(JSON.stringify({ jobs }));
    });
  }
}

export function kindFor(languageId: string): 'ts' | 'tsx' | 'js' | 'jsx' | undefined {
  return ({ typescript: 'ts', typescriptreact: 'tsx', javascript: 'js', javascriptreact: 'jsx',
            ts: 'ts', tsx: 'tsx', js: 'js', jsx: 'jsx' } as Record<string, 'ts' | 'tsx' | 'js' | 'jsx'>)[languageId];
}
