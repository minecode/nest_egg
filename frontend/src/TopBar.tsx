import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { api, type Workspace } from './api'
import { Icon, Logo } from './Brand'
import { BRAND } from './branding'
import { saveFile } from './download'
import { motionIsFull } from './motion'
import { Button } from './primitives/Button'
import { Popover, Tooltip } from './primitives/Popover'
import { fromKeyboard, hrefOf, NAV, SETTINGS_LABEL, type Go, type Page } from './routing'
import { PRIVACY, useFolder } from './storage/folderContext'
import { peopleText, STORAGE_HINT } from './storage/indicator'
import { FolderSwitch, StateIcon, StorageIndicator } from './storage/StorageIndicator'

/** A click that the browser should handle itself (new tab or window: modifier keys, middle button). */
const opensElsewhere = (e: MouseEvent) => e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey

/** A navigation link: a real <a href="#page">, so it can open in a new tab; a plain click navigates
 *  inside the app (page transition with the mouse, instant from the keyboard). Other props (the
 *  Tooltip's aria-describedby, aria-label) go to the <a>. */
export function NavLink({ page, sub, current, go, className, focusHeading, children, ...rest }: {
  page: Page; sub?: string; current: boolean; go: Go; className: string; focusHeading?: boolean; children: ReactNode
  'aria-label'?: string; 'aria-describedby'?: string
}) {
  return (
    <a {...rest} href={hrefOf(page, sub)} className={className} aria-current={current ? 'page' : undefined}
      onClick={(e) => {
        if (opensElsewhere(e)) return
        e.preventDefault()
        go(page, sub, null, { instant: fromKeyboard(e), focusHeading })
      }}>
      {children}
    </a>
  )
}

export const MAIN_ID = 'main-content'

/** «Saltar para o conteúdo»: the first stop of the Tab key. It moves the focus to the main region
 *  without touching the address (the hash is the route here). */
export function SkipLink() {
  return (
    <a className="skip-link" href={`#${MAIN_ID}`} onClick={(e) => {
      e.preventDefault()
      document.getElementById(MAIN_ID)?.focus()
    }}>Saltar para o conteúdo</a>
  )
}

/**
 * The current-page pill (movimento.md #3): an absolute element behind the links, moved with
 * `transform` + `width` (the one width animation the motion rules allow). It slides when the page
 * changes with full motion, and jumps under reduced motion, on resize and when the font arrives.
 * Before it is measured (and with no current item, in Definições) the current link paints its own
 * background, so the current page is always a filled shape, plus aria-current.
 */
function usePill(page: Page) {
  const nav = useRef<HTMLElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  const placed = useRef(false)

  const place = (animate: boolean) => {
    const n = nav.current, p = pill.current
    if (!n || !p) return
    const cur = n.querySelector<HTMLElement>('a[aria-current="page"]')
    if (!cur) { p.removeAttribute('data-on'); placed.current = false; return }
    if (animate && placed.current && motionIsFull()) p.setAttribute('data-animate', '')
    else p.removeAttribute('data-animate')
    // through the CSSOM: no style attribute in the markup (CSP)
    p.style.setProperty('width', `${cur.offsetWidth}px`)
    p.style.setProperty('transform', `translateX(${cur.offsetLeft}px)`)
    p.setAttribute('data-on', '')
    n.setAttribute('data-pill', '')
    placed.current = true
  }

  // on each page change, in the commit (inside the page's view transition, whose live snapshot of the
  // bar shows the slide)
  useLayoutEffect(() => { place(true) }, [page])
  useEffect(() => {
    const n = nav.current
    if (!n) return
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => place(false))
    ro?.observe(n)
    void document.fonts?.ready.then(() => place(false))
    return () => ro?.disconnect()
  }, [])
  return { nav, pill }
}

/** True once the page has scrolled: the bar then shows its bottom border. */
function useScrolled() {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY >= 4) // the border shows after 4 px (barra-topo.md §2)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  return scrolled
}

/**
 * The top bar (#173): brand, the five pages, the storage indicator (always visible: sticky, #175), and
 * Definições as a gear. DOM order = visual order = Tab order. Below --breakpoint-compact the pages are
 * icons only, each with its name (visually hidden text) and a visible tooltip; the current page is a
 * filled pill + aria-current, never colour alone.
 */
export function TopBar({ page, go, people, workspaces, ws, onSelectWs, onManage }: {
  page: Page; go: Go; people: string[] | undefined
  /** dev harness only (no folder layer): the API server's workspaces */
  workspaces: Workspace[] | undefined; ws: string | null; onSelectWs: (id: string) => void; onManage: () => void
}) {
  const { nav, pill } = usePill(page)
  const scrolled = useScrolled()
  const folder = useFolder()

  return (
    <header className="topbar" data-scrolled={scrolled || undefined}>
      <a className="topbar-brand" href={hrefOf('dashboard')} aria-label={`${BRAND.name}, Visão geral`}
        onClick={(e) => {
          if (opensElsewhere(e)) return
          e.preventDefault()
          go('dashboard', undefined, null, { instant: fromKeyboard(e), focusHeading: true })
        }}>
        <Logo size={36} />
        <span className="topbar-brand-name">{BRAND.name}</span>
      </a>

      <nav ref={nav} className="topnav" aria-label="Páginas">
        <span ref={pill} className="topnav-pill" aria-hidden />
        {NAV.map((it) => (
          <Tooltip key={it.page} content={it.label} kind="label" placement="below">
            <NavLink page={it.page} current={page === it.page} go={go} className="topnav-item" focusHeading>
              <Icon name={it.icon} size={20} /><span className="topnav-label">{it.label}</span>
            </NavLink>
          </Tooltip>
        ))}
      </nav>

      <div className="topbar-end">
        {folder
          ? <>
            <StorageIndicator state={folder.state} store={folder.store} privacy={PRIVACY} people={people}
              onDownload={async () => {
                try { saveFile(await api.downloadWorkspaceFile(folder.state.ws)) } catch { /* the indicator already says what is wrong */ }
              }} />
            {/* limited mode: «Descarregar ficheiro» always in the bar (ligar-pasta.md §5.3) */}
            {folder.state.status === 'limited' && !folder.state.demo && (
              /* primary while there are changes to download, secondary when everything is downloaded */
              <Tooltip content="Descarregar ficheiro" kind="label" placement="below">
                <button type="button" className={`topbar-download ui-button ui-button--${folder.state.dirty > 0 ? 'primary' : 'secondary'}`}
                  onClick={() => folder.store.download()}>
                  <Icon name="download" size={18} /><span className="topbar-download-label">Descarregar ficheiro</span>
                </button>
              </Tooltip>
            )}
          </>
          : <HarnessFolder workspaces={workspaces} ws={ws} people={people} onSelect={onSelectWs} onManage={onManage} />}
        <Tooltip content={SETTINGS_LABEL} kind="label" placement="below">
          <NavLink page="definicoes" current={page === 'definicoes'} go={go} className="topbar-settings" focusHeading aria-label={SETTINGS_LABEL}>
            <Icon name="definicoes" size={20} />
          </NavLink>
        </Tooltip>
      </div>
    </header>
  )
}

/** Dev harness (FastAPI, no folder layer): the indicator's place, with the workspace's name and the
 *  «ready» state (each write is saved by the server); its popover has the people and «Mudar de pasta»
 *  with the workspaces and «Gerir pastas» (the folders dialog). */
function HarnessFolder({ workspaces, ws, people, onSelect, onManage }: {
  workspaces: Workspace[] | undefined; ws: string | null; people: string[] | undefined
  onSelect: (id: string) => void; onManage: () => void
}) {
  const hintId = useId()
  const current = workspaces?.find((w) => w.id === ws)
  // no folder open (none yet, or it went away): keep the way to the folders dialog
  if (!current) {
    return workspaces
      ? <Button variant="secondary" size="sm" icon="folder" onClick={onManage}>Gerir pastas</Button>
      : null
  }
  const close = (el: Element) => {
    try { (el.closest('[popover]') as HTMLElement | null)?.hidePopover() } catch { /* not open */ }
  }
  return (
    <div className="storage">
      <Popover title={current.name} className="storage-popover" trigger={(p) => (
        <button {...p} type="button" className="storage-pill storage-ok" data-state="ready" data-tone="ok"
          aria-label={`${current.name}: Guardado`} aria-describedby={hintId}>
          <span className="storage-icon"><StateIcon name="folder-check" /></span>
          <span className="storage-text">
            <span className="storage-name">{current.name}</span>
            <span className="storage-label">Guardado</span>
          </span>
        </button>
      )}>
        {people?.length ? <p className="storage-muted storage-people">{peopleText(people)}</p> : null}
        <FolderSwitch folders={workspaces!.map((w) => ({ id: w.id, name: w.name, current: w.id === ws }))}
          onOpen={(id, e) => { close(e.currentTarget); onSelect(id) }}
          chooseLabel="Gerir pastas" onChoose={(e) => { close(e.currentTarget); onManage() }} />
      </Popover>
      <span className="sr-only" id={hintId}>{STORAGE_HINT}</span>
    </div>
  )
}
