# e2e: real-browser tests (Playwright, Chromium)

Synthetic data only. The suite never reads `data/` or `workspaces/`, and never talks to ports 8765 or 5180.

```sh
cd e2e
npm ci && npx playwright install chromium   # first time (downloads Chromium)
npx playwright test                         # dev + prod + worker projects
npx playwright test --project=dev           # Vite dev server + FastAPI only (faster)
npx playwright test --project=worker        # built app in worker mode, no server (needs frontend/public/engine: `cd frontend && npm run engine`, see backend/pyodide/fetch_wheels.sh)
npm run test:phones                         # every page and the main dialogs from 320 to 1024 px, in both themes (CI: e2e-phones)
npx playwright install firefox webkit && E2E_OTHER_ENGINES=firefox,webkit \
  npx playwright test --project=worker-firefox --project=worker-webkit   # limited mode in Firefox and WebKit (opt-in, not CI)
npx playwright show-report                  # HTML report, traces of failures
PDM_SHOTS_DIR=/tmp/shots npx playwright test visual-shots gallery --project=dev   # review PNGs (not CI)
```

`tests/visual-shots.spec.ts` only writes screenshots of the main pages (light and dark, 1280×800) for design review, and is skipped unless `PDM_SHOTS_DIR` is set. It is not a regression test: screenshot baselines are generated only in CI/Linux (fundacao-frontend.md §6.3), never committed from macOS. `tests/gallery.spec.ts` does the same for the dev component gallery (`/__galeria`: light, dark, full motion, an open dialog, a confirmation and toasts); its other tests (axe in both themes, keyboard on dialog/confirm/popover/tabs, no gallery in the built app) always run.

`tests/responsive.spec.ts` opens every route of `frontend/src/routing.ts` (read from the file: a new page is checked without touching the spec) and the main dialogs, panels and forms, at 320, 360, 390, 600, 768 and 844 × 390 px with touch and 1024 px with a mouse. The rules (nothing past the window, 44 px or 24 px targets, text of 12 px, fields of 16 px on touch) are in `fixtures/layout.ts`. A new dialog or panel goes in its list `SURFACES`. `tests/demo-phone.spec.ts` (project `worker`) adds an expense and undoes it in the demo, with taps only.

In CI, `e2e-worker` and `e2e-phones` do not run on pull requests for now: they run every night on `main`, and by hand on any branch with `gh workflow run ci.yml --ref <branch>` (the result shows in the Actions tab and on the branch's last commit).

Prerequisites: `backend/.venv` (see backend/CLAUDE.md) and `frontend/node_modules`.
Read TEST_PLAN.md for the risks, the coverage and the defects.
