/** The entry: as little as possible before the engine starts and something is on screen (FE-3).
 *  Order, as written below:
 *  1. the transport is chosen (boot.ts) and, in worker mode, the engine worker starts loading Pyodide;
 *  2. then the second chunk (appBoot.ts: folder layer, toasts, folder screen) is requested;
 *  3. React renders the splash screen (index.html already shows the same one) until that chunk is in,
 *     then the app; the shell (AppShell.tsx) is a third chunk.
 *  Worker mode is ?engine=worker or VITE_ENGINE=worker; otherwise the FastAPI dev server answers. */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import engineWorkerPath from './engine/worker.ts?worker&url'
import { AppLoader } from './AppLoader'
import { startEngine } from './boot'
import { engineWorkerURL, isWorkerMode } from './engine/client'
import { ErrorBoundary } from './ErrorBoundary'
import { trackViewportBlock } from './viewport'

const engine = startEngine({
  worker: isWorkerMode(),
  createWorker: () => new Worker(engineWorkerURL(new URL(engineWorkerPath, location.href)), { type: 'module', name: 'engine' }),
})

const app = import('./appBoot').then((m) => m.bootApp(engine))
// The rejection is shown by the root error boundary when AppLoader renders; handled here too so it
// is never reported as unhandled before React gets to it.
app.catch(() => {})

// A chunk's preload failed (offline, or a new version replaced the files): Vite then rejects the
// import, and the lazy component's error boundary offers «Recarregar» (lazyPage.ts). Logged by name.
window.addEventListener('vite:preloadError', () => { console.warn('chunk preload failed') })

// full-screen dialogs and panels on phones stay above the on-screen keyboard (telemovel.md §4.3)
trackViewportBlock()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scope="root">
      <AppLoader engine={engine} app={app} />
    </ErrorBoundary>
  </StrictMode>,
)
