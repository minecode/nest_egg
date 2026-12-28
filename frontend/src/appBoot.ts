/** The second chunk (FE-3): fetched by the entry right after it starts the engine. Sets up the folder
 *  layer once, outside React's render, then hands back the app's root component. */
import { createElement, type ComponentType } from 'react'
import { AppRoot } from './AppRoot'
import { emitDataReplaced } from './dataReplaced'
import { saveFile } from './download'
import type { EngineClient } from './engine/client'
import { takeDemoParam } from './storage/demoLink'
import { FolderStore } from './storage/folderStore'
import { GatedTransport } from './storage/gatedTransport'
import { idbHandleStore } from './storage/handles'
import { idbRecoveryStore } from './storage/recovery'
import { forcesLimitedMode } from './storage/storageMode'
import { setTransport } from './transport'

type DirectoryPicker = (o: { mode: 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>

/** Worker mode: the folder layer over the engine (already loading) and the gated transport every api
 *  call goes through from now on. Dev server mode (no engine): nothing to do, FetchTransport is set. */
export function bootApp(engine: EngineClient | null): ComponentType {
  let folder: FolderStore | null = null
  if (engine) {
    const picker = (window as unknown as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker
    folder = new FolderStore({
      engine,
      handles: idbHandleStore,
      recovery: typeof indexedDB === 'undefined' ? null : idbRecoveryStore(indexedDB),
      locks: navigator.locks ?? null,
      pickDirectory: picker ? () => picker.call(window, { mode: 'readwrite', id: 'pe-de-meia' }) : null,
      forceLimited: forcesLimitedMode(location.search, window),
      startDemo: takeDemoParam(location, history),
      onDataReplaced: emitDataReplaced,
      saveFile,
    })
    setTransport(new GatedTransport(engine.transport, folder))
    void folder.init()
  }
  return function BootedApp() {
    return createElement(AppRoot, { engine, folder })
  }
}
