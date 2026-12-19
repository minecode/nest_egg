import { useQuery } from '@tanstack/react-query'
import { useId, useState, type ReactNode } from 'react'
import { api, fmt, MONTH_SHORT, SERIES, type Analytics } from './api'
import { AXIS, CHART, hatch, type ChartTable } from './chartKit'
import { ChartFrame, TableToggle } from './ChartFrame'
import { Legend, type TipRow } from './charts'
import { CardWait, DashCard, DashGrid, MoreLink, NoForecast } from './DashGrid'
import { Badge } from './primitives/Feedback'
import { Icon, type IconName } from './primitives/Icon'
import { MoneyDisplay } from './primitives/MoneyDisplay'
import { Segmented } from './primitives/Segmented'
import { SidePanel } from './primitives/SidePanel'
import { qk } from './queryKeys'
import type { Go } from './routing'
import { spaces } from './styles/tokens'
import {
  balanceLabel, categoryChanges, changesScope, cumulative, deltaText, expensesFoot, expensesLabel, incomeFoot, incomeLabel,
  monthButtonName, monthPanelTitle, NO_FALL, NO_RISE, NO_YEAR_FORECAST, noCompareText, noExtraordinary, noYearData,
  previousYear, rateFoot, savedSentence, yearFigures, type CategoryChange, type Changes, type Previous, type YearFigures,
} from './yearData'

type Panel = { kind: 'month'; month: number } | { kind: 'cat'; key: string; name: string }
type View = 'mes' | 'acc'

/** The plot's y axis is as wide as a spacing token, so the month buttons under the plot line up with its bars. */
const Y_AXIS = parseInt(spaces['space-10'], 10)
const PLOT_RIGHT = parseInt(spaces['space-2'], 10)

/**
 * Visão geral › Ano (#198; painel.md §3.4 and §4.2, IA-1): replaces the old Análise. Three questions against the year
 * before, on the no-scroll 12 × 6 grid, for the year chosen in the header:
 * 1. «Como vai o ano?» Receitas, Despesas and the Saldo of the whole year (the months to come with the forecast);
 * 2. «O que mudou?» four sentences; the categories open their side panel (P2);
 * 3. «Como vamos acabar?» each month (forecast hatched) or the running saldo against the year before; a month opens
 *    its side panel (P2). The advanced comparisons are the detail page «Comparar períodos» (P3).
 * The three numbers count from 0 when the page or the year loads (3 of the 6 allowed), never when the file is read
 * again on its own, and never under reduced motion (MoneyDisplay).
 */
export function OverviewYear({ ws, year, todayIso, go }: { ws: string; year: number; todayIso: string; go: Go }) {
  const analytics = useQuery({ queryKey: qk.analytics(ws), queryFn: () => api.analytics(ws) })
  const [panel, setPanel] = useState<Panel | null>(null)
  const a = analytics.data
  const f = a ? yearFigures(a, year) : null
  const p = a ? previousYear(a, year) : null
  const money = { animate: true, countChanges: false, resetKey: `${ws}|${year}` } as const
  const wait = !a ? <CardWait error={analytics.error} retry={() => analytics.refetch()} /> : null
  const empty = <p className="dash-empty">{noYearData(year)}</p>
  const toggle = (next: Panel) => setPanel((cur) => (cur && JSON.stringify(cur) === JSON.stringify(next) ? null : next))

  return (
    <>
      <DashGrid className="dash--ano">
        <DashCard className="dash-ano__income" label title={incomeLabel(year)}>
          {wait ?? (!f ? empty : (
            <>
              <MoneyDisplay value={f.income} {...money} className="dash-num dash-num--kpi" />
              <Compare p={p!} now={f.income} pick={(x) => x.income} goodUp year={year} />
              {incomeFoot(f) && <p className="dash-foot dash-y1">{incomeFoot(f)}</p>}
            </>
          ))}
        </DashCard>

        <DashCard className="dash-ano__expenses" label title={expensesLabel(year)}>
          {wait ?? (!f ? empty : f.noForecast ? <NoForecast why={NO_YEAR_FORECAST} /> : (
            <>
              <MoneyDisplay value={f.expenses} {...money} className="dash-num dash-num--kpi" />
              <Compare p={p!} now={f.expenses} pick={(x) => x.expenses} goodUp={false} year={year} />
              <p className="dash-foot dash-y1">{expensesFoot(f)}</p>
            </>
          ))}
        </DashCard>

        <DashCard className="dash-card--hero dash-ano__balance" label title={f ? balanceLabel(f) : balanceLabel({ year, projected: 1 })}>
          {wait ?? (!f ? empty : f.noForecast ? <NoForecast why={NO_YEAR_FORECAST} /> : (
            <>
              <MoneyDisplay value={f.balance} {...money} className="dash-num dash-num--kpi" />
              <Compare p={p!} now={f.balance} pick={(x) => x.balance} goodUp year={year} />
              <p className="dash-foot dash-y1">{rateFoot(f, p!)}</p>
            </>
          ))}
        </DashCard>

        <DashCard className="dash-ano__changes" label title={`O que mudou face a ${year - 1}`} open={panel?.kind === 'cat'}
          actions={<MoreLink go={go} page="despesas" sub="analise">Ver por categoria</MoreLink>}>
          {wait ?? (!f ? empty : (
            <ChangesList f={f} p={p!} ch={categoryChanges(a!, year, todayIso)} year={year}
              open={panel?.kind === 'cat' ? panel.key : null} onCategory={(c) => toggle({ kind: 'cat', key: c.key, name: c.category })} />
          ))}
        </DashCard>

        <YearChartCard a={a ?? null} f={f} p={p} year={year} wait={wait} empty={empty} go={go}
          openMonth={panel?.kind === 'month' ? panel.month : null} onMonth={(month) => toggle({ kind: 'month', month })} />
      </DashGrid>

      {panel?.kind === 'month' && a && f && (
        <MonthPanel a={a} f={f} p={p!} month={panel.month} onClose={() => setPanel(null)} />
      )}
      {panel?.kind === 'cat' && a && (
        <CategoryPanel a={a} year={year} catKey={panel.key} name={panel.name} todayIso={todayIso} onClose={() => setPanel(null)} />
      )}
    </>
  )
}

/** The difference to the year before, in words with its sign and an arrow (never colour alone); green when it is good
 *  news (more income or saldo, less spending). Without the year before, why. */
function Compare({ p, now, pick, goodUp, year }: { p: Previous; now: number; pick: (f: YearFigures) => number; goodUp: boolean; year: number }) {
  if (p.kind !== 'ok') {
    return <p className="dash-line dash-muted dash-ano__nocmp"><Icon name="info" size={16} />{noCompareText(p, year)}</p>
  }
  const diff = now - pick(p.f)
  const r = Math.round(diff * 100) / 100
  const tone = r === 0 ? 'neutral' : (r > 0) === goodUp ? 'positive' : 'negative'
  const icon: IconName = r > 0 ? 'arrowUp' : r < 0 ? 'arrowDown' : 'equal'
  return <p className="dash-line"><Badge tone={tone} icon={icon}>{deltaText(diff, p.f.year)}</Badge></p>
}

/** «O que mudou face a {ano anterior}» (painel.md §4.2 and §8): the saldo, the 2 categories that rose most, the 2 that
 *  fell most (their names open their panel), and the extraordinary spending apart. The months compared at the bottom. */
function ChangesList({ f, p, ch, year, open, onCategory }: {
  f: YearFigures; p: Previous; ch: Changes; year: number; open: string | null; onCategory: (c: CategoryChange) => void
}) {
  // a change has its sign; an extraordinary category, only its amount
  const names = (list: CategoryChange[], signed = true) => list.map((c, i) => (
    <span key={c.key}>
      {i > 0 && (i === list.length - 1 ? ' e ' : ', ')}
      <button type="button" className="dash-link dash-ano__cat" aria-expanded={open === c.key} onClick={() => onCategory(c)}>{c.category}</button>
      {' '}<span className="dash-ano__diff">({signed ? fmt.eurSigned(c.diff) : fmt.eur(c.now)})</span>
    </span>
  ))
  const compared = p.kind === 'ok'
  const diff = compared ? f.balance - p.f.balance : 0
  const extra = ch.extraordinary
  const items: { key: string; icon: IconName; text: ReactNode }[] = compared
    ? [
      f.noForecast
        ? { key: 'saved', icon: 'info', text: NO_YEAR_FORECAST }
        : { key: 'saved', icon: Math.abs(diff) < 0.005 ? 'equal' : diff > 0 ? 'arrowUp' : 'arrowDown', text: savedSentence(diff, year - 1, f.projected > 0) },
      ...(ch.months.length ? [
        { key: 'rises', icon: 'arrowUp' as IconName, text: ch.rises.length ? <>Subiram mais: {names(ch.rises)}.</> : NO_RISE },
        { key: 'falls', icon: 'arrowDown' as IconName, text: ch.falls.length ? <>Desceram mais: {names(ch.falls)}.</> : NO_FALL },
      ] : []),
    ]
    : [{ key: 'none', icon: 'info', text: noCompareText(p, year) }]
  items.push({
    key: 'extra', icon: 'info',
    text: extra.length
      ? <>Extraordinárias à parte: <b>{fmt.eur(ch.temporary)}</b> ({names(extra.slice(0, 2), false).map((n, i) => <span key={i}>{n}</span>)}{extra.length > 2 ? ' e outras' : ''}).</>
      : noExtraordinary(year),
  })
  return (
    <>
      <ul className="dash-ano__sentences">
        {items.map((it) => (
          <li key={it.key}><Icon name={it.icon} size={16} /><span>{it.text}</span></li>
        ))}
      </ul>
      {compared && <p className="dash-foot">{changesScope(ch.months, year)}</p>}
    </>
  )
}

/** «Como vamos acabar?»: the months of the year, each with its income and expenses (the forecast hatched), or the
 *  running saldo against the year before. The table toggle is in the card's header and the table takes the plot's
 *  place (nothing around moves). Under the plot, the months are buttons that open the month's panel (the keyboard
 *  path to a bar; a click on a bar does the same). */
function YearChartCard({ a, f, p, year, wait, empty, go, openMonth, onMonth }: {
  a: Analytics | null; f: YearFigures | null; p: Previous | null; year: number; wait: ReactNode; empty: ReactNode; go: Go
  openMonth: number | null; onMonth: (month: number) => void
}) {
  const [view, setView] = useState<View>('mes')
  const [shown, setShown] = useState(false)
  const tableId = useId()
  const prev = p?.kind === 'ok' ? p.f : a ? yearFigures(a, year - 1) : null
  const title = view === 'mes' ? 'Receitas e despesas' : `Saldo acumulado face a ${year - 1}`
  return (
    <DashCard className="dash-ano__chart" label title={title} open={openMonth != null}
      actions={<>
        <Segmented value={view} onChange={setView} label="Vista do gráfico" className="dash-ano__view"
          options={[['mes', 'Por mês'], ['acc', 'Acumulado']]} />
        {f && <TableToggle shown={shown} onToggle={() => setShown((v) => !v)} controls={tableId} iconOnly />}
        <MoreLink go={go} page="dashboard" sub="ano/comparar">Comparar períodos</MoreLink>
      </>}>
      {wait ?? (!f ? empty : view === 'mes'
        ? <MonthsChart f={f} shown={shown} tableId={tableId} openMonth={openMonth} onMonth={onMonth} />
        : <RunningChart f={f} prev={prev} shown={shown} tableId={tableId} openMonth={openMonth} onMonth={onMonth} />)}
    </DashCard>
  )
}

const rowLabel = (f: YearFigures, i: number) => `${MONTH_SHORT[i]} ${f.year}${f.months[i].projected ? ' (previsão)' : ''}`

function MonthsChart({ f, shown, tableId, openMonth, onMonth }: { f: YearFigures; shown: boolean; tableId: string; openMonth: number | null; onMonth: (m: number) => void }) {
  const rows: TipRow[] = [
    { key: 'income', label: 'Receitas', color: SERIES[0] },
    { key: 'expenses', label: 'Despesas', color: SERIES[1] },
    { key: 'proj', label: 'Previsão', color: CHART.muted, hatched: true },
  ]
  const data = f.months.map((m, i) => ({
    i, name: MONTH_SHORT[i], income: m.present ? m.income : null, expenses: m.present ? m.expenses : null, projected: m.projected,
  }))
  const table: ChartTable = {
    columns: ['Mês', 'Receitas', 'Despesas', 'Saldo'],
    rows: f.months.map((m, i) => ({ label: rowLabel(f, i), values: m.present ? [m.income, m.expenses, m.income - m.expenses] : [null, null, null] })),
  }
  const title = `Receitas e despesas de cada mês de ${f.year}`
  return (
    <div className="dash-ano__plot">
      {!shown && <Legend rows={rows} />}
      <ChartFrame title={title} table={table} height="100%" tableShown={shown} tableId={tableId} className="dash-ano__frame">
        {(R, anim) => shown ? null : (
          <R.ResponsiveContainer width="100%" height="100%">
            <R.BarChart data={data} margin={{ top: 8, right: PLOT_RIGHT, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%"
              onClick={(s: { activeTooltipIndex?: number | string | null }) => { if (s?.activeTooltipIndex != null) onMonth(Number(s.activeTooltipIndex) + 1) }}>
              <R.CartesianGrid vertical={false} />
              <R.XAxis dataKey="name" hide />
              <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={Y_AXIS} />
              <R.Tooltip cursor={{ fill: CHART.grid, opacity: 0.6 }} content={({ active, payload }) => {
                const d = payload?.[0]?.payload as (typeof data)[number] | undefined
                if (!active || !d || d.income == null) return null
                return (
                  <div className="tooltip">
                    <div className="t">{rowLabel(f, d.i)}</div>
                    <div className="row"><span className="k">Receitas</span><span>{fmt.eur(d.income)}</span></div>
                    <div className="row"><span className="k">Despesas</span><span>{fmt.eur(d.expenses)}</span></div>
                  </div>
                )
              }} />
              <R.Bar dataKey="income" radius={[4, 4, 0, 0]} {...anim}>
                {data.map((d) => <R.Cell key={d.i} cursor="pointer" fill={d.projected ? hatch(0) : SERIES[0]} stroke={d.projected ? SERIES[0] : undefined} />)}
              </R.Bar>
              <R.Bar dataKey="expenses" radius={[4, 4, 0, 0]} {...anim}>
                {data.map((d) => <R.Cell key={d.i} cursor="pointer" fill={d.projected ? hatch(1) : SERIES[1]} stroke={d.projected ? SERIES[1] : undefined} />)}
              </R.Bar>
            </R.BarChart>
          </R.ResponsiveContainer>
        )}
      </ChartFrame>
      {!shown && <MonthButtons f={f} openMonth={openMonth} onMonth={onMonth} />}
    </div>
  )
}

function RunningChart({ f, prev, shown, tableId, openMonth, onMonth }: {
  f: YearFigures; prev: YearFigures | null; shown: boolean; tableId: string; openMonth: number | null; onMonth: (m: number) => void
}) {
  const now = cumulative(f), before = cumulative(prev)
  const lastReal = f.months.reduce((k, m, i) => (m.present && !m.projected ? i : k), -1)
  const data = now.map((v, i) => ({
    i, name: MONTH_SHORT[i],
    real: i <= lastReal ? v : null,
    // the forecast part starts at the last real month, so the two lines join
    proj: f.months[i].projected || i === lastReal ? v : null,
    prev: before[i],
  }))
  const rows: TipRow[] = [
    { key: 'real', label: `${f.year}`, color: CHART.primary },
    { key: 'proj', label: `${f.year} (previsão)`, color: CHART.primary, hatched: true },
    ...(prev ? [{ key: 'prev', label: `${f.year - 1}`, color: CHART.muted }] : []),
  ]
  const table: ChartTable = {
    columns: ['Mês', `${f.year}`, ...(prev ? [`${f.year - 1}`] : [])],
    rows: now.map((v, i) => ({ label: rowLabel(f, i), values: [v, ...(prev ? [before[i]] : [])] })),
  }
  const title = `Saldo acumulado de ${f.year}${prev ? ` face a ${f.year - 1}` : ''}`
  return (
    <div className="dash-ano__plot">
      {!shown && <Legend rows={rows} />}
      <ChartFrame title={title} table={table} height="100%" tableShown={shown} tableId={tableId} className="dash-ano__frame">
        {(R, anim) => shown ? null : (
          <R.ResponsiveContainer width="100%" height="100%">
            {/* a composed chart puts each point at the middle of its month, over the month buttons */}
            <R.ComposedChart data={data} margin={{ top: 8, right: PLOT_RIGHT, left: 0, bottom: 0 }}
              onClick={(s: { activeTooltipIndex?: number | string | null }) => { if (s?.activeTooltipIndex != null) onMonth(Number(s.activeTooltipIndex) + 1) }}>
              <R.CartesianGrid vertical={false} />
              <R.XAxis dataKey="name" hide />
              <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={Y_AXIS} />
              <R.ReferenceLine y={0} stroke={CHART.muted} strokeOpacity={0.5} />
              <R.Tooltip cursor={{ stroke: CHART.muted, strokeDasharray: '3 3' }} content={({ active, payload }) => {
                const d = payload?.[0]?.payload as (typeof data)[number] | undefined
                if (!active || !d) return null
                return (
                  <div className="tooltip">
                    <div className="t">{rowLabel(f, d.i)}</div>
                    <div className="row"><span className="k">{f.year}</span><span>{fmt.eur(d.real ?? d.proj)}</span></div>
                    {prev && <div className="row"><span className="k">{f.year - 1}</span><span>{fmt.eur(d.prev)}</span></div>}
                  </div>
                )
              }} />
              {prev && <R.Line dataKey="prev" stroke={CHART.muted} strokeWidth={2} dot={false} connectNulls {...anim} />}
              <R.Line dataKey="proj" stroke={CHART.primary} strokeWidth={2} strokeDasharray="5 4" dot={false} {...anim} />
              <R.Line dataKey="real" stroke={CHART.primary} strokeWidth={2.5} dot={{ r: 3, fill: CHART.primary, stroke: CHART.surface, strokeWidth: 2 }} {...anim} />
            </R.ComposedChart>
          </R.ResponsiveContainer>
        )}
      </ChartFrame>
      {!shown && <MonthButtons f={f} openMonth={openMonth} onMonth={onMonth} />}
    </div>
  )
}

/** The x axis as buttons (one per month, centred under its bars): the keyboard way into a month. */
function MonthButtons({ f, openMonth, onMonth }: { f: YearFigures; openMonth: number | null; onMonth: (m: number) => void }) {
  return (
    <ul className="dash-ano__months" aria-label="Meses">
      {f.months.map((m) => (
        <li key={m.month}>
          <button type="button" className="dash-ano__month" disabled={!m.present} aria-expanded={openMonth === m.month}
            aria-label={monthButtonName(m.month, f.year)} onClick={() => onMonth(m.month)}>
            {MONTH_SHORT[m.month - 1]}
          </button>
        </li>
      ))}
    </ul>
  )
}

// ── side panels (P2) ──

/** A month: its income, expenses and saldo against the same month of the year before, then its expenses by category
 *  (registered; a month still to come has only its forecast). */
function MonthPanel({ a, f, p, month, onClose }: { a: Analytics; f: YearFigures; p: Previous; month: number; onClose: () => void }) {
  const m = f.months[month - 1]
  const before = p.kind === 'ok' ? p.f.months[month - 1] : null
  const raw = a.months.find((x) => x.year === f.year && x.month === month)
  const known = new Map(a.categories.map((c) => [c.key, c]))
  const cats = Object.entries(raw?.by_category ?? {}).filter(([, v]) => v > 0.004).map(([key, v]) => {
    const c = known.get(key)
    return { key, name: c?.category ?? key.slice(key.indexOf('|') + 1), extra: (c?.section ?? key.split('|')[0]) === 'temporaria', value: v }
  }).sort((x, y) => y.value - x.value)
  const regular = cats.filter((c) => !c.extra), extra = cats.filter((c) => c.extra)
  const prevYear = f.year - 1
  const line = (label: string, now: number, then: number | null) => (
    <tr key={label}>
      <th scope="row">{label}</th>
      <td className="num">{fmt.eur(now)}</td>
      {before && <td className="num">{then == null ? '—' : fmt.eur(then)}</td>}
    </tr>
  )
  const list = (caption: string, rows: typeof cats) => (
    <table className="dash-table">
      <caption className="sr-only">{caption}</caption>
      <thead><tr><th scope="col">Categoria</th><th scope="col" className="num">Valor</th></tr></thead>
      <tbody>
        {rows.map((c) => <tr key={c.key}><th scope="row">{c.name}</th><td className="num">{fmt.eur(c.value)}</td></tr>)}
      </tbody>
    </table>
  )
  return (
    <SidePanel title={monthPanelTitle(month, f.year)}
      description={m.projected ? 'Com a previsão: as receitas esperadas e, pelo menos, a despesa prevista.' : `Face a ${MONTH_SHORT[month - 1]} de ${prevYear}.`}
      onClose={onClose}>
      <table className="dash-table">
        <caption className="sr-only">{`Resumo de ${monthPanelTitle(month, f.year)}`}</caption>
        <thead><tr><th scope="col"><span className="sr-only">Valor</span></th><th scope="col" className="num">{f.year}</th>{before && <th scope="col" className="num">{prevYear}</th>}</tr></thead>
        <tbody>
          {line('Receitas', m.income, before?.present ? before.income : null)}
          {line('Despesas', m.expenses, before?.present ? before.expenses : null)}
          <tr className="dash-table__total">
            <th scope="row">Saldo</th>
            <td className="num">{fmt.eur(m.income - m.expenses)}</td>
            {before && <td className="num">{before.present ? fmt.eur(before.income - before.expenses) : '—'}</td>}
          </tr>
        </tbody>
      </table>
      {m.noForecast && <p className="dash-foot dash-panel-note">{NO_YEAR_FORECAST}</p>}
      <h3 className="dash-panel-h">Despesas registadas por categoria</h3>
      {!cats.length ? <p className="dash-foot">Ainda não há despesas registadas neste mês.</p> : <>
        {regular.length > 0 && list('Categorias regulares do mês', regular)}
        {extra.length > 0 && <><h3 className="dash-panel-h">Extraordinárias</h3>{list('Categorias extraordinárias do mês', extra)}</>}
      </>}
    </SidePanel>
  )
}

/** A category: each month of the year against the same month of the year before, and the totals of the months both
 *  have closed (the comparison of «O que mudou»). */
function CategoryPanel({ a, year, catKey, name, todayIso, onClose }: { a: Analytics; year: number; catKey: string; name: string; todayIso: string; onClose: () => void }) {
  const ch = categoryChanges(a, year, todayIso)
  const val = (y: number, m: number) => {
    const x = a.months.find((r) => r.year === y && r.month === m)
    return x ? x.by_category[catKey] ?? 0 : null
  }
  const months = Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => val(year, m) != null)
  const sum = (y: number) => ch.months.reduce((s, m) => s + (val(y, m) ?? 0), 0)
  const now = sum(year), before = sum(year - 1)
  return (
    <SidePanel title={name} description={ch.months.length ? changesScope(ch.months, year) : `Mês a mês em ${year}.`} onClose={onClose}>
      <table className="dash-table">
        <caption className="sr-only">{`${name}: ${year} face a ${year - 1}, mês a mês`}</caption>
        <thead>
          <tr><th scope="col">Mês</th><th scope="col" className="num">{year}</th><th scope="col" className="num">{year - 1}</th><th scope="col" className="num">Diferença</th></tr>
        </thead>
        <tbody>
          {months.map((m) => {
            const v = val(year, m)!, b = val(year - 1, m)
            return (
              <tr key={m}>
                <th scope="row">{MONTH_SHORT[m - 1]}</th>
                <td className="num">{fmt.eur(v)}</td>
                <td className="num">{b == null ? '—' : fmt.eur(b)}</td>
                <td className="num">{b == null ? '—' : fmt.eurSigned(v - b)}</td>
              </tr>
            )
          })}
        </tbody>
        {ch.months.length > 0 && (
          <tfoot>
            <tr>
              <th scope="row">{ch.months.length === 12 ? 'Ano' : `${MONTH_SHORT[ch.months[0] - 1]} a ${MONTH_SHORT[ch.months.at(-1)! - 1]}`}</th>
              <td className="num">{fmt.eur(now)}</td><td className="num">{fmt.eur(before)}</td><td className="num">{fmt.eurSigned(now - before)}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </SidePanel>
  )
}
