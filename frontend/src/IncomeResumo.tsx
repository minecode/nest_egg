import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, fmt, MONTH_SHORT, SERIES, type Summary } from './api'
import { AXIS, CHART, hatch, type ChartTable } from './chartKit'
import { ChartFrame, TableToggle } from './ChartFrame'
import { Legend, type TipRow } from './charts'
import { useColor } from './colorsContext'
import { CardWait, DashCard, DashGrid, MoreLink, PanelButton } from './DashGrid'
import {
  averageText, incomeFoot, incomeTitle, monthlyAverage, peopleYear, pendingFoot, pendingSlips, sourceMonths, yearIncome,
  type SourceMonth,
} from './incomeData'
import { Badge } from './primitives/Feedback'
import { Icon, type IconName } from './primitives/Icon'
import { MoneyDisplay } from './primitives/MoneyDisplay'
import { SidePanel } from './primitives/SidePanel'
import { qk } from './queryKeys'
import type { Go } from './routing'
import { spaces } from './styles/tokens'

/** The plot's y axis is as wide as a spacing token (as in Visão geral › Ano). */
const Y_AXIS = parseInt(spaces['space-10'], 10)
const PLOT_RIGHT = parseInt(spaces['space-2'], 10)

/**
 * Receitas › Resumo (#223; painel.md §3.4 and §4.5), on the no-scroll 12 × 6 grid: three numbers 4×2 each («Receitas
 * de {ano}», «Por receber», «Média por mês» against the year before), then «Receitas de cada mês» 12×4, by source, with
 * what is still to receive hatched. «Por pessoa e do bruto ao líquido» is its side panel (P2). The three numbers count
 * from 0 when the page or the year loads (3 of the 6 allowed), never when the file is read again.
 */
export function IncomeSummaryPage({ ws, year, years, go }: { ws: string; year: number; years: number[]; go: Go }) {
  const hasBefore = years.includes(year - 1)
  const now = useQuery({ queryKey: qk.summary(ws, year), queryFn: () => api.summary(ws, year) })
  const before = useQuery({ queryKey: qk.summary(ws, year - 1), queryFn: () => api.summary(ws, year - 1), enabled: hasBefore })
  const [people, setPeople] = useState(false)
  const s = now.data
  const y = s ? yearIncome(s) : null
  const prev = hasBefore && before.data ? yearIncome(before.data) : null
  const money = { animate: true, countChanges: false, resetKey: `${ws}|${year}` } as const
  const wait = !s ? <CardWait error={now.error} retry={() => now.refetch()} /> : null
  const pending = s ? pendingSlips(s) : []
  const avg = y ? monthlyAverage(y, prev) : null
  const avgWait = hasBefore && !before.data && !before.error

  return (
    <>
      <DashGrid className="dash--rec-resumo">
        <DashCard className="dash-card--hero dash-rec__total" label title={incomeTitle(year)}>
          {wait ?? (
            <>
              <MoneyDisplay value={y!.total} {...money} className="dash-num dash-num--kpi" />
              <p className="dash-foot dash-y1">{incomeFoot(y!)}</p>
            </>
          )}
        </DashCard>

        <DashCard className="dash-rec__pending" label title="Por receber"
          actions={pending.length > 0 && <MoreLink go={go} page="receitas" sub="vencimentos">Ver vencimentos</MoreLink>}>
          {wait ?? (
            <>
              <MoneyDisplay value={y!.pending} {...money} className="dash-num dash-num--kpi" />
              <p className="dash-foot dash-y1">{pendingFoot(pending, year)}</p>
            </>
          )}
        </DashCard>

        <DashCard className="dash-rec__average" label title="Média por mês">
          {wait ?? (
            <>
              <MoneyDisplay value={avg!.value} {...money} className="dash-num dash-num--kpi" />
              {avgWait ? <p className="dash-line dash-muted">A carregar {year - 1}…</p> : <AverageLine diff={avg!.diff} text={averageText(avg!, year)} />}
            </>
          )}
        </DashCard>

        <MonthsCard s={s ?? null} wait={wait} open={people} onPeople={() => setPeople((v) => !v)} />
      </DashGrid>

      {people && s && <PeoplePanel s={s} onClose={() => setPeople(false)} />}
    </>
  )
}

/** The difference to the year before, with its sign and an arrow (never colour alone); more income is good news. */
function AverageLine({ diff, text }: { diff: number | null; text: string }) {
  if (diff == null) return <p className="dash-line dash-muted dash-rec__nocmp"><Icon name="info" size={16} />{text}</p>
  const r = Math.round(diff * 100) / 100
  const icon: IconName = r > 0 ? 'arrowUp' : r < 0 ? 'arrowDown' : 'equal'
  return <p className="dash-line"><Badge tone={r === 0 ? 'neutral' : r > 0 ? 'positive' : 'negative'} icon={icon}>{text}</Badge></p>
}

const rowLabel = (m: SourceMonth, year: number) => `${MONTH_SHORT[m.month - 1]} ${year}${m.future ? ' (previsão)' : ''}`

/** «Receitas de cada mês»: each person, the other income and what is still to receive, stacked. The table toggle is in
 *  the card's header and the table takes the plot's place (nothing around moves). */
function MonthsCard({ s, wait, open, onPeople }: { s: Summary | null; wait: React.ReactNode; open: boolean; onPeople: () => void }) {
  const color = useColor()
  const [shown, setShown] = useState(false)
  const tableId = useId()
  const title = 'Receitas de cada mês'
  return (
    <DashCard className="dash-rec__months" title={title} open={open}
      actions={s && <>
        <TableToggle shown={shown} onToggle={() => setShown((v) => !v)} controls={tableId} iconOnly />
        <PanelButton label="Por pessoa e do bruto ao líquido" expanded={open} onClick={onPeople} />
      </>}>
      {wait ?? <MonthsChart s={s!} color={color} shown={shown} tableId={tableId} />}
    </DashCard>
  )
}

function MonthsChart({ s, color, shown, tableId }: { s: Summary; color: ReturnType<typeof useColor>; shown: boolean; tableId: string }) {
  const months = sourceMonths(s)
  const rows: TipRow[] = [
    ...s.people.map((p, i) => ({ key: `p${i}`, label: p, color: color('people', p, SERIES[i]) })),
    { key: 'other', label: 'Outras receitas', color: SERIES[s.people.length] },
    { key: 'pending', label: 'Por receber', color: CHART.muted, hatched: true },
  ]
  const data = months.map((m, i) => ({
    i, name: MONTH_SHORT[m.month - 1],
    ...Object.fromEntries(m.people.map((v, k) => [`p${k}`, v])),
    other: m.other, pending: m.pending,
  }) as Record<string, number | string>)
  const table: ChartTable = {
    columns: ['Mês', ...rows.map((r) => r.label), 'Total'],
    rows: months.map((m) => {
      const values = [...m.people, m.other, m.pending]
      return { label: rowLabel(m, s.year), values: [...values, values.reduce((a, v) => a + v, 0)] }
    }),
  }
  const chartTitle = `Receitas de cada mês de ${s.year}, por fonte`
  return (
    <div className="dash-rec__plot">
      {!shown && <Legend rows={rows} />}
      <ChartFrame title={chartTitle} table={table} height="100%" tableShown={shown} tableId={tableId} className="dash-rec__frame">
        {(R, anim) => shown ? null : (
          <R.ResponsiveContainer width="100%" height="100%">
            <R.BarChart data={data} margin={{ top: 8, right: PLOT_RIGHT, left: 0, bottom: 0 }} barCategoryGap="28%">
              <R.CartesianGrid vertical={false} />
              <R.XAxis dataKey="name" {...AXIS} />
              <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={Y_AXIS} />
              <R.Tooltip cursor={{ fill: CHART.grid, opacity: 0.6 }} content={({ active, payload }) => {
                const d = payload?.[0]?.payload as Record<string, number> | undefined
                if (!active || !d) return null
                const m = months[d.i]
                return (
                  <div className="tooltip">
                    <div className="t">{rowLabel(m, s.year)}</div>
                    {rows.map((r) => (
                      <div className="row" key={r.key}><span className="k">{r.label}</span><span>{fmt.eur(Number(d[r.key] ?? 0))}</span></div>
                    ))}
                  </div>
                )
              }} />
              {rows.map((r, i) => (
                <R.Bar key={r.key} dataKey={r.key} stackId="a" fill={r.hatched ? hatch() : r.color}
                  stroke={CHART.surface} strokeWidth={r.hatched ? 0 : 2} radius={i === rows.length - 1 ? [4, 4, 0, 0] : 0} {...anim} />
              ))}
            </R.BarChart>
          </R.ResponsiveContainer>
        )}
      </ChartFrame>
    </div>
  )
}

/** «Por pessoa e do bruto ao líquido» (P2): each person's year, from the gross to the net, then the other income. */
function PeoplePanel({ s, onClose }: { s: Summary; onClose: () => void }) {
  const list = peopleYear(s)
  return (
    <SidePanel title="Por pessoa e do bruto ao líquido" description={`Vencimentos de ${s.year}, com a previsão nos meses que faltam.`} onClose={onClose}>
      <table className="dash-table">
        <caption className="sr-only">{`Do bruto ao líquido em ${s.year}`}</caption>
        <thead>
          <tr>
            <th scope="col">Pessoa</th><th scope="col" className="num">Bruto</th><th scope="col" className="num">IRS descontado</th>
            <th scope="col" className="num">Segurança Social</th><th scope="col" className="num">Líquido</th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.person}>
              <th scope="row">{p.person}</th>
              <td className="num">{fmt.eur(p.gross)}</td><td className="num">{fmt.eur(p.irs)}</td>
              <td className="num">{fmt.eur(p.ss)}</td><td className="num">{fmt.eur(p.net)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row">Outras receitas</th><td className="num">—</td><td className="num">—</td><td className="num">—</td>
            <td className="num">{fmt.eur(s.totals.other_income)}</td>
          </tr>
        </tbody>
      </table>
      <p className="dash-foot dash-panel-note">O líquido inclui os duodécimos, os subsídios e os outros valores do recibo, por isso não é só o bruto menos o IRS e a Segurança Social.</p>
    </SidePanel>
  )
}
