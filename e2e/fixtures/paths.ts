import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const E2E_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
export const REPO_DIR = join(E2E_DIR, '..')
/** Throw-away run directory: synthetic fixture.xlsx + the backend's WORKSPACES_DIR (ws/). */
export const RUN_DIR = process.env.E2E_RUN_DIR ?? join(E2E_DIR, '.run')
/** Built frontend for the prod/worker projects (outside RUN_DIR, which the backend start recreates). */
export const DIST_DIR = join(E2E_DIR, '.dist')
/** Built frontend in worker mode (VITE_ENGINE=worker: the engine runs in the browser) for the worker project. */
export const DIST_WORKER_DIR = join(E2E_DIR, '.dist-worker')
/** The worker project's synthetic workbooks (no backend: its own dir, so a run with the dev project does not race
 *  on RUN_DIR, which the backend start recreates). */
export const WORKER_RUN_DIR = join(E2E_DIR, '.run-worker')

// Ports differ from the documented dev ports (8765/5180) on purpose: those may be serving the
// owner's real workspaces (docker compose). The suite must never talk to them.
export const API_PORT = Number(process.env.E2E_API_PORT ?? 18765)
export const DEV_PORT = Number(process.env.E2E_DEV_PORT ?? 15180)
export const PROD_PORT = Number(process.env.E2E_PROD_PORT ?? 15181)
export const WORKER_PORT = Number(process.env.E2E_WORKER_PORT ?? 15182)
export const API_URL = `http://127.0.0.1:${API_PORT}`
