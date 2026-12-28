import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { NO_FORECAST } from './autonomy'
import { Button } from './primitives/Button'
import { IconButton } from './primitives/IconButton'
import { Skeleton } from './primitives/Feedback'
import { Icon } from './primitives/Icon'
import { pageRange, paginate, type Grouping } from './paging'
import type { Go } from './routing'
import { NavLink } from './TopBar'
import { PHONE, useMedia } from './useMedia'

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
 * Not measured with `fixed` (a phone: the card's height comes from its content).
 */
function usePageSize(root: React.RefObject<HTMLElement | null>, rows: React.RefObject<HTMLElement | null>, count: number, paged: boolean, fixed: boolean): number | null {
  const [size, setSize] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = root.current
    const list = rows.current
    if (!el || !list || fixed) return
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
  }, [root, rows, count, paged, fixed])
  return size
}

/** The pager under a paginated list or table: dots (shape), «Linhas 1–3 de 5» (announced) and ‹ › on the right,
 *  which keep their place (aria-disabled at either end, decision 22). */
export function Pager({ page, pages, from, to, total, onPage }: {
  page: number; pages: number; from: number; to: number; total: number; onPage: (p: number) => void
}) {
  return (
    <div className="dash-pager">
      <span className="dash-pager__dots" aria-hidden>
        {Array.from({ length: pages }, (_, i) => <i key={i} data-on={i === page || undefined} />)}
      </span>
      <span className="dash-pager__range" aria-live="polite">Linhas {from}–{to} de {total}</span>
      <IconButton icon="chevronLeft" label="Página anterior" size="sm" className="dash-pager__step"
        aria-disabled={page === 0 || undefined} onClick={() => onPage(Math.max(0, page - 1))} />
      <IconButton icon="chevronRight" label="Página seguinte" size="sm" className="dash-pager__step"
        aria-disabled={page === pages - 1 || undefined} onClick={() => onPage(Math.min(pages - 1, page + 1))} />
    </div>
  )
}

/**
 * A list paginated inside its card (painel.md §5.2): as many rows as fit, and a pager only when there is
 * more than one page. The current page stays when the size changes, if it still exists. With `groups`, the
 * groups' names are rows too, repeated with «(cont.)» at the top of a page (paginate).
 * On a phone the cards stack and there is no height to measure: `phoneRows` a page (telemovel.md §6.1), or all of
 * them where reading the list from top to bottom is the page's task.
 */
export function PagedList<T>({ items, keyOf, render, label, className, groups, resetKey, phoneRows = 5 }: {
  items: T[]
  keyOf: (item: T) => string
  render: (item: T) => ReactNode
  /** accessible name of the list */
  label: string
  className?: string
  groups?: Grouping<T>
  /** back to the first page when this changes (another month, another view) */
  resetKey?: string
  phoneRows?: 5 | 10 | 'all'
}) {
  const phone = useMedia(PHONE)
  const root = useRef<HTMLDivElement>(null)
  const rows = useRef<HTMLUListElement>(null)
  const [page, setPage] = useState(0)
  const [paged, setPaged] = useState(false)
  const [reset, setReset] = useState(resetKey)
  if (reset !== resetKey) { setReset(resetKey); setPage(0) }
  const measured = usePageSize(root, rows, items.length, paged, phone)
  const size = !phone ? measured : phoneRows === 'all' ? null : phoneRows
  const pages = paginate(items, size ?? items.length, groups)
  const needs = pages.length > 1
  if (needs !== paged) setPaged(needs)
  const current = Math.min(page, pages.length - 1)
  const shown = pages[current] ?? []
  const range = pageRange(pages, current, groups?.isHead)
  return (
    <div ref={root} className={`dash-list${className ? ` ${className}` : ''}`}>
      {/* data-rows: a paged list keeps its height on a phone, so the pager stays where the thumb is */}
      <ul ref={rows} className="dash-list__rows" aria-label={label} data-rows={phone && needs ? phoneRows : undefined}>
        {shown.map((it, i) => (
          <li key={`${keyOf(it)}${i === 0 && groups?.isHead(it) ? '|top' : ''}`}
            className={`dash-list__row${groups?.isHead(it) ? ' dash-list__row--head' : ''}`}>{render(it)}</li>
        ))}
      </ul>
      {needs && <Pager page={current} pages={pages.length} {...range} onPage={setPage} />}
    </div>
  )
}

/** A line of values (12 months, say) drawn in plain SVG. Decorative: the caller gives the values in text. */
export function Sparkline({ values, className }: { values: (number | null)[]; className?: string }) {
  const nums = values.map((v) => v ?? 0)
  const max = Math.max(...nums, 0), min = Math.min(...nums, 0)
  const span = max - min || 1
  const pts = nums.map((v, i) => `${(i / Math.max(1, nums.length - 1)) * 100},${30 - ((v - min) / span) * 28 - 1}`).join(' ')
  return (
    <svg className={`dash-spark${className ? ` ${className}` : ''}`} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden focusable="false">
      <polyline points={pts} vectorEffect="non-scaling-stroke" />
    </svg>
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
