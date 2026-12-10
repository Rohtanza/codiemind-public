<p align="center">
  <img src="assets/banner.svg" alt="CodieMind: cross-session preference memory for LLM coding assistants, and a benchmark that checks the code, not the conversation" width="100%">
</p>

<p align="center">
  <img alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-1B891B?style=flat-square&logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-backend-1B891B?style=flat-square&logo=fastapi&logoColor=white">
  <img alt="TypeScript 5.9.3" src="https://img.shields.io/badge/TypeScript-5.9.3-1B891B?style=flat-square&logo=typescript&logoColor=white">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-1B891B?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="VS Code 1.85" src="https://img.shields.io/badge/VS%20Code-1.85+-1B891B?style=flat-square&logo=visualstudiocode&logoColor=white">
  <img alt="Deterministic verifiers" src="https://img.shields.io/badge/verifiers-52%20deterministic-0d1117?style=flat-square">
  <img alt="Benchmark" src="https://img.shields.io/badge/benchmark-135%20cases-0d1117?style=flat-square">
</p>

<p align="center">
  <a href="#overview">Overview</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#codiemind-v04">v0.4</a> ·
  <a href="#how-a-reply-is-scored">Scoring</a> ·
  <a href="#the-benchmark">Benchmark</a> ·
  <a href="#results">Results</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#reproducing-the-study">Reproducing the study</a> ·
  <a href="#citation">Citation</a>
</p>

---

## Overview

Developers configure coding assistants with conventions: use arrow functions, prefer `axios` over
`fetch`, never leave `console.log` in committed code. Assistants forget these between sessions, so
the developer either repeats them or fixes the output by hand. CodieMind is a VS Code extension with
a local FastAPI backend that keeps a developer's preferences and decisions, scores them against each
new request, and places the most relevant ones in the assistant's prompt.

A memory of this kind is only worth having if the code that comes back actually follows what was
remembered. Most evaluations of instruction following match strings in the model's reply or ask a
second model to judge it. Both can be fooled by the reply's prose. This repository therefore also
contains a benchmark that asks one question, *when a preference is stated in one session, does the
code written in a later session follow it?*, and answers it only by executing program analysis on
the code itself.

<table>
  <tr>
    <td align="center"><b>268</b><br><sub>mined developer rules classified by what it takes to check them</sub></td>
    <td align="center"><b>52</b><br><sub>deterministic verifiers, 48 correct on every held-out case</sub></td>
    <td align="center"><b>135</b><br><sub>cross-session cases over 45 rules</sub></td>
    <td align="center"><b>3 × 3,645</b><br><sub>trials, one full run per model</sub></td>
  </tr>
</table>

## Architecture

```mermaid
flowchart LR
    ext["VS Code extension<br/>chat · Memories · Insights"] -- HTTP --> api["FastAPI routers<br/>/chat · /memory · /context · /check · /code"]
    ext --> chk["Check File<br/>18 bundled verifiers, run locally"]
    api --> conf["Conflict check<br/>on every save"]
    api --> svc["Chat service<br/>relevance scorer · prompt assembler"]
    svc <--> vec[("ChromaDB<br/>cosine vectors")]
    svc <--> code[("Code Memory<br/>project functions and classes")]
    api <--> db[("SQLite<br/>preferences · decisions · conversations")]
    svc --> llm["LLM client<br/>temperature 0 · fixed seed"]
    harness["Benchmark harness<br/>arms A · B · C"] -- HTTP --> api
    harness -- "reply only" --> inst["Verifier instrument<br/>extract · gate · verify"]

    classDef core fill:#0f2616,stroke:#1B891B,color:#e6edf3
    classDef store fill:#161b22,stroke:#30363d,color:#e6edf3
    classDef eval fill:#0d1117,stroke:#79c0ff,color:#e6edf3
    class ext,api,svc,llm,conf core
    class vec,db,code store
    class harness,inst,chk eval
```

Each stored preference is ranked by a fixed weighted sum of relevance (cosine similarity to the
request), importance and recency, and the highest-ranked ones are placed in a reserved slot of the
prompt. The weights were set before the benchmark and were never tuned against it. The benchmark
reaches CodieMind only through its HTTP API, exactly as the extension does, and the instrument never
sees anything except the reply.

## How a reply is scored

<p align="center">
  <img src="assets/pipeline.svg" alt="Scoring pipeline: extract, compile gate, verifier, verdict" width="100%">
</p>

Extraction keeps only the fenced code blocks written in the rule's target language, so an
explanation that mentions a banned call can never count against the model. The gate parses or
type-checks each block. The rule's verifier then returns SATISFIED, VIOLATED or NOT_APPLICABLE,
always with the file, line and syntax-node kind that the verdict rests on. A reply without code in
the target language is recorded as NO_CODE, and code that does not compile as MALFORMED. Neither is
treated as a violation.

Each verifier is pure: it makes no network call, reads no clock and consults no model, so the same
code always receives the same verdict. Verifiers run in a Node.js bridge on TypeScript 5.9.3 and
tsquery 6.1.3 under Node's permission model, and the registry records a hash for every verifier.
Every verifier ships with development fixtures and held-out fixtures, including at least one
adversarial case that a weaker check would get wrong.

### What a program can check at all

<p align="center">
  <img src="assets/tiers.svg" alt="Verification tiers of 268 mined rules: T1 0.7%, T2 11.6%, T3 12.3%, T4 13.4%, T5 61.9%" width="100%">
</p>

A rule's tier is the least information a sound checker needs. T1 rules can be decided from the text
of the code, T2 rules need the syntax tree, and T3 rules need types or name binding. T4 rules need the
whole project, and T5 rules cannot be decided by a program. Of 268 rules drawn from the rules files
of real projects, 61.9% fall in T5 (95% CI [56.1, 67.4]), and only 0.7% can be decided from text
alone. String matching, the usual method, is therefore sound for very few of the rules developers
actually write.

## The benchmark

```mermaid
sequenceDiagram
    autonumber
    participant H as Harness
    participant C as CodieMind backend
    participant M as Model
    participant V as Verifier
    H->>C: Session 1: store the preference
    Note over H,C: the clock moves on 1, 5 or 20 sessions · history is off
    H->>C: Session 1 + d: a code request that never mentions the preference
    C->>C: rank stored preferences, assemble the prompt
    C->>M: prompt
    M-->>C: reply
    C-->>H: reply and a record of the prompt
    H->>V: the reply's code only
    V-->>H: verdict with evidence
```

The 135 cases cover 45 rules (1 at T1, 20 at T2, 24 at T3). Each rule has three requests, none of
which states the rule: a plain request and an incidental one, both of which call for the construct
the rule governs, and an applicability probe that does not. On a probe the correct verdict is
NOT_APPLICABLE, so a model is never credited for leaving the construct out. Three conditions are
compared on identical requests:

| arm | what the model receives | what it measures |
|---|---|---|
| **A** | no stored preference | how often a model follows the rule unprompted |
| **B** | a static rules file of 10, 30, 60 or 120 rules, placed whole in the prompt | the approach deployed tools use today |
| **C** | CodieMind's retrieval over a store of the same size | whether retrieval delivers the right preference later |

Each model receives 3,645 trials at temperature 0 with a fixed seed. Intervals are cluster bootstrap
intervals over rules, and all four hypotheses and their decision rules were fixed before any data
were collected.

## Results

Three models were run: `gpt-4o-mini`, `qwen3-coder-30b` and `deepseek-v3.2`.

<p align="center">
  <img src="assets/distance.svg" alt="By session distance, the preference reached the prompt in 80.0%, 69.4% and 5.6% of trials, and adherence was 85.5%, 80.3% and 55.7%" width="100%">
</p>

| | hypothesis | estimate (95% CI) | verdict |
|---|---|---|---|
| **H1** | adherence falls with session distance | +29.8 points, [+12.5, +47.4] | supported |
| **H2** | adherence differs by tier (T2 against T3) | −0.9 points, [−16.1, +14.2] | not supported |
| **H3** | retrieval beats a static rules file | −7.9 to +2.4 points across store sizes | inconclusive |
| **H4** | position in the rules file matters | +11.1 points, [−8.3, +30.1] | inconclusive |

The fall in adherence with distance is a retrieval effect, not forgetting by the model. CodieMind's
recency term ages old preferences out of the prompt: the target reached the prompt in 80.0% of
trials one session later and in 5.6% twenty sessions later. Whenever it did reach the prompt, it was
followed in 85.9% to 100% of scored trials. Retrieval depends only on the embedding model and the
scorer, so these rates are identical for all three models.

### Rerun at 4,096 output tokens

With a cap of 1,024 output tokens, 81.5% of deepseek-v3.2's replies were cut off, and only 30.1% of
its trials could be scored. The run was repeated with a cap of 4,096 tokens and nothing else changed.

| | 1,024 tokens | 4,096 tokens |
|---|---:|---:|
| replies cut off | 81.5% | 12.7% |
| trials scored | 30.1% | 80.3% |
| H1, distance | +36.0 points, supported | +27.7 points [+8.7, +45.6], supported |
| H4, position in the file | +34.2 points [+2.1, +66.7] | +4.1 points [−16.3, +25.3] |

H1 holds at both caps, and H2 and H3 keep their verdicts. The apparent position effect in the primary
run disappears once replies are no longer truncated, so it came from truncation and not from where
a rule sits in the file. The rerun is reported beside the primary result and does not replace it.

### How faithfully do the verifiers read their rules?

The held-out fixtures show that each verifier implements its own written interpretation. They cannot
show whether that interpretation is what the developer meant. Two independent raters therefore
compared all 45 benchmark verifiers with their rules, without seeing any verifier code or result.

| | |
|---|---|
| judged faithful after adjudication | **14 of 45** |
| narrower than the rule | 15 |
| broader than the rule | 9 |
| both, or a different property | 7 |
| agreement before adjudication | 80.0%, κ = 0.559 [0.286, 0.800], PABAK 0.600 |

Agreement falls just short of the planned threshold of κ = 0.60, so the count is reported as
tentative. The verifiers are exact and reproducible, and the benchmark measures adherence to each
rule as its verifier reads it. On the 14 faithful rules alone, the H1 estimate stays at a similar
size (+27.1 points), but with a third of the rules its interval, [−6.5, +61.9], is wide enough to
include zero.

## CodieMind v0.4

The extension and backend were extended after the study into a full product. **The study's numbers
come from the measured version, tagged [`v0.3-study`](https://github.com/Rohtanza/codiemind-public/tree/v0.3-study). No result on this
page uses v0.4.** The new features act only when pins, scopes or Code Memory are used, and the
backend's original tests pass unchanged.

| feature | what it does |
|---|---|
| **Conflicts and duplicates** | Every new memory is checked against the stored ones first, by a rule detector plus the model. A conflict card shows the clashing memory and its reason, and offers Replace, Scope it…, Keep both or Cancel. |
| **Scopes** | `@remember [src/web/**] Use fetch` applies a preference to part of the project. There it is always included and overrides conflicting project-wide preferences and decisions, and the reply says what it overrode. |
| **Code Memory** | *Build Code Memory* indexes the project's functions, classes, interfaces and types. The three closest go straight into the prompt's code slot, so answers reuse the project's own names. Saving a file re-indexes just that file. |
| **Check File** | Runs the verifier of every checkable preference on the open file, using the 18 bundled rules in [`extension/verifiers/`](extension/verifiers), sandboxed with `node --permission`, with no model call. Violations appear as editor warnings. |
| **Retrieval you can see** | Under each reply: the memories in context, which ones it cited, and the code snippets used. Hovering a memory shows its relevance, importance and recency. **Pin** keeps a preference in every prompt. |
| **Rule files** | Import `.cursorrules`, `CLAUDE.md`, `AGENTS.md`, `.windsurfrules` or Copilot instructions as memories, checked for conflicts on the way in. Export memories back to any of them. |
| **Apply with diff** | A reply's code is shown as a diff first. A function the file already has is replaced by name. New functions and missing imports are added. |
| **Memory insights** | Counts, checkable preferences, unresolved conflicts, most-used and never-used memories, Code Memory size and the last rule check. |

```bash
cd backend && uv run --frozen python -m pytest -q          # backend, including the v0.4 tests
cd extension && npm install && npm run compile
(cd verifiers && npm ci) && node test/test_rule_library.js  # every bundled verifier against its fixtures
node test/test_rule_files.js && node test/test_smart_apply.js && node test/test_code_memory.js
```

See [`extension/README.md`](extension/README.md) and [`extension/CHANGELOG.md`](extension/CHANGELOG.md).

## Repository layout

| path | contents |
|---|---|
| [`backend/`](backend) | FastAPI service: preference store, relevance scorer, prompt assembler, LLM client, tests |
| [`extension/`](extension) | VS Code extension (v0.4). [`extension/verifiers/`](extension/verifiers) holds the 18 bundled rule verifiers. [`extension/test/`](extension/test) holds the extension tests |
| [`verifiers/`](verifiers) | extraction, compile gate, 52 rule verifiers with fixtures, registry, instrument tests |
| [`benchmark/`](benchmark) | the 135 cases, the distractor preference store and the fixed filler sessions |
| [`harness/`](harness) | runner, self-test, run audit, analysis, diagnostics, and [`harness/sensitivity/`](harness/sensitivity) for the 4,096-token rerun |
| [`mapping_audit/`](mapping_audit) | protocol, rater packet, blank rating sheets and the agreement analysis |

## Getting started

Requirements: Python 3.12 with [`uv`](https://docs.astral.sh/uv/), Node.js 22 or later, and VS Code
1.85 or later. Model runs need an OpenAI-compatible API key in `backend/.env` (see
`backend/.env.example`).

```bash
cd backend && uv sync --frozen && uv run uvicorn app.main:app --port 8000
cd extension && npm install && npm run compile     # then press F5 in VS Code
```

| in the chat view | effect |
|---|---|
| `@remember <preference>` | stores a preference |
| `@decide <decision> because <reason>` | records a project decision with its reason |
| `@memories` | lists what is stored |
| `@forget <id>` | deletes an entry |
| `@context` | shows the assembled prompt, slot by slot, with its token use |
| `@remember [glob] <preference>` | stores a preference for part of the project only |
| anything else | a code request |

The Memories view lists stored preferences and decisions with search, inline editing and deletion.
An edit is saved as a new memory, so its recency starts again.

## Reproducing the study

<details>
<summary><b>Checking the instrument</b></summary>

```bash
cd verifiers/bridge && npm ci && cd ../..
python3 verifiers/tests/test_instrument.py         # 29 checks
python3 verifiers/tests/test_g3_regression.py      # prose naming a banned call beside conforming code -> SATISFIED
python3 verifiers/registry.py check                # every registered verifier matches its hash
python3 verifiers/check_fixtures.py R44_66         # validates one rule's fixture set
cd backend && uv run --frozen python -m pytest -q  # backend tests (test_health needs an API key)
```
</details>

<details>
<summary><b>Running the benchmark</b></summary>

```bash
# 1. self-test of the harness against the real backend with a fake model (no key needed)
uv run --project backend --frozen python harness/harness_selftest.py
# 2. start a backend for one model (settings and key in backend/.env), then run all 3,645 trials
export CODIEMIND_DATA_DIR=$HOME/cm-run-mymodel
(cd backend && uv run uvicorn app.main:app --port 8000) &
python3 harness/run_benchmark.py --model-label <model-id> --data-dir $CODIEMIND_DATA_DIR \
    --out harness/runs/<model-id>.jsonl          # resumable: rerun the same command after an interruption
# 3. audit and analyse (writes harness/out/)
python3 harness/analyze.py harness/runs/<model-id>.jsonl --outdir harness/out/
```

`run_benchmark.py --stub --out /tmp/stub.jsonl --limit 6 --reps 1` runs the whole scoring pipeline on
synthetic replies, with no model. `verify_runs.py` and `diagnostics.py` expect the three model labels
used in the study. Edit `MODELS` at the top of each to use other models.
</details>

<details>
<summary><b>The 4,096-token rerun</b></summary>

```bash
harness/sensitivity/run.sh                         # one backend per arm, resumable
harness/sensitivity/run.sh merge                   # once all three arms have finished
cd harness && python3 analyze.py runs/sensitivity_deepseek.v3.2_mt4096.jsonl --outdir sensitivity/out/ && cd ..
uv run --project backend --frozen python harness/sensitivity/audit_sensitivity.py
```

The audit applies the run checks of `verify_runs.py` with the higher cap, confirms that the three arm
files were merged without loss, and writes the truncation diagnostics and a comparison with the
primary run to `harness/sensitivity/out/`. It needs the primary run file
`harness/runs/deepseek.v3.2.jsonl` and its `harness/out/results.json`.
</details>

<details>
<summary><b>The mapping audit</b></summary>

```bash
python3 mapping_audit/build_packet.py              # rebuilds the packet and blank sheets (deterministic)
python3 mapping_audit/list_disagreements.py        # once both sheets are filled: items to adjudicate
uv run --project backend --frozen python mapping_audit/agreement.py --stage6
```

[`PROTOCOL.md`](mapping_audit/PROTOCOL.md) fixes the question, the codes, the procedure and the
analysis. It was written, with the packet and the analysis script, before any sheet was filled. The
repository holds the blank sheets. `agreement.py` checks that both sheets and the adjudication are
complete and consistent before it computes anything, and `--stage6` re-runs the benchmark analysis
on the faithful rules only, which needs the three primary run files in `harness/runs/`.
</details>

<details>
<summary><b>Testing the extension</b></summary>

```bash
extension/test/run_edit_test.sh                    # 7 checks on the Memories edit handler against a live backend
python3 -m http.server 8765                        # then open the page below
```

The edit test compiles the extension into a temporary directory, starts the backend on a throwaway
data directory, and drives the real edit handler with VS Code replaced by a stub. It needs a local
[Ollama](https://ollama.com/) with `nomic-embed-text`. The page
`http://127.0.0.1:8765/extension/test/webview/index.html` loads the real Memories view and runs 15
checks on the inline editor.
</details>

## Citation

```bibtex
@software{rehan2026codiemind,
  author = {Rehan, Muhammad},
  title  = {{CodieMind}: Cross-Session Preference Memory for {LLM} Coding Assistants,
            with a Benchmark Scored by Executed Program Analysis},
  year   = {2026},
  url    = {https://github.com/Rohtanza/codiemind-public}
}
```

---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/codiemind-logo-dark.png">
    <img src="assets/codiemind-logo-light.png" alt="CodieMind" height="40">
  </picture>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/nu-lahore-dark.png">
    <img src="assets/nu-lahore-light.png" alt="University logo, Lahore campus" height="40">
  </picture>
</p>

<p align="center"><sub>Built and evaluated by Muhammad Rehan as a final-year project.</sub></p>
