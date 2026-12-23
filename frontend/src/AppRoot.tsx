/** What the second chunk renders (appBoot.ts): the toasts, then in worker mode the folder gate, then the
 *  app shell, a chunk of its own (AppShell.tsx). The splash stays while that chunk is on its way. */
import { Suspense, useEffect } from 'react'
import { SpeedInsights } from '@vercel/speed-insights/react'
import type { EngineClient } from './engine/client'
import { lazyNamed, prefetchWhenIdle, SHELL_MODULE } from './lazyPage'
import { Splash } from './Splash'
import { FolderGate } from './storage/FolderGate'
import type { FolderStore } from './storage/folderStore'
import { ToastProvider } from './Toast'

const AppShell = lazyNamed(SHELL_MODULE, 'AppShell')

export function AppRoot({ engine, folder }: { engine: EngineClient | null; folder: FolderStore | null }) {
  // worker mode: the folder screen comes first; the shell is fetched while the user is on it
  useEffect(() => { if (folder) prefetchWhenIdle([SHELL_MODULE]) }, [folder])
  const shell = <Suspense fallback={<Splash engine={engine} />}><AppShell /></Suspense>
  return (
    <ToastProvider>
      {engine && folder ? <FolderGate store={folder} engine={engine}>{shell}</FolderGate> : shell}
      <SpeedInsights />
    </ToastProvider>
  )
}
