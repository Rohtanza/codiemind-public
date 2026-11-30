#!/usr/bin/env bash
# Sensitivity run: deepseek.v3.2 with LLM_MAX_TOKENS=4096, everything else identical to the primary run.
# Three backends (one per arm, each with its own data directory) run in parallel and each writes its
# own part file. The runner is resumable, so the script is safe to rerun after an interruption.
# The primary run file harness/runs/deepseek.v3.2.jsonl is never touched.
#   usage: harness/sensitivity/run.sh          (start or resume)
#          harness/sensitivity/run.sh merge    (after all three arms finish)
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
R="$ROOT/harness/runs"; LOG="$HERE/logs"; mkdir -p "$LOG" "$R"
MODEL=deepseek.v3.2; OUT="$R/sensitivity_${MODEL}_mt4096.jsonl"
if [ "${1:-}" = merge ]; then
  n=$(cat "$R"/sensitivity_${MODEL}_mt4096.arm{A,B,C}.part.jsonl | wc -l)
  [ "$n" -eq 3645 ] || { echo "only $n of 3645 trials; not merging"; exit 1; }
  cat "$R"/sensitivity_${MODEL}_mt4096.arm{A,B,C}.part.jsonl > "$OUT" && echo "merged -> $OUT ($n trials)"; exit 0
fi
for spec in "A 8021" "B 8022" "C 8023"; do
  set -- $spec; arm=$1; port=$2; data="$HOME/cm-run-sens-mt4096-$arm"
  if ! curl -s -m 3 -o /dev/null "http://127.0.0.1:$port/docs"; then
    LLM_MAX_TOKENS=4096 nohup "$ROOT/harness/serve_model.sh" deepseekv32 "$port" "$data" false \
      > "$LOG/serve_$arm.log" 2>&1 &
    until curl -s -m 3 -o /dev/null "http://127.0.0.1:$port/docs"; do sleep 1; done
  fi
  pgrep -f "sens-loop $arm" >/dev/null && { echo "arm $arm already running"; continue; }
  nohup bash -c "exec -a 'sens-loop $arm' bash -c '
    until python3 \"$ROOT/harness/run_benchmark.py\" --model-label $MODEL \
          --backend http://127.0.0.1:$port --data-dir \"$data\" --arms $arm \
          --out \"$R/sensitivity_${MODEL}_mt4096.arm$arm.part.jsonl\" >> \"$LOG/run_$arm.log\" 2>&1; do
      echo \"[\$(date)] stopped; retrying in 60 s\" >> \"$LOG/run_$arm.log\"; sleep 60; done
    echo \"[\$(date)] FINISHED\" >> \"$LOG/run_$arm.log\"'" >/dev/null 2>&1 &
  echo "arm $arm started on :$port"
done
echo "progress: wc -l $R/sensitivity_${MODEL}_mt4096.arm*.part.jsonl   (A 405, B 1620, C 1620)"
