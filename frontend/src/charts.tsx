import {
  Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, LineChart, Pie, PieChart, ReferenceDot, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { useColor, usePalette } from './colors'
import { useState } from 'react'
import { fmt, MONTH_SHORT, SERIES, type Goal, type GoalMetric, type IncomeHistory, type Summary, type TimelineRow } from './api'
import { Segmented } from './ui'

const axis = { stroke: 'var(--text-secondary)', fontSize: 12, tickLine: false, axisLine: false } as const

type TipRow = { key: string; label: string; color: string; hatched?: boolean }

function ChartTooltip({ active, payload, label, rows, total }: {
  active?: boolean
  payload?: { dataKey?: string | number; value?: number }[]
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

/** Vertical markers for the Sumário "Eventos" of the year's months (x axis = short month). */
function eventLines(s: Summary) {
  return s.months.filter((m) => m.event).map((m, i) => (
    <ReferenceLine key={`ev-${m.month}`} x={MONTH_SHORT[m.month - 1]} stroke="var(--text-secondary)" strokeDasharray="2 4"
      label={{ value: `★ ${m.event}`, position: m.month >= 10 ? 'insideTopRight' : 'top', offset: i % 2 ? 4 : 16, fill: 'var(--text-secondary)', fontSize: 11 }} />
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

/** Stacked monthly income by source (each person, other income) plus the still-pending part. */
export function IncomeBySourceChart({ s }: { s: Summary }) {
  const color = useColor()
  const otherColor = SERIES[s.people.length]
  const rows: TipRow[] = [
    ...s.people.map((p, i) => ({ key: `p${i}`, label: p, color: color('people', p, SERIES[i]) })),
    { key: 'other', label: 'Outras receitas', color: otherColor },
    { key: 'pending', label: 'Por receber', color: 'var(--text-secondary)', hatched: true },
  ]
  const data = s.months.map((m) => ({
    name: m.label,
    short: MONTH_SHORT[m.month - 1],
    ...Object.fromEntries(s.people.map((p, i) => [`p${i}`, m.income_by_person[p] ?? 0])),
    other: m.other_income,
    pending: m.pending,
  }))
  const keys = rows.map((r) => r.key)
  return (
    <>
      <Legend rows={rows} />
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={data} margin={{ top: 30, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
          <defs>
            <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="var(--surface-1)" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--text-secondary)" strokeWidth="2" />
            </pattern>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="short" {...axis} />
          <YAxis {...axis} tickFormatter={fmt.eurShort} width={64} />
          <Tooltip
            cursor={{ fill: 'var(--grid)', opacity: 0.6 }}
            content={(props) => (
              <ChartTooltip
                {...(props as object)}
                label={(props.payload?.[0]?.payload as { name?: string })?.name}
                rows={rows}
                total={(v) => ['Total', keys.reduce((a, k) => a + (v[k] ?? 0), 0)]}
              />
            )}
          />
          {rows.map((r, i) => (
            <Bar
              key={r.key}
              dataKey={r.key}
              stackId="a"
              fill={r.hatched ? 'url(#hatch)' : r.color}
              stroke="var(--surface-1)"
              strokeWidth={r.hatched ? 0 : 2}
              radius={i === rows.length - 1 ? [4, 4, 0, 0] : 0}
              isAnimationActive={false}
            />
          ))}
          {eventLines(s)}
        </BarChart>
      </ResponsiveContainer>
    </>
  )
}

/** Income vs expenses per month: expenses stacked as regular + temporary. */
export function IncomeVsExpensesChart({ s }: { s: Summary }) {
  const rows: TipRow[] = [
    { key: 'income', label: 'Receitas recebidas', color: SERIES[0] },
    { key: 'forecast', label: 'Receitas previstas', color: SERIES[0], hatched: true },
    { key: 'regular', label: 'Despesas regulares', color: SERIES[1] },
    { key: 'temporary', label: 'Despesas temporárias', color: SERIES[3] },
  ]
  const data = s.months.map((m) => ({
    name: m.label + (m.is_future ? ' (futuro)' : ''), short: MONTH_SHORT[m.month - 1],
    income: m.income - (m.income_forecast ?? 0), forecast: m.income_forecast ?? 0, regular: m.expenses_regular, temporary: m.expenses_temporary,
  }))
  return (
    <>
      <Legend rows={rows} />
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={data} margin={{ top: 30, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="24%">
          <defs>
            <pattern id="hatch-forecast" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="var(--surface-1)" />
              <line x1="0" y1="0" x2="0" y2="6" stroke={SERIES[0]} strokeWidth="2.5" />
            </pattern>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="short" {...axis} />
          <YAxis {...axis} tickFormatter={fmt.eurShort} width={64} />
          <Tooltip
            cursor={{ fill: 'var(--grid)', opacity: 0.6 }}
            content={(props) => (
              <ChartTooltip
                {...(props as object)}
                label={(props.payload?.[0]?.payload as { name?: string })?.name}
                rows={rows}
                total={(v) => ['Saldo', (v.income ?? 0) + (v.forecast ?? 0) - (v.regular ?? 0) - (v.temporary ?? 0)]}
              />
            )}
          />
          <Bar dataKey="income" stackId="i" fill={SERIES[0]} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="forecast" stackId="i" fill="url(#hatch-forecast)" stroke={SERIES[0]} strokeWidth={1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="regular" stackId="e" fill={SERIES[1]} stroke="var(--surface-1)" strokeWidth={2} isAnimationActive={false} />
          <Bar dataKey="temporary" stackId="e" fill={SERIES[3]} stroke="var(--surface-1)" strokeWidth={2} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          {eventLines(s)}
        </BarChart>
      </ResponsiveContainer>
    </>
  )
}

/** Running balance across the year. */
export function CumulativeChart({ s }: { s: Summary }) {
  const rows: TipRow[] = [{ key: 'cumulative', label: 'Saldo acumulado', color: SERIES[0] }]
  const data = s.months.map((m) => ({
    name: m.label, short: MONTH_SHORT[m.month - 1], cumulative: m.cumulative_balance,
  }))
  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={data} margin={{ top: 30, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis dataKey="short" {...axis} />
        <YAxis {...axis} tickFormatter={fmt.eurShort} width={64} />
        <ReferenceLine y={0} stroke="var(--text-secondary)" strokeOpacity={0.5} />
        <Tooltip
          cursor={{ stroke: 'var(--text-secondary)', strokeDasharray: '3 3' }}
          content={(props) => (
            <ChartTooltip
              {...(props as object)}
              label={(props.payload?.[0]?.payload as { name?: string })?.name}
              rows={rows}
            />
          )}
        />
        <Line
          type="monotone" dataKey="cumulative" stroke={SERIES[0]} strokeWidth={2}
          dot={{ r: 4, fill: SERIES[0], stroke: 'var(--surface-1)', strokeWidth: 2 }}
          activeDot={{ r: 6, stroke: 'var(--surface-1)', strokeWidth: 2 }}
          isAnimationActive={false}
        />
        {eventLines(s)}
      </LineChart>
    </ResponsiveContainer>
  )
}

/** Horizontal bars for expense categories (HTML, ranked). Single series: one colour. */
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

/** Net worth over the whole Sumário timeline. "Componentes": each part at its own value (one scale,
 *  nothing stacked) plus the total; "Empilhado": the parts stacked up to the total. After today the
 *  lines are dashed (the sheet's projection). */
export function NetWorthChart({ rows, today, goals = [], sheetEnd }: { rows: TimelineRow[]; today: string; goals?: Goal[]; sheetEnd?: { year: number; month: number } | null }) {
  const [mode, setMode] = useState<'lines' | 'stacked'>('lines')
  const parts: TipRow[] = [
    { key: 'savings', label: 'Poupança', color: SERIES[0] },
    { key: 'investments', label: 'Investimento', color: SERIES[2] },
    { key: 'available', label: 'Disponível', color: SERIES[6] },
    ...(rows.some((r) => r.other_accounts) ? [{ key: 'other', label: 'Outras contas', color: SERIES[3] }] : []),
  ]
  const total: TipRow = { key: 'total', label: 'Total', color: 'var(--text-primary)' }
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
      event: r.event, name: `${MONTH_SHORT[r.month - 1]} ${r.year}${r.extrapolated ? ' (projeção da app)' : r.is_future ? ' (projeção da folha)' : ''}`, x: label(r), ...v,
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
  return (
    <>
      <div className="chart-bar">
        <Legend rows={[...shown, { key: 'proj', label: extended ? 'tracejado: projeção (folha e depois app)' : 'tracejado: projeção da folha', color: 'transparent' }]} />
        <Segmented value={mode} onChange={setMode} options={[['lines', 'Componentes'], ['stacked', 'Empilhado']]} />
      </div>
      <ResponsiveContainer width="100%" height={320}>
        <ComposedChart data={data} margin={{ top: 36, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="x" {...axis} interval={tickEvery - 1} />
          <YAxis {...axis} tickFormatter={fmt.eurShort} width={64} />
          <ReferenceLine y={0} stroke="var(--text-secondary)" strokeOpacity={0.4} />
          <Tooltip
            cursor={{ stroke: 'var(--text-secondary)', strokeDasharray: '3 3' }}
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
              <Area key={r.key} type="monotone" dataKey={r.key} stackId="nw" stroke={r.color} strokeWidth={2} fill={r.color} fillOpacity={0.25} isAnimationActive={false} />
            ))
            : shown.flatMap((r) => [
              <Line key={`${r.key}_r`} dataKey={`${r.key}_r`} stroke={r.color} strokeWidth={r.key === 'total' ? 2.5 : 2} dot={false} isAnimationActive={false} />,
              <Line key={`${r.key}_f`} dataKey={`${r.key}_f`} stroke={r.color} strokeWidth={r.key === 'total' ? 2.5 : 2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />,
            ])}
          {events.map((e, i) => (
            <ReferenceLine key={`${e.year}-${e.month}`} x={label(e)} stroke="var(--text-secondary)" strokeDasharray="2 4"
              label={years > 12 ? undefined : { value: e.event!, position: 'top', offset: i % 2 ? 4 : 18, fill: 'var(--text-secondary)', fontSize: 11 }} />
          ))}
          {goals.filter((g) => g.metric === 'total').map((g) => {
            const d = new Date(g.target_date)
            const x = `${MONTH_SHORT[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`
            if (!data.some((p) => p.x === x)) return null
            return (
              <ReferenceDot key={`goal-${g.row}`} x={x} y={g.value} r={6} ifOverflow="extendDomain" fill="var(--surface-1)" stroke="var(--text-primary)" strokeWidth={2}
                label={{ value: `◎ ${g.name}`, position: 'left', fill: 'var(--text-primary)', fontSize: 11 }} />
            )
          })}
          {todayRow && (
            <ReferenceLine x={label(todayRow)} stroke="var(--text-primary)"
              label={{ value: 'hoje', position: 'insideTopRight', fill: 'var(--text-primary)', fontSize: 11 }} />
          )}
          {extended && endRow && (
            <ReferenceLine x={label(endRow)} stroke="var(--text-secondary)" strokeDasharray="4 4"
              label={{ value: 'fim da folha', position: 'insideTopRight', fill: 'var(--text-secondary)', fontSize: 11 }} />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </>
  )
}


export type Slice = { key: string; label: string; value: number; color?: string }

/** Part-to-whole donut. Colours in fixed slot order (or the caller's, so an entity keeps its colour
 *  across charts); more than 8 slices fold into "Outros". Legend with values doubles as the table. */
export function Donut({ slices, center, height = 220, limit = 7 }: { slices: Slice[]; center: string; height?: number; limit?: number }) {
  const positive = slices.filter((s) => s.value > 0.005).sort((a, b) => b.value - a.value)
  const shown = positive.length > limit + 1 ? positive.slice(0, limit) : positive
  const rest = positive.slice(shown.length)
  const data = [
    ...shown.map((s, i) => ({ ...s, color: s.color ?? SERIES[i] })),
    ...(rest.length ? [{ key: '__rest', label: `Outros (${rest.length})`, value: rest.reduce((a, s) => a + s.value, 0), color: 'var(--text-secondary)' }] : []),
  ]
  const total = data.reduce((a, s) => a + s.value, 0)
  if (!total) return <div className="empty">Sem valores.</div>
  return (
    <div className="donut">
      <div className="donut-chart" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip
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
            <Pie data={data} dataKey="value" nameKey="label" innerRadius="62%" outerRadius="92%" paddingAngle={0}
              stroke="var(--surface-1)" strokeWidth={2} isAnimationActive={false} startAngle={90} endAngle={-270}>
              {data.map((d) => <Cell key={d.key} fill={d.color} />)}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="donut-center"><b>{fmt.eurShort(total)}</b><span>{center}</span></div>
      </div>
      <ul className="donut-legend">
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

const GOAL_FIELDS: Record<GoalMetric, keyof TimelineRow> = {
  total: 'total', poupanca: 'savings', investimento: 'investments', disponivel: 'available', outras_contas: 'other_accounts',
}
export const goalField = (m: GoalMetric) => GOAL_FIELDS[m]
const mix = (i: number) => ({ y: Math.floor(i / 12), m: (i % 12) + 1 })

export type GoalPlan = {
  current: number | null; missing: number; monthsLeft: number; needed: number | null; pace: number | null
  nowIx: number; targetIx: number
  paceEta: { y: number; m: number } | null; paceEtaDiff: number | null
  sheetEta: { y: number; m: number } | null
}

/** Where a goal stands today, from the Sumário timeline: what is missing, the monthly amount that
 *  reaches it on time, the pace of the last 12 months and when each path gets there. */
export function goalPlan(g: Goal, rows: TimelineRow[], today: string): GoalPlan {
  const f = GOAL_FIELDS[g.metric]
  const num = (r?: TimelineRow) => (r ? (r[f] as number | null) : null)
  const past = rows.filter((r) => !r.is_future && num(r) != null)
  const last = past.at(-1)
  const t = new Date(today)
  const nowIx = last ? last.year * 12 + last.month - 1 : t.getFullYear() * 12 + t.getMonth()
  const d = new Date(g.target_date)
  const targetIx = d.getFullYear() * 12 + d.getMonth()
  const current = num(last)
  const back = past.length > 1 ? past[Math.max(0, past.length - 13)] : undefined
  const span = back && last ? (last.year * 12 + last.month) - (back.year * 12 + back.month) : 0
  const pace = span >= 3 && current != null ? (current - (num(back) ?? 0)) / span : null
  const missing = Math.max(0, g.value - (current ?? 0))
  const monthsLeft = targetIx - nowIx
  const needed = monthsLeft > 0 ? missing / monthsLeft : null
  let paceEtaIx: number | null = null
  if (current != null && current >= g.value) paceEtaIx = nowIx
  else if (pace && pace > 0) paceEtaIx = nowIx + Math.ceil(missing / pace)
  const hit = rows.find((r) => r.year * 12 + r.month - 1 >= nowIx && (num(r) ?? -Infinity) >= g.value)
  return {
    current, missing, monthsLeft, needed, pace, nowIx, targetIx,
    paceEta: paceEtaIx != null ? mix(paceEtaIx) : null, paceEtaDiff: paceEtaIx != null ? paceEtaIx - targetIx : null,
    sheetEta: hit ? { y: hit.year, m: hit.month } : null,
  }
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
  let paceDone = false
  const data = Array.from({ length: Math.max(0, end - start + 1) }, (_, k) => {
    const i = start + k
    const r = byIx.get(i)
    const v = r ? (r[field] as number | null) : null
    let pace: number | null = null
    if (!reached && p.pace && p.pace > 0 && i >= p.nowIx && !paceDone && p.current != null) {
      pace = p.current + p.pace * (i - p.nowIx)
      if (pace >= g.value) paceDone = true
    }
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
    { key: 'sheet', label: 'Projeção (folha e app)', color: SERIES[0] },
    { key: 'pace', label: 'Ao ritmo dos últimos 12 meses', color: SERIES[2] },
    { key: 'needed', label: 'Caminho para chegar a tempo', color: 'var(--text-secondary)' },
  ]
  return (
    <>
      <Legend rows={rowsLegend} />
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 20, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="x" {...axis} interval="preserveStartEnd" minTickGap={40} />
          <YAxis {...axis} tickFormatter={fmt.eurShort} width={64} domain={[0, 'auto']} />
          <ReferenceLine y={g.value} stroke="var(--text-primary)" strokeDasharray="4 4"
            label={{ value: `objetivo ${fmt.eurShort(g.value)}`, position: 'insideTopLeft', fill: 'var(--text-primary)', fontSize: 11 }} />
          {p.targetIx >= start && p.targetIx <= end && (
            <ReferenceLine x={lab(p.targetIx)} stroke="var(--text-primary)" strokeDasharray="2 3"
              label={{ value: 'prazo', position: 'insideTopRight', fill: 'var(--text-primary)', fontSize: 11 }} />
          )}
          <ReferenceLine x={lab(p.nowIx)} stroke="var(--text-secondary)"
            label={{ value: 'hoje', position: 'insideBottomRight', fill: 'var(--text-secondary)', fontSize: 11 }} />
          <Tooltip
            cursor={{ stroke: 'var(--text-secondary)', strokeDasharray: '3 3' }}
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
          <Line dataKey="needed" stroke="var(--text-secondary)" strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
          <Line dataKey="pace" stroke={SERIES[2]} strokeWidth={2} strokeDasharray="2 3" dot={false} isAnimationActive={false} />
          <Line dataKey="sheet" stroke={SERIES[0]} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
          <Line dataKey="real" stroke={SERIES[0]} strokeWidth={2.5} dot={false} activeDot={{ r: 5, stroke: 'var(--surface-1)', strokeWidth: 2 }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </>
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
export function YearsChart({ data }: { data: YearPoint[] }) {
  const rows: TipRow[] = [
    { key: 'income', label: 'Receitas', color: SERIES[0] },
    { key: 'incomeProj', label: 'Receitas (projeção)', color: SERIES[0], hatched: true },
    { key: 'expenses', label: 'Despesas', color: SERIES[1] },
    { key: 'expensesProj', label: 'Despesas (projeção)', color: SERIES[1], hatched: true },
  ]
  const chart = data.map((d) => ({ ...d, name: `${d.year}${d.status === 'projecao' ? ' (projeção)' : d.status === 'parcial' ? ' (com projeção)' : ''}` }))
  return (
    <>
      <Legend rows={rows} />
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={chart} margin={{ top: 16, right: 8, left: 0, bottom: 0 }} barGap={4} barCategoryGap="26%">
          <defs>
            {[0, 1].map((i) => (
              <pattern key={i} id={`hatch-s${i}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill="var(--surface-1)" />
                <line x1="0" y1="0" x2="0" y2="6" stroke={SERIES[i]} strokeWidth="2.5" />
              </pattern>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="year" {...axis} />
          <YAxis {...axis} tickFormatter={fmt.eurShort} width={64} />
          <Tooltip
            cursor={{ fill: 'var(--grid)', opacity: 0.6 }}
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
                  <div style={{ marginTop: 4, borderTop: '1px solid var(--grid)', paddingTop: 4 }}>
                    {line('Balanço', fmt.eur(inc - exp), inc - exp < 0 ? 'neg' : '')}
                    {line('Taxa de poupança', fmt.pct(inc ? (inc - exp) / inc : null))}
                    {d.end != null && line('Património (fim)', fmt.eur(d.end))}
                    {d.change != null && line('Variação', fmt.eur(d.change), d.change < 0 ? 'neg' : '')}
                  </div>
                </div>
              )
            }}
          />
          <Bar dataKey="income" stackId="i" fill={SERIES[0]} stroke="var(--surface-1)" strokeWidth={2} isAnimationActive={false} />
          <Bar dataKey="incomeProj" stackId="i" fill="url(#hatch-s0)" stroke={SERIES[0]} strokeWidth={1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="expenses" stackId="e" fill={SERIES[1]} stroke="var(--surface-1)" strokeWidth={2} isAnimationActive={false} />
          <Bar dataKey="expensesProj" stackId="e" fill="url(#hatch-s1)" stroke={SERIES[1]} strokeWidth={1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </>
  )
}


/** Net income per year by source (each person, other income); hatched = still to receive / projected. */
export function IncomeYearsChart({ h }: { h: IncomeHistory }) {
  const color = useColor()
  const rows: TipRow[] = [
    ...h.people.map((p, i) => ({ key: `p${i}`, label: p, color: color('people', p, SERIES[i]) })),
    { key: 'other', label: 'Outras receitas', color: SERIES[h.people.length] },
    { key: 'proj', label: 'Por receber / projeção', color: 'var(--text-secondary)', hatched: true },
  ]
  const data = h.years.map((y) => ({
    name: String(y.year), year: y.year,
    ...Object.fromEntries(h.people.map((p, i) => [`p${i}`, y.by_person[p]?.received ?? 0])),
    other: y.other.received,
    proj: h.people.reduce((a, p) => a + (y.by_person[p]?.projected ?? 0), 0) + y.other.projected,
  }))
  const keys = rows.map((r) => r.key)
  return (
    <>
      <Legend rows={rows} />
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={data} margin={{ top: 16, right: 8, left: 0, bottom: 0 }} barCategoryGap="30%">
          <defs>
            <pattern id="hatch-inc" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="var(--surface-1)" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--text-secondary)" strokeWidth="2" />
            </pattern>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="name" {...axis} />
          <YAxis {...axis} tickFormatter={fmt.eurShort} width={64} />
          <Tooltip
            cursor={{ fill: 'var(--grid)', opacity: 0.6 }}
            content={(props) => (
              <ChartTooltip {...(props as object)} label={(props.payload?.[0]?.payload as { name?: string })?.name} rows={rows}
                total={(v) => ['Total', keys.reduce((a, k) => a + (v[k] ?? 0), 0)]} />
            )}
          />
          {rows.map((r, i) => (
            <Bar key={r.key} dataKey={r.key} stackId="a" fill={r.hatched ? 'url(#hatch-inc)' : r.color}
              stroke={r.hatched ? 'var(--text-secondary)' : 'var(--surface-1)'} strokeWidth={r.hatched ? 1 : 2}
              radius={i === rows.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </>
  )
}
