/**
 * Pé-de-meia e2e (Chromium only: full mode targets desktop Chrome/Edge; limited mode is simulated by
 * removing the File System Access API, see fixtures/fsa-mock.ts).
 *
 * Projects
 *   dev    — Vite dev server (:15180) + FastAPI harness (:18765) on a synthetic workspace dir.
 *   prod   — the built app (vite build → vite preview :15181) + the same harness, with the target
 *            CSP injected on every response. Checks CSP, allow-list and axe on what ships.
 *   worker — (pending the frontend's worker mode) built app with the Pyodide engine, NO backend.
 *
 * Only the servers of the selected projects are started (`--project=dev` starts backend + Vite).
 * Servers are never reused: if a port is taken the run fails instead of talking to an unknown
 * server (8765/5180 may be the owner's real-data docker stack).
 */
import { defineConfig, devices } from '@playwright/test'
import type { Mode } from './fixtures/guards'
import { API_PORT, API_URL, DEV_PORT, DIST_DIR, PROD_PORT, REPO_DIR } from './fixtures/paths'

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
    { name: 'dev', use: { baseURL: `http://127.0.0.1:${DEV_PORT}`, mode: 'dev' } },
    { name: 'prod', use: { baseURL: `http://127.0.0.1:${PROD_PORT}`, mode: 'prod', injectCsp: true } },
  ],
  webServer: servers,
})
