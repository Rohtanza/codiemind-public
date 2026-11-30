#!/usr/bin/env python3
"""Mapping audit: build the rater packet and the blank audit sheets (PROTOCOL.md §3).

Reads only the frozen inputs: the benchmark case set (rule text and verifier id for the 45 benchmark
rules) and the verifier fixtures (governed construct, interpretation, dev fixtures). It never reads
fixture outcomes or benchmark results, which the raters must not see.

Writes:
  packet/packet.md            3 practice items (P1-P3), then the 45 audit items (A01-A45) in a seeded order
  sheets/rater1.csv           blank sheet, rater 1
  sheets/rater2.csv           blank sheet, rater 2
  sheets/adjudication.csv     blank, filled only after both sheets are locked
  packet/item_key.csv         item id -> rule id, verifier id, tier (raters may see it; it holds no outcome)
Deterministic: same inputs, same files.  Usage: python3 mapping_audit/build_packet.py
"""
from __future__ import annotations

import csv
import json
import pathlib
import random
import re

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
CASES = ROOT / "benchmark" / "cases.jsonl"
VER = ROOT / "verifiers"
SEED = 20261110
PRACTICE = ("R11_35", "R38_129", "R8_15")  # verifiers not used by the benchmark; practice only, not scored
SHEET_COLS = ["item", "rule_id", "Q1_mapping", "Q2_examples", "Q3_confidence", "comment"]


def rule_text_from_header(rule_id: str) -> str:
    path = next(VER.glob(f"t*/{rule_id}.ts.v1.js"))
    head = path.read_text(encoding="utf-8").split("\n// Governed construct")[0]
    text = " ".join(line[3:].strip() for line in head.splitlines() if line.startswith("//"))
    m = re.search(r'\(T\d\): "(.*)"\s*$', text, re.S)
    return m.group(1) if m else text


def fixture(rule_id: str, fid: str) -> tuple[str, str]:
    fx = json.loads((VER / "fixtures" / rule_id / "fixtures.json").read_text(encoding="utf-8"))
    e = next(x for x in fx["fixtures"] if x["id"] == fid and x["set"] == "dev")
    return e["expected"], (VER / "fixtures" / rule_id / e["file"]).read_text(encoding="utf-8").rstrip()


def item_md(item: str, rule_id: str, tier: str, rule: str) -> list[str]:
    fx = json.loads((VER / "fixtures" / rule_id / "fixtures.json").read_text(encoding="utf-8"))
    out = [f"## {item}", "", f"**Rule (developer's text, verbatim):** {rule}", "",
           f"**What the checker looks at (governed construct):** {fx['governed_construct']}", "",
           f"**How the checker decides (interpretation):** {fx['interpretation']}", ""]
    for fid in ("pos_01", "neg_01"):
        exp, code = fixture(rule_id, fid)
        out += [f"**Example the checker labels {exp}:**", "", "```typescript", code, "```", ""]
    out += [f"<sub>{rule_id}, tier {tier}</sub>", "", "---", ""]
    return out


def main() -> None:
    cases = [json.loads(x) for x in CASES.read_text(encoding="utf-8").splitlines() if x.strip()]
    rules = {}
    for c in cases:
        rid = c["verifier_id"].split(":")[0]
        rules.setdefault(rid, (c["verifier_id"], c["verifier_id"].split(":")[2], c["rule"]["text"]))
    assert len(rules) == 45, len(rules)
    order = sorted(rules)
    random.Random(SEED).shuffle(order)
    (HERE / "packet").mkdir(exist_ok=True)
    (HERE / "sheets").mkdir(exist_ok=True)
    md = ["# Mapping audit: rater packet", "",
          "Read `PROTOCOL.md` first. Work alone and do not discuss any item with the other rater until both "
          "sheets are locked. For each item, record your answers in your own sheet (`sheets/rater1.csv` or "
          "`sheets/rater2.csv`). Practice items P1 to P3 are discussed together first and are not scored.", "",
          "Answer codes (full definitions in `PROTOCOL.md` §4):", "",
          "- Q1_mapping: F faithful, N narrower, B broader, X different or both, U rule too unclear to judge",
          "- Q2_examples: Y both example labels are right under the rule, N at least one is wrong, U unsure",
          "- Q3_confidence: 1 low, 2 medium, 3 high", "",
          "---", "", "# Practice items (not scored)", ""]
    for i, rid in enumerate(PRACTICE, 1):
        tier = next(VER.glob(f"t*/{rid}.ts.v1.js")).parent.name[:2].upper()
        md += item_md(f"P{i}", rid, tier, rule_text_from_header(rid))
    md += ["# Audit items", ""]
    key = [["item", "rule_id", "verifier_id", "tier"]]
    for i, rid in enumerate(order, 1):
        vid, tier, text = rules[rid]
        item = f"A{i:02d}"
        md += item_md(item, rid, tier, text)
        key.append([item, rid, vid, tier])
    (HERE / "packet" / "packet.md").write_text("\n".join(md), encoding="utf-8")
    with open(HERE / "packet" / "item_key.csv", "w", newline="", encoding="utf-8") as f:
        csv.writer(f).writerows(key)
    for name in ("rater1", "rater2"):
        with open(HERE / "sheets" / f"{name}.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(SHEET_COLS)
            for row in key[1:]:
                w.writerow([row[0], row[1], "", "", "", ""])
    with open(HERE / "sheets" / "adjudication.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["item", "rule_id", "Q1_agreed", "Q2_agreed", "reason"])
        for row in key[1:]:
            w.writerow([row[0], row[1], "", "", ""])
    print(f"packet: {len(order)} audit items + {len(PRACTICE)} practice; sheets written")


if __name__ == "__main__":
    main()
