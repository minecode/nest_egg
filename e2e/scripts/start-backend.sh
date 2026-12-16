#!/usr/bin/env bash
# Start the FastAPI dev harness for the e2e suite on a synthetic, throw-away workspace dir.
# Never points at data/data.xlsx or workspaces/: SEED_XLSX is empty and WORKSPACES_DIR is e2e/.run/ws.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
RUN_DIR="${E2E_RUN_DIR:-$HERE/.run}"
PORT="${E2E_API_PORT:-18765}"

cd "$REPO/backend"
.venv/bin/python "$HERE/scripts/seed_workspace.py" "$RUN_DIR"
export WORKSPACES_DIR="$RUN_DIR/ws"
export SEED_XLSX=""
exec .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port "$PORT" --log-level warning
