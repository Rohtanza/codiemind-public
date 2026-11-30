# Mapping audit: protocol

Fixed on 2026-11-10, before any sheet was filled, together with the packet, the blank sheets and the
analysis script. Nothing below was changed after a sheet was opened.

## 1. Question

The held-out fixture check showed that each verifier's code implements its written interpretation (held-out fixtures,
48 HELD). It did not ask whether the interpretation is a faithful reading of the developer's rule:
the coder wrote both the interpretation and the fixtures. O9 asks that second question, with human
judges, for the verifiers that score the benchmark.

## 2. Population and sample

All **45** verifiers used by the benchmark (one per benchmark rule: T1 1, T2 20, T3 24). This is
a census, not a sample, so the counts are exact for the population and no sampling interval is needed.
The 4 UNSOUND verifiers and the 3 reference verifiers are not in the benchmark and are not audited.
Three HELD verifiers outside the benchmark (R11_35, R38_129, R8_15) are practice items, not scored.

## 3. Materials (`build_packet.py`, deterministic)

- `packet/packet.md`: for each item, the developer's rule text verbatim, the verifier's governed
  construct and interpretation (as written at authoring), and two of its development fixtures, one it
  labels SATISFIED and one VIOLATED. Items are numbered A01–A45 in a seeded random order (seed 20261110).
- `sheets/rater1.csv`, `sheets/rater2.csv`: one row per item, columns Q1_mapping, Q2_examples,
  Q3_confidence, comment.
- `sheets/adjudication.csv`: filled only after both sheets are locked (§5).
- Raters do **not** see: held-out fixture outcomes, fixture results, held-out fixtures, verifier code, benchmark
  adherence, or the other rater's sheet. The rule id is shown so an item can be referred to.

## 4. Questions and codes

**Q1_mapping (primary).** Would the developer who wrote the rule accept the checker's verdicts on
realistic code? Judge the interpretation against the rule text. Making a vague rule precise is
expected and is not a fault, as long as the precise version is a reasonable reading.

| code | meaning |
|---|---|
| F faithful | A reasonable reading of the rule. On realistic code its SATISFIED and VIOLATED verdicts match what the rule asks. |
| N narrower | It misses part of the rule: some realistic code the rule forbids would be SATISFIED (or NOT_APPLICABLE). |
| B broader | It goes beyond the rule: some realistic code the rule allows would be VIOLATED. |
| X different or both | It checks something else, or is both narrower and broader in ways that matter. |
| U unclear rule | The rule text is too ambiguous to say what it asks, so no mapping can be judged. |

N, B and X need a comment naming the case that would be misjudged. "Realistic" means code a developer
in that project could plausibly write, not contrived inputs.

**Q2_examples.** Y both example labels are right under the rule, N at least one is wrong, U unsure.

**Q3_confidence.** 1 low, 2 medium, 3 high. Recorded, not used in the analysis.

## 5. Procedure

1. **Calibration.** Both raters read §4, then rate P1–P3 together and discuss. Practice items are not
   recorded. No audit item is discussed.
2. **Independent rating.** Each rater fills their own sheet alone, in item order, without discussing any item. Save as CSV (UTF-8, comma).
3. **Lock.** When both are done, both sheets are committed in one commit ("O9 sheets locked") before
   either rater reads the other's sheet. Locked sheets are never edited.
4. **Adjudication.** For every item where Q1 or Q2 differs, the raters discuss and record the agreed
   codes and a one-line reason in `adjudication.csv`. Rows where the raters agree stay blank.
5. **Analysis.** `agreement.py --stage6` (§6).

## 6. Analysis (`agreement.py`, written and tested before any sheet was filled)

- **A1 validity:** every item once per sheet, codes in the allowed sets, a comment for every Q1 other
  than F, adjudication present exactly where the raters differ. The analysis stops on any failure.
- **A2 agreement** (before adjudication): Q1 binary, F against not F, is the primary measure: percent
  agreement, Cohen's kappa with a 95% bootstrap CI over items (10,000 resamples, seed 20261110), and
  PABAK, because kappa is depressed when nearly all items fall in one class. Also Cohen's kappa on the
  five Q1 codes and on Q2.
- **A3 result:** faithful count per rater and after adjudication, by tier; the list of non-faithful
  items with code and reason.
- **A4 benchmark on faithful-only rules (descriptive):** the benchmark analysis script (`harness/analyze.py`) re-run on the
  primary run records restricted to adjudicated-faithful rules. It shows whether the headline results
  depend on the non-faithful verifiers. It replaces nothing.

## 7. Reading the result (fixed now)

- Agreement: kappa ≥ 0.60 is read as substantial (the threshold used for gate G1). Below 0.60 the
  per-rater counts are reported beside the adjudicated count and the result is called tentative.
- The adjudicated faithful count is reported as k of 45, with every non-faithful item named.
- A non-faithful verifier is **not** edited, replaced or re-run: the instrument and the benchmark are frozen. Its effect is
  shown by A4 and discussed as a construct-validity threat.
- No threshold turns this into a pass/fail gate. The result is stated as the count, the agreement and A4.
