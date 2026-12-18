import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { IconButton } from './Button'

/** A modal dialog or an open popover handles its own Esc. */
/** Fired when a side panel opens: there is one at a time, so any other closes (painel.md §5.1: «abrir
 *  outro bloco» swaps the panel). */
export const OPEN_EVENT = 'ui-side-panel-open'
/** Fired when a side panel has closed (after it left the DOM): pages that react to a panel (DashGrid) listen
 *  to both, so they do nothing while no panel is open. */
export const CLOSE_EVENT = 'ui-side-panel-close'

const otherLayerOpen = () =>
  !!document.querySelector('dialog[open]') || !!document.activeElement?.closest('[popover]')

/**
 * A side panel (painel.md §5.1, owner decision 36): it opens on the right, under the page header, to look
 * something up and close it without losing the page. **Not modal**: no scrim, no focus trap, the page
 * behind stays visible and usable, and Tab goes on from the panel into the page.
 * - `role="complementary"` named by its title (not `aria-modal`).
 * - Opening moves the focus to «Fechar» (its first control), which announces the title with it.
 * - «Fechar» and Esc (anywhere, unless a modal dialog is open or the focus is in a popover) call `onClose`; the focus then goes
 *   back to `returnFocus()`, or to the element that had it when it opened.
 * - Keyboard path: the panel sits in the DOM where the caller puts it (the app: right after the top bar,
 *   before <main>), so Tab goes opener → … → the panel → the page; Shift+Tab goes back the same way.
 * - It scrolls inside; it slides in from the right with full motion, and only appears when reduced
 *   (components.css).
 * - One at a time: opening a panel closes any other one (its `onClose`), wherever it lives (the app's
 *   «Por completar», a page's own panel).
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

  // Mounted = opened by the person: focus «Fechar» once (quietly: its tooltip is for the pointer and for
  // moving onto it with Tab, not for this programmatic focus). On close (unmount), give the focus back,
  // unless it already moved elsewhere on purpose (a row that navigates moves it to the new page's heading).
  useLayoutEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const button = close.current
    const panel = button?.closest('aside')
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

  return (
    <aside id={givenId} role="complementary" aria-labelledby={titleId} className={`ui-side-panel${className ? ` ${className}` : ''}`}>
      <div className="ui-side-panel__head">
        <div className="ui-side-panel__titles">
          <h2 className="ui-side-panel__title" id={titleId}>{title}</h2>
          {description && <div className="ui-side-panel__desc">{description}</div>}
        </div>
        <IconButton ref={close} icon="close" label="Fechar" size="sm" onClick={() => onCloseRef.current()} />
      </div>
      <div className="ui-side-panel__body">{children}</div>
    </aside>
  )
}
