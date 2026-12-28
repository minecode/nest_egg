import { useState } from 'react'
import { fmt, MONTH_SHORT, SERIES, type Accounts } from './api'
import { AXIS, CHART, MONEY_AXIS, type ChartTable } from './chartKit'
import { ChartFrame } from './ChartFrame'
import { Legend } from './charts'
import { useColor } from './colorsContext'
import { Choice } from './primitives/Choice'
import { Segmented } from './ui'

const ixOf = (y: number, m: number) => y * 12 + m - 1
const lab = (y: number, m: number) => `${MONTH_SHORT[m - 1]} ${String(y).slice(2)}`

/** How each account grew: all accounts side by side, or one account with what was put in
 *  (initial + entradas − saídas) against its balance, and its monthly flows. */
export function AccountsEvolution({ acc, year }: { acc: Accounts; year: number }) {
  const color = useColor()
  const today = new Date(acc.today)
  const nowIx = ixOf(today.getFullYear(), today.getMonth() + 1)
  const list = acc.accounts.filter((a) => a.active || (acc.balances[a.name] ?? []).some((p) => p.saldo))
  const [sel, setSel] = useState<string>('__all')
  const [span, setSpan] = useState<'tudo' | 'ano'>('tudo')
  const colorOf = (name: string) => color('accounts', name, SERIES[acc.accounts.findIndex((a) => a.name === name) % SERIES.length])
  const inRange = (y: number, m: number) => ixOf(y, m) <= nowIx && (span === 'tudo' || y === year)
  // start where the first account has money or a movement
  const firstIx = Math.min(...list.flatMap((a) => (acc.balances[a.name] ?? []).filter((p) => p.saldo || p.entradas || p.rendimento || p.saidas).map((p) => ixOf(p.year, p.month))), nowIx)
  const months = (acc.balances[list[0]?.name] ?? []).filter((p) => inRange(p.year, p.month) && ixOf(p.year, p.month) >= firstIx - 1)
  if (!list.length || !months.length) return null

  const options: [string, string][] = [['__all', 'Todas'], ...list.map((a) => [a.name, a.name] as [string, string])]
  let body
  if (sel === '__all' || !list.some((a) => a.name === sel)) {
    const data = months.map((p) => ({
      x: lab(p.year, p.month), name: `${MONTH_SHORT[p.month - 1]} ${p.year}`,
      ...Object.fromEntries(list.map((a) => [a.name, acc.balances[a.name]?.find((q) => q.year === p.year && q.month === p.month)?.saldo ?? 0])),
    }))
    const rows = list.map((a) => ({ key: a.name, label: a.name, color: colorOf(a.name) }))
    const table: ChartTable = {
      columns: ['Mês', ...rows.map((r) => r.label), 'Total'],
      rows: data.map((d) => {
        const values = rows.map((r) => Number((d as Record<string, number | string>)[r.key] ?? 0))
        return { label: d.name, values: [...values, values.reduce((a, v) => a + v, 0)] }
      }),
    }
    body = (
      <ChartFrame title="Saldo de cada conta" table={table} height={300} legend={<Legend rows={rows} />}>
        {(R, anim) => (
        <R.ResponsiveContainer width="100%" height={300}>
          <R.ComposedChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
            <R.CartesianGrid vertical={false} />
            <R.XAxis dataKey="x" {...AXIS} interval="preserveStartEnd" minTickGap={32} />
            <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={MONEY_AXIS} />
            <R.Tooltip cursor={{ stroke: CHART.muted, strokeDasharray: '3 3' }} content={({ active, payload }) => {
              const d = payload?.[0]?.payload as Record<string, number | string> | undefined
              if (!active || !d) return null
              const sorted = [...rows].sort((x, y) => Number(d[y.key]) - Number(d[x.key]))
              return (
                <div className="tooltip">
                  <div className="t">{d.name}</div>
                  {sorted.map((r) => <div className="row" key={r.key}><span className="k"><i className="swatch" style={{ background: r.color }} />{r.label}</span><span>{fmt.eur(Number(d[r.key]))}</span></div>)}
                  <div className="row" style={{ marginTop: 4, fontWeight: 600 }}><span>Total</span><span>{fmt.eur(rows.reduce((s, r) => s + Number(d[r.key]), 0))}</span></div>
                </div>
              )
            }} />
            {rows.map((r) => <R.Line key={r.key} dataKey={r.key} stroke={r.color} strokeWidth={2} dot={false} {...anim} />)}
          </R.ComposedChart>
        </R.ResponsiveContainer>
        )}
      </ChartFrame>
    )
  } else {
    const a = acc.accounts.find((x) => x.name === sel)!
    const pts = acc.balances[a.name] ?? []
    const all: (typeof pts[number] & { capital: number })[] = []
    for (const p of pts) all.push({ ...p, capital: (all.at(-1)?.capital ?? a.initial) + p.entradas + p.saidas })
    const own = Math.min(...pts.filter((p) => p.saldo || p.entradas || p.rendimento || p.saidas).map((p) => ixOf(p.year, p.month)), nowIx)
    const data = all.filter((p) => inRange(p.year, p.month) && ixOf(p.year, p.month) >= own - 1).map((p) => ({
      x: lab(p.year, p.month), name: `${MONTH_SHORT[p.month - 1]} ${p.year}`,
      saldo: p.saldo, capital: Math.round(p.capital * 100) / 100, entradas: p.entradas, rendimento: p.rendimento, saidas: p.saidas,
    }))
    const c = colorOf(a.name)
    const lines = [
      { key: 'saldo', label: 'Saldo', color: c },
      { key: 'capital', label: 'Capital aplicado (saldo inicial + entradas − saídas)', color: CHART.muted },
    ]
    const bars = [
      { key: 'entradas', label: 'Entradas', color: SERIES[0] },
      { key: 'rendimento', label: 'Rendimento', color: SERIES[2] },
      { key: 'saidas', label: 'Saídas', color: SERIES[3] },
    ]
    const tableOf = (cols: { key: string; label: string }[]): ChartTable => ({
      columns: ['Mês', ...cols.map((c) => c.label)],
      rows: data.map((d) => ({ label: d.name, values: cols.map((c) => d[c.key as 'saldo']) })),
    })
    const last = data.at(-1)
    const gain = last ? last.saldo - last.capital : 0
    const tip = (rows: { key: string; label: string; color: string }[]) => ({ active, payload }: { active?: boolean; payload?: readonly { payload?: unknown }[] }) => {
      const d = payload?.[0]?.payload as Record<string, number | string> | undefined
      if (!active || !d) return null
      return (
        <div className="tooltip">
          <div className="t">{d.name}</div>
          {rows.map((r) => <div className="row" key={r.key}><span className="k"><i className="swatch" style={{ background: r.color }} />{r.label}</span><span>{fmt.eur(Number(d[r.key]))}</span></div>)}
        </div>
      )
    }
    body = (
      <div className="acc-evo">
        <div>
          <h4>Saldo e capital aplicado</h4>
          <p className="hint">A distância entre as duas linhas é o rendimento acumulado: <b className={gain >= 0 ? 'up' : 'down'}>{gain >= 0 ? '+' : '−'}{fmt.eur(Math.abs(gain))}</b>{last ? ` em ${last.name}` : ''}.</p>
          <ChartFrame title={`Saldo e capital aplicado: ${a.name}`} table={tableOf(lines)} height={240} legend={<Legend rows={lines} />}>
            {(R, anim) => (
            <R.ResponsiveContainer width="100%" height={240}>
              <R.ComposedChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
                <R.CartesianGrid vertical={false} />
                <R.XAxis dataKey="x" {...AXIS} interval="preserveStartEnd" minTickGap={32} />
                <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={MONEY_AXIS} />
                <R.Tooltip cursor={{ stroke: CHART.muted, strokeDasharray: '3 3' }} content={tip(lines)} />
                <R.Line dataKey="capital" type="stepAfter" stroke={CHART.muted} strokeWidth={2} strokeDasharray="5 4" dot={false} {...anim} />
                <R.Line dataKey="saldo" stroke={c} strokeWidth={2.5} dot={false} {...anim} />
              </R.ComposedChart>
            </R.ResponsiveContainer>
            )}
          </ChartFrame>
        </div>
        <div>
          <h4>Movimentos de cada mês</h4>
          <p className="hint">As entradas e as saídas são dinheiro que mudou de sítio; o rendimento é o que a conta ganhou ou perdeu.</p>
          <ChartFrame title={`Movimentos de cada mês: ${a.name}`} table={tableOf(bars)} height={240} legend={<Legend rows={bars} />}>
            {(R, anim) => (
            <R.ResponsiveContainer width="100%" height={240}>
              <R.ComposedChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }} barGap={1} barCategoryGap="18%">
                <R.CartesianGrid vertical={false} />
                <R.XAxis dataKey="x" {...AXIS} interval="preserveStartEnd" minTickGap={32} />
                <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={MONEY_AXIS} />
                <R.ReferenceLine y={0} stroke={CHART.muted} strokeOpacity={0.5} />
                <R.Tooltip cursor={{ fill: CHART.grid, opacity: 0.6 }} content={tip(bars)} />
                {bars.map((b) => <R.Bar key={b.key} dataKey={b.key} fill={b.color} radius={[3, 3, 0, 0]} {...anim} />)}
              </R.ComposedChart>
            </R.ResponsiveContainer>
            )}
          </ChartFrame>
        </div>
      </div>
    )
  }
  return (
    <section className="card span-12">
      <div className="card-head">
        <div>
          <h2>Evolução das contas</h2>
          <p className="hint">Saldo no fim de cada mês até hoje, com as entradas, as saídas e os rendimentos. Escolhe uma conta para ver o detalhe.</p>
        </div>
        <Segmented value={span} onChange={setSpan} label="Período" options={[['tudo', 'Desde o início'], ['ano', String(year)]]} />
      </div>
      <div className="acc-pick">
        <Choice value={sel} onChange={setSel} options={options} label="Conta" />
      </div>
      {body}
    </section>
  )
}
