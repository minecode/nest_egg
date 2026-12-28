import { cleanup, render, screen } from '@testing-library/react'
import type { EngineClient } from '../engine/client'
import { FolderGate } from '../storage/FolderGate'
import type { FolderStore } from '../storage/folderStore'
import { ToastProvider } from '../Toast'

/** The folder gate fetches the entry screens when it needs one (#351). In a file that tests what is on them, call this in
 *  `beforeAll`: they are here from then on, and each test sees its screen at once, as after the first one in the browser. */
export async function loadEntryScreens() {
  const state = { status: 'no-folder' }, load = { state: 'ready' }
  const store = { getState: () => state, subscribe: () => () => {}, setOpenedListener: () => {} } as unknown as FolderStore
  const engine = { subscribeLoad: () => () => {}, getLoad: () => load } as unknown as EngineClient
  render(<ToastProvider><FolderGate store={store} engine={engine}>{null}</FolderGate></ToastProvider>)
  await screen.findByRole('heading', { level: 1 }, { timeout: 10_000 })
  cleanup()
}
