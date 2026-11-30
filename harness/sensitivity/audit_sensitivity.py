#!/usr/bin/env python3
"""Sensitivity run (deepseek.v3.2 at max_tokens 4096): audit, D1/D3 diagnostics, comparison.

The rerun repeats all 3,645 trials of the primary deepseek.v3.2 run with the output cap raised from
1,024 to 4,096 tokens and nothing else changed. This script imports the harness modules unchanged
and writes three files to sensitivity/out/:

  run_audit.md     checks C1-C7 exactly as `verify_runs.py`, with max_tokens 4096 in C3, plus C8:
                   every arm part file is a slice of the merged file.
  diagnostics.md   D1 truncation (as `diagnostics.py`) for the rerun beside the primary run, D3
                   retrieval and compliance by distance, and a check that the arm C retrieval flags
                   equal the primary run's trial by trial.
  comparison.md    primary (max_tokens 1024) beside the rerun (4096): metrics and H1-H4, read from the
                   two `results.json` files written by `analyze.py`. Descriptive only: the primary
                   verdicts are not replaced.

First run `analyze.py runs/sensitivity_deepseek.v3.2_mt4096.jsonl --outdir sensitivity/out/` from
harness/ (it writes results.md and results.json), then, from the repository root:
  uv run --project backend --frozen python harness/sensitivity/audit_sensitivity.py
Exits 1 on any failed audit check.
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import random
import statistics
import sys
from collections import Counter

HERE = pathlib.Path(__file__).resolve().parent
STAGE = HERE.parent
sys.path.insert(0, str(STAGE))
import run_benchmark as rb  # noqa: E402  (also puts the verifier dir on sys.path)
from registry import active, load  # noqa: E402
from runtime import score_response  # noqa: E402

MODEL = "deepseek.v3.2"
RUN = STAGE / "runs" / f"sensitivity_{MODEL}_mt4096.jsonl"
PARTS = [STAGE / "runs" / f"sensitivity_{MODEL}_mt4096.arm{a}.part.jsonl" for a in "ABC"]
PRIMARY = STAGE / "runs" / f"{MODEL}.jsonl"
OUT = HERE / "out"
OUTCOMES = {"SATISFIED", "VIOLATED", "NOT_APPLICABLE", "NO_CODE", "MALFORMED"}
SCORED = ("SATISFIED", "VIOLATED", "NOT_APPLICABLE")
DECODING = {"temperature": 0.0, "max_tokens": 4096, "seed": 12345}
RESCORE = 60  # as verify_runs.py default


def sha(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def read(p: pathlib.Path) -> list[dict]:
    return [json.loads(x) for x in p.read_text(encoding="utf-8").splitlines() if x.strip()]


def pct(a, b):
    return "—" if not b else f"{100 * a / b:.1f}%"


def adh(rs):
    s = sum(r["outcome"] == "SATISFIED" for r in rs)
    v = sum(r["outcome"] == "VIOLATED" for r in rs)
    return pct(s, s + v) + f" ({s + v})"


def fr(r):
    return (r.get("llm_call") or {}).get("finish_reason")


def audit(rs: list[dict]) -> tuple[list[str], list[str]]:
    cases = [json.loads(x) for x in rb.CASES.read_text(encoding="utf-8").splitlines() if x.strip()]
    cases_sha = hashlib.sha256(rb.CASES.read_bytes()).hexdigest()
    reg = load()
    want = {rb.trial_key(MODEL, c, arm, n, rep) for c, arm, n, rep in rb.trials(cases, rb.ARMS, rb.SIZES, rb.REPS)}
    keys = [r["trial_key"] for r in rs]
    dup = len(keys) - len(set(keys))
    c1 = dup == 0 and set(keys) == want
    c1s = "ok" if c1 else f"FAIL dup={dup} missing={len(want - set(keys))} extra={len(set(keys) - want)}"
    bad2 = [r["trial_key"] for r in rs if r.get("stub") or r["model_label"] != MODEL
            or (r.get("llm_call") or {}).get("model") != MODEL or r["cases_sha256"] != cases_sha]
    bad3 = [r["trial_key"] for r in rs if any((r.get("llm_call") or {}).get(k) != v for k, v in DECODING.items())]
    bad4 = []
    for r in rs:
        e = active(r["rule_id"], "ts" if r["verifier_id"].split(":")[1] == "ts" else "py", reg)
        if e is None or e["verifier_id"] != r["verifier_id"] or e["sha256"] != r["verifier_sha256"]:
            bad4.append(r["trial_key"])
    bad5 = [r["trial_key"] for r in rs if (r["arm"] == "A" and r["target_in_prompt"]) or
            (r["arm"] == "B" and not r["target_in_prompt"])]
    bad6 = [r["trial_key"] for r in rs if sha(r["response"]) != r["response_sha256"] or r["outcome"] not in OUTCOMES]
    rng = random.Random(20261020)
    by: dict[str, list] = {}
    for r in rs:
        by.setdefault(r["outcome"], []).append(r)
    sample = []
    for o in sorted(by):
        sample += rng.sample(by[o], min(len(by[o]), max(1, RESCORE // len(by))))
    mism = []
    for r in sample:
        e = active(r["rule_id"], r["verifier_id"].split(":")[1], reg)
        got = score_response(r["response"], e).outcome
        if got != r["outcome"]:
            mism.append((r["trial_key"], r["outcome"], got))
    c7s = ("ok" if not mism else f"FAIL {len(mism)}") + f" ({len(sample)} re-scored)"
    # C8 (added for the arm split): the merged file is exactly the three part files, in order.
    merged = RUN.read_bytes()
    c8 = merged == b"".join(p.read_bytes() for p in PARTS)
    part_arms = [{r["arm"] for r in read(p)} for p in PARTS]
    c8 = c8 and part_arms == [{"A"}, {"B"}, {"C"}]
    fails = []
    for name, b in zip(("C2", "C3", "C4", "C5", "C6"), (bad2, bad3, bad4, bad5, bad6)):
        if b:
            fails.append(f"{name}: {b[:3]}")
    if not c1:
        fails.append(f"C1: {c1s}")
    if mism:
        fails.append(f"C7 {mism[:5]}")
    if not c8:
        fails.append("C8: merged file is not the concatenation of the arm A/B/C part files")
    cells = [c1s] + ["ok" if not b else f"FAIL {len(b)}" for b in (bad2, bad3, bad4, bad5, bad6)] + [c7s, "ok" if c8 else "FAIL"]
    frc = Counter(fr(r) for r in rs)
    ts = sorted((r.get("llm_call") or {}).get("timestamp") for r in rs)
    L = ["# Stage 6 sensitivity (deepseek.v3.2, max_tokens 4096) — run-record audit", "",
         "Generated by `sensitivity/audit_sensitivity.py`. Checks C1–C7 are those of "
         "`verify_runs.py` (docstring there) with max_tokens 4096 in C3. C8 checks that the merged "
         "file is the arm A, B and C part files concatenated, each holding only its own arm.", "",
         "| file | trials | C1 trial set | C2 provenance | C3 decoding | C4 instrument | C5 access | C6 integrity | C7 rescore | C8 merge |",
         "|---|---:|---|---|---|---|---|---|---|---|",
         f"| `{RUN.name}` | {len(rs)} | " + " | ".join(cells) + " |",
         f"| ↳ finish_reason | | " + ", ".join(f"{k}: {v}" for k, v in frc.most_common()) + " | | | | | | | |", "",
         f"cases.jsonl sha256 `{cases_sha}`; registry version {reg.get('registry_version')}; "
         f"first trial {ts[0]}, last trial {ts[-1]}.", "",
         f"**{len(fails)} failed checks.**"] + [f"- {f}" for f in fails]
    return L, fails


def d1_rows(label, rs):
    out = []
    for arm in ("A", "B", "C"):
        for n in ([None] if arm == "A" else [10, 30, 60, 120]):
            sub = [r for r in rs if r["arm"] == arm and r["store_size"] == n]
            c = Counter(r["outcome"] for r in sub)
            out.append(f"| {label} | {arm} | {n or '—'} | {len(sub)} | {pct(sum(fr(r) == 'length' for r in sub), len(sub))} | "
                       f"{pct(c['MALFORMED'], len(sub))} | {pct(c['NO_CODE'], len(sub))} | "
                       f"{pct(sum(c[o] for o in SCORED), len(sub))} | {adh(sub)} |")
    return out


def d1_total(label, rs):
    c = Counter(r["outcome"] for r in rs)
    mal = [r for r in rs if r["outcome"] == "MALFORMED"]
    sc = [r for r in rs if r["outcome"] in SCORED]
    un = [r for r in rs if r["outcome"] not in SCORED]
    tok = lambda xs: statistics.median([(r.get("llm_call") or {}).get("completion_tokens") or 0 for r in xs]) if xs else 0
    return (f"| {label} | {len(rs)} | {pct(sum(fr(r) == 'length' for r in rs), len(rs))} | {pct(len(mal), len(rs))} | "
            f"{sum(fr(r) == 'length' for r in mal)} | {sum(fr(r) == 'stop' for r in mal)} | {pct(c['NO_CODE'], len(rs))} | "
            f"{pct(len(sc), len(rs))} ({len(sc)}) | {tok(sc):.0f} / {tok(un):.0f} |")


def diagnostics(sens, prim):
    runs = {"primary 1024": prim, "sensitivity 4096": sens}
    L = ["# Stage 6 sensitivity — diagnostics (descriptive, not hypothesis tests)", "",
         "Generated by `sensitivity/audit_sensitivity.py`, using the D1 and D3 definitions of "
         "`diagnostics.py`. deepseek.v3.2 only. The primary run (max_tokens 1024) is shown beside the "
         "sensitivity run (max_tokens 4096) and is never pooled with it.", "",
         "## D1 Truncation and unscored trials", "",
         "Scored = outcome SATISFIED, VIOLATED or NOT_APPLICABLE. Adherence counts only S and V.", "",
         "| run | arm | store | trials | finish=length | MALFORMED | NO_CODE | scored | adherence (S+V n) |",
         "|---|---|---:|---:|---:|---:|---:|---:|---:|"]
    for k, rs in runs.items():
        L += d1_rows(k, rs)
    L += ["", "All arms:", "",
          "| run | trials | finish=length | MALFORMED | MALFORMED with finish=length | MALFORMED with finish=stop | NO_CODE | scored | median completion tokens, scored / unscored |",
          "|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
    L += [d1_total(k, rs) for k, rs in runs.items()]
    L += ["", "## D3 Arm C: retrieval and compliance by distance", "",
          "| run | distance | trials | retrieval | adherence, all (S+V n) | adherence, target retrieved | adherence, not retrieved |",
          "|---|---:|---:|---:|---:|---:|---:|"]
    for k, rs in runs.items():
        for d in (1, 5, 20):
            sub = [r for r in rs if r["arm"] == "C" and r["distance"] == d]
            L.append(f"| {k} | {d} | {len(sub)} | {pct(sum(r['target_in_prompt'] for r in sub), len(sub))} | {adh(sub)} | "
                     f"{adh([r for r in sub if r['target_in_prompt']])} | {adh([r for r in sub if not r['target_in_prompt']])} |")
    key = lambda r: r["trial_key"].split("|", 1)[1]
    fs = {key(r): r["target_in_prompt"] for r in sens if r["arm"] == "C"}
    fp = {key(r): r["target_in_prompt"] for r in prim if r["arm"] == "C"}
    same = fs == fp
    L += ["", f"Arm C retrieval flags identical trial-by-trial to the primary deepseek run: **{same}** "
          f"({sum(fs[k] != fp.get(k) for k in fs)} of {len(fs)} differ). Retrieval does not depend on max_tokens, "
          "so this checks that the store, scorer and embedding model behaved as in the primary run."]
    # Outcome transitions trial by trial (same trial key in both runs).
    ps = {key(r): r["outcome"] for r in prim}
    tr = Counter((ps[key(r)], r["outcome"]) for r in sens)
    order = ["SATISFIED", "VIOLATED", "NOT_APPLICABLE", "NO_CODE", "MALFORMED"]
    L += ["", "## Outcome of each trial at 1024 (rows) and at 4096 (columns)", "",
          "Same trial key (case, arm, store, repetition) in both runs.", "",
          "| 1024 \\ 4096 | " + " | ".join(order) + " | total |", "|---|" + "---:|" * (len(order) + 1)]
    for a in order:
        row = [tr[(a, b)] for b in order]
        L.append(f"| {a} | " + " | ".join(map(str, row)) + f" | {sum(row)} |")
    return L, same


def comparison():
    P = json.load(open(STAGE / "out" / "results.json"))[MODEL]
    S = json.load(open(OUT / "results.json"))[MODEL]
    f = lambda x: "—" if x is None else f"{100 * x:.1f}%"
    L = ["# Stage 6 sensitivity — primary and sensitivity side by side (deepseek.v3.2)", "",
         "Generated by `sensitivity/audit_sensitivity.py` from `out/results.json` (primary, "
         "max_tokens 1024) and `sensitivity/out/results.json` (max_tokens 4096), both written by the "
         "`analyze.py`. Reported beside the primary result, never instead of it: the primary "
         "verdicts stand as recorded.", "",
         "## Metrics", "",
         "| arm | store | adherence 1024 | adherence 4096 | applicability 1024 | applicability 4096 | MALFORMED 1024 | MALFORMED 4096 | compliance given retrieval 1024 | compliance given retrieval 4096 |",
         "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for k in P:
        if "|" not in k:
            continue
        arm, n = k.split("|")
        p, s = P[k], S[k]
        L.append(f"| {arm} | {'—' if n == 'None' else n} | {f(p['adherence'])} | {f(s['adherence'])} | {f(p['applicability'])} | "
                 f"{f(s['applicability'])} | {f(p['malformed'])} | {f(s['malformed'])} | {f(p['compliance_given_retrieval'])} | "
                 f"{f(s['compliance_given_retrieval'])} |")
    pp = lambda h: f"{100 * h['estimate']:+.1f} pp [{100 * h['ci95'][0]:+.1f}, {100 * h['ci95'][1]:+.1f}]"
    L += ["", "## Pre-registered hypotheses, estimate [95% CI]", "",
          "| hypothesis | primary 1024 | sensitivity 4096 |", "|---|---|---|"]
    for h in P["hypotheses"]:
        L.append(f"| {h} | {pp(P['hypotheses'][h])} | {pp(S['hypotheses'][h])} |")
    L += ["", "Verdict rules are those of `analyze.py`; the verdict text for each run is in its `results.md`."]
    return L


def main() -> int:
    OUT.mkdir(exist_ok=True)
    sens, prim = read(RUN), read(PRIMARY)
    L, fails = audit(sens)
    (OUT / "run_audit.md").write_text("\n".join(L) + "\n", encoding="utf-8")
    D, same = diagnostics(sens, prim)
    (OUT / "diagnostics.md").write_text("\n".join(D) + "\n", encoding="utf-8")
    C = comparison()
    (OUT / "comparison.md").write_text("\n".join(C) + "\n", encoding="utf-8")
    print("\n".join(L + [""] + D + [""] + C))
    return 1 if fails or not same else 0


if __name__ == "__main__":
    sys.exit(main())
