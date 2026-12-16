/** The app shell's chunk (FE-3): react-query, the confirm dialog, the engine banner and the shell
 *  (App.tsx), or the dev gallery. Loaded after the folder layer, so the first screen (the splash and,
 *  in worker mode, the folder screen) does not wait for it. */
import { QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import App from './App'
import { onDataReplaced } from './dataReplaced'
import { EngineBanner } from './EngineBanner'
import { ConfirmProvider } from './primitives/Confirm'
import { createQueryClient } from './queryClient'

const queryClient = createQueryClient()
// another folder or file was opened: nothing cached belongs to it
onDataReplaced(() => { void queryClient.resetQueries() })

// Dev-only gallery of the UI primitives (redesign M2): /__galeria. `import.meta.env.DEV` is false in a
// build, so the import below is dead code there and the gallery is not in the bundle
// (scripts/bundle/check.mjs and e2e/tests/gallery.spec.ts check it).
const Gallery = import.meta.env.DEV && location.pathname === '/__galeria' ? lazy(() => import('./gallery/Gallery')) : null

export function AppShell() {
  return (
    <QueryClientProvider client={queryClient}>
      <ConfirmProvider>
        {Gallery
          ? <Suspense fallback={null}><Gallery /></Suspense>
          : <><EngineBanner /><App /></>}
      </ConfirmProvider>
    </QueryClientProvider>
  )
}
