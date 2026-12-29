import { useEffect, useId, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react'
import { motionIsFull } from './motion'
import { useMinute } from './useMinute'
import { freshnessText } from './pageHeadText'
import { Button } from './primitives/Button'
import { IconButton } from './primitives/IconButton'
import { ADD_LABELS, ADD_SHORT, IN_PREPARATION, type Go, type Page } from './routing'
import { spaces } from './styles/tokens'
import { NavLink } from './TopBar'

function Freshness({ today, readAt, openedAt, limited, demo, lastExpense }: NonNullable<PageHeadProps['fresh']>) {
  const now = useMinute()
  const t = freshnessText({ today, readAt: new Date(readAt), openedAt: new Date(openedAt), now, limited, demo, lastExpense })
  // not focusable (no tab stop of its own); the mouse gets the long text as a title below 1700 px
  return (
    <p className="page-fresh" data-slot="fresh" data-tone={demo ? 'neutral' : limited ? 'warning' : undefined} title={t.long}>
      <span className="page-fresh-dot" aria-hidden />
      <span className="page-fresh-long">{t.long}</span>
      <span className="page-fresh-short" aria-hidden>{t.short}</span>
    </p>
  )
}

/** The year, prominent and centred on the header (painel.md §3.7): «‹ 2026 ›». ‹ › step through the
 *  file's years; at either end the button stays, aria-disabled with the reason. The value is announced. */
function YearPicker({ year, years, setYear }: { year: number; years: number[]; setYear: (y: number) => void }) {
  const id = useId()
  const i = years.indexOf(year)
  const prev = i > 0 ? years[i - 1] : null
  const next = i >= 0 && i < years.length - 1 ? years[i + 1] : null
  const before = `O ficheiro não tem anos antes de ${years[0]}.`
  const after = `Só vês os anos até ${years.at(-1)}. Podes mostrar mais em Definições › Projeção.`
  const step = (to: number | null, label: string, icon: 'chevronLeft' | 'chevronRight', why: string, whyId: string) => (
    <IconButton icon={icon} label={label} tip={to == null ? why : undefined} className="page-year-step"
      aria-disabled={to == null || undefined} aria-describedby={to == null ? whyId : undefined}
      onClick={() => { if (to != null) setYear(to) }} />
  )
  return (
    <div className="page-year" role="group" aria-label="Ano" data-slot="year">
      {step(prev, 'Ano anterior', 'chevronLeft', before, `${id}-prev`)}
      <span className="page-year-value" aria-live="polite">{year}</span>
      {step(next, 'Ano seguinte', 'chevronRight', after, `${id}-next`)}
      <span className="sr-only" id={`${id}-prev`}>{before}</span>
      <span className="sr-only" id={`${id}-next`}>{after}</span>
    </div>
  )
}

/** The sections of a page as links (tabs). The bold width of each label is reserved (`data-label`,
 *  shell.css), so the current one never pushes the next ones. */
export function SectionNav({ page, sub, title, subs, go }: { page: Page; sub: string; title: string; subs: [string, string][]; go: Go }) {
  const nav = useSectionScroll(sub)
  return (
    <nav ref={nav} className="subnav" aria-label={`Secções de ${title}`}>
      {subs.map(([k, l]) => (
        // a section not built yet: a text tag, and «Simular, em preparação» as its name (the visible
        // name comes first: WCAG 2.5.3)
        <NavLink key={k} page={page} sub={k} current={sub === k} go={go} className="subnav-item"
          aria-label={IN_PREPARATION[page]?.includes(k) ? `${l}, em preparação` : undefined}>
          <span className="subnav-label" data-label={l}>{l}</span>
          {IN_PREPARATION[page]?.includes(k) && <span className="subnav-tag" aria-hidden>Em preparação</span>}
        </NavLink>
      ))}
    </nav>
  )
}

/**
 * Where the sections slide sideways (phones, and below 1100 px), they show which side has more: `data-more`
 * («start», «end» or both) fades that edge (shell.css), and the next item shows half. On arrival the current
 * section is brought into view (smooth with full motion, telemovel.md §10).
 */
function useSectionScroll(sub: string) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const mark = () => {
      const more = [el.scrollLeft > 1 && 'start', el.scrollLeft + el.clientWidth < el.scrollWidth - 1 && 'end'].filter(Boolean).join(' ')
      if (more) el.setAttribute('data-more', more); else el.removeAttribute('data-more')
    }
    mark()
    el.addEventListener('scroll', mark, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(mark)
    ro?.observe(el)
    return () => { el.removeEventListener('scroll', mark); ro?.disconnect() }
  }, [])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || el.scrollWidth <= el.clientWidth) return
    const cur = el.querySelector<HTMLElement>('[aria-current="page"]')
    if (!cur) return
    // only the list scrolls, never the page (scrollIntoView would move the window too)
    // with room for the edge that fades (phone.css), or its name would sit under it; past the ends the browser stops
    const fade = parseFloat(spaces['space-6'])
    const left = Math.max(0, cur.offsetLeft - el.offsetLeft - fade)
    const right = Math.min(el.scrollWidth, cur.offsetLeft - el.offsetLeft + cur.offsetWidth + fade)
    const to = left < el.scrollLeft ? left : right > el.scrollLeft + el.clientWidth ? right - el.clientWidth : null
    if (to != null) el.scrollTo?.({ left: to, behavior: motionIsFull() ? 'smooth' : 'auto' })
  }, [sub])
  return ref
}

export type RefreshProps = { onClick: () => void; busy: boolean; disabled: boolean }

export type PageHeadProps = {
  title: string
  headingRef: Ref<HTMLHeadingElement>
  /** detail pages: «‹ Voltar a …» before the h1 */
  back?: ReactNode
  /** the section tabs (none in Definições, whose sections are a list on the left of the content) */
  sections?: ReactNode
  /** the year, centred; only on the pages that have one */
  year?: { value: number; years: number[]; set: (y: number) => void }
  /** the main action (Visão geral, Despesas, Receitas) */
  action?: { label: string; onClick: () => void; disabled: boolean }
  /** `lastExpense`: the most recent date of the current month's expenses (#189), «Despesas até …» */
  fresh: { today: string; readAt: number; openedAt: number; limited: boolean; demo: boolean; lastExpense?: string | null } | null
  undo: { onClick: () => void; busy: boolean; blocked: string | null }
  /** none on a phone, where it lives in the storage indicator's popover (D3) */
  refresh?: RefreshProps
}

/**
 * The page header (painel.md §3.7, barra-topo.md §5; #193): one row of 52 px, no description, three zones
 * in DOM = visual = Tab order.
 * - Left, pinned: [‹ origem] h1 and the sections.
 * - Centre: the Year, centred on the header (the same x on every page that has one); the only conditional
 *   item, alone, so its absence leaves no gap between buttons.
 * - Right, pinned: the main action (one box: the width of the widest label), the freshness, Desfazer
 *   (always there; aria-disabled with the reason) and «Ler o ficheiro outra vez». These keep one box on
 *   every page, section and detail page at a given width.
 * The `data-slot` attributes are stable hooks for the e2e position test, not UI.
 */
export function PageHead({ title, headingRef, back, sections, year, action, fresh, undo, refresh }: PageHeadProps) {
  const undoWhy = useId()
  return (
    <header className="page-head">
      <div className="page-head__left">
        {back}
        <h1 ref={headingRef} tabIndex={-1} data-slot="title">
          {title}{year && <span className="sr-only"> {year.value}</span>}
        </h1>
        {sections}
      </div>
      <div className="page-head__mid">
        {year && <YearPicker year={year.value} years={year.years} setYear={year.set} />}
      </div>
      <div className="page-head__right">
        {action && (
          <Button variant="primary" icon="plus" className="page-action" data-slot="action" aria-haspopup="dialog"
            onClick={action.onClick} disabled={action.disabled}>
            <span className="page-action-labels">
              {ADD_LABELS.map((l) => l === action.label
                ? <span key={l} className="page-action-label">{l}</span>
                : <span key={l} className="page-action-ghost" aria-hidden>{l}</span>)}
            </span>
            {/* phones from 360 px: «Adicionar» written (shell.css); the name keeps the full label, which contains it */}
            <span className="page-action-short" aria-hidden>{ADD_SHORT}</span>
          </Button>
        )}
        {fresh && <Freshness {...fresh} />}
        <IconButton icon="undo" label="Desfazer" tip={undo.blocked ?? undefined} data-slot="undo"
          aria-disabled={!!undo.blocked || undo.busy || undefined} aria-describedby={undo.blocked ? undoWhy : undefined}
          onClick={undo.onClick} />
        {undo.blocked && <span className="sr-only" id={undoWhy}>{undo.blocked}</span>}
        {refresh && <IconButton icon="refresh" label="Ler o ficheiro outra vez" data-slot="refresh" className={refresh.busy ? 'spinning' : undefined}
          aria-disabled={refresh.disabled || refresh.busy || undefined} onClick={refresh.onClick} />}
      </div>
    </header>
  )
}
