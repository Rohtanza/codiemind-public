#!/usr/bin/env python3
"""Mapping audit: agreement and result (PROTOCOL.md §6). Pre-registered before any sheet was filled.

Inputs: sheets/rater1.csv, sheets/rater2.csv (independent, locked), sheets/adjudication.csv (consensus
on every item where the raters' Q1 or Q2 differ). Outputs out/agreement.md and out/agreement.json, and
with --stage6 the descriptive benchmark re-analysis on faithful-only rules in out/stage6_faithful_only/.

  A1 validity   every item present once in each sheet, codes in the allowed sets, comment given for
                every Q1 other than F; adjudication filled exactly where needed. Exit 1 otherwise.
  A2 agreement  Q1 binary (F vs not F): percent agreement, Cohen's kappa with a 95% bootstrap CI over
                items (10,000 resamples, seed 20261110), PABAK. Q1 five codes: percent agreement and
                Cohen's kappa. Q2: percent agreement and Cohen's kappa.
  A3 result     faithful count per rater and after adjudication, by tier; the non-faithful items with
                their code and reason. The 45 verifiers are the whole population, so counts are exact.
  A4 stage6     (--stage6) `harness/analyze.py` run on the three primary run
                files restricted to adjudicated-faithful rules. Descriptive only; the primary result stands.
Usage: python3 mapping_audit/agreement.py [--sheets DIR] [--stage6]
"""
from __future__ import annotations

import argparse
import csv
import json
import pathlib
import random
import subprocess
import sys
from collections import Counter

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
Q1 = ("F", "N", "B", "X", "U")
Q2 = ("Y", "N", "U")
Q3 = ("1", "2", "3")
SEED = 20261110
MODELS = ("gpt-4o-mini-2024-07-18", "qwen.qwen3-coder-30b-a3b-instruct", "deepseek.v3.2")


def read_csv(p: pathlib.Path) -> list[dict]:
    with open(p, newline="", encoding="utf-8") as f:
        return [{k: (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f)]


def kappa(a: list[str], b: list[str]) -> float | None:
    n = len(a)
    po = sum(x == y for x, y in zip(a, b)) / n
    ca, cb = Counter(a), Counter(b)
    pe = sum(ca[k] * cb[k] for k in set(a) | set(b)) / n / n
    return None if pe == 1 else (po - pe) / (1 - pe)


def boot_kappa(a, b, rng, reps=10000):
    n, ks = len(a), []
    for _ in range(reps):
        idx = [rng.randrange(n) for _ in range(n)]
        k = kappa([a[i] for i in idx], [b[i] for i in idx])
        if k is not None:
            ks.append(k)
    ks.sort()
    return (ks[int(0.025 * len(ks))], ks[int(0.975 * len(ks)) - 1]) if ks else (None, None)


def f3(x):
    return "n/a" if x is None else f"{x:.3f}"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sheets", type=pathlib.Path, default=HERE / "sheets")
    ap.add_argument("--out", type=pathlib.Path, default=HERE / "out")
    ap.add_argument("--stage6", action="store_true")
    a = ap.parse_args()
    key = {r["item"]: r for r in read_csv(HERE / "packet" / "item_key.csv")}
    r1 = {r["item"]: r for r in read_csv(a.sheets / "rater1.csv")}
    r2 = {r["item"]: r for r in read_csv(a.sheets / "rater2.csv")}
    adj = {r["item"]: r for r in read_csv(a.sheets / "adjudication.csv")}
    errs = []
    for name, s in (("rater1", r1), ("rater2", r2)):
        if set(s) != set(key):
            errs.append(f"{name}: items differ from the key (missing {sorted(set(key) - set(s))[:5]}, extra {sorted(set(s) - set(key))[:5]})")
        for it, r in s.items():
            if r["rule_id"] != key.get(it, {}).get("rule_id"):
                errs.append(f"{name} {it}: rule_id {r['rule_id']} does not match the key")
            if r["Q1_mapping"] not in Q1 or r["Q2_examples"] not in Q2 or r["Q3_confidence"] not in Q3:
                errs.append(f"{name} {it}: code outside the allowed set ({r['Q1_mapping']!r}, {r['Q2_examples']!r}, {r['Q3_confidence']!r})")
            if r["Q1_mapping"] not in ("F", "") and not r["comment"]:
                errs.append(f"{name} {it}: Q1 {r['Q1_mapping']} needs a comment")
    items = sorted(key)
    if not errs:
        for it in items:
            need = r1[it]["Q1_mapping"] != r2[it]["Q1_mapping"] or r1[it]["Q2_examples"] != r2[it]["Q2_examples"]
            j = adj.get(it, {})
            has = bool(j.get("Q1_agreed") or j.get("Q2_agreed"))
            if need and (j.get("Q1_agreed") not in Q1 or j.get("Q2_agreed") not in Q2 or not j.get("reason")):
                errs.append(f"adjudication {it}: raters differ, needs Q1_agreed, Q2_agreed and reason")
            if not need and has:
                errs.append(f"adjudication {it}: raters agree, must be left blank")
    if errs:
        print("A1 validity FAILED:\n" + "\n".join("- " + e for e in errs[:40]))
        return 1

    final = {}
    for it in items:
        need = r1[it]["Q1_mapping"] != r2[it]["Q1_mapping"] or r1[it]["Q2_examples"] != r2[it]["Q2_examples"]
        final[it] = ((adj[it]["Q1_agreed"], adj[it]["Q2_agreed"]) if need else (r1[it]["Q1_mapping"], r1[it]["Q2_examples"]))
    q1a = [r1[i]["Q1_mapping"] for i in items]
    q1b = [r2[i]["Q1_mapping"] for i in items]
    bina = ["F" if x == "F" else "notF" for x in q1a]
    binb = ["F" if x == "F" else "notF" for x in q1b]
    q2a = [r1[i]["Q2_examples"] for i in items]
    q2b = [r2[i]["Q2_examples"] for i in items]
    n = len(items)
    po_bin = sum(x == y for x, y in zip(bina, binb)) / n
    k_bin = kappa(bina, binb)
    lo, hi = boot_kappa(bina, binb, random.Random(SEED))
    J = {"n_items": n,
         "q1_binary": {"percent_agreement": po_bin, "kappa": k_bin, "kappa_ci95": [lo, hi], "pabak": 2 * po_bin - 1},
         "q1_five": {"percent_agreement": sum(x == y for x, y in zip(q1a, q1b)) / n, "kappa": kappa(q1a, q1b)},
         "q2": {"percent_agreement": sum(x == y for x, y in zip(q2a, q2b)) / n, "kappa": kappa(q2a, q2b)},
         "faithful": {"rater1": bina.count("F"), "rater2": binb.count("F"),
                      "adjudicated": sum(final[i][0] == "F" for i in items)},
         "q1_codes": {"rater1": dict(Counter(q1a)), "rater2": dict(Counter(q1b)),
                      "adjudicated": dict(Counter(final[i][0] for i in items))},
         "q2_adjudicated": dict(Counter(final[i][1] for i in items)),
         "adjudicated_items": sum(r1[i]["Q1_mapping"] != r2[i]["Q1_mapping"] or r1[i]["Q2_examples"] != r2[i]["Q2_examples"]
                                  for i in items),
         "not_faithful": [{"item": i, "rule_id": key[i]["rule_id"], "tier": key[i]["tier"], "code": final[i][0],
                           "reason": adj.get(i, {}).get("reason") or f"{r1[i]['comment']} / {r2[i]['comment']}"}
                          for i in items if final[i][0] != "F"]}
    by_tier = {}
    for t in sorted({key[i]["tier"] for i in items}):
        its = [i for i in items if key[i]["tier"] == t]
        by_tier[t] = {"items": len(its), "faithful": sum(final[i][0] == "F" for i in its)}
    J["by_tier"] = by_tier
    L = ["# Mapping audit: agreement and result", "",
         "Generated by `o9_mapping_audit/code/agreement.py` (pre-registered in `PROTOCOL.md`). Two raters, "
         f"independent and blind, {n} benchmark verifiers (the whole population). A1 validity checks passed.", "",
         "## Agreement (before adjudication)", "",
         "| measure | percent agreement | Cohen's kappa | other |", "|---|---:|---:|---|",
         f"| Q1 faithful vs not (primary) | {100 * po_bin:.1f}% | {f3(k_bin)} [{f3(lo)}, {f3(hi)}] | PABAK {f3(2 * po_bin - 1)} |",
         f"| Q1 five codes | {100 * J['q1_five']['percent_agreement']:.1f}% | {f3(J['q1_five']['kappa'])} | |",
         f"| Q2 examples correct | {100 * J['q2']['percent_agreement']:.1f}% | {f3(J['q2']['kappa'])} | |", "",
         "## Result", "",
         "| | rater 1 | rater 2 | adjudicated |", "|---|---:|---:|---:|",
         f"| faithful (F) | {J['faithful']['rater1']} / {n} | {J['faithful']['rater2']} / {n} | {J['faithful']['adjudicated']} / {n} |"]
    for c in Q1[1:]:
        L.append(f"| {c} | {J['q1_codes']['rater1'].get(c, 0)} | {J['q1_codes']['rater2'].get(c, 0)} | {J['q1_codes']['adjudicated'].get(c, 0)} |")
    L += ["", f"Q2 after adjudication: " + ", ".join(f"{k} {v}" for k, v in sorted(J["q2_adjudicated"].items())) + ".", "",
          "| tier | items | faithful (adjudicated) |", "|---|---:|---:|"]
    L += [f"| {t} | {v['items']} | {v['faithful']} |" for t, v in by_tier.items()]
    L += ["", "## Items not judged faithful (adjudicated)", "", "| item | rule | tier | code | reason |", "|---|---|---|---|---|"]
    L += [f"| {x['item']} | {x['rule_id']} | {x['tier']} | {x['code']} | {x['reason'].replace('|', '/')} |" for x in J["not_faithful"]] or ["| none | | | | |"]

    a.out.mkdir(parents=True, exist_ok=True)
    if a.stage6:
        keep = {key[i]["rule_id"] for i in items if final[i][0] == "F"}
        d = a.out / "stage6_faithful_only"
        d.mkdir(exist_ok=True)
        files = []
        for m in MODELS:
            src = ROOT / "harness" / "runs" / f"{m}.jsonl"
            rows = [x for x in src.read_text(encoding="utf-8").splitlines() if x.strip() and json.loads(x)["rule_id"] in keep]
            p = d / f"{m}.jsonl"
            p.write_text("\n".join(rows) + "\n", encoding="utf-8")
            files.append(str(p))
        subprocess.run([sys.executable, str(ROOT / "harness" / "analyze.py"), *files, "--outdir", str(d)],
                       check=True, stdout=subprocess.DEVNULL)
        for p in files:  # the filtered copies are derivable; keep only the analysis output
            pathlib.Path(p).unlink()
        L += ["", "## Benchmark on faithful-only rules (descriptive, A4)", "",
              f"The frozen analysis script re-run on the primary run records of the {len(keep)} adjudicated-faithful rules: "
              "`out/stage6_faithful_only/results.md`. The primary result stands as recorded."]
    (a.out / "agreement.md").write_text("\n".join(L) + "\n", encoding="utf-8")
    (a.out / "agreement.json").write_text(json.dumps(J, indent=1), encoding="utf-8")
    print("\n".join(L))
    return 0


if __name__ == "__main__":
    sys.exit(main())
