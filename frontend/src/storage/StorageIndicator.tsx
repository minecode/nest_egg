import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useConfirm } from '../primitives/confirmContext'
import { Popover, Tooltip } from '../primitives/Popover'
import type { FolderState, FolderStore } from './folderStore'
import { hasUnsaved, indicatorView, peopleText, STORAGE_HINT, type IconName } from './indicator'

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

export function StateIcon({ name }: { name: IconName }) {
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

export type FolderOption = { id: string; name: string; current: boolean }

/** «Mudar de pasta» in the indicator's popover (barra-topo.md §4). With recent folders: a disclosure
 *  that lists them (the open one marked «Aberta», aria-current) and a last button to pick another one.
 *  When the open folder is the only one, that last button shows directly (no disclosure). */
export function FolderSwitch({ folders, onOpen, chooseLabel, onChoose }: {
  folders: FolderOption[]; onOpen?: (id: string, e: MouseEvent<HTMLButtonElement>) => void
  chooseLabel: string; onChoose: (e: MouseEvent<HTMLButtonElement>) => void
}) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const others = folders.some((f) => !f.current)
  if (!others) {
    return (
      <div className="storage-popover-section">
        <button type="button" onClick={onChoose}>{chooseLabel}</button>
      </div>
    )
  }
  return (
    <div className="storage-popover-section">
      <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}>Mudar de pasta</button>
      <div id={listId} className="storage-folders" hidden={!open}>
        <ul>
          {folders.map((f) => f.current
            ? <li key={f.id} className="storage-folder storage-folder--current" aria-current="true"><span>{f.name}</span><span className="storage-muted">Aberta</span></li>
            : <li key={f.id}><button type="button" className="storage-folder" aria-label={`Abrir «${f.name}»`} onClick={(e) => onOpen?.(f.id, e)}><span>{f.name}</span><span className="storage-muted" aria-hidden>Abrir</span></button></li>)}
        </ul>
        <button type="button" className="link" onClick={onChoose}>{chooseLabel}</button>
      </div>
    </div>
  )
}

/** Closes the popover a button sits in (the M2 Popover does not hand out its element). */
const closeFrom = (el: Element) => {
  const pop = el.closest('[popover]') as HTMLElement | null
  try { pop?.hidePopover() } catch { /* not open */ }
}

/** The storage indicator (ligar-pasta §7), in the top bar (#173, always visible: #175): a pill with
 *  icon + folder name + short label that opens a popover (M2 Popover) with the folder's name, the
 *  people, the state, what to do, «Mudar de pasta» and the privacy sentence. Colour is never the only
 *  signal (icon + text). Errors are announced with role="alert"; other changes politely, except
 *  routine saves. */
export function StorageIndicator({ state, store, onDownload, privacy, people, household, extra }: {
  state: Extract<FolderState, { ws: string }>; store: FolderStore; onDownload: () => void; privacy: string
  /** the names of the people in the file, shown under the folder's name */
  people?: string[]
  /** the household's name given when the file was created (P0-1): shown instead of the folder's name, and the
   *  popover names the folder too (owner decision 2026-12-24, P5). Absent: the folder's name. */
  household?: string | null
  /** right after the state (a phone: the freshness and «Ler o ficheiro outra vez», telemovel.md §3.2) */
  extra?: ReactNode
}) {
  const now = useMinuteClock()
  const view = indicatorView(state, now)
  const ask = useConfirm()
  const hintId = useId()

  // polite announcement only when the state changes kind (not on every save)
  const [announced, setAnnounced] = useState('')
  const kind = `${state.status}:${state.status === 'ready' ? state.save.state : ''}:${state.status === 'limited' ? `${Math.min(state.dirty, 1)}${state.fresh ? 'f' : ''}` : ''}`
  const lastKind = useRef('')
  useEffect(() => {
    if (!view || kind === lastKind.current) return
    const first = lastKind.current === ''
    lastKind.current = kind
    if (view.announce === 'polite' && !(first && state.status === 'ready')) setAnnounced(view.label)
  }, [kind, view, state.status])

  if (!view) return null
  const shown = household || state.name
  // the folder's own name, under the household's (limited mode has no folder)
  const folderLine = household && state.status !== 'limited' ? `Pasta «${state.name}»` : null
  const act = (fn: () => unknown) => (e: MouseEvent<HTMLButtonElement>) => { closeFrom(e.currentTarget); void fn() }
  // a folder can be swapped for another where there is a folder picker (not in limited mode); when access
  // is lost, «Escolher outra pasta» is already one of the actions
  const canSwitch = state.status !== 'limited' && state.status !== 'lost'
  /** Leaving the folder (another one, or forgetting it) with changes not saved asks first (Confirm). The
   *  popover closes before the question; on «Cancelar» the focus goes back to the indicator. */
  const leave = (kind: 'switch' | 'forget', fn: () => unknown) => async (e: MouseEvent<HTMLButtonElement>) => {
    const pill = e.currentTarget.closest('.storage')?.querySelector<HTMLElement>('.storage-pill') ?? null
    closeFrom(e.currentTarget)
    if (hasUnsaved(state)) {
      const ok = await ask({
        title: kind === 'switch' ? 'Mudar de pasta sem guardar?' : 'Esquecer esta pasta sem guardar?',
        body: (state.status === 'lost'
          ? 'Sem acesso a esta pasta, as alterações que ainda não foram guardadas ficam só nesta janela. '
          : 'Não foi possível guardar as últimas alterações nesta pasta. ')
          + (kind === 'switch' ? 'Se mudares agora, perdes essas alterações.' : 'Se esqueceres esta pasta agora, perdes essas alterações.'),
        confirmLabel: kind === 'switch' ? 'Mudar e perder alterações' : 'Esquecer e perder alterações', tone: 'danger',
      })
      if (!ok) { pill?.focus(); return }
    }
    void fn()
  }

  return (
    <div className="storage">
      <Popover title={shown} className="storage-popover" trigger={(p) => (
        // below 900 px the pill is its state icon only: the tooltip shows its name (only there)
        <Tooltip content={`${shown}: ${view.label}`} kind="label" placement="below" media="(max-width: 899px)">
        <button {...p} type="button" className={`storage-pill storage-${view.tone}`}
          data-state={state.status} data-save={state.status === 'ready' ? state.save.state : undefined} data-tone={view.tone}
          aria-label={`${shown}: ${view.label}`} aria-describedby={hintId}>
          <span className="storage-icon"><StateIcon name={view.icon} /></span>
          <span className="storage-text">
            <span className="storage-name">{shown}</span>
            <span className="storage-label">{view.label}</span>
          </span>
          {/* a phone from 360 px: the changes to download as a number next to the icon (shape, not colour
              alone; shell.css); the full state is in the name */}
          {state.status === 'limited' && state.dirty > 0 && <span className="storage-count" aria-hidden>{state.dirty}</span>}
        </button>
        </Tooltip>
      )}>
        {folderLine && <p className="storage-muted storage-people">{folderLine}</p>}
        {people?.length ? <p className="storage-muted storage-people">{peopleText(people)}</p> : null}
        <div className="storage-popover-state">
          <span className={`storage-icon storage-${view.tone}`}><StateIcon name={view.icon} /></span>
          <div>
            <p className="storage-popover-title">{view.title}</p>
            {view.detail && <p>{view.detail}</p>}
          </div>
        </div>
        {extra}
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
            <button type="button" onClick={leave('switch', () => store.choose())}>Escolher outra pasta</button>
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
        </div>
        {canSwitch && (
          <FolderSwitch folders={[{ id: state.ws, name: state.name, current: true }]} chooseLabel="Escolher outra pasta"
            onChoose={leave('switch', () => store.choose())} />
        )}
        {state.status !== 'limited' && (
          <div className="storage-popover-section">
            <button type="button" className="link" onClick={leave('forget', () => store.forget())}>Esquecer esta pasta</button>
          </div>
        )}
        <p className="storage-muted storage-popover-section">{privacy}</p>
      </Popover>
      <span className="sr-only" id={hintId}>{STORAGE_HINT}</span>
      <span className="sr-only" aria-live="polite">{announced}</span>
      {/* a save that failed and access lost are announced by the FolderGate's toast, which a dialog does not hide */}
      {view.announce === 'alert' && state.status === 'limited' && (
        <p className="sr-only" role="alert">{view.title} {view.detail}</p>
      )}
    </div>
  )
}
