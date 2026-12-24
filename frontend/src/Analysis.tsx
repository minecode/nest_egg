import { useQuery } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { api, fmt, MONTH_SHORT, SERIES, type Analytics, type AnalyticsMonth } from './api'
import { AXIS, CHART, MONEY_AXIS, hatch, useMonthTicks, type ChartTable } from './chartKit'
import { ChartFrame } from './ChartFrame'
import { qk } from './queryKeys'
import { useColor } from './colorsContext'
import { Legend } from './charts'
import { Section } from './Dashboard'
import { Choice } from './primitives/Choice'
import { Segmented } from './ui'
import { PHONE, useMedia } from './useMedia'

/* ------------------------------------------------------------------ windows */

type Kind = 'mtd' | 'qtd' | 'ytd' | 'r3' | 'r6' | 'r12' | 'ano' | 'n12'
type Cmp = 'yoy' | 'prev'
const KINDS: [Kind, string][] = [
  ['mtd', 'Mês'], ['qtd', 'Trimestre'], ['ytd', 'Ano até hoje'], ['r3', '3 meses'], ['r6', '6 meses'],
  ['r12', '12 meses'], ['ano', 'Ano completo'], ['n12', 'Próximos 12'],
]
const KIND_HINT: Record<Kind, string> = {
  mtd: 'o mês de referência (MTD)', qtd: 'do início do trimestre até ao mês de referência (QTD)',
  ytd: 'de janeiro até ao mês de referência (YTD)', r3: 'os últimos 3 meses', r6: 'os últimos 6 meses',
  r12: 'os últimos 12 meses', ano: 'o ano inteiro, com a previsão dos meses que faltam', n12: 'os 12 meses seguintes ao de referência (previsão)',
}
const ix = (y: number, m: number) => y * 12 + m - 1
const ym = (i: number) => ({ y: Math.floor(i / 12), m: (i % 12) + 1 })
const label = (i: number) => { const { y, m } = ym(i); return `${MONTH_SHORT[m - 1]} ${String(y).slice(2)}` }
const range = (a: number, b: number) => (b < a ? [] : Array.from({ length: b - a + 1 }, (_, k) => a + k))

function windowOf(kind: Kind, a: number): [number, number] {
  const { y, m } = ym(a)
  switch (kind) {
    case 'mtd': return [a, a]
    case 'qtd': return [a - ((m - 1) % 3), a]
    case 'ytd': return [ix(y, 1), a]
    case 'r3': return [a - 2, a]
    case 'r6': return [a - 5, a]
    case 'r12': return [a - 11, a]
    case 'ano': return [ix(y, 1), ix(y, 12)]
    case 'n12': return [a + 1, a + 12]
  }
}
const shift = (w: [number, number], cmp: Cmp): [number, number] => {
  const n = cmp === 'yoy' ? 12 : w[1] - w[0] + 1
  return [w[0] - n, w[1] - n]
}
const winLabel = (w: [number, number]) => (w[0] === w[1] ? label(w[0]) : `${label(w[0])} – ${label(w[1])}`)

/* ------------------------------------------------------------------ values */

/** What a month counts for. Real: what happened (future months count 0). With the forecast: the
 *  current month counts the expected income and at least the average expense; future months the
 *  forecast income and the Sumário's projected expense. */
type Val = { income: number; expenses: number; regular: number; temporary: number; projected: boolean }
function valueOf(m: AnalyticsMonth | undefined, forecast: boolean): Val {
  if (!m) return { income: 0, expenses: 0, regular: 0, temporary: 0, projected: false }
  if (m.is_future) {
    if (!forecast) return { income: 0, expenses: 0, regular: 0, temporary: 0, projected: false }
    return { income: m.income, expenses: m.expenses_projected, regular: m.expenses_projected - m.expenses_temporary, temporary: m.expenses_temporary, projected: true }
  }
  if (m.is_current && forecast) {
    const exp = Math.max(m.expenses, m.expenses_forecast_avg ?? 0)
    return { income: Math.max(m.income, m.income_expected), expenses: exp, regular: exp - m.expenses_temporary, temporary: m.expenses_temporary, projected: true }
  }
  return { income: m.income, expenses: m.expenses, regular: m.expenses_regular, temporary: m.expenses_temporary, projected: false }
}

type Agg = {
  months: number; income: number; expenses: number; regular: number; temporary: number; balance: number
  rate: number | null; avgExpense: number; nwStart: number | null; nwEnd: number | null; nwChange: number | null
  byCat: Record<string, number>; byPerson: Record<string, number>; byOther: Record<string, number>
  projectedMonths: number; hasData: boolean
}
const FORECAST_CAT = '__forecast'

function aggregate(w: [number, number], by: Map<number, AnalyticsMonth>, forecast: boolean): Agg {
  const a: Agg = {
    months: 0, income: 0, expenses: 0, regular: 0, temporary: 0, balance: 0, rate: null, avgExpense: 0,
    nwStart: null, nwEnd: null, nwChange: null, byCat: {}, byPerson: {}, byOther: {}, projectedMonths: 0, hasData: false,
  }
  const add = (o: Record<string, number>, k: string, v: number) => { o[k] = (o[k] ?? 0) + v }
  for (const i of range(w[0], w[1])) {
    const m = by.get(i)
    a.months++
    if (!m) continue
    const v = valueOf(m, forecast)
    if (m.is_future && !forecast) continue
    a.hasData = true
    a.income += v.income; a.expenses += v.expenses; a.regular += v.regular; a.temporary += v.temporary
    if (v.projected) a.projectedMonths++
    for (const [k, x] of Object.entries(m.by_category)) add(a.byCat, k, x)
    const unexplained = v.expenses - m.expenses
    if (unexplained > 0.005) add(a.byCat, FORECAST_CAT, unexplained)
    const people = m.is_current && forecast ? null : m.by_person
    if (people) for (const [k, x] of Object.entries(people)) add(a.byPerson, k, x)
    for (const [k, x] of Object.entries(m.other_by_category)) add(a.byOther, k, x)
  }
  a.balance = a.income - a.expenses
  a.rate = a.income > 0 ? a.balance / a.income : null
  a.avgExpense = a.months ? a.expenses / a.months : 0
  a.nwStart = by.get(w[0] - 1)?.net_worth ?? null
  a.nwEnd = by.get(w[1])?.net_worth ?? null
  a.nwChange = a.nwStart != null && a.nwEnd != null ? a.nwEnd - a.nwStart : null
  return a
}

/* ------------------------------------------------------------------ small pieces */

function Delta({ cur, cmp, goodUp = true, pct = true, asPoints = false }: { cur: number | null; cmp: number | null; goodUp?: boolean; pct?: boolean; asPoints?: boolean }) {
  if (cur == null || cmp == null) return <span className="muted">—</span>
  const d = cur - cmp
  if (Math.abs(d) < 0.005) return <span className="muted">= igual</span>
  const good = goodUp ? d > 0 : d < 0
  const rel = pct && !asPoints && Math.abs(cmp) > 0.005 ? d / Math.abs(cmp) : null
  return (
    <span className={good ? 'up' : 'down'}>
      {d > 0 ? '▲' : '▼'} {asPoints ? `${(Math.abs(d) * 100).toFixed(1).replace('.', ',')} p.p.` : fmt.eurShort(Math.abs(d))}
      {rel != null && <small> ({rel > 0 ? '+' : '−'}{fmt.pct(Math.abs(rel))})</small>}
    </span>
  )
}

function Stat({ label: l, value, cmp, children, accent }: { label: string; value: string; cmp: ReactNode; children?: ReactNode; accent?: boolean }) {
  return (
    <div className={`card kpi${accent ? ' accent' : ''}`}>
      <div className="label">{l}</div>
      <div className="value">{value}</div>
      <div className="foot">{children}</div>
      <div className="foot cmp">{cmp}</div>
    </div>
  )
}

function Spark({ values, color, highlight }: { values: number[]; color: string; highlight: [number, number] }) {
  const w = 84, h = 24
  const max = Math.max(...values, 0.01), min = Math.min(...values, 0)
  const x = (i: number) => (values.length < 2 ? w / 2 : (i / (values.length - 1)) * w)
  const y = (v: number) => h - 2 - ((v - min) / (max - min || 1)) * (h - 4)
  return (
    <svg width={w} height={h} className="spark" aria-hidden>
      <rect x={x(highlight[0]) - 2} y={0} width={Math.max(4, x(highlight[1]) - x(highlight[0]) + 4)} height={h} fill={CHART.grid} rx={2} />
      <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={color} strokeWidth={1.5} />
      <circle cx={x(values.length - 1)} cy={y(values.at(-1) ?? 0)} r={2.5} fill={color} />
    </svg>
  )
}

/* ------------------------------------------------------------------ page */

/** Visão geral › Análise: any time window (MTD, QTD, YTD, rolling 3/6/12, the whole year, the next 12
 *  months) against the same period last year or the period before, by category and by source, plus
 *  the forecast to the end of the year. */
export function AnalysisPage({ ws, year }: { ws: string; year: number }) {
  const q = useQuery({ queryKey: qk.analytics(ws), queryFn: () => api.analytics(ws) })
  if (!q.data) return <div className="span-12 empty">{q.error ? String((q.error as Error).message) : 'A carregar a análise…'}</div>
  return <Analysis key={year} a={q.data} year={year} />
}

function Analysis({ a, year }: { a: Analytics; year: number }) {
  const color = useColor()
  const phone = useMedia(PHONE)
  const today = new Date(a.today)
  const nowIx = ix(today.getFullYear(), today.getMonth() + 1)
  const by = useMemo(() => new Map(a.months.map((m) => [ix(m.year, m.month), m])), [a])
  const first = ix(a.months[0].year, a.months[0].month), last = ix(a.months.at(-1)!.year, a.months.at(-1)!.month)
  const [kind, setKind] = useState<Kind>('ytd')
  const [cmp, setCmp] = useState<Cmp>('yoy')
  const [anchor, setAnchor] = useState(() => (year === today.getFullYear() ? nowIx : Math.min(last, ix(year, 12))))
  const [forecastPref, setForecast] = useState(false)
  const forced = kind === 'ano' || kind === 'n12'
  const forecast = forced || forecastPref
  const w = windowOf(kind, anchor), wc = shift(w, cmp)
  const cur = useMemo(() => aggregate(w, by, forecast), [w[0], w[1], by, forecast]) // eslint-disable-line react-hooks/exhaustive-deps
  const prv = useMemo(() => aggregate(wc, by, forecast), [wc[0], wc[1], by, forecast]) // eslint-disable-line react-hooks/exhaustive-deps
  const touchesFuture = w[1] > nowIx
  const cmpName = cmp === 'yoy' ? 'mesmo período do ano anterior' : 'período anterior'

  return (
    <>
      <section className="card span-12 analysis-bar">
        <div className="analysis-controls">
          <div>
            <span className="ctl-label">Período</span>
            <Choice value={kind} onChange={setKind} options={KINDS} label="Período" />
          </div>
          <div className="ctl-row">
            <div>
              <span className="ctl-label">Mês de referência</span>
              <div className="anchor-pick">
                <button type="button" className="icon" aria-label="Mês anterior" disabled={anchor <= first} onClick={() => setAnchor(anchor - 1)}>‹</button>
                {/* a phone: the month's name between the arrows, one control instead of four (telemovel.md §7.8) */}
                {phone ? <span className="anchor-name" aria-live="polite">{`${MONTH_SHORT[ym(anchor).m - 1]} ${ym(anchor).y}`}</span> : <>
                  <select value={ym(anchor).m} aria-label="Mês" onChange={(e) => setAnchor(Math.min(last, Math.max(first, ix(ym(anchor).y, Number(e.target.value)))))}>
                    {MONTH_SHORT.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
                  </select>
                  <select value={ym(anchor).y} aria-label="Ano" onChange={(e) => setAnchor(Math.min(last, Math.max(first, ix(Number(e.target.value), ym(anchor).m))))}>
                    {range(ym(first).y, ym(last).y).map((yy) => <option key={yy} value={yy}>{yy}</option>)}
                  </select>
                </>}
                <button type="button" className="icon" aria-label="Mês seguinte" disabled={anchor >= last} onClick={() => setAnchor(anchor + 1)}>›</button>
                <button type="button" className="link today-btn" onClick={() => setAnchor(nowIx)} disabled={anchor === nowIx}>hoje</button>
              </div>
            </div>
            <div>
              <span className="ctl-label">Comparar com</span>
              <Segmented value={cmp} onChange={setCmp} label="Comparar com" options={[['yoy', 'Ano anterior'], ['prev', 'Período anterior']]} />
            </div>
            <label className="check-inline" title={forced ? 'Este período inclui sempre a previsão' : 'Mês atual com a receita esperada e pelo menos a despesa média; meses futuros com a previsão'}>
              <input type="checkbox" checked={forecast} disabled={forced} onChange={(e) => setForecast(e.target.checked)} /> Incluir previsão
            </label>
          </div>
        </div>
        <p className="hint">
          <b>{winLabel(w)}</b> ({KIND_HINT[kind]}) contra <b>{winLabel(wc)}</b> ({cmpName}).
          {kind === 'mtd' && anchor === nowIx && ` O mês vai no dia ${today.getDate()}: o homólogo conta inteiro.`}
          {cur.projectedMonths > 0 && ` ${cur.projectedMonths === 1 ? '1 mês' : `${cur.projectedMonths} meses`} com previsão (às riscas nos gráficos).`}
          {touchesFuture && !forecast && ' Os meses futuros contam como 0. Liga «Incluir previsão» para os contar.'}
          {!prv.hasData && ' Sem dados no período de comparação.'}
        </p>
      </section>

      <div className="span-12 kpis analysis-kpis">
        <Stat accent label="Receita" value={fmt.eur(cur.income)} cmp={<Delta cur={cur.income} cmp={prv.hasData ? prv.income : null} />}>
          antes {prv.hasData ? fmt.eurShort(prv.income) : '—'}
        </Stat>
        <Stat label="Despesa regular" value={fmt.eur(cur.regular)} cmp={<Delta cur={cur.regular} cmp={prv.hasData ? prv.regular : null} goodUp={false} />}>
          antes {prv.hasData ? fmt.eurShort(prv.regular) : '—'}
        </Stat>
        <Stat label="Média regular / mês" value={fmt.eur(cur.months ? cur.regular / cur.months : 0)}
          cmp={<Delta cur={cur.months ? cur.regular / cur.months : 0} cmp={prv.hasData && prv.months ? prv.regular / prv.months : null} goodUp={false} />}>
          {cur.months === 1 ? '1 mês' : `${cur.months} meses`}
        </Stat>
        <Stat label="Despesa extraordinária" value={fmt.eur(cur.temporary)} cmp={<span className="muted">não comparável</span>}>
          total com regulares {fmt.eurShort(cur.expenses)}
        </Stat>
        <Stat label="Poupança" value={fmt.eur(cur.balance)} cmp={<Delta cur={cur.balance} cmp={prv.hasData ? prv.balance : null} />}>
          taxa {fmt.pct(cur.rate)}{prv.hasData ? ` (antes ${fmt.pct(prv.rate)})` : ''}
        </Stat>
        <Stat label="Património" value={cur.nwChange == null ? '—' : `${cur.nwChange >= 0 ? '+' : '−'}${fmt.eur(Math.abs(cur.nwChange))}`}
          cmp={<Delta cur={cur.nwChange} cmp={prv.nwChange} />}>
          {cur.nwEnd != null ? `${fmt.eurShort(cur.nwEnd)} em ${label(w[1])}` : 'sem Sumário'}
        </Stat>
      </div>

      <Insights cur={cur} prv={prv} a={a} cmpName={cmpName} />

      <Section title="Evolução" hint="Mês a mês e acumulado no ano.">
        <section className="card span-12">
          <MonthlyCompare w={w} wc={wc} by={by} forecast={forecast} cmpName={cmpName} />
        </section>
        <section className="card span-7 fill">
          <YearToDate anchor={anchor} by={by} nowIx={nowIx} />
        </section>
        <section className="card span-5">
          <SourcesTable a={a} cur={cur} prv={prv} cmpName={cmpName} color={color} />
        </section>
      </Section>

      <Section title="Despesas regulares por categoria" hint={`Só as despesas regulares: as extraordinárias (compras pontuais, viagens…) não têm comparação de um ano para o outro. Período contra o ${cmpName}.`}>
        <section className="card span-12">
          <CategoryTable a={a} cur={cur} prv={prv} w={w} by={by} color={color} forecast={forecast} />
        </section>
      </Section>

      <Section title="Futuro" hint="Receita esperada (inclui o que ainda está por receber este mês) e despesa projetada pelo Sumário. Não depende do período escolhido.">
        <Future a={a} by={by} nowIx={nowIx} />
      </Section>
    </>
  )
}

/* ------------------------------------------------------------------ insights */

/** Regular categories that exist in both periods (a category with nothing to compare with is left out). */
function regularKeys(a: Analytics, cur: Agg, prv: Agg) {
  const regular = new Set(a.categories.filter((c) => c.section !== 'temporaria').map((c) => c.key))
  return [...new Set([...Object.keys(cur.byCat), ...Object.keys(prv.byCat)])].filter((k) => regular.has(k))
}

function Insights({ cur, prv, a, cmpName }: { cur: Agg; prv: Agg; a: Analytics; cmpName: string }) {
  if (!prv.hasData || !cur.hasData) return null
  const name = (k: string) => a.categories.find((c) => c.key === k)?.category ?? k
  const diffs = regularKeys(a, cur, prv).filter((k) => Math.abs(prv.byCat[k] ?? 0) > 0.005)
    .map((k) => ({ k, d: (cur.byCat[k] ?? 0) - (prv.byCat[k] ?? 0) })).filter((x) => Math.abs(x.d) >= 1)
  const up = [...diffs].sort((x, y) => y.d - x.d).filter((x) => x.d > 0).slice(0, 3)
  const down = [...diffs].sort((x, y) => x.d - y.d).filter((x) => x.d < 0).slice(0, 3)
  const items: ReactNode[] = []
  const dExp = cur.regular - prv.regular
  if (Math.abs(dExp) >= 1) items.push(<>Despesa regular <b className={dExp > 0 ? 'down' : 'up'}>{dExp > 0 ? 'mais' : 'menos'} {fmt.eur(Math.abs(dExp))}</b> do que no {cmpName}.</>)
  if (up.length) items.push(<>Subiram mais: {up.map((x, i) => <span key={x.k}>{i ? ', ' : ''}<b>{name(x.k)}</b> <span className="down">+{fmt.eurShort(x.d)}</span></span>)}.</>)
  if (down.length) items.push(<>Desceram mais: {down.map((x, i) => <span key={x.k}>{i ? ', ' : ''}<b>{name(x.k)}</b> <span className="up">−{fmt.eurShort(-x.d)}</span></span>)}.</>)
  const dInc = cur.income - prv.income
  if (Math.abs(dInc) >= 1) items.push(<>Receita <b className={dInc > 0 ? 'up' : 'down'}>{dInc > 0 ? 'mais' : 'menos'} {fmt.eur(Math.abs(dInc))}</b>{cur.rate != null && prv.rate != null ? <>; taxa de poupança {fmt.pct(prv.rate)} → <b>{fmt.pct(cur.rate)}</b></> : null}.</>)
  if (cur.temporary > 0.005) items.push(<>Despesas extraordinárias no período: {fmt.eur(cur.temporary)} <span className="muted">(fora das comparações)</span>.</>)
  if (!items.length) return null
  return (
    <section className="card span-12 insights">
      <h3>Em resumo</h3>
      <ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </section>
  )
}

/* ------------------------------------------------------------------ month by month */

type MetricKey = 'income' | 'expenses' | 'regular' | 'balance'
const METRICS: [MetricKey, string][] = [['regular', 'Despesa regular'], ['expenses', 'Despesa total'], ['income', 'Receita'], ['balance', 'Poupança']]
const metricOf = (v: Val, k: MetricKey) => (k === 'balance' ? v.income - v.expenses : v[k])

function MonthlyCompare({ w, wc, by, forecast, cmpName }: { w: [number, number]; wc: [number, number]; by: Map<number, AnalyticsMonth>; forecast: boolean; cmpName: string }) {
  const [metric, setMetric] = useState<MetricKey>('regular')
  const interval = useMonthTicks()
  // short windows are shown inside the 12 months around them (the window is shaded)
  const span = w[1] - w[0] + 1
  const view: [number, number] = span >= 6 ? w : [w[1] - 11, w[1]]
  const off = w[0] - wc[0]
  const colIx = metric === 'income' ? 0 : metric === 'balance' ? 2 : 1
  const col = SERIES[colIx]
  const data = range(view[0], view[1]).map((i) => {
    const v = valueOf(by.get(i), forecast)
    const c = valueOf(by.get(i - off), forecast)
    const has = by.has(i) && !(by.get(i)!.is_future && !forecast)
    return {
      i, name: label(i), cmpName: label(i - off), outside: i < w[0] || i > w[1],
      cur: has ? metricOf(v, metric) : null, cmp: by.has(i - off) ? metricOf(c, metric) : null, projected: v.projected,
    }
  })
  const rows = [
    { key: 'cur', label: 'Período', color: col },
    { key: 'proj', label: 'Previsão', color: col, hatched: true },
    { key: 'cmp', label: `Comparação (${cmpName})`, color: CHART.muted },
  ]
  const metricName = METRICS.find(([k]) => k === metric)![1]
  const table: ChartTable = {
    columns: ['Mês', metricName, 'Mês de comparação', `${metricName} (comparação)`, 'Diferença'],
    rows: data.map((d) => ({
      // the months around a short period (faded in the chart) say so: not by colour only
      label: `${d.name}${d.projected ? ' (previsão)' : ''}${d.outside ? ' (fora do período)' : ''}`,
      values: [d.cur, d.cmpName, d.cmp, d.cur != null && d.cmp != null ? d.cur - d.cmp : null],
    })),
  }
  return (
    <>
      <div className="card-head">
        <div>
          <h3>Mês a mês</h3>
          <p className="hint">Barras: o período{span < 6 ? ' (sombreado) nos 12 meses até ele' : ''}. Linha tracejada: o mesmo mês no {cmpName}.</p>
        </div>
        <Choice value={metric} onChange={setMetric} options={METRICS} label="Valor do gráfico «Mês a mês»" />
      </div>
      <ChartFrame title={`Mês a mês: ${metricName.toLowerCase()}`} table={table} height={280} legend={<Legend rows={rows} />}>
        {(R, anim) => (
          <R.ResponsiveContainer width="100%" height={280}>
            <R.ComposedChart data={data} margin={{ top: 16, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
              <R.CartesianGrid vertical={false} />
              <R.XAxis dataKey="name" {...AXIS} interval={interval} />
              <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={MONEY_AXIS} />
              <R.ReferenceLine y={0} stroke={CHART.muted} strokeOpacity={0.4} />
              {span < 6 && <R.ReferenceArea x1={label(w[0])} x2={label(w[1])} fill={CHART.primary} fillOpacity={0.08} />}
              <R.Tooltip cursor={{ fill: CHART.grid, opacity: 0.6 }} content={({ active, payload }) => {
                const p = payload?.[0]?.payload as (typeof data)[number] | undefined
                if (!active || !p) return null
                const d = p.cur != null && p.cmp != null ? p.cur - p.cmp : null
                return (
                  <div className="tooltip">
                    <div className="t">{p.name}{p.projected ? ' (previsão)' : ''}{p.outside ? ' (fora do período)' : ''}</div>
                    <div className="row"><span className="k">{p.name}</span><span>{fmt.eur(p.cur)}</span></div>
                    <div className="row"><span className="k">{p.cmpName}</span><span>{fmt.eur(p.cmp)}</span></div>
                    {d != null && <div className="row" style={{ fontWeight: 600 }}><span>Diferença</span><span>{d >= 0 ? '+' : '−'}{fmt.eur(Math.abs(d))}</span></div>}
                  </div>
                )
              }} />
              <R.Bar dataKey="cur" radius={[4, 4, 0, 0]} {...anim}>
                {data.map((d) => <R.Cell key={d.i} fill={d.projected ? hatch(colIx) : col} stroke={d.projected ? col : undefined}
                  fillOpacity={d.outside ? 0.35 : 1} />)}
              </R.Bar>
              <R.Line dataKey="cmp" stroke={CHART.muted} strokeDasharray="5 4" strokeWidth={2} dot={{ r: 3, fill: CHART.muted }} connectNulls {...anim} />
            </R.ComposedChart>
          </R.ResponsiveContainer>
        )}
      </ChartFrame>
    </>
  )
}

/* ------------------------------------------------------------------ year to date */

function YearToDate({ anchor, by, nowIx }: { anchor: number; by: Map<number, AnalyticsMonth>; nowIx: number }) {
  const [metric, setMetric] = useState<MetricKey>('balance')
  const interval = useMonthTicks()
  const ytdMetrics: [MetricKey, string][] = [['balance', 'Poupança'], ['income', 'Receita'], ['regular', 'Despesa regular']]
  const y = ym(anchor).y
  const years = [y, y - 1, y - 2].filter((yy) => by.has(ix(yy, 12)) || by.has(ix(yy, 1)))
  const cum = (yy: number, forecast: boolean) => {
    let acc = 0
    return range(1, 12).map((m) => {
      const i = ix(yy, m), mo = by.get(i)
      if (!mo) return null
      if (!forecast && (mo.is_future || i > nowIx)) return null
      acc += metricOf(valueOf(mo, forecast), metric)
      return acc
    })
  }
  const real = cum(y, false), proj = cum(y, true)
  const prev = years.slice(1).map((yy) => cum(yy, false))
  const lastReal = real.reduce<number>((k, v, i) => (v != null ? i : k), -1)
  const data = range(1, 12).map((m, k) => ({
    name: MONTH_SHORT[m - 1],
    real: real[k],
    proj: k >= lastReal ? proj[k] : null,
    ...Object.fromEntries(prev.map((p, j) => [`y${j + 1}`, p[k]])),
  }))
  const colorOf = (j: number) => (j === 0 ? CHART.muted : `color-mix(in srgb, ${CHART.muted} 45%, transparent)`)
  const rows = [
    { key: 'real', label: `${y}`, color: CHART.primary },
    { key: 'proj', label: `${y} (previsão)`, color: CHART.primary, hatched: true },
    ...years.slice(1).map((yy, j) => ({ key: `y${j + 1}`, label: `${yy}`, color: colorOf(j) })),
  ]
  const endProj = proj.filter((v) => v != null).at(-1) ?? null
  const endPrev = prev[0]?.filter((v) => v != null).at(-1) ?? null
  const metricName = ytdMetrics.find(([k]) => k === metric)![1]
  const table: ChartTable = {
    columns: ['Mês', ...rows.map((r) => r.label)],
    rows: data.map((d) => ({ label: d.name, values: rows.map((r) => (d as Record<string, number | string | null>)[r.key] as number | null ?? null) })),
  }
  return (
    <>
      <h3>Acumulado no ano</h3>
      <p className="hint">
        {y} até agora contra os anos anteriores. Fim do ano previsto: <b>{fmt.eur(endProj)}</b>
        {endPrev != null && <> ({y - 1}: {fmt.eur(endPrev)})</>}.
      </p>
      <ChartFrame title={`Acumulado no ano: ${metricName.toLowerCase()}`} table={table} height="100%" className="fill-chart-frame"
        legend={<Legend rows={rows} />}
        actions={<Choice value={metric} onChange={setMetric} options={ytdMetrics} label="Valor do gráfico «Acumulado no ano»" />}>
        {(R, anim) => (
          <R.ResponsiveContainer width="100%" height="100%">
            <R.LineChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
              <R.CartesianGrid vertical={false} />
              <R.XAxis dataKey="name" {...AXIS} interval={interval} />
              <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={MONEY_AXIS} />
              <R.Tooltip content={({ active, payload, label: l }) => !active || !payload?.length ? null : (
                <div className="tooltip">
                  <div className="t">{l}</div>
                  {rows.filter((r) => payload.some((p) => p.dataKey === r.key && p.value != null)).map((r) => (
                    <div className="row" key={r.key}><span className="k"><i className={`swatch${r.hatched ? ' hatched' : ''}`} style={{ background: r.hatched ? undefined : r.color, color: r.color }} />{r.label}</span>
                      <span>{fmt.eur(Number(payload.find((p) => p.dataKey === r.key)?.value))}</span></div>
                  ))}
                </div>
              )} />
              {years.slice(1).map((_, j) => <R.Line key={j} dataKey={`y${j + 1}`} stroke={colorOf(j)} strokeWidth={2} dot={false} {...anim} />).reverse()}
              <R.Line dataKey="proj" stroke={CHART.primary} strokeWidth={2} strokeDasharray="5 4" dot={false} {...anim} />
              <R.Line dataKey="real" stroke={CHART.primary} strokeWidth={2.5} dot={{ r: 3, fill: CHART.primary, stroke: CHART.surface, strokeWidth: 2 }} {...anim} />
            </R.LineChart>
          </R.ResponsiveContainer>
        )}
      </ChartFrame>
    </>
  )
}

/* ------------------------------------------------------------------ future */

function Future({ a, by, nowIx }: { a: Analytics; by: Map<number, AnalyticsMonth>; nowIx: number }) {
  const { y } = ym(nowIx)
  const restOfYear = aggregate([nowIx, ix(y, 12)], by, true)
  const ytd = aggregate([ix(y, 1), nowIx - 1], by, false)
  const lastYear = aggregate([ix(y - 1, 1), ix(y - 1, 12)], by, false)
  const next12 = aggregate([nowIx + 1, nowIx + 12], by, true)
  const last12 = aggregate([nowIx - 12, nowIx - 1], by, false)
  const now = by.get(nowIx - 1) ?? by.get(nowIx)
  const liquid = (now?.available ?? 0) + (now?.savings ?? 0)
  const months = last12.avgExpense ? liquid / last12.avgExpense : null
  const yearEnd = ytd.balance + restOfYear.balance
  const nw12 = by.get(nowIx + 12)?.net_worth ?? null
  if (!a.months.length) return null
  const row = (k: string, v: ReactNode, d?: ReactNode, strong = false) => (
    <div className="frow"><span>{k}</span><span className="num">{strong ? <b>{v}</b> : v}{d && <span className="d">{d}</span>}</span></div>
  )
  return (
    <>
      <section className="card span-4 future-card">
        <h3>Até ao fim de {y}</h3>
        {row('Receita que falta', fmt.eur(restOfYear.income))}
        {row('Despesa prevista', fmt.eur(restOfYear.expenses))}
        {row(`Poupança de ${y}`, fmt.eur(yearEnd), <Delta cur={yearEnd} cmp={lastYear.hasData ? lastYear.balance : null} />, true)}
        <p className="hint">Real até agora + previsão; comparado com {y - 1}.</p>
      </section>
      <section className="card span-4 future-card">
        <h3>Próximos 12 meses</h3>
        {row('Receita', fmt.eur(next12.income), <Delta cur={next12.income} cmp={last12.income} />)}
        {row('Despesa', fmt.eur(next12.expenses), <Delta cur={next12.expenses} cmp={last12.expenses} goodUp={false} />)}
        {row('Poupança', fmt.eur(next12.balance), <Delta cur={next12.balance} cmp={last12.balance} />, true)}
        <p className="hint">Comparado com os 12 meses anteriores.</p>
      </section>
      <section className="card span-4 future-card">
        <h3>Margem de segurança</h3>
        {row('Disponível + poupança', fmt.eur(liquid))}
        {row('Cobrem', months == null ? '—' : `${months.toFixed(1).replace('.', ',')} meses`, undefined, true)}
        {nw12 != null && row(`Património em ${label(nowIx + 12)}`, fmt.eur(nw12))}
        <p className="hint">Meses de despesa média dos últimos 12 meses.</p>
      </section>
    </>
  )
}

/* ------------------------------------------------------------------ categories */

type SortKey = 'cur' | 'delta' | 'pct' | 'name'

function CategoryTable({ a, cur, prv, w, by, color, forecast }: {
  a: Analytics; cur: Agg; prv: Agg; w: [number, number]; by: Map<number, AnalyticsMonth>
  color: ReturnType<typeof useColor>; forecast: boolean
}) {
  const phone = useMedia(PHONE)
  const [sort, setSort] = useState<SortKey>('delta')
  const [query, setQuery] = useState('')
  const spark = range(w[1] - 11, w[1])
  const total = cur.regular || 1
  const meta = new Map(a.categories.map((c) => [c.key, c]))
  const keys = [...regularKeys(a, cur, prv), ...(cur.byCat[FORECAST_CAT] || prv.byCat[FORECAST_CAT] ? [FORECAST_CAT] : [])]
  const rows = keys.map((k) => {
    const c = meta.get(k)
    const v = cur.byCat[k] ?? 0, p = prv.byCat[k] ?? 0
    return {
      k, name: k === FORECAST_CAT ? 'Previsão (média, não detalhada)' : c?.category ?? k, group: k === FORECAST_CAT ? 'Previsão' : c?.group ?? '—',
      cur: v, cmp: p, d: Math.abs(p) > 0.005 ? v - p : null, pct: Math.abs(p) > 0.005 ? (v - p) / Math.abs(p) : null,
      share: v / total, spark: spark.map((i) => by.get(i)?.by_category[k] ?? 0),
    }
  }).filter((r) => !query || `${r.name} ${r.group}`.toLowerCase().includes(query.toLowerCase()))
    .filter((r) => Math.abs(r.cur) > 0.005 || Math.abs(r.cmp) > 0.005)
  rows.sort((x, y) => sort === 'name' ? x.name.localeCompare(y.name) : sort === 'cur' ? y.cur - x.cur : sort === 'pct' ? (y.pct ?? -9e9) - (x.pct ?? -9e9) : Math.abs(y.d ?? 0) - Math.abs(x.d ?? 0))
  // each sortable header is a button (keyboard and touch); only the chosen one says how it is sorted
  const order = (k: SortKey) => (sort !== k ? undefined : k === 'name' ? 'ascending' as const : 'descending' as const)
  const sortBtn = (k: SortKey, l: string) => (
    <button type="button" className={`sort-btn${sort === k ? ' on' : ''}`} aria-pressed={sort === k} onClick={() => setSort(k)}>
      {l}<span aria-hidden>{sort !== k ? '' : k === 'name' ? ' ▴' : ' ▾'}</span>
    </button>
  )
  const th = (k: SortKey, l: string, cls = 'num') => <th scope="col" className={cls} aria-sort={order(k)}>{sortBtn(k, l)}</th>
  const diff = (d: number | null) => (
    <span className={d == null || Math.abs(d) < 0.005 ? 'muted' : d > 0 ? 'down' : 'up'}>{d == null || Math.abs(d) < 0.005 ? '—' : fmt.eurSigned(d)}</span>
  )
  const sumCur = rows.reduce((s, r) => s + r.cur, 0), sumCmp = rows.reduce((s, r) => s + r.cmp, 0)
  const fresh = rows.filter((r) => r.d == null && r.k !== FORECAST_CAT).length
  return (
    <>
      <div className="card-head">
        <p className="hint">
          A linha mostra os 12 meses até ao fim do período (a parte sombreada é o período).
          {fresh > 0 && (fresh === 1 ? ' 1 categoria sem valor no período de comparação fica sem diferença.' : ` ${fresh} categorias sem valor no período de comparação ficam sem diferença.`)}
          {forecast && cur.byCat[FORECAST_CAT] ? ' A previsão dos meses futuros sem despesas lançadas fica numa linha à parte.' : ''}
        </p>
        <input type="search" placeholder="Procurar categoria…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Procurar categoria" />
      </div>
      <div className="table-wrap">
        <table className="analysis-table">
          <thead>
            <tr>
              {th('name', 'Categoria', '')}
              {/* a phone: 2 columns of numbers, the difference under the period's value (telemovel.md §7.7) */}
              {phone ? <>
                <th scope="col" className="num" aria-sort={order('cur') ?? order('delta')}>{sortBtn('cur', 'Período')}{sortBtn('delta', 'Diferença')}</th>
                <th scope="col" className="num">Comparação</th>
              </> : <>
                {th('cur', 'Período')}<th scope="col" className="num">Comparação</th>{th('delta', 'Diferença')}{th('pct', '%')}
                <th scope="col" className="num">Peso</th><th scope="col">12 meses</th>
              </>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.k} className={r.k === FORECAST_CAT ? 'muted' : ''}>
                <td><i className="swatch" style={{ background: color('categories', r.name, 'var(--text-secondary)') }} /> {r.name}
                  <div className="sub muted">{r.group}</div></td>
                <td className="num">{fmt.eur(r.cur)}{phone && <div className="under">{diff(r.d)}</div>}</td>
                <td className="num muted">{fmt.eur(r.cmp)}</td>
                {!phone && <>
                  <td className="num">{diff(r.d)}</td>
                  <td className="num">{r.pct == null ? <span className="muted">—</span> : <span className={r.pct > 0 ? 'down' : 'up'}>{r.pct > 0 ? '+' : '−'}{fmt.pct(Math.abs(r.pct))}</span>}</td>
                  <td className="num"><span className="share"><i style={{ width: `${Math.max(0, Math.min(1, r.share)) * 100}%` }} /></span>{fmt.pct(r.share)}</td>
                  <td><Spark values={r.spark} color={SERIES[1]} highlight={[Math.max(0, 11 - (w[1] - w[0])), 11]} /></td>
                </>}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={phone ? 3 : 7} className="empty">Sem despesas neste período.</td></tr>}
          </tbody>
          <tfoot>
            <tr><td><b>Total</b></td><td className="num"><b>{fmt.eur(sumCur)}</b>{phone && <div className="under">{diff(sumCur - sumCmp)}</div>}</td><td className="num muted">{fmt.eur(sumCmp)}</td>
              {!phone && <><td className="num"><Delta cur={sumCur} cmp={sumCmp} goodUp={false} pct={false} /></td><td className="num">{Math.abs(sumCmp) > 0.005 ? fmt.pct((sumCur - sumCmp) / Math.abs(sumCmp)) : '—'}</td><td /><td /></>}</tr>
          </tfoot>
        </table>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ income sources */

function SourcesTable({ a, cur, prv, cmpName, color }: { a: Analytics; cur: Agg; prv: Agg; cmpName: string; color: ReturnType<typeof useColor> }) {
  const people = a.people.map((p, i) => ({ k: `p:${p}`, name: p, kind: 'vencimento líquido', cur: cur.byPerson[p] ?? 0, cmp: prv.byPerson[p] ?? 0, c: color('people', p, SERIES[i]) }))
  const others = [...new Set([...Object.keys(cur.byOther), ...Object.keys(prv.byOther)])].map((k) => ({
    k: `o:${k}`, name: k, kind: 'outras receitas', cur: cur.byOther[k] ?? 0, cmp: prv.byOther[k] ?? 0, c: SERIES[a.people.length],
  })).filter((r) => Math.abs(r.cur) > 0.005 || Math.abs(r.cmp) > 0.005).sort((x, y) => y.cur - x.cur)
  const rows = [...people, ...others]
  const phone = useMedia(PHONE)
  return (
    <>
      <h3>Receitas por fonte</h3>
      <p className="hint">Contra o {cmpName}. No mês atual com previsão, a parte por receber não é atribuída a ninguém.</p>
      <div className="table-wrap">
        <table className="analysis-table sources">
          <thead><tr><th scope="col">Fonte</th><th scope="col" className="num">Período</th><th scope="col" className="num">{phone ? 'Comparação' : 'Diferença'}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.k}>
                <td><i className="swatch" style={{ background: r.c }} /> {r.name}<div className="sub muted">{r.kind}</div></td>
                {phone ? <>
                  <td className="num">{fmt.eur(r.cur)}<div className="under"><Delta cur={r.cur} cmp={r.cmp} pct={false} /></div></td>
                  <td className="num muted">{fmt.eur(r.cmp)}</td>
                </> : <>
                  <td className="num">{fmt.eur(r.cur)}<div className="sub muted">antes {fmt.eur(r.cmp)}</div></td>
                  <td className="num"><Delta cur={r.cur} cmp={r.cmp} pct={false} /></td>
                </>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
