import { useState } from 'react'
import { fmt, MONTH_SHORT, SERIES, type Goal, type IncomeHistory, type Summary, type TimelineRow } from './api'
import { AXIS, CHART, hatch, type ChartTable, type RechartsModule } from './chartKit'
import { ChartFrame } from './ChartFrame'
import { useColor, usePalette } from './colorsContext'
import { goalPlan, mix } from './goalPlan'
import { Segmented } from './ui'

// Recharts is never imported here: every chart draws through <ChartFrame>, which hands over the
// lazily loaded module (`R`), so Recharts stays out of the pages' chunks (FE-3).

export type TipRow = { key: string; label: string; color: string; hatched?: boolean }

function ChartTooltip({ active, payload, label, rows, total }: {
  active?: boolean
  payload?: readonly { dataKey?: unknown; value?: unknown }[]
  label?: string
  rows: TipRow[]
  total?: (p: Record<string, number>) => [string, number]
}) {
  if (!active || !payload?.length) return null
  const values = Object.fromEntries(payload.map((p) => [String(p.dataKey), Number(p.value ?? 0)]))
  const t = total?.(values)
  return (
    <div className="tooltip">
      <div className="t">{label}</div>
      {rows.filter((r) => r.key in values).map((r) => (
        <div className="row" key={r.key}>
          <span className="k">
            <i className={`swatch${r.hatched ? ' hatched' : ''}`} style={{ background: r.hatched ? undefined : r.color, color: r.color }} />
            {r.label}
          </span>
          <span>{fmt.eur(values[r.key])}</span>
        </div>
      ))}
      {t && (
        <div className="row" style={{ marginTop: 4, fontWeight: 600 }}>
          <span>{t[0]}</span><span>{fmt.eur(t[1])}</span>
        </div>
      )}
    </div>
  )
}

const tooltipLabel = (props: { payload?: readonly { payload?: unknown }[] }) => (props.payload?.[0]?.payload as { name?: string } | undefined)?.name

/** Vertical markers for the year's "acontecimentos" (x axis = short month). */
function eventLines(R: RechartsModule, s: Summary) {
  return s.months.filter((m) => m.event).map((m, i) => (
    <R.ReferenceLine key={`ev-${m.month}`} x={MONTH_SHORT[m.month - 1]} stroke={CHART.muted} strokeDasharray="2 4"
      label={{ value: `★ ${m.event}`, position: m.month >= 10 ? 'insideTopRight' : 'top', offset: i % 2 ? 4 : 16, fill: CHART.muted }} />
  ))
}

export function Legend({ rows }: { rows: TipRow[] }) {
  return (
    <div className="legend">
      {rows.map((r) => (
        <span key={r.key}>
          <i className={`swatch${r.hatched ? ' hatched' : ''}`} style={{ background: r.hatched ? undefined : r.color, color: r.color }} />
          {r.label}
        </span>
      ))}
    </div>
  )
}

/** Row label of a month in a table: "jan 2026", plus what kind of value it is when not real. */
const monthLabel = (m: { label: string; is_future?: boolean }, future = ' (previsão)') => `${m.label}${m.is_future ? future : ''}`

/** Stacked monthly income by source (each person, other income) plus the still-pending part. */
export function IncomeBySourceChart({ s, title }: { s: Summary; title: string }) {
  const color = useColor()
  const otherColor = SERIES[s.people.length]
  const rows: TipRow[] = [
    ...s.people.map((p, i) => ({ key: `p${i}`, label: p, color: color('people', p, SERIES[i]) })),
    { key: 'other', label: 'Outras receitas', color: otherColor },
    { key: 'pending', label: 'Por receber', color: CHART.muted, hatched: true },
  ]
  const data = s.months.map((m) => ({
    name: m.label,
    short: MONTH_SHORT[m.month - 1],
    ...Object.fromEntries(s.people.map((p, i) => [`p${i}`, m.income_by_person[p] ?? 0])),
    other: m.other_income,
    pending: m.pending,
  }))
  const keys = rows.map((r) => r.key)
  const table: ChartTable = {
    columns: ['Mês', ...rows.map((r) => r.label), 'Total'],
    rows: s.months.map((m, i) => {
      const d = data[i] as Record<string, number | string>
      const values = keys.map((k) => Number(d[k] ?? 0))
      return { label: monthLabel(m), values: [...values, values.reduce((a, v) => a + v, 0)] }
    }),
  }
  return (
    <ChartFrame title={title} table={table} height={280} legend={<Legend rows={rows} />}>
      {(R, anim) => (
        <R.ResponsiveContainer width="100%" height={280}>
          <R.BarChart data={data} margin={{ top: 30, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
            <R.CartesianGrid vertical={false} />
            <R.XAxis dataKey="short" {...AXIS} />
            <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={64} />
            <R.Tooltip
              cursor={{ fill: CHART.grid, opacity: 0.6 }}
              content={(props) => (
                <ChartTooltip {...props} label={tooltipLabel(props)} rows={rows}
                  total={(v) => ['Total', keys.reduce((a, k) => a + (v[k] ?? 0), 0)]} />
              )}
            />
            {rows.map((r, i) => (
              <R.Bar key={r.key} dataKey={r.key} stackId="a" fill={r.hatched ? hatch() : r.color}
                stroke={CHART.surface} strokeWidth={r.hatched ? 0 : 2}
                radius={i === rows.length - 1 ? [4, 4, 0, 0] : 0} {...anim} />
            ))}
            {eventLines(R, s)}
          </R.BarChart>
        </R.ResponsiveContainer>
      )}
    </ChartFrame>
  )
}

/** Income vs expenses per month: expenses stacked as regular + temporary. */
export function IncomeVsExpensesChart({ s, title }: { s: Summary; title: string }) {
  const rows: TipRow[] = [
    { key: 'income', label: 'Receitas recebidas', color: SERIES[0] },
    { key: 'forecast', label: 'Receitas previstas', color: SERIES[0], hatched: true },
    { key: 'regular', label: 'Despesas regulares', color: SERIES[1] },
    { key: 'temporary', label: 'Despesas extraordinárias', color: SERIES[3] },
  ]
  const data = s.months.map((m) => ({
    name: m.label + (m.is_future ? ' (previsão)' : ''), short: MONTH_SHORT[m.month - 1],
    income: m.income - (m.income_forecast ?? 0), forecast: m.income_forecast ?? 0, regular: m.expenses_regular, temporary: m.expenses_temporary,
  }))
  const table: ChartTable = {
    columns: ['Mês', ...rows.map((r) => r.label), 'Saldo'],
    rows: s.months.map((m, i) => {
      const d = data[i]
      return { label: monthLabel(m), values: [d.income, d.forecast, d.regular, d.temporary, d.income + d.forecast - d.regular - d.temporary] }
    }),
  }
  return (
    <ChartFrame title={title} table={table} height={260} legend={<Legend rows={rows} />}>
      {(R, anim) => (
        <R.ResponsiveContainer width="100%" height={260}>
          <R.BarChart data={data} margin={{ top: 30, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="24%">
            <R.CartesianGrid vertical={false} />
            <R.XAxis dataKey="short" {...AXIS} />
            <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={64} />
            <R.Tooltip
              cursor={{ fill: CHART.grid, opacity: 0.6 }}
              content={(props) => (
                <ChartTooltip {...props} label={tooltipLabel(props)} rows={rows}
                  total={(v) => ['Saldo', (v.income ?? 0) + (v.forecast ?? 0) - (v.regular ?? 0) - (v.temporary ?? 0)]} />
              )}
            />
            <R.Bar dataKey="income" stackId="i" fill={SERIES[0]} radius={[4, 4, 0, 0]} {...anim} />
            <R.Bar dataKey="forecast" stackId="i" fill={hatch(0)} stroke={SERIES[0]} strokeWidth={1} radius={[4, 4, 0, 0]} {...anim} />
            <R.Bar dataKey="regular" stackId="e" fill={SERIES[1]} stroke={CHART.surface} strokeWidth={2} {...anim} />
            <R.Bar dataKey="temporary" stackId="e" fill={SERIES[3]} stroke={CHART.surface} strokeWidth={2} radius={[4, 4, 0, 0]} {...anim} />
            {eventLines(R, s)}
          </R.BarChart>
        </R.ResponsiveContainer>
      )}
    </ChartFrame>
  )
}

/** Running balance across the year. */
export function CumulativeChart({ s, title }: { s: Summary; title: string }) {
  const rows: TipRow[] = [{ key: 'cumulative', label: 'Saldo acumulado', color: SERIES[0] }]
  const data = s.months.map((m) => ({
    name: m.label, short: MONTH_SHORT[m.month - 1], cumulative: m.cumulative_balance,
  }))
  const table: ChartTable = {
    columns: ['Mês', 'Saldo acumulado'],
    rows: s.months.map((m) => ({ label: monthLabel(m), values: [m.cumulative_balance] })),
  }
  return (
    <ChartFrame title={title} table={table} height={260}>
      {(R, anim) => (
        <R.ResponsiveContainer width="100%" height={260}>
          <R.LineChart data={data} margin={{ top: 30, right: 12, left: 0, bottom: 0 }}>
            <R.CartesianGrid vertical={false} />
            <R.XAxis dataKey="short" {...AXIS} />
            <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={64} />
            <R.ReferenceLine y={0} stroke={CHART.muted} strokeOpacity={0.5} />
            <R.Tooltip
              cursor={{ stroke: CHART.muted, strokeDasharray: '3 3' }}
              content={(props) => <ChartTooltip {...props} label={tooltipLabel(props)} rows={rows} />}
            />
            <R.Line
              type="monotone" dataKey="cumulative" stroke={SERIES[0]} strokeWidth={2}
              dot={{ r: 4, fill: SERIES[0], stroke: CHART.surface, strokeWidth: 2 }}
              activeDot={{ r: 6, stroke: CHART.surface, strokeWidth: 2 }}
              {...anim}
            />
            {eventLines(R, s)}
          </R.LineChart>
        </R.ResponsiveContainer>
      )}
    </ChartFrame>
  )
}

/** Horizontal bars for expense categories (HTML, ranked). Single series: one colour. The amount and
 *  share are written next to each bar, so the bars are their own table. */
export function CategoryBars({ s, section, limit = 12 }: {
  s: Summary; section: 'regular' | 'temporaria'; limit?: number
}) {
  const palette = usePalette()
  const cats = s.expenses_by_category.filter((c) => c.section === section && c.amount > 0)
  if (!cats.length) return <div className="empty">Sem despesas nesta secção.</div>
  const max = Math.max(...cats.map((c) => c.amount))
  const total = cats.reduce((a, c) => a + c.amount, 0)
  return (
    <div className="bars">
      {cats.slice(0, limit).map((c) => (
        <div className="bar-row" key={c.category} title={`${c.group ?? ''} › ${c.category}: ${fmt.eur(c.amount)} (${fmt.pct(c.amount / total)})`}>
          <span className="bar-label">
            {c.category}
            {section === 'regular' && c.group && <small>{c.group}</small>}
          </span>
          <div className="bar-track"><div className="bar-fill" style={{ width: `${(c.amount / max) * 100}%`, background: section === 'temporaria' ? palette.temporary(s.year, c.category) : palette.category(c.category, c.group) }} /></div>
          <span className="v">{fmt.eur(c.amount)} <small>{fmt.pct(c.amount / total)}</small></span>
        </div>
      ))}
      {cats.length > limit && (
        <div className="hint">+ {cats.length - limit} categorias ({fmt.eur(cats.slice(limit).reduce((a, c) => a + c.amount, 0))})</div>
      )}
    </div>
  )
}

/** Net worth over the whole timeline. "Componentes": each part at its own value (one scale, nothing
 *  stacked) plus the total; "Empilhado": the parts stacked up to the total. After today the lines are
 *  dashed (the sheet's projection). */
export function NetWorthChart({ rows, today, goals = [], sheetEnd, title }: { rows: TimelineRow[]; today: string; goals?: Goal[]; sheetEnd?: { year: number; month: number } | null; title: string }) {
  const [mode, setMode] = useState<'lines' | 'stacked'>('lines')
  const parts: TipRow[] = [
    { key: 'savings', label: 'Poupança', color: SERIES[0] },
    { key: 'investments', label: 'Investimento', color: SERIES[2] },
    { key: 'available', label: 'Disponível', color: SERIES[6] },
    ...(rows.some((r) => r.other_accounts) ? [{ key: 'other', label: 'Outras contas', color: SERIES[3] }] : []),
  ]
  const total: TipRow = { key: 'total', label: 'Total', color: CHART.text }
  const label = (r: TimelineRow) => `${MONTH_SHORT[r.month - 1]} ${String(r.year).slice(2)}`
  const lastPast = rows.reduce((k, r, i) => (r.is_future ? k : i), -1)
  const val = (r: TimelineRow) => ({
    savings: r.savings ?? 0, investments: r.investments ?? 0, available: r.available ?? 0, other: r.other_accounts ?? 0,
    total: (r.savings ?? 0) + (r.investments ?? 0) + (r.available ?? 0) + (r.other_accounts ?? 0),
  })
  const data = rows.map((r, i) => {
    const v = val(r)
    const past = !r.is_future, joint = i === lastPast
    return {
      event: r.event, name: `${MONTH_SHORT[r.month - 1]} ${r.year}${r.extrapolated || r.is_future ? ' (previsão)' : ''}`, x: label(r), ...v,
      ...Object.fromEntries(Object.entries(v).flatMap(([k, x]) => [[`${k}_r`, past ? x : null], [`${k}_f`, !past || joint ? x : null]])),
    }
  })
  const t = new Date(today)
  const todayRow = rows.find((r) => r.year === t.getFullYear() && r.month === t.getMonth() + 1)
  const events = rows.filter((r) => r.event)
  const extended = rows.some((r) => r.extrapolated)
  const endRow = sheetEnd ? rows.find((r) => r.year === sheetEnd.year && r.month === sheetEnd.month) : undefined
  // one tick per year up to ~10 years, then every 2, 5… years
  const years = rows.length / 12
  const tickEvery = 12 * (years <= 10 ? 1 : years <= 20 ? 2 : years <= 50 ? 5 : 10)
  const shown = mode === 'lines' ? [total, ...parts] : parts
  const table: ChartTable = {
    columns: ['Mês', ...parts.map((p) => p.label), 'Total'],
    rows: data.map((d) => ({ label: d.name, values: [...parts.map((p) => d[p.key as 'savings']), d.total] })),
  }
  return (
    <ChartFrame title={title} table={table} height={320}
      legend={<Legend rows={[...shown, { key: 'proj', label: 'tracejado: previsão', color: 'transparent' }]} />}
      actions={<Segmented value={mode} onChange={setMode} options={[['lines', 'Componentes'], ['stacked', 'Empilhado']]} />}>
      {(R, anim) => (
        <R.ResponsiveContainer width="100%" height={320}>
          <R.ComposedChart data={data} margin={{ top: 36, right: 12, left: 0, bottom: 0 }}>
            <R.CartesianGrid vertical={false} />
            <R.XAxis dataKey="x" {...AXIS} interval={tickEvery - 1} />
            <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={64} />
            <R.ReferenceLine y={0} stroke={CHART.muted} strokeOpacity={0.4} />
            <R.Tooltip
              cursor={{ stroke: CHART.muted, strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as (typeof data)[number] | undefined
                if (!active || !p) return null
                return (
                  <div className="tooltip">
                    <div className="t">{p.name}</div>
                    {p.event && <div className="row"><span className="k">◆ {p.event}</span></div>}
                    {parts.map((r) => (
                      <div className="row" key={r.key}><span className="k"><i className="swatch" style={{ background: r.color }} />{r.label}</span><span>{fmt.eur(p[r.key as 'savings'])}</span></div>
                    ))}
                    <div className="row" style={{ marginTop: 4, fontWeight: 600 }}><span>Total</span><span>{fmt.eur(p.total)}</span></div>
                  </div>
                )
              }}
            />
            {mode === 'stacked'
              ? parts.map((r) => (
                <R.Area key={r.key} type="monotone" dataKey={r.key} stackId="nw" stroke={r.color} strokeWidth={2} fill={r.color} fillOpacity={0.25} {...anim} />
              ))
              : shown.flatMap((r) => [
                <R.Line key={`${r.key}_r`} dataKey={`${r.key}_r`} stroke={r.color} strokeWidth={r.key === 'total' ? 2.5 : 2} dot={false} {...anim} />,
                <R.Line key={`${r.key}_f`} dataKey={`${r.key}_f`} stroke={r.color} strokeWidth={r.key === 'total' ? 2.5 : 2} strokeDasharray="5 4" dot={false} {...anim} />,
              ])}
            {events.map((e, i) => (
              <R.ReferenceLine key={`${e.year}-${e.month}`} x={label(e)} stroke={CHART.muted} strokeDasharray="2 4"
                label={years > 12 ? undefined : { value: e.event!, position: 'top', offset: i % 2 ? 4 : 18, fill: CHART.muted }} />
            ))}
            {goals.filter((g) => g.metric === 'total').map((g) => {
              const d = new Date(g.target_date)
              const x = `${MONTH_SHORT[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`
              if (!data.some((p) => p.x === x)) return null
              return (
                <R.ReferenceDot key={`goal-${g.row}`} x={x} y={g.value} r={6} ifOverflow="extendDomain" fill={CHART.surface} stroke={CHART.text} strokeWidth={2}
                  label={{ value: `◎ ${g.name}`, position: 'left', fill: CHART.text }} />
              )
            })}
            {todayRow && (
              <R.ReferenceLine x={label(todayRow)} stroke={CHART.text}
                label={{ value: 'hoje', position: 'insideTopRight', fill: CHART.text }} />
            )}
            {extended && endRow && (
              <R.ReferenceLine x={label(endRow)} stroke={CHART.muted} strokeDasharray="4 4"
                label={{ value: 'fim dos dados', position: 'insideTopRight', fill: CHART.muted }} />
            )}
          </R.ComposedChart>
        </R.ResponsiveContainer>
      )}
    </ChartFrame>
  )
}


export type Slice = { key: string; label: string; value: number; color?: string }

/** Part-to-whole donut. Colours in fixed slot order (or the caller's, so an entity keeps its colour
 *  across charts); more than 8 slices fold into "Outros". The legend lists every value and share, so
 *  it is the chart's table; when slices were folded into "Outros (n)", a table with every one of them
 *  (FE-7). */
export function Donut({ slices, center, title, height = 220, limit = 7 }: { slices: Slice[]; center: string; title: string; height?: number; limit?: number }) {
  const positive = slices.filter((s) => s.value > 0.005).sort((a, b) => b.value - a.value)
  const shown = positive.length > limit + 1 ? positive.slice(0, limit) : positive
  const rest = positive.slice(shown.length)
  const data = [
    ...shown.map((s, i) => ({ ...s, color: s.color ?? SERIES[i] })),
    ...(rest.length ? [{ key: '__rest', label: `Outros (${rest.length})`, value: rest.reduce((a, s) => a + s.value, 0), color: CHART.muted }] : []),
  ]
  const total = data.reduce((a, s) => a + s.value, 0)
  if (!total) return <div className="empty">Sem valores.</div>
  return (
    <div className="donut">
      <ChartFrame title={title} height={height} className="donut-chart"
        table={rest.length ? { columns: ['Categoria', 'Valor'], rows: positive.map((s) => ({ label: s.label, values: [s.value] })) } : null}>
        {(R, anim) => (
          <>
            <R.ResponsiveContainer width="100%" height={height}>
              <R.PieChart>
                <R.Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null
                    const d = payload[0].payload as Slice & { color: string }
                    return (
                      <div className="tooltip">
                        <div className="row"><span className="k"><i className="swatch" style={{ background: d.color }} />{d.label}</span><span>{fmt.eur(d.value)}</span></div>
                        <div className="row"><span className="k">do total</span><span>{fmt.pct(d.value / total)}</span></div>
                      </div>
                    )
                  }}
                />
                <R.Pie data={data} dataKey="value" nameKey="label" innerRadius="62%" outerRadius="92%" paddingAngle={0}
                  stroke={CHART.surface} strokeWidth={2} startAngle={90} endAngle={-270} {...anim}>
                  {data.map((d) => <R.Cell key={d.key} fill={d.color} />)}
                </R.Pie>
              </R.PieChart>
            </R.ResponsiveContainer>
            <div className="donut-center"><b>{fmt.eurShort(total)}</b><span>{center}</span></div>
          </>
        )}
      </ChartFrame>
      <ul className="donut-legend" aria-label={`Valores: ${title}`}>
        {data.map((d) => (
          <li key={d.key}>
            <i className="swatch" style={{ background: d.color }} />
            <span className="l">{d.label}</span>
            <span className="v">{fmt.eur(d.value)}</span>
            <small>{fmt.pct(d.value / total)}</small>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A goal from today to its deadline: where the value has been, the sheet's projection, the pace of
 *  the last 12 months carried forward and the steady path that reaches the target on time. */
export function GoalPlanChart({ g, rows, today, field, height = 300 }: { g: Goal; rows: TimelineRow[]; today: string; field: keyof TimelineRow; height?: number }) {
  const p = goalPlan(g, rows, today)
  const byIx = new Map(rows.map((r) => [r.year * 12 + r.month - 1, r]))
  const first = rows.length ? rows[0].year * 12 + rows[0].month - 1 : p.nowIx
  const etaIx = p.paceEta ? p.paceEta.y * 12 + p.paceEta.m - 1 : p.nowIx
  const sheetIx = p.sheetEta ? p.sheetEta.y * 12 + p.sheetEta.m - 1 : p.nowIx
  const start = Math.max(first, p.nowIx - 24)
  const end = Math.min(p.nowIx + 480, Math.max(p.targetIx, etaIx, sheetIx) + 3)
  const reached = p.current != null && p.current >= g.value
  const lab = (i: number) => `${MONTH_SHORT[mix(i).m - 1]} ${String(mix(i).y).slice(2)}`
  const paceOf = (i: number) => p.current! + p.pace! * (i - p.nowIx)
  const showPace = !reached && !!p.pace && p.pace > 0 && p.current != null
  // the pace line runs from today to the first month it reaches the target (inclusive)
  let paceEnd = Infinity
  if (showPace) {
    for (let i = Math.max(start, p.nowIx); i <= end; i++) {
      if (paceOf(i) >= g.value) { paceEnd = i; break }
    }
  }
  const data = Array.from({ length: Math.max(0, end - start + 1) }, (_, k) => {
    const i = start + k
    const r = byIx.get(i)
    const v = r ? (r[field] as number | null) : null
    const pace = showPace && i >= p.nowIx && i <= paceEnd ? paceOf(i) : null
    return {
      i, x: lab(i), name: `${MONTH_SHORT[mix(i).m - 1]} ${mix(i).y}`,
      real: i <= p.nowIx ? v : null,
      sheet: i >= p.nowIx ? v : null,
      pace,
      needed: !reached && p.needed != null && p.current != null && i >= p.nowIx && i <= p.targetIx ? p.current + p.needed * (i - p.nowIx) : null,
    }
  })
  const rowsLegend: TipRow[] = [
    { key: 'real', label: 'Real', color: SERIES[0] },
    { key: 'sheet', label: 'Previsão', color: SERIES[0] },
    { key: 'pace', label: 'Ao ritmo dos últimos 12 meses', color: SERIES[2] },
    { key: 'needed', label: 'Caminho para chegar a tempo', color: CHART.muted },
  ]
  const keys = ['real', 'sheet', 'pace', 'needed'] as const
  const table: ChartTable = {
    columns: ['Mês', ...rowsLegend.map((r) => r.label)],
    rows: data.filter((d) => keys.some((k) => d[k] != null)).map((d) => ({ label: d.name, values: keys.map((k) => d[k]) })),
  }
  return (
    <ChartFrame title={`Plano para «${g.name}»`} table={table} height={height} legend={<Legend rows={rowsLegend} />}>
      {(R, anim) => (
        <R.ResponsiveContainer width="100%" height={height}>
          <R.ComposedChart data={data} margin={{ top: 20, right: 16, left: 0, bottom: 0 }}>
            <R.CartesianGrid vertical={false} />
            <R.XAxis dataKey="x" {...AXIS} interval="preserveStartEnd" minTickGap={40} />
            <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={64} domain={[0, 'auto']} />
            <R.ReferenceLine y={g.value} stroke={CHART.text} strokeDasharray="4 4"
              label={{ value: `objetivo ${fmt.eurShort(g.value)}`, position: 'insideTopLeft', fill: CHART.text }} />
            {p.targetIx >= start && p.targetIx <= end && (
              <R.ReferenceLine x={lab(p.targetIx)} stroke={CHART.text} strokeDasharray="2 3"
                label={{ value: 'prazo', position: 'insideTopRight', fill: CHART.text }} />
            )}
            <R.ReferenceLine x={lab(p.nowIx)} stroke={CHART.muted}
              label={{ value: 'hoje', position: 'insideBottomRight', fill: CHART.muted }} />
            <R.Tooltip
              cursor={{ stroke: CHART.muted, strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                const d = payload?.[0]?.payload as (typeof data)[number] | undefined
                if (!active || !d) return null
                return (
                  <div className="tooltip">
                    <div className="t">{d.name}</div>
                    {rowsLegend.filter((r) => d[r.key as 'real'] != null).map((r) => (
                      <div className="row" key={r.key}><span className="k"><i className="swatch" style={{ background: r.color }} />{r.label}</span><span>{fmt.eur(d[r.key as 'real'])}</span></div>
                    ))}
                    <div className="row muted"><span>Objetivo</span><span>{fmt.eur(g.value)}</span></div>
                  </div>
                )
              }}
            />
            <R.Line dataKey="needed" stroke={CHART.muted} strokeWidth={2} strokeDasharray="6 4" dot={false} {...anim} />
            <R.Line dataKey="pace" stroke={SERIES[2]} strokeWidth={2} strokeDasharray="2 3" dot={false} {...anim} />
            <R.Line dataKey="sheet" stroke={SERIES[0]} strokeWidth={2} strokeDasharray="5 4" dot={false} {...anim} />
            <R.Line dataKey="real" stroke={SERIES[0]} strokeWidth={2.5} dot={false} activeDot={{ r: 5, stroke: CHART.surface, strokeWidth: 2 }} {...anim} />
          </R.ComposedChart>
        </R.ResponsiveContainer>
      )}
    </ChartFrame>
  )
}

export type YearPoint = {
  year: number
  income: number; incomeProj: number
  expenses: number; expensesProj: number
  end: number | null; change: number | null
  status: 'real' | 'parcial' | 'projecao'
}

/** One bar pair per year (income, expenses): the solid part already happened, the hatched part is
 *  the projection (future months, and income still to be received this year). */
export function YearsChart({ data, title }: { data: YearPoint[]; title: string }) {
  const rows: TipRow[] = [
    { key: 'income', label: 'Receitas', color: SERIES[0] },
    { key: 'incomeProj', label: 'Receitas (previsão)', color: SERIES[0], hatched: true },
    { key: 'expenses', label: 'Despesas', color: SERIES[1] },
    { key: 'expensesProj', label: 'Despesas (previsão)', color: SERIES[1], hatched: true },
  ]
  const chart = data.map((d) => ({ ...d, name: `${d.year}${d.status === 'projecao' ? ' (previsão)' : d.status === 'parcial' ? ' (com previsão)' : ''}` }))
  const table: ChartTable = {
    columns: ['Ano', ...rows.map((r) => r.label), 'Saldo', 'Taxa de poupança', 'Património no fim do ano', 'Variação do património'],
    rows: chart.map((d) => {
      const inc = d.income + d.incomeProj, exp = d.expenses + d.expensesProj
      return { label: d.name, values: [d.income, d.incomeProj, d.expenses, d.expensesProj, inc - exp, fmt.pct(inc ? (inc - exp) / inc : null), d.end, d.change] }
    }),
  }
  return (
    <ChartFrame title={title} table={table} height={300} legend={<Legend rows={rows} />}>
      {(R, anim) => (
        <R.ResponsiveContainer width="100%" height={300}>
          <R.BarChart data={chart} margin={{ top: 16, right: 8, left: 0, bottom: 0 }} barGap={4} barCategoryGap="26%">
            <R.CartesianGrid vertical={false} />
            <R.XAxis dataKey="year" {...AXIS} />
            <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={64} />
            <R.Tooltip
              cursor={{ fill: CHART.grid, opacity: 0.6 }}
              content={({ active, payload }) => {
                const d = payload?.[0]?.payload as (YearPoint & { name: string }) | undefined
                if (!active || !d) return null
                const inc = d.income + d.incomeProj, exp = d.expenses + d.expensesProj
                const line = (k: string, v: string, cls = '') => <div className="row" key={k}><span className="k">{k}</span><span className={cls}>{v}</span></div>
                return (
                  <div className="tooltip">
                    <div className="t">{d.name}</div>
                    {rows.filter((r) => (d[r.key as keyof YearPoint] as number) !== 0).map((r) => (
                      <div className="row" key={r.key}>
                        <span className="k"><i className={`swatch${r.hatched ? ' hatched' : ''}`} style={{ background: r.hatched ? undefined : r.color, color: r.color }} />{r.label}</span>
                        <span>{fmt.eur(d[r.key as keyof YearPoint] as number)}</span>
                      </div>
                    ))}
                    <div style={{ marginTop: 4, borderTop: `1px solid ${CHART.grid}`, paddingTop: 4 }}>
                      {line('Saldo', fmt.eur(inc - exp), inc - exp < 0 ? 'neg' : '')}
                      {line('Taxa de poupança', fmt.pct(inc ? (inc - exp) / inc : null))}
                      {d.end != null && line('Património no fim do ano', fmt.eur(d.end))}
                      {d.change != null && line('Variação do património', fmt.eur(d.change), d.change < 0 ? 'neg' : '')}
                    </div>
                  </div>
                )
              }}
            />
            <R.Bar dataKey="income" stackId="i" fill={SERIES[0]} stroke={CHART.surface} strokeWidth={2} {...anim} />
            <R.Bar dataKey="incomeProj" stackId="i" fill={hatch(0)} stroke={SERIES[0]} strokeWidth={1} radius={[4, 4, 0, 0]} {...anim} />
            <R.Bar dataKey="expenses" stackId="e" fill={SERIES[1]} stroke={CHART.surface} strokeWidth={2} {...anim} />
            <R.Bar dataKey="expensesProj" stackId="e" fill={hatch(1)} stroke={SERIES[1]} strokeWidth={1} radius={[4, 4, 0, 0]} {...anim} />
          </R.BarChart>
        </R.ResponsiveContainer>
      )}
    </ChartFrame>
  )
}


/** Net income per year by source (each person, other income); hatched = still to receive / projected. */
export function IncomeYearsChart({ h, title }: { h: IncomeHistory; title: string }) {
  const color = useColor()
  const rows: TipRow[] = [
    ...h.people.map((p, i) => ({ key: `p${i}`, label: p, color: color('people', p, SERIES[i]) })),
    { key: 'other', label: 'Outras receitas', color: SERIES[h.people.length] },
    { key: 'proj', label: 'Por receber ou previsto', color: CHART.muted, hatched: true },
  ]
  const data = h.years.map((y) => ({
    name: String(y.year), year: y.year,
    ...Object.fromEntries(h.people.map((p, i) => [`p${i}`, y.by_person[p]?.received ?? 0])),
    other: y.other.received,
    proj: h.people.reduce((a, p) => a + (y.by_person[p]?.projected ?? 0), 0) + y.other.projected,
  }))
  const keys = rows.map((r) => r.key)
  const table: ChartTable = {
    columns: ['Ano', ...rows.map((r) => r.label), 'Total'],
    rows: data.map((d) => {
      const values = keys.map((k) => Number((d as Record<string, number | string>)[k] ?? 0))
      return { label: d.name, values: [...values, values.reduce((a, v) => a + v, 0)] }
    }),
  }
  return (
    <ChartFrame title={title} table={table} height={300} legend={<Legend rows={rows} />}>
      {(R, anim) => (
        <R.ResponsiveContainer width="100%" height={300}>
          <R.BarChart data={data} margin={{ top: 16, right: 8, left: 0, bottom: 0 }} barCategoryGap="30%">
            <R.CartesianGrid vertical={false} />
            <R.XAxis dataKey="name" {...AXIS} />
            <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={64} />
            <R.Tooltip
              cursor={{ fill: CHART.grid, opacity: 0.6 }}
              content={(props) => (
                <ChartTooltip {...props} label={tooltipLabel(props)} rows={rows}
                  total={(v) => ['Total', keys.reduce((a, k) => a + (v[k] ?? 0), 0)]} />
              )}
            />
            {rows.map((r, i) => (
              <R.Bar key={r.key} dataKey={r.key} stackId="a" fill={r.hatched ? hatch() : r.color}
                stroke={r.hatched ? CHART.muted : CHART.surface} strokeWidth={r.hatched ? 1 : 2}
                radius={i === rows.length - 1 ? [4, 4, 0, 0] : 0} {...anim} />
            ))}
          </R.BarChart>
        </R.ResponsiveContainer>
      )}
    </ChartFrame>
  )
}
