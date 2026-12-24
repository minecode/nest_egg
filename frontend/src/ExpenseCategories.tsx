import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, fmt, MONTH_SHORT, type ExpensesDetail } from './api'
import { CategoryPanel } from './CategoryPanel'
import { CardWait, DashCard, DashGrid, MoreLink, PagedList, Sparkline } from './DashGrid'
import {
  categoryLines, categoryMoves, extraordinaryYear, monthForecast, moveModes, moveName, movesScope, regularFoot, regularYear,
  type CategorySort, type Move, type MoveMode,
} from './expensesData'
import { dayOf } from './overviewData'
import { Icon } from './primitives/Icon'
import { MoneyDisplay } from './primitives/MoneyDisplay'
import { Segmented } from './primitives/Segmented'
import { qk } from './queryKeys'
import type { Go } from './routing'
import { PHONE, useMedia } from './useMedia'
import { noExtraordinary } from './yearData'

/**
 * Despesas › Por categoria (#221; painel.md §3.4 and §4.3, owner decision 43), on the 12 × 6 grid:
 * - «Categorias que mais mudaram» 8×6: the regular categories, the largest difference first, with a diverging bar;
 *   «Este mês» against each category's forecast (the current year only), «Ano até hoje» against the same months of the
 *   year before. A category opens its side panel (the one of Visão geral › Ano). «Ver todas» is the detail page;
 * - the year's regular spending 4×2, and the extraordinary spending with its categories 4×4.
 */
export function ExpenseCategoriesPage({ d, ws, todayIso, go }: { d: ExpensesDetail; ws: string; todayIso: string; go: Go }) {
  const analytics = useQuery({ queryKey: qk.analytics(ws), queryFn: () => api.analytics(ws) })
  const timeline = useQuery({ queryKey: qk.timeline(ws), queryFn: () => api.timeline(ws) })
  const modes = moveModes(d.year, todayIso)
  const [mode, setMode] = useState<MoveMode>(modes[0])
  const [panel, setPanel] = useState<Move | null>(null)
  const a = analytics.data
  const now = dayOf(todayIso)
  const shownMode = modes.includes(mode) ? mode : modes[0]
  const f = a && shownMode === 'mes' ? monthForecast(a, timeline.data?.rows, todayIso, now.year, now.month) : null
  const moves = a ? categoryMoves(a, f, d.year, todayIso, shownMode) : null
  const reg = regularYear(d, todayIso)
  const extra = extraordinaryYear(d)
  const money = { animate: true, countChanges: false, resetKey: `${ws}|${d.year}` } as const

  return (
    <>
      <DashGrid className="dash--desp-cat">
        <DashCard className="dash-desp__moves" title="Categorias que mais mudaram" open={!!panel}
          actions={<>
            {modes.length > 1
              ? <Segmented value={shownMode} onChange={setMode} label="Período" className="dash-desp__view"
                options={[['mes', 'Este mês'], ['ano', 'Ano até hoje']]} />
              : <span className="dash-muted dash-desp__period">{`${d.year} face a ${d.year - 1}`}</span>}
            <MoreLink go={go} page="despesas" sub="analise/categorias">Ver todas</MoreLink>
          </>}>
          {!moves ? <CardWait error={analytics.error} retry={() => analytics.refetch()} />
            : moves.empty ? <p className="dash-empty">{moves.empty}</p>
              : <MovesList moves={moves.rows} mode={shownMode} year={d.year} open={panel?.key ?? null}
                onOpen={(m) => setPanel((cur) => (cur?.key === m.key ? null : m))} />}
          {moves && !moves.empty && <p className="dash-foot">{movesScope(moves, d.year)}</p>}
        </DashCard>

        <DashCard className="dash-desp__regular" label title={`Despesas regulares de ${d.year}`}>
          <MoneyDisplay value={reg.total} {...money} className="dash-num dash-num--kpi" />
          <p className="dash-foot">{regularFoot(reg)}</p>
        </DashCard>

        <DashCard className="dash-desp__extra" label title={`Extraordinárias de ${d.year}`}>
          <MoneyDisplay value={extra.total} {...money} className="dash-num dash-num--kpi" />
          {extra.rows.length
            ? <PagedList items={extra.rows} keyOf={(r) => r.key} label={`Despesas extraordinárias de ${d.year}`}
              render={(r) => (
                <div className="dash-row">
                  <span className="dash-row__name">{r.category}</span>
                  <span className="dash-row__value">{fmt.eur(r.total)}</span>
                </div>
              )} />
            : <p className="dash-empty">{noExtraordinary(d.year)}</p>}
        </DashCard>
      </DashGrid>
      {panel && a && (
        <CategoryPanel a={a} year={d.year} catKey={panel.key} name={panel.category} todayIso={todayIso} onClose={() => setPanel(null)} />
      )}
    </>
  )
}

/** The categories with their value, the reference and a diverging bar (above: right, below: left), the difference in
 *  words with its sign and an arrow (never colour alone). Each row opens the category's panel. On a phone, two lines
 *  a row (name and value, then the reference with its name and the difference) and no bar. */
function MovesList({ moves, mode, year, open, onOpen }: { moves: Move[]; mode: MoveMode; year: number; open: string | null; onOpen: (m: Move) => void }) {
  const max = Math.max(...moves.map((m) => Math.abs(m.diff)), 0.01)
  return (
    <div className="dash-desp__list">
      <div className="dash-desp__cols dash-desp__cols--moves" aria-hidden>
        <span>Categoria</span><span>{mode === 'mes' ? 'Este mês' : String(year)}</span>
        <span>{mode === 'mes' ? 'Previsto' : String(year - 1)}</span><span /><span>Diferença</span>
      </div>
      <PagedList items={moves} keyOf={(m) => m.key} label="Categorias que mais mudaram" resetKey={mode} className="dash-desp__rows"
        render={(m) => {
          const pct = (Math.abs(m.diff) / max) * 50
          const up = m.diff > 0.004, down = m.diff < -0.004
          return (
            <button type="button" className="dash-desp__row dash-desp__row--moves" aria-expanded={open === m.key}
              aria-label={moveName(m, mode, year)} onClick={() => onOpen(m)}>
              <span className="dash-desp__name">{m.category}</span>
              <span className="dash-desp__num">{fmt.eur(m.now)}</span>
              <span className="dash-desp__num dash-muted"><span className="phone-tag">{mode === 'mes' ? 'Previsto' : year - 1} </span>{fmt.eur(m.ref)}</span>
              <svg className="dash-desp__bar" aria-hidden focusable="false">
                <rect className="dash-desp__bar-axis" x="50%" y="0" width="1" height="100%" />
                {(up || down) && <rect className={`dash-desp__bar-fill dash-desp__bar-fill--${up ? 'up' : 'down'}`}
                  x={up ? '50%' : `${50 - pct}%`} y="25%" width={`${pct}%`} height="50%" rx="2" />}
              </svg>
              <span className="dash-desp__num dash-desp__diff">
                {up || down ? <><Icon name={up ? 'arrowUp' : 'arrowDown'} size={16} />{fmt.eurSigned(m.diff)}</> : '—'}
              </span>
            </button>
          )
        }} />
    </div>
  )
}

const monthsText = (months: (number | null)[]) => months.map((v, i) => `${MONTH_SHORT[i]} ${v == null ? '—' : fmt.eur(v)}`).join(', ')

const SORTS: [CategorySort, string][] = [['valor', 'Valor'], ['nome', 'Nome'], ['diferenca', 'Diferença']]

/**
 * «Todas as categorias» (`#despesas/analise/categorias`; painel.md §4.3 P3): a detail page (it scrolls). Every category
 * of the year, regular and extraordinary, with a search, the sorting, its share of its section, the year before and
 * the line of its 12 months. A table; on a phone a list, each category in two lines and its 12 months under them
 * (telemovel.md §7.4).
 */
export function AllCategoriesPage({ d, ws }: { d: ExpensesDetail; ws: string }) {
  const analytics = useQuery({ queryKey: qk.analytics(ws), queryFn: () => api.analytics(ws) })
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<CategorySort>('valor')
  const searchId = useId()
  const phone = useMedia(PHONE)
  const lines = categoryLines(d, analytics.data ?? null, query, sort)
  return (
    <div className="dash-detail">
      <section className="card desp-all" aria-labelledby={`${searchId}-h`}>
        <h2 id={`${searchId}-h`} className="sr-only">{`Categorias de ${d.year}`}</h2>
        <div className="desp-all__tools">
          <label className="desp-all__search" htmlFor={searchId}>
            <span>Procurar</span>
            <input id={searchId} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Categoria ou grupo" />
          </label>
          <Segmented value={sort} onChange={setSort} label="Ordenar por" options={SORTS} />
        </div>
        <p className="desp-all__count" aria-live="polite">{lines.length === 1 ? '1 categoria' : `${lines.length} categorias`}</p>
        {!lines.length ? <p className="dash-empty">Nenhuma categoria tem esse nome.</p> : phone ? (
          <ul className="phone-list" aria-label={`Despesas de ${d.year} por categoria`}>
            {lines.map((l) => (
              <li key={l.key} className="phone-list__row">
                <div className="phone-list__line">
                  <span className="phone-list__name">{l.category}</span>
                  <b className="phone-list__value">{fmt.eur(l.total)}</b>
                </div>
                <div className="phone-list__line phone-list__line--sub">
                  <span>{[l.group, l.share == null ? null : fmt.pct(l.share)].filter(Boolean).join(' · ')}</span>
                  {l.diff != null && Math.abs(l.diff) >= 0.005 && <span className="phone-list__value">{`${fmt.eurSigned(l.diff)} face a ${d.year - 1}`}</span>}
                </div>
                <Sparkline values={l.months} className="desp-all__spark" />
                <span className="sr-only">{monthsText(l.months)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <table className="dash-table desp-all__table">
            <caption className="sr-only">{`Despesas de ${d.year} por categoria`}</caption>
            <thead>
              <tr>
                <th scope="col">Categoria</th><th scope="col">Grupo</th>
                <th scope="col" className="num">{d.year}</th><th scope="col" className="num">Peso</th>
                <th scope="col" className="num">{d.year - 1}</th><th scope="col" className="num">Diferença</th>
                <th scope="col">Mês a mês</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.key}>
                  <th scope="row">{l.category}</th>
                  <td>{l.group}</td>
                  <td className="num">{fmt.eur(l.total)}</td>
                  <td className="num">{l.share == null ? '—' : fmt.pct(l.share)}</td>
                  <td className="num">{l.before == null ? '—' : fmt.eur(l.before)}</td>
                  <td className="num">{l.diff == null || Math.abs(l.diff) < 0.005 ? '—' : fmt.eurSigned(l.diff)}</td>
                  <td>
                    <Sparkline values={l.months} className="desp-all__spark" />
                    <span className="sr-only">{monthsText(l.months)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
