/**
 * Pé-de-meia e2e (Chromium: full mode targets desktop Chrome/Edge, where limited mode is simulated by removing the
 * File System Access API, see fixtures/fsa-mock.ts; limited mode also runs, opt-in, in Firefox and WebKit).
 *
 * Projects
 *   dev    — Vite dev server (:15180) + FastAPI harness (:18765) on a synthetic workspace dir.
 *   prod   — the built app (vite build → vite preview :15181) + the same harness, with the target
 *            CSP injected on every response. Checks CSP, allow-list and axe on what ships.
 *   worker — the built app in worker mode (VITE_ENGINE=worker, the Pyodide engine in the browser), NO backend,
 *            with the target CSP and the mocked folder. Only tests/worker-mode.spec.ts and tests/demo-phone.spec.ts
 *            run there; they run only there.
 *   worker-firefox, worker-webkit — limited mode in the real engines of Firefox and Safari (no File System Access
 *            API, so the app finds it missing by itself): only the limited-mode test of worker-mode.spec.ts, on the
 *            worker build. Opt-in, after `npx playwright install firefox webkit`:
 *            `E2E_OTHER_ENGINES=firefox,webkit npx playwright test --project=worker-firefox --project=worker-webkit`.
 *
 * Only the servers of the selected projects are started (`--project=dev` starts backend + Vite).
 * Servers are never reused: if a port is taken the run fails instead of talking to an unknown
 * server (8765/5180 may be the owner's real-data docker stack).
 */
import { defineConfig, devices } from '@playwright/test'
import type { Mode } from './fixtures/guards'
import { API_PORT, API_URL, DEV_PORT, DIST_DIR, DIST_WORKER_DIR, PROD_PORT, REPO_DIR, WORKER_PORT, WORKER_RUN_DIR } from './fixtures/paths'

const argv = process.argv.join(' ')
const picked = (name: string) => !/--project[ =]/.test(argv) || new RegExp(`--project[ =]${name}\\b`).test(argv)
const env = { API_PROXY_TARGET: API_URL }
const vite = `${REPO_DIR}/frontend/node_modules/.bin/vite`

const servers = []
if (picked('dev') || picked('prod')) {
  servers.push({
    command: `${REPO_DIR}/e2e/scripts/start-backend.sh`,
    url: `${API_URL}/api/workspaces`,
    env: { E2E_API_PORT: String(API_PORT) },
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: 'ignore' as const,
    stderr: 'pipe' as const,
  })
}
if (picked('dev')) {
  servers.push({
    command: `${vite} --port ${DEV_PORT} --strictPort --host 127.0.0.1`,
    cwd: `${REPO_DIR}/frontend`,
    url: `http://127.0.0.1:${DEV_PORT}/`,
    env,
    reuseExistingServer: false,
    timeout: 60_000,
  })
}
if (picked('prod')) {
  servers.push({
    command: `${vite} build --outDir ${DIST_DIR} --emptyOutDir --logLevel warn && ${vite} preview --outDir ${DIST_DIR} --port ${PROD_PORT} --strictPort --host 127.0.0.1`,
    cwd: `${REPO_DIR}/frontend`,
    url: `http://127.0.0.1:${PROD_PORT}/`,
    env,
    reuseExistingServer: false,
    timeout: 180_000,
  })
}

if (picked('worker')) {
  // the synthetic workbooks (no backend to seed them), the engine files (public/engine), then the worker build
  servers.push({
    command: `cd ${REPO_DIR}/backend && .venv/bin/python ${REPO_DIR}/e2e/scripts/seed_workspace.py ${WORKER_RUN_DIR} >/dev/null`
      + ` && cd ${REPO_DIR}/frontend && npm run --silent engine`
      + ` && VITE_ENGINE=worker ${vite} build --outDir ${DIST_WORKER_DIR} --emptyOutDir --logLevel warn`
      // --bypass-lock: Vite refuses a second preview of the same project, and `prod` runs one too (its own outDir and port)
      + ` && ${vite} preview --outDir ${DIST_WORKER_DIR} --port ${WORKER_PORT} --strictPort --host 127.0.0.1 --bypass-lock`,
    cwd: `${REPO_DIR}/frontend`,
    url: `http://127.0.0.1:${WORKER_PORT}/`,
    reuseExistingServer: false,
    timeout: 240_000,
  })
}

const WORKER_SPEC = /(worker-mode|demo-phone)\.spec\.ts$/
// opt-in through the environment, not argv: Playwright re-reads this config in its worker processes
const OTHER_ENGINES = (process.env.E2E_OTHER_ENGINES ?? '').split(',').map((s) => s.trim())
const otherEngines = (['firefox', 'webkit'] as const)
  .filter((b) => OTHER_ENGINES.includes(b))
  .map((b) => ({
    name: `worker-${b}`, testMatch: WORKER_SPEC, grep: /limited mode \(no folder access/,
    use: { ...devices[b === 'firefox' ? 'Desktop Firefox' : 'Desktop Safari'], viewport: { width: 1280, height: 800 },
      baseURL: `http://127.0.0.1:${WORKER_PORT}`, mode: 'worker' as const, injectCsp: true },
  }))

export default defineConfig<{ mode: Mode; injectCsp: boolean }>({
  testDir: './tests',
  globalSetup: './fixtures/global-setup.ts',
  fullyParallel: false,
  workers: 1, // one backend process, one lock per file: keep runs deterministic first
  retries: 0, // a flaky test is a finding, not something to retry into green
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
    locale: 'pt-PT',
    timezoneId: 'Europe/Lisbon',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'dev', testIgnore: WORKER_SPEC, use: { baseURL: `http://127.0.0.1:${DEV_PORT}`, mode: 'dev' } },
    { name: 'prod', testIgnore: WORKER_SPEC, use: { baseURL: `http://127.0.0.1:${PROD_PORT}`, mode: 'prod', injectCsp: true } },
    { name: 'worker', testMatch: WORKER_SPEC, use: { baseURL: `http://127.0.0.1:${WORKER_PORT}`, mode: 'worker', injectCsp: true } },
    ...otherEngines,
  ],
  webServer: servers,
})
