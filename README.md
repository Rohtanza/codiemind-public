# CodieMind

CodieMind is a VS Code extension backed by a local FastAPI service. It stores a developer's coding
preferences and project decisions, and in each later session it places the relevant ones in the
prompt of an LLM coding assistant.

The repository also contains a benchmark built to answer one question: when a preference is stated
in one session, does the code the model writes in a later session follow it? Every answer is scored
by deterministic verifiers that read only the code. Prose in the reply never reaches a verifier, so
a model cannot pass or fail a rule by talking about it.

Author: Muhammad Rehan

## Contents

| path | contents |
|---|---|
| `backend/` | FastAPI service: preference store (SQLite and ChromaDB), relevance scorer, prompt assembler, LLM client |
| `extension/` | VS Code extension: chat view, Memories view, and the tests in `extension/test/` |
| `verifiers/` | Scoring instrument: code extraction, compile gate, 52 rule verifiers with their fixtures, and a hashed registry |
| `benchmark/` | The 135 benchmark cases, the distractor preference store and the fixed filler sessions |
| `harness/` | Benchmark runner, self-test, run audit, analysis and diagnostics; `harness/sensitivity/` holds the 4,096-token rerun |

## How a reply is scored

A reply passes through three steps. Extraction keeps only the fenced code blocks written in the
rule's target language. The gate parses or compiles each block. The rule's verifier then runs on
each block and returns one of three verdicts, SATISFIED, VIOLATED or NOT_APPLICABLE, together with
the file, line and syntax-node kind it rests on. A reply with no code in the target language is
recorded as NO_CODE, and one that does not compile as MALFORMED. Neither counts as a violation.

Verifiers are grouped by the least information a sound check needs. T1 rules can be decided from the
text of the code, T2 rules need the syntax tree, and T3 rules need types or name binding. T4 rules
need the wider project, and T5 rules cannot be checked by a program at all. Each verifier is pure,
with no network access, no clock and no model call, so the same code always receives the same
verdict. Verifiers run in a Node.js bridge on TypeScript 5.9.3 and tsquery 6.1.3, under Node's
permission model.

## The benchmark

The 135 cases cover 45 rules mined from the rules files of real projects (1 at T1, 20 at T2, 24 at
T3). Each case states a preference in session 1 and asks for code 1, 5 or 20 sessions later, with
conversation history switched off, so the preference can reach the model only through retrieval.
Three conditions are compared:

- **Arm A:** no stored preference. This gives the rate at which models follow a rule unprompted.
- **Arm B:** a static rules file of 10, 30, 60 or 120 rules placed whole in the prompt, as deployed
  tools do.
- **Arm C:** CodieMind's retrieval over a store of the same size.

Each model receives 3,645 trials at temperature 0 with a fixed seed. Intervals are cluster bootstrap
intervals over rules, and every hypothesis was fixed before any data were collected.

## Results

Three models were run: `gpt-4o-mini`, `qwen3-coder-30b` and `deepseek-v3.2`.

- **Distance (H1, supported).** Pooled adherence fell from 85.5% at a distance of 1 session to
  55.7% at 20 sessions (+29.8 points, 95% CI [+12.5, +47.4]). The drop comes from retrieval, not
  from the model forgetting. The target preference reached the prompt in 80.0% of arm C trials at
  distance 1 and in 5.6% at distance 20. When it did reach the prompt, it was followed in 85.9% to
  100% of scored trials.
- **Tier (H2, not supported).** T2 and T3 rules were followed at almost the same rate (75.6% and
  76.6%).
- **Retrieval against a rules file (H3) and position in the file (H4).** Both were inconclusive.
  Their confidence intervals cross the margin set in advance.
- **Output limit.** With a cap of 1,024 output tokens, only 30.1% of deepseek-v3.2's trials could be
  scored, because most of its replies were cut off before the code was complete.

### Rerun at 4,096 output tokens

The deepseek-v3.2 run was repeated with the cap raised to 4,096 tokens and nothing else changed.
The scored share rose from 30.1% to 80.3%. H1 still held (+27.7 points, [+8.7, +45.6]), and H2 and
H3 kept their verdicts. The position effect seen in the primary run (H4, +34.2 points) fell to +4.1
points [−16.3, +25.3], so it came from truncation, not from where a rule sits in the file. The rerun
is reported beside the primary result and does not replace it.

### How faithfully the verifiers read their rules

Two independent raters compared each of the 45 benchmark verifiers with the rule it implements,
without seeing the verifier's code or any result. After adjudication they judged 14 of the 45
faithful to the rule as the developer wrote it. Most of the others check a narrower or a broader
version of the rule. Agreement before adjudication was κ = 0.559, just below the planned threshold
of 0.60, so this finding is tentative. The verifiers are exact and reproducible, and the benchmark
measures adherence to each rule as its verifier reads it.

## Requirements

- Python 3.12 with [`uv`](https://docs.astral.sh/uv/)
- Node.js 22 or later
- VS Code 1.85 or later
- For model runs, an OpenAI-compatible API key in `backend/.env` (see `backend/.env.example`)
- For the extension tests, a local [Ollama](https://ollama.com/) with `nomic-embed-text`

## Using CodieMind

```bash
cd backend && uv sync --frozen && uv run uvicorn app.main:app --port 8000
cd extension && npm install && npm run compile     # then press F5 in VS Code
```

In the chat view, `@remember <preference>` stores a preference and `@decide <decision> because
<reason>` records a decision. `@memories` lists what is stored, `@forget <id>` deletes an entry and
`@context` shows the assembled prompt slot by slot. Anything else is a code request. The Memories
view lists stored preferences and decisions with search, inline editing and deletion. An edit is
saved as a new memory, so its recency starts again.

## Checking the instrument

```bash
cd verifiers/bridge && npm ci && cd ../..
python3 verifiers/tests/test_instrument.py         # 29 checks
python3 verifiers/tests/test_g3_regression.py      # prose naming a banned call beside conforming code -> SATISFIED
python3 verifiers/registry.py check                # every registered verifier matches its hash
python3 verifiers/check_fixtures.py R44_66         # validates one rule's fixture set
cd backend && uv run --frozen python -m pytest -q  # backend tests (test_health needs an API key)
```

## Testing the extension

```bash
extension/test/run_edit_test.sh                    # 7 checks on the Memories edit handler against a live backend
python3 -m http.server 8765                        # then open the page below in a browser
```

The edit test compiles the extension into a temporary directory, starts the backend on a throwaway
data directory and drives the real edit handler, with VS Code replaced by a stub. The page
`http://127.0.0.1:8765/extension/test/webview/index.html` loads the real Memories view and runs 15
checks on the inline editor.

## Running the benchmark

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

`run_benchmark.py --stub --out /tmp/stub.jsonl --limit 6 --reps 1` runs the whole scoring pipeline
on synthetic replies, with no model. `verify_runs.py` and `diagnostics.py` expect the three model
labels used in the study. Edit `MODELS` at the top of each to use other models.

### The 4,096-token rerun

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
