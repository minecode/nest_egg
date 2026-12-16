# e2e: real-browser tests (Playwright, Chromium)

Synthetic data only. The suite never reads `data/` or `workspaces/`, and never talks to ports 8765 or 5180.

```sh
cd e2e
npm ci && npx playwright install chromium   # first time (downloads Chromium)
npx playwright test                         # dev + prod projects
npx playwright test --project=dev           # Vite dev server + FastAPI only (faster)
npx playwright show-report                  # HTML report, traces of failures
```

Prerequisites: `backend/.venv` (see backend/CLAUDE.md) and `frontend/node_modules`.
Read TEST_PLAN.md for the risks, the coverage and the defects.
