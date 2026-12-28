#!/usr/bin/env bash
# Run every check CI runs (plus tokens:check), locally. Usage: scripts/check.sh [--fast]
# In CI the e2e checks run only at night or by hand, and the others only when their side changes (.github/workflows/ci.yml).
#   --fast  skip the Pyodide engine suite and the e2e checks (worker project, phone and tablet sizes)
# Never downloads anything: if the Pyodide wheels are missing it stops and says how to fetch them.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FAST=0
case "${1:-}" in
  "") ;;
  --fast) FAST=1 ;;
  *) echo "Usage: scripts/check.sh [--fast]" >&2; exit 2 ;;
esac

step() { printf '\n== %s\n' "$1"; }

step "backend: pytest"
if [[ ! -x "$ROOT/backend/.venv/bin/python" ]]; then
  echo "Missing backend/.venv. Run: cd backend && python3.13 -m venv .venv && .venv/bin/pip install -r requirements.lock" >&2
  exit 1
fi
(cd "$ROOT/backend" && .venv/bin/python -m pytest -q -rs)

if [[ $FAST -eq 0 ]]; then
  step "backend: pytest under Pyodide"
  # pydantic wheels live in node_modules/pyodide/ (fetch_wheels.sh); without them Pyodide would
  # silently fetch pydantic from its CDN.
  if [[ -z "$(ls -A "$ROOT/backend/pyodide/wheels" 2>/dev/null)" ]] \
     || ! compgen -G "$ROOT/backend/pyodide/node_modules/pyodide/pydantic_core-*.whl" >/dev/null; then
    echo "Pyodide not set up. Run once (downloads): cd backend/pyodide && npm ci && ./fetch_wheels.sh" >&2
    exit 1
  fi
  (cd "$ROOT/backend/pyodide" && npm test)
fi

step "frontend: lint, tokens, build, test"
if [[ ! -d "$ROOT/frontend/node_modules" ]]; then
  echo "Missing frontend/node_modules. Run: cd frontend && npm ci" >&2
  exit 1
fi
(cd "$ROOT/frontend" && npm run lint && npm run tokens:check && npm run build && npm test)

if [[ $FAST -eq 0 ]]; then
  step "e2e: worker project (Playwright, the built app under the served CSP)"
  if [[ ! -d "$ROOT/e2e/node_modules" ]]; then
    echo "Missing e2e/node_modules. Run once (downloads): cd e2e && npm ci && npx playwright install chromium" >&2
    exit 1
  fi
  (cd "$ROOT/e2e" && npx playwright test --project=worker)
  step "e2e: phone and tablet sizes (Playwright, the built app with the FastAPI harness)"
  (cd "$ROOT/e2e" && npm run test:phones)
fi

step "all checks passed"
