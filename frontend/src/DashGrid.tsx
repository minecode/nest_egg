import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { NO_FORECAST } from './autonomy'
import { Button, IconButton } from './primitives/Button'
import { Skeleton } from './primitives/Feedback'
import { Icon } from './primitives/Icon'
import type { Go } from './routing'
import { NavLink } from './TopBar'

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
  // a side panel makes the whole page inert behind its blurred background (SidePanel, #206)
  return <div className={`dash ${className}`}>{children}</div>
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

/** A horizontal bar drawn in SVG (no inline style): `value` of `max`, and an optional mark (the forecast). Decorative: the caller gives the reading in text or in the parent's accessible name. */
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

/** No forecast monthly expense (ADR-0006, owner decision 13): «Sem previsão» with its icon, and why, in place of a count
 *  of months; no other estimate is shown. */
export function NoForecast({ why }: { why: string }) {
  return (
    <div className="dash-noforecast">
      <p className="dash-state dash-state--none"><Icon name="info" size={18} />{NO_FORECAST}</p>
      <p className="dash-empty">{why}</p>
    </div>
  )
}

/** «Ver …» that opens a side panel: a button with a name and the panel icon (painel.md §5.1). */
export function PanelButton({ label, onClick, expanded }: { label: string; onClick: () => void; expanded: boolean }) {
  return (
    <button type="button" className="dash-more" aria-expanded={expanded} onClick={onClick}>
      {label}<Icon name="panel" size={16} />
    </button>
  )
}

/** «Ver …» that goes to another page or a detail page: a real link with the arrow. */
export function MoreLink({ go, page, sub, children }: { go: Go; page: Parameters<Go>[0]; sub?: string; children: ReactNode }) {
  return (
    <NavLink page={page} sub={sub} current={false} go={go} className="dash-more" focusHeading>
      {children}<Icon name="chevronRight" size={16} />
    </NavLink>
  )
}


/** A card whose data is on its way or failed: the skeleton, or a short message with «Tentar novamente»
 *  (never the error's text: it may carry values). */
export function CardWait({ error, retry }: { error: unknown; retry: () => void }) {
  if (!error) return <div className="dash-wait" aria-busy="true"><Skeleton lines={2} /></div>
  return (
    <div className="dash-wait" role="alert">
      <p>Não foi possível carregar estes dados.</p>
      <Button size="sm" onClick={retry}>Tentar novamente</Button>
    </div>
  )
}
