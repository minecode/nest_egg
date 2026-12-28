import { useId, type MouseEvent } from 'react'
import { Logo } from '../Brand'
import { BRAND } from '../branding'
import { Popover, Tooltip } from '../primitives/Popover'
import { privacySentence } from '../storage/folderContext'
import { hasData, type FolderState, type FolderStore } from '../storage/folderStore'
import { pendingView, STORAGE_HINT } from '../storage/indicator'
import { StateIcon, StorageIndicator } from '../storage/StorageIndicator'

/** The top bar during the setup (barra-topo.md §2, assistente.md §3.3): only the brand, which is not a link
 *  (there is nowhere to go), and the storage indicator: «Ficheiro por criar» until the file exists, then the
 *  folder's own state («Guardado agora mesmo», «Modo limitado · ficheiro por descarregar»). */
export function SetupBar({ state, store, household, people, busy }: {
  state: FolderState; store: FolderStore; household: string; people: string[]
  /** the file is being created: the folder cannot change now */
  busy: boolean
}) {
  return (
    <header className="topbar setup-topbar">
      <span className="topbar-brand">
        <Logo size={36} />
        <span className="topbar-brand-name">{BRAND.name}</span>
      </span>
      <div className="topbar-end">
        {hasData(state)
          ? <StorageIndicator state={state} store={store} privacy={privacySentence(state, store)} household={household || null} people={people}
            onDownload={() => store.download()} />
          : <PendingIndicator state={state} store={store} busy={busy} />}
      </div>
    </header>
  )
}

/** Before the file exists, the indicator shows the folder's name (the household's comes after «Criar», P5). */
function PendingIndicator({ state, store, busy }: { state: FolderState; store: FolderStore; busy: boolean }) {
  const view = pendingView(state)
  const hintId = useId()
  if (!view) return null
  const folder = state.status === 'empty'
  // limited mode has no folder: the label alone («Modo limitado · ficheiro por criar»)
  const name = folder ? state.name : null
  const label = view.label
  const full = name ? `${name}: ${label}` : label
  const choose = (e: MouseEvent<HTMLButtonElement>) => {
    try { (e.currentTarget.closest('[popover]') as HTMLElement | null)?.hidePopover() } catch { /* not open */ }
    void store.choose()  // the answers stay (the gate keeps them)
  }
  return (
    <div className="storage">
      <Popover title={folder ? state.name : view.title} className="storage-popover" trigger={(p) => (
        <Tooltip content={full} kind="label" placement="below" media="(max-width: 899px)">
          <button {...p} type="button" className={`storage-pill storage-${view.tone}`} data-state={state.status} data-tone={view.tone}
            aria-label={full} aria-describedby={hintId}>
            <span className="storage-icon"><StateIcon name={view.icon} /></span>
            <span className="storage-text">
              {name && <span className="storage-name">{name}</span>}
              <span className="storage-label">{label}</span>
            </span>
          </button>
        </Tooltip>
      )}>
        <div className="storage-popover-state">
          <span className={`storage-icon storage-${view.tone}`}><StateIcon name={view.icon} /></span>
          <div>
            <p className="storage-popover-title">{view.title}</p>
            {view.detail && <p>{view.detail}</p>}
          </div>
        </div>
        {folder && (
          <div className="storage-popover-section">
            <button type="button" onClick={choose} disabled={busy}>Escolher outra pasta</button>
          </div>
        )}
        <p className="storage-muted storage-popover-section">{privacySentence(state, store)}</p>
      </Popover>
      <span className="sr-only" id={hintId}>{STORAGE_HINT}</span>
    </div>
  )
}
