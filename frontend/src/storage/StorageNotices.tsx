import { useEffect, useState } from 'react'
import { useFolder } from './folderContext'
import { notDownloaded, type FolderState, type FolderStore } from './folderStore'
import { LOCKED_UNSAVED, NO_COPY, ONLY_HERE } from './indicator'

const REMIND_AT_MIN = [3, 10]

/** Notices about the open folder, under the top bar (proposal #173 §3): the folder is open in another
 *  window, or (limited mode) changes not downloaded yet. Nothing in the dev harness. */
export function StorageNotices() {
  const folder = useFolder()
  if (!folder) return null
  const { state, store } = folder
  if (state.status === 'locked-elsewhere') {
    return (
      <p className="storage-notice storage-notice--warning" role={state.unsaved ? 'status' : undefined}>
        <span>Esta pasta está aberta noutra janela. {state.unsaved ? LOCKED_UNSAVED : 'Só uma pode guardar de cada vez.'}</span>
        <button type="button" onClick={() => void store.useHere()}>Usar aqui</button>
      </p>
    )
  }
  if (state.status === 'limited' && state.copy === 'failed' && notDownloaded(state)) {
    // at once, not after 3 minutes: closing this window loses everything (#294)
    return (
      <p className="storage-notice storage-notice--warning" role="status">
        <span>{NO_COPY}</span>
        <button type="button" onClick={() => store.download()}>Descarregar ficheiro</button>
      </p>
    )
  }
  if (state.status === 'limited' && !state.demo) return <LimitedReminder state={state} store={store} />
  return null
}

/** "Tens 3 alterações por descarregar" at 3 and 10 minutes after the first change not downloaded (§5.4). */
function LimitedReminder({ state, store }: { state: Extract<FolderState, { status: 'limited' }>; store: FolderStore }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (state.firstDirtyAt == null) return
    const timers = REMIND_AT_MIN.map((m) => setTimeout(() => setNow(Date.now()), Math.max(0, state.firstDirtyAt! + m * 60_000 - Date.now())))
    return () => timers.forEach(clearTimeout)
  }, [state.firstDirtyAt])
  if (state.firstDirtyAt == null || now - state.firstDirtyAt < REMIND_AT_MIN[0] * 60_000) return null
  const n = state.dirty
  if (n === 0 && !state.fresh) return null
  return (
    <p className="storage-notice storage-notice--warning" role="status">
      {/* a new file never downloaded and not changed yet: it exists only in this browser (assistente.md §4.9) */}
      <span>{n === 0 ? ONLY_HERE : `Tens ${n} ${n === 1 ? 'alteração' : 'alterações'} por descarregar.`}</span>
      <button type="button" onClick={() => store.download()}>Descarregar ficheiro</button>
    </p>
  )
}
