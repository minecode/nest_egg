import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { IconButton } from './primitives/Button'
import { CLOSE_EVENT, OPEN_EVENT } from './primitives/SidePanel'

/**
 * The no-scroll dashboard (painel.md §3, D5; #197): a fixed grid of 12 columns × 6 rows that takes the
 * height left under the page header. Cards are placed by the page's CSS (dashboard.css, one class per
 * card) and have a fixed size: the content adapts to the card, never the other way round. What yields
 * when room is short (§3.3): secondary text first (`.dash-y1`, gone in the compact density), then list
 * rows (pagination by the measured height), then charts down to their body. Below 1024 × 600 the cards
 * stack in P1 order and the page may scroll (fallback, §2).
 * Reused by every main page as it moves onto the grid (Visão geral › Ano, Despesas, …).
 */
export function DashGrid({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useCoveredInert(ref)
  return <div ref={ref} className={`dash ${className}`}>{children}</div>
}

/** What can take the focus inside the grid. */
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'

/**
 * The side panel over a dashboard (painel.md §5.1, D6): it covers the right of the grid, never the
 * Disponível, and the page does not shrink under it (the cards keep their size, so the numbers keep their
 * scale). A control it hides must not take the focus out of sight (WCAG 2.4.11): every focusable element of
 * the grid that the panel covers fully or mostly (half its area or more) is inert while it is open; what
 * stays visible keeps working, so another block can swap the panel (owner decision 36).
 * Measured on the panel's layout box (offset*, not its sliding transform). Nothing is observed while no
 * panel is open: the panels announce themselves (SidePanel OPEN_EVENT / CLOSE_EVENT); while one is open,
 * again on resize, on scroll and when the grid's own children change (pagination, data).
 */
function useCoveredInert(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const grid = ref.current
    if (!grid) return
    const made = new Set<Element>()
    let mo: MutationObserver | null = null
    const release = () => { for (const el of made) el.removeAttribute('inert'); made.clear() }
    const update = () => {
      const panel = document.querySelector<HTMLElement>('.ui-side-panel')
      if (!panel) { stop(); return }
      const p = { left: panel.offsetLeft, right: panel.offsetLeft + panel.offsetWidth, top: panel.offsetTop, bottom: panel.offsetTop + panel.offsetHeight }
      const covered = new Set<Element>()
      for (const el of grid.querySelectorAll(FOCUSABLE)) {
        const r = el.getBoundingClientRect()
        const area = r.width * r.height
        if (!area) continue
        const w = Math.max(0, Math.min(r.right, p.right) - Math.max(r.left, p.left))
        const h = Math.max(0, Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top))
        if (w * h >= area / 2) covered.add(el)
      }
      for (const el of made) if (!covered.has(el)) { el.removeAttribute('inert'); made.delete(el) }
      // the attribute itself, not only our record: SidePanel lifts it from an opener to give the focus back
      for (const el of covered) { if (!el.hasAttribute('inert')) el.setAttribute('inert', ''); made.add(el) }
    }
    const start = () => {
      update()
      if (mo) return
      mo = new MutationObserver(update)
      // the grid's direct children (cards) and what they render; not the whole document
      for (const card of grid.children) mo.observe(card, { childList: true, subtree: true })
      window.addEventListener('resize', update)
      window.addEventListener('scroll', update, true)
    }
    function stop() {
      mo?.disconnect()
      mo = null
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      release()
    }
    const onOpen = () => start()
    // after a close another panel may still be open (one swaps the other): measure again, stop if none
    const onClose = () => { if (document.querySelector('.ui-side-panel')) update(); else stop() }
    window.addEventListener(OPEN_EVENT, onOpen)
    window.addEventListener(CLOSE_EVENT, onClose)
    if (document.querySelector('.ui-side-panel')) start()
    return () => {
      window.removeEventListener(OPEN_EVENT, onOpen)
      window.removeEventListener(CLOSE_EVENT, onClose)
      stop()
    }
  }, [ref])
}

/** A card of the grid: an h2 (the title, or a small uppercase label on the KPI cards), the actions in the
 *  top right corner («Ver …», painel.md §3.5), and a body that takes the rest of the card. `open` marks the
 *  card whose side panel is showing (a 2 px outline: shape, not colour alone). */
export function DashCard({ className, title, label = false, actions, open = false, children }: {
  className: string
  title: ReactNode
  /** the title as a KPI label (uppercase, small): the number is the headline */
  label?: boolean
  actions?: ReactNode
  open?: boolean
  children: ReactNode
}) {
  const id = useId()
  return (
    <section className={`dash-card ${className}`} aria-labelledby={id} data-open={open || undefined}>
      <div className="dash-card__head">
        <h2 id={id} className={label ? 'dash-card__label' : 'dash-card__title'}>{title}</h2>
        {actions && <div className="dash-card__actions">{actions}</div>}
      </div>
      <div className="dash-card__body">{children}</div>
    </section>
  )
}

/**
 * How many rows fit in a list, by the measured height (painel.md §5.2): never a fixed number of rows.
 * Rows have a fixed height (`--size-row`, or a multiple of it); the list root takes the room left in its
 * card. Everything fits → no pager; otherwise as many rows as fit above the pager. Re-measured when the
 * window or the card changes. `null` while the size is unknown (no layout, as in tests): show every row.
 */
function usePageSize(root: React.RefObject<HTMLElement | null>, rows: React.RefObject<HTMLElement | null>, count: number, paged: boolean): number | null {
  const [size, setSize] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = root.current
    const list = rows.current
    if (!el || !list) return
    const measure = () => {
      const total = el.clientHeight
      const row = (list.firstElementChild as HTMLElement | null)?.getBoundingClientRect().height ?? 0
      if (!total || !row) { setSize(null); return }
      // a half pixel of slack: fractional heights from the grid's fr rows
      if (count * row <= total + 0.5) { setSize(count); return }
      // the pager takes its own height: measure the rows' region once it shows (a first guess before)
      const fit = paged ? list.clientHeight : total - row
      setSize(Math.max(1, Math.floor((fit + 0.5) / row)))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    ro.observe(list)
    return () => ro.disconnect()
  }, [root, rows, count, paged])
  return size
}

/**
 * A list paginated inside its card (painel.md §5.2): as many rows as fit, and a pager only when there is
 * more than one page: dots (shape), «Linhas 1–3 de 5» (announced) and ‹ › on the right, which keep their
 * place (aria-disabled at either end, decision 22). The current page stays when the size changes, if it
 * still exists.
 */
export function PagedList<T>({ items, keyOf, render, label, className }: {
  items: T[]
  keyOf: (item: T) => string
  render: (item: T) => ReactNode
  /** accessible name of the list */
  label: string
  className?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const rows = useRef<HTMLUListElement>(null)
  const [page, setPage] = useState(0)
  const [paged, setPaged] = useState(false)
  const size = usePageSize(root, rows, items.length, paged)
  const per = size ?? items.length
  const pages = per > 0 ? Math.ceil(items.length / per) : 1
  const needs = pages > 1
  if (needs !== paged) setPaged(needs)
  const current = Math.min(page, pages - 1)
  const start = current * per
  const shown = items.slice(start, start + per)
  return (
    <div ref={root} className={`dash-list${className ? ` ${className}` : ''}`}>
      <ul ref={rows} className="dash-list__rows" aria-label={label}>
        {shown.map((it) => <li key={keyOf(it)} className="dash-list__row">{render(it)}</li>)}
      </ul>
      {needs && (
        <div className="dash-pager">
          <span className="dash-pager__dots" aria-hidden>
            {Array.from({ length: pages }, (_, i) => <i key={i} data-on={i === current || undefined} />)}
          </span>
          <span className="dash-pager__range" aria-live="polite">
            Linhas {start + 1}–{start + shown.length} de {items.length}
          </span>
          <IconButton icon="chevronLeft" label="Página anterior" size="sm" className="dash-pager__step"
            aria-disabled={current === 0 || undefined} onClick={() => setPage(Math.max(0, current - 1))} />
          <IconButton icon="chevronRight" label="Página seguinte" size="sm" className="dash-pager__step"
            aria-disabled={current === pages - 1 || undefined} onClick={() => setPage(Math.min(pages - 1, current + 1))} />
        </div>
      )}
    </div>
  )
}

/** A horizontal bar drawn in SVG (no inline style): `value` of `max`, and an optional mark (the habitual
 *  so far). Decorative: the caller gives the reading in text or in the parent's accessible name. */
export function Meter({ value, max, mark, className }: { value: number; max: number; mark?: number | null; className?: string }) {
  const pct = (v: number) => `${Math.max(0, Math.min(100, max > 0 ? (v / max) * 100 : 0))}%`
  return (
    <svg className={`dash-meter${className ? ` ${className}` : ''}`} aria-hidden focusable="false">
      <rect className="dash-meter__track" width="100%" height="100%" rx="4" />
      <rect className="dash-meter__fill" width={pct(value)} height="100%" rx="4" />
      {mark != null && <rect className="dash-meter__mark" x={pct(mark)} y="0" width="3" height="100%" />}
    </svg>
  )
}

/** A donut drawn as a plain SVG (no Recharts: it shows with the rest of the card). Decorative: the legend or
 *  the table next to it carries the values. Each part's arc starts at 12 o'clock, clockwise. */
export function Donut({ parts, className }: { parts: { key: string; value: number; color: string }[]; className?: string }) {
  const pos = parts.filter((p) => p.value > 0)
  const sum = pos.reduce((s, p) => s + p.value, 0)
  const r = 15.9155 // circumference 100: lengths are % of the circle
  const lens = pos.map((p) => (sum > 0 ? (p.value / sum) * 100 : 0))
  const starts = lens.map((_, i) => lens.slice(0, i).reduce((s, l) => s + l, 0))
  return (
    <svg className={`dash-donut${className ? ` ${className}` : ''}`} viewBox="0 0 42 42" aria-hidden focusable="false">
      <circle cx="21" cy="21" r={r} fill="none" className="dash-donut__track" strokeWidth="7" />
      {pos.map((p, i) => (
        <circle key={p.key} cx="21" cy="21" r={r} fill="none" stroke={p.color} strokeWidth="7"
          strokeDasharray={`${lens[i]} ${100 - lens[i]}`} strokeDashoffset={-starts[i]} />
      ))}
    </svg>
  )
}
