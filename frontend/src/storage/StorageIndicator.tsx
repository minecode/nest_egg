import { useEffect, useId, useRef, useState } from 'react'
import type { FolderState, FolderStore } from './folderStore'
import { indicatorView, type IconName } from './indicator'

const PATHS: Record<IconName, string> = {
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  'folder-check': 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm6 6 2 2 4-4',
  'folder-key': 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm7 6a1.5 1.5 0 1 0 0-.01M11.5 13H16v2',
  'folder-x': 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm7 4 4 4m0-4-4 4',
  sync: 'M20 11a8 8 0 0 0-14.9-3M4 4v4h4m-4 5a8 8 0 0 0 14.9 3M20 20v-4h-4',
  alert: 'M12 4 2.5 20h19zM12 10v4m0 3v.01',
  'file-edit': 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4m3-18 5 5h-5zm-1 15 5-5 2 2-5 5h-2z',
  windows: 'M3 5h12v10H3zm6 4h12v10H9z',
  download: 'M12 4v11m0 0-4-4m4 4 4-4M5 20h14',
  eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  copy: 'M8 8h11v11H8zM5 16V5h11',
}

function StateIcon({ name }: { name: IconName }) {
  return (
    <svg className="storage-icon-svg" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  )
}

/** "Guardado há 3 min" moves on by itself. */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  return now
}

/** The storage indicator (ligar-pasta §7): a pill with icon + folder name + short label that opens a
 *  popover with the state, what to do and the privacy sentence. Colour is never the only signal (icon +
 *  text). Errors are announced with role="alert"; other changes politely, except routine saves. */
export function StorageIndicator({ state, store, onDownload, privacy }: {
  state: Extract<FolderState, { ws: string }>; store: FolderStore; onDownload: () => void; privacy: string
}) {
  const now = useMinuteClock()
  const view = indicatorView(state, now)
  const popId = useId()
  const pop = useRef<HTMLDivElement>(null)
  const close = () => { try { pop.current?.hidePopover() } catch { /* not open */ } }

  // polite announcement only when the state changes kind (not on every save)
  const [announced, setAnnounced] = useState('')
  const kind = `${state.status}:${state.status === 'ready' ? state.save.state : ''}:${state.status === 'limited' ? Math.min(state.dirty, 1) : ''}`
  const lastKind = useRef('')
  useEffect(() => {
    if (!view || kind === lastKind.current) return
    const first = lastKind.current === ''
    lastKind.current = kind
    if (view.announce === 'polite' && !(first && state.status === 'ready')) setAnnounced(view.label)
  }, [kind, view, state.status])

  if (!view) return null
  const act = (fn: () => unknown) => () => { close(); void fn() }

  return (
    <div className="storage">
      <button type="button" className={`storage-pill storage-${view.tone}`} popoverTarget={popId}
        data-state={state.status} data-save={state.status === 'ready' ? state.save.state : undefined} data-tone={view.tone}
        aria-label={`${state.name}: ${view.label}. Ver estado da pasta`}>
        <span className="storage-icon"><StateIcon name={view.icon} /></span>
        <span className="storage-name">{state.name}</span>
        <span className="storage-label">{view.label}</span>
      </button>
      <span className="sr-only" aria-live="polite">{announced}</span>
      {view.announce === 'alert' && (
        <p className="sr-only" role="alert">{view.title} {view.detail}</p>
      )}
      <div id={popId} ref={pop} popover="auto" className="storage-popover" role="dialog" aria-label="Estado da pasta">
        <p className="storage-popover-title"><StateIcon name={view.icon} /> {view.title}</p>
        {view.detail && <p>{view.detail}</p>}
        <div className="storage-popover-actions">
          {state.status === 'ready' && state.save.state === 'failed' && <>
            <button type="button" className="primary" onClick={act(() => store.retrySave())}>Tentar outra vez</button>
            <button type="button" onClick={act(onDownload)}>Descarregar ficheiro</button>
          </>}
          {state.status === 'ready' && state.save.state !== 'failed' && state.backups > 0 && (
            <p className="storage-muted">{state.backups} {state.backups === 1 ? 'cópia de segurança' : 'cópias de segurança'} na pasta</p>
          )}
          {state.status === 'lost' && <>
            <button type="button" className="primary" onClick={act(() => store.grant())}>Dar acesso outra vez</button>
            <button type="button" onClick={act(() => store.choose())}>Escolher outra pasta</button>
            <button type="button" onClick={act(onDownload)}>Descarregar ficheiro</button>
          </>}
          {state.status === 'external-change' && (
            <button type="button" className="primary" onClick={act(() => store.useFileVersion())}>Usar a versão do ficheiro</button>
          )}
          {state.status === 'locked-elsewhere' && (
            <button type="button" className="primary" onClick={act(() => store.useHere())}>Usar aqui</button>
          )}
          {state.status === 'limited' && !state.demo && (
            <button type="button" className="primary" onClick={act(() => store.download())}>Descarregar ficheiro</button>
          )}
          {state.status === 'limited' && state.demo && (
            <button type="button" className="primary" onClick={act(() => store.leaveDemo())}>Começar com os meus dados</button>
          )}
          {state.status !== 'limited' && (
            <button type="button" className="link" onClick={act(() => store.forget())}>Esquecer esta pasta</button>
          )}
        </div>
        <p className="storage-muted">{privacy}</p>
      </div>
    </div>
  )
}
