import { QueryClientProvider } from '@tanstack/react-query'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import App from './App.tsx'
import { saveFile } from './download'
import engineWorkerPath from './engine/worker.ts?worker&url'
import { createEngineClient, engineWorkerURL, isWorkerMode, type EngineClient } from './engine/client'
import { EngineBanner } from './EngineBanner'
import { ErrorBoundary } from './ErrorBoundary'
import { ConfirmProvider } from './primitives/Confirm'
import { createQueryClient } from './queryClient'
import { FolderGate } from './storage/FolderGate'
import { FolderStore } from './storage/folderStore'
import { GatedTransport } from './storage/gatedTransport'
import { idbHandleStore } from './storage/handles'
import { ToastProvider } from './Toast'
import { setTransport } from './transport'

const queryClient = createQueryClient()

type DirectoryPicker = (o: { mode: 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>

// Worker mode (?engine=worker or VITE_ENGINE=worker): the Python engine runs in this browser and the data
// lives in a folder the person picks. Otherwise the FastAPI dev server answers (FetchTransport).
let worker: { engine: EngineClient; folder: FolderStore } | null = null
if (isWorkerMode()) {
  const engine = createEngineClient(() => new Worker(engineWorkerURL(new URL(engineWorkerPath, location.href)), { type: 'module', name: 'engine' }))
  const picker = (window as unknown as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker
  const folder = new FolderStore({
    engine,
    handles: idbHandleStore,
    locks: navigator.locks ?? null,
    pickDirectory: picker ? () => picker.call(window, { mode: 'readwrite', id: 'pe-de-meia' }) : null,
    forceLimited: new URLSearchParams(location.search).get('storage') === 'limited',
    onDataReplaced: () => { void queryClient.resetQueries() },
    saveFile,
  })
  setTransport(new GatedTransport(engine.transport, folder))
  void folder.init()
  worker = { engine, folder }
}

// Dev-only gallery of the UI primitives (redesign M2): /__galeria. `import.meta.env.DEV` is false in a
// build, so the import below is dead code there and the gallery is not in the bundle
// (scripts/bundle/check.mjs and e2e/tests/gallery.spec.ts check it).
const Gallery = import.meta.env.DEV && location.pathname === '/__galeria' ? lazy(() => import('./gallery/Gallery')) : null

// App-wide providers. The engine and folder (worker mode) are created above, before the first render.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scope="root">
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <ConfirmProvider>
            {Gallery
              ? <Suspense fallback={null}><Gallery /></Suspense>
              : <>
                <EngineBanner />
                {worker
                  ? <FolderGate store={worker.folder} engine={worker.engine}><App /></FolderGate>
                  : <App />}
              </>}
          </ConfirmProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
)
