import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type Ref } from 'react'

/** A dashed ident for CSS anchor positioning, from a React id (`:r1:` → `--ui-anchor-r1`). */
const anchorName = (id: string) => `--ui-anchor-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`
const supportsAnchor = () => typeof CSS !== 'undefined' && !!CSS.supports?.('anchor-name: --a')

/**
 * Ties a floating element to its trigger. With CSS anchor positioning (Chrome/Edge 125+) the CSS
 * places it (`position-area` in components.css, with flip fallbacks); this only names the anchor,
 * through the CSSOM (no style attribute in the markup, CSP-safe). Elsewhere (limited mode) it is
 * placed once from the trigger's rectangle when it opens.
 */
function anchor(trigger: HTMLElement, floating: HTMLElement, name: string, side: 'below' | 'above') {
  if (supportsAnchor()) {
    trigger.style.setProperty('anchor-name', name)
    floating.style.setProperty('position-anchor', name)
    return
  }
  const r = trigger.getBoundingClientRect()
  const gap = 8
  const top = side === 'below' ? r.bottom + gap : r.top - floating.offsetHeight - gap
  floating.style.setProperty('inset', 'auto')
  floating.style.setProperty('top', `${Math.max(0, top)}px`)
  floating.style.setProperty('left', `${Math.max(0, Math.min(r.left, innerWidth - floating.offsetWidth))}px`)
}

export type PopoverTriggerProps = { ref: Ref<HTMLButtonElement>; popoverTarget: string; 'aria-haspopup': 'dialog' }

/**
 * Content that opens next to a button, on the native `popover` attribute (fundacao-frontend.md §4.1):
 * the button toggles it (popovertarget, which also exposes aria-expanded), Esc and a click outside
 * close it, and focus goes back to the button. Top layer, so no z-index. Non-modal: Tab moves from the
 * button into the content. `trigger` receives the props to spread on a <button> (or <Button>).
 */
export function Popover({ trigger, title, children, className }: {
  trigger: (props: PopoverTriggerProps) => ReactNode
  /** Names the popover (role=dialog); shown as its heading. */
  title: string
  children: ReactNode
  className?: string
}) {
  const id = useId()
  const popId = `${id}-pop`
  const titleId = `${id}-title`
  const button = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const p = pop.current
    if (!p || !button.current) return
    anchor(button.current, p, anchorName(id), 'below')
    // without anchor positioning, re-place on each opening (the trigger may have moved)
    const onToggle = (e: Event) => {
      if ((e as ToggleEvent).newState === 'open' && button.current) anchor(button.current, p, anchorName(id), 'below')
    }
    p.addEventListener('toggle', onToggle)
    return () => p.removeEventListener('toggle', onToggle)
  }, [id])

  return (
    <>
      {trigger({ ref: button, popoverTarget: popId, 'aria-haspopup': 'dialog' })}
      <div ref={pop} id={popId} popover="auto" role="dialog" aria-labelledby={titleId}
        className={`ui-popover${className ? ` ${className}` : ''}`}>
        <p className="ui-popover__title" id={titleId}>{title}</p>
        {children}
      </div>
    </>
  )
}

const SHOW_DELAY_MS = 300
const HIDE_DELAY_MS = 120

/**
 * A short text shown on hover and on keyboard focus (WCAG 1.4.13: it can be hovered, Esc hides it, it
 * stays while the pointer or focus is on the trigger or on it).
 * - `kind="description"` (default): extra information, linked to the trigger with aria-describedby.
 * - `kind="label"`: repeats the trigger's own accessible name (an icon button's aria-label) for sighted
 *   users; hidden from assistive tech, so it is not read twice.
 * The child must be one focusable element (a button or link). `placement="below"` for triggers at the
 * top of the viewport (the top bar), where there is no room above.
 */
export function Tooltip({ content, kind = 'description', placement = 'above', media, children }: {
  content: string
  kind?: 'description' | 'label'
  placement?: 'above' | 'below'
  /** Show it only while this media query matches (a label tooltip for a control that is icon only at
   *  some widths); otherwise it never opens, so it does not take an Esc either. */
  media?: string
  children: ReactElement<Record<string, unknown>>
}) {
  const id = useId()
  const tipId = `${id}-tip`
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null)
  const tip = useRef<HTMLSpanElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const later = (fn: () => void, ms: number) => { clearTimeout(timer.current); timer.current = setTimeout(fn, ms) }
  const allowed = () => !media || typeof matchMedia === 'undefined' || matchMedia(media).matches
  const show = (delay: number) => {
    if (!allowed()) return
    if (delay) later(() => setOpen(true), delay)
    else { clearTimeout(timer.current); setOpen(true) }
  }
  const hide = () => later(() => setOpen(false), HIDE_DELAY_MS)

  useEffect(() => () => clearTimeout(timer.current), [])
  // Esc hides an open tip (focused or only hovered) and nothing else: preventing the keydown's default
  // stops the browser's close request, so a dialog around it stays open until the next Esc.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      clearTimeout(timer.current)
      setOpen(false)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open])
  useLayoutEffect(() => {
    const t = tip.current
    if (!t || !wrap.current) return
    if (open) {
      t.showPopover?.()
      anchor(wrap.current, t, anchorName(id), placement)
    } else if (t.matches?.(':popover-open')) {
      t.hidePopover?.()
    }
  }, [open, id, placement])

  const describedBy = kind === 'description'
    ? [children.props['aria-describedby'], tipId].filter(Boolean).join(' ')
    : children.props['aria-describedby']
  return (
    <span ref={wrap} className="ui-tooltip-anchor"
      onPointerEnter={() => show(SHOW_DELAY_MS)} onPointerLeave={hide}
      onFocus={(e) => {
        // a programmatic focus marked quiet (a side panel focusing its «Fechar» on opening) shows no tip
        if ((e.target as HTMLElement).hasAttribute?.('data-quiet-focus')) { (e.target as HTMLElement).removeAttribute('data-quiet-focus'); return }
        show(0)
      }} onBlur={() => { clearTimeout(timer.current); setOpen(false) }}>
      {cloneElement(children, { 'aria-describedby': describedBy })}
      {(kind === 'description' || open) && (
        <span ref={tip} id={tipId} popover="manual" role={kind === 'description' ? 'tooltip' : undefined}
          aria-hidden={kind === 'label' || undefined} className={`ui-tooltip${placement === 'below' ? ' ui-tooltip--below' : ''}`} data-open={open || undefined}
          onPointerEnter={() => clearTimeout(timer.current)} onPointerLeave={hide}>
          {content}
        </span>
      )}
    </span>
  )
}
