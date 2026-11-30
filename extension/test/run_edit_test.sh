#!/usr/bin/env bash
# Inline-edit test for the Memories panel. Compiles the extension into a temporary directory, starts
# the backend on a throwaway data directory (embeddings from a local Ollama with nomic-embed-text, so
# no chat model or real API key is needed; a placeholder key satisfies the backend), and runs test_edit_handler.js against it.
#   usage: extension/test/run_edit_test.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
TMP="$(mktemp -d)"; PORT=8031
stop() { ps -eo pid,args | grep "[u]vicorn app.main:app --port $PORT" | awk '{print $1}' | xargs -r kill; rm -rf "$TMP"; }
trap stop EXIT
curl -s -m 2 -o /dev/null "http://127.0.0.1:$PORT/docs" && { echo "port $PORT is already in use"; exit 1; }
(cd "$ROOT/extension" && npx tsc -p . --outDir "$TMP/out") || { echo "compile failed"; exit 1; }
(cd "$ROOT/backend" && CODIEMIND_DATA_DIR="$TMP/data" OPENAI_API_KEY="${OPENAI_API_KEY:-unused-local-embeddings}" LLM_PROVIDER=openai OPENAI_EMBEDDING_MODEL=nomic-embed-text \
  EMBEDDING_BASE_URL=http://127.0.0.1:11434/v1 uv run --frozen uvicorn app.main:app --port $PORT > "$TMP/backend.log" 2>&1) &
for _ in $(seq 1 60); do curl -s -m 2 -o /dev/null "http://127.0.0.1:$PORT/docs" && break; sleep 1; done
node "$HERE/test_edit_handler.js" "$TMP/out" "http://127.0.0.1:$PORT"
