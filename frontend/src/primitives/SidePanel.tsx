import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from './IconButton'

/** A modal dialog or an open popover handles its own Esc. */
/** Fired when a side panel opens: there is one at a time, so any other closes (painel.md §5.1: «abrir
 *  outro bloco» swaps the panel). */
export const OPEN_EVENT = 'ui-side-panel-open'
/** Fired when a side panel has closed (after it left the DOM): pages that react to a panel (DashGrid) listen
 *  to both, so they do nothing while no panel is open. */
export const CLOSE_EVENT = 'ui-side-panel-close'

/** The part of CloseWatcher the panel uses (not in every TypeScript DOM lib yet). */
type CloseWatcherLike = { onclose: (() => void) | null; destroy: () => void }

const otherLayerOpen = () =>
  !!document.querySelector('dialog[open]') || !!document.activeElement?.closest('[popover]')

/** What stays usable while a panel is open: the top bar (pages, «Por completar», the folder). */
const KEEP = '.topbar'

/**
 * A side panel (painel.md §5.1; owner, 2026-12-18, #206, replaces decision 36): the same everywhere. It takes
 * the full height of the content area, under the top bar, on the right; **everything behind it is blurred and
 * inert**, and the page never reflows. Modal: a dialog (`aria-modal`), Tab stays inside it, «Fechar», Esc or a
 * click on the blurred background closes it, and the focus goes back to the opener.
 * - Rendered in a portal at the end of <body>, so the page (the shell's children but the top bar) can be made
 *   inert while it is open; the top bar stays usable.
 * - Opening moves the focus to «Fechar» (its first control), which announces the title with it.
 * - «Fechar», Esc (anywhere, unless a modal dialog is open or the focus is in a popover) and the background
 *   call `onClose`; the focus then goes back to `returnFocus()`, or to the element that had it when it opened.
 * - It scrolls inside; it slides in from the right with full motion, and only appears when reduced
 *   (components.css).
 * - One at a time: opening a panel closes any other one (its `onClose`), wherever it lives.
 * Mounted while open (`{open && <SidePanel …/>}`), like `Modal`.
 */
export function SidePanel({ id: givenId, title, description, onClose, returnFocus, children, className }: {
  /** for the opener's aria-controls */
  id?: string
  title: string
  description?: ReactNode
  onClose: () => void
  /** Where the focus goes back on close, read at that moment: the control that opened the panel, or a
   *  fallback when that control is gone (e.g. a counter that reached 0). */
  returnFocus?: () => HTMLElement | null
  children?: ReactNode
  className?: string
}) {
  const id = useId()
  const titleId = `${id}-title`
  const close = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  const returnRef = useRef(returnFocus)
  useLayoutEffect(() => { onCloseRef.current = onClose; returnRef.current = returnFocus })

  // The page behind is inert while the panel is open (the shell's children but the top bar). A layout effect
  // declared before the focus one, so on close it is lifted first and the focus can go back into the page.
  useLayoutEffect(() => {
    const shell = document.querySelector('.shell')
    const made = shell ? [...shell.children].filter((el) => !el.matches(KEEP) && !el.hasAttribute('inert')) : []
    for (const el of made) el.setAttribute('inert', '')
    return () => { for (const el of made) el.removeAttribute('inert') }
  }, [])

  // Mounted = opened by the person: focus «Fechar» once (quietly: its tooltip is for the pointer and for
  // moving onto it with Tab, not for this programmatic focus). On close (unmount), give the focus back,
  // unless it already moved elsewhere on purpose (a row that navigates moves it to the new page's heading).
  useLayoutEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const button = close.current
    const panel = button?.closest('[role="dialog"]')
    if (button) {
      button.setAttribute('data-quiet-focus', '')
      button.focus()
    }
    return () => {
      const active = document.activeElement
      const lost = !active || active === document.body || (panel?.contains(active) ?? false)
      if (!lost) return
      const back = returnRef.current?.() ?? (before?.isConnected ? before : null)
      // a dashboard makes the controls under the panel inert while it is open (DashGrid, per element): the
      // opener may be one of them, so lift it first, or it could not take the focus back
      if (back?.hasAttribute('inert')) back.removeAttribute('inert')
      back?.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const onOpen = (e: Event) => { if ((e as CustomEvent<string>).detail !== id) onCloseRef.current() }
    window.addEventListener(OPEN_EVENT, onOpen)
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }))
    return () => {
      window.removeEventListener(OPEN_EVENT, onOpen)
      window.dispatchEvent(new CustomEvent(CLOSE_EVENT, { detail: id }))
    }
  }, [id])

  // Tab stays inside the panel (modal)
  useEffect(() => {
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || otherLayerOpen()) return
      const panel = close.current?.closest('[role="dialog"]')
      if (!panel) return
      const items = [...panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((el) => !el.closest('[hidden], [inert]') && getComputedStyle(el).display !== 'none')
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      const inside = panel.contains(document.activeElement)
      if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onTab)
    return () => window.removeEventListener('keydown', onTab)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || otherLayerOpen()) return
      e.preventDefault()
      onCloseRef.current()
    }
    // window, capture phase: before the tooltips' own Esc (document, capture), so the first Esc closes the
    // panel even while the tooltip of «Fechar» (focused on opening) is showing
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // Android's «back» gesture closes the panel (telemovel.md §4.4), where the browser has CloseWatcher: a
  // <dialog> gets this for free, the panel is not one. No history entry: the address does not change. Esc is
  // handled above, and preventDefault there keeps the watcher from closing a second time.
  useEffect(() => {
    const Watcher = (window as { CloseWatcher?: new () => CloseWatcherLike }).CloseWatcher
    if (!Watcher) return
    let watcher: CloseWatcherLike
    try { watcher = new Watcher() } catch { return }
    watcher.onclose = () => onCloseRef.current()
    return () => watcher.destroy()
  }, [])

  return createPortal(
    <>
      {/* the blurred background: a click on it closes the panel (the keyboard has Esc and «Fechar») */}
      <div className="ui-side-panel-scrim" aria-hidden onClick={() => onCloseRef.current()} />
      <div id={givenId} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`ui-side-panel${className ? ` ${className}` : ''}`}>
        <div className="ui-side-panel__head">
          <div className="ui-side-panel__titles">
            <h2 className="ui-side-panel__title" id={titleId}>{title}</h2>
            {description && <div className="ui-side-panel__desc">{description}</div>}
          </div>
          <IconButton ref={close} icon="close" label="Fechar" size="sm" onClick={() => onCloseRef.current()} />
        </div>
        <div className="ui-side-panel__body">{children}</div>
      </div>
    </>,
    document.body,
  )
}
