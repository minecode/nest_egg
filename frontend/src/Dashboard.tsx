import type { ReactNode } from 'react'
import { fmt, SERIES, type Summary } from './api'
import { useColor, usePalette } from './colorsContext'
import { CategoryBars, Donut, IncomeBySourceChart, type Slice } from './charts'

export function Kpi({ label, value, foot, tone, accent = false }: { label: string; value: string; foot?: ReactNode; tone?: 'good' | 'bad'; accent?: boolean }) {
  return (
    <div className={`card kpi${accent ? ' accent' : ''}`}>
      <div className="label">{label}</div>
      <div className={`value${tone ? ` ${tone}` : ''}`}>{value}</div>
      {foot && <div className="foot">{foot}</div>}
    </div>
  )
}

/** A titled block of cards inside a page. */
export function Section({ title, hint, children, action }: { title: string; hint?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <>
      <div className="section-head span-12">
        <div>
          <h2>{title}</h2>
          {hint && <p>{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </>
  )
}

/** Receita do ano: recebida até ao mês atual; nos meses futuros conta o que se espera receber. */
function incomeLabel(s: Summary) {
  const t = s.totals
  return t.income_forecast && t.income_forecast >= t.income - 0.005 ? `Receita prevista ${s.year}`
    : t.income_forecast ? `Receita ${s.year}` : `Receita recebida ${s.year}`
}
function incomeFoot(s: Summary) {
  const t = s.totals
  const parts = []
  if (t.income_forecast && t.income_forecast < t.income - 0.005) parts.push(`Recebida ${fmt.eurShort(t.income - t.income_forecast)} · prevista ${fmt.eurShort(t.income_forecast)}`)
  else if (t.income_forecast) parts.push('O que esperas receber (meses futuros)')
  if (t.pending) parts.push(`por receber ${fmt.eurShort(t.pending)}`)
  return parts.length ? parts.join(' · ') : undefined
}

export function NoExpenses() {
  return (
    <div className="empty">
      Ainda não há separador “Despesas {'<ano>'}” na fonte de dados.<br />
      Exporta-o para a pasta <code>data/</code> ou liga a app ao Google Sheets.
    </div>
  )
}

/** Receitas › Resumo: where the year's income came from. */
export function IncomeSummary({ s }: { s: Summary }) {
  const color = useColor()
  const tot = s.totals
  const slices: Slice[] = [
    ...s.people.map((p, i) => ({ key: p, label: p, value: tot.income_by_person[p] ?? 0, color: color('people', p, SERIES[i]) })),
    { key: '__other', label: 'Outras receitas', value: tot.other_income, color: SERIES[s.people.length] },
  ]
  return (
    <>
      <div className="span-12 kpis">
        <Kpi accent label={incomeLabel(s)} value={fmt.eur(tot.income)} foot={incomeFoot(s)} />
        {s.people.map((p) => <Kpi key={p} label={p} value={fmt.eur(tot.income_by_person[p] ?? 0)} foot={`Bruto ${fmt.eurShort(tot.gross_by_person[p] ?? 0)}`} />)}
        <Kpi label="Outras receitas" value={fmt.eur(tot.other_income)} />
      </div>
      <section className="card span-8">
        <h3>Receitas mensais por fonte</h3>
        <p className="hint">Vencimento líquido por pessoa, outras receitas e o que ainda está por receber. Nos meses futuros os valores são o previsto.</p>
        <IncomeBySourceChart s={s} title="Receitas mensais por fonte" />
      </section>
      <section className="card span-4">
        <h3>Por fonte</h3>
        <p className="hint">Líquido de {s.year}{tot.income_forecast ? ' (meses futuros: previsto)' : ' recebido'}.</p>
        <Donut slices={slices} center="recebido" height={180} title="Receitas por fonte" />
      </section>
      <section className="card span-12">
        <h3>Do bruto ao líquido</h3>
        <PeopleBreakdown s={s} />
      </section>
    </>
  )
}

function PeopleBreakdown({ s }: { s: Summary }) {
  const color = useColor()
  const t = s.totals
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Pessoa</th><th>Bruto</th><th>IRS</th><th>SS</th><th>Líquido</th></tr>
        </thead>
        <tbody>
          {s.people.map((p, i) => (
            <tr key={p}>
              <td><i className="swatch" style={{ background: color('people', p, SERIES[i]), marginRight: 6 }} />{p}</td>
              <td>{fmt.eurShort(t.gross_by_person[p] ?? 0)}</td>
              <td className="muted">{fmt.eurShort(t.irs_withheld_by_person[p] ?? 0)}</td>
              <td className="muted">{fmt.eurShort(t.social_security_by_person[p] ?? 0)}</td>
              <td>{fmt.eurShort(t.income_by_person[p] ?? 0)}</td>
            </tr>
          ))}
          <tr>
            <td><i className="swatch" style={{ background: SERIES[s.people.length], marginRight: 6 }} />Outras</td>
            <td /><td /><td />
            <td>{fmt.eurShort(t.other_income)}</td>
          </tr>
        </tbody>
      </table>
      <p className="hint" style={{ marginTop: 10 }}>
        O líquido inclui duodécimos e subsídios, por isso não é simplesmente bruto − IRS − SS.
      </p>
    </div>
  )
}

/** Despesas › Análise: the year by group and by category. */
export function ExpenseAnalysis({ s }: { s: Summary }) {
  const palette = usePalette()
  const tot = s.totals
  if (!s.has_expenses) return <section className="card span-12"><NoExpenses /></section>
  const groups = new Map<string, number>()
  for (const c of s.expenses_by_category) {
    const k = c.section === 'temporaria' ? 'Extraordinárias' : c.group ?? 'Sem grupo'
    groups.set(k, (groups.get(k) ?? 0) + c.amount)
  }
  const slices: Slice[] = [...groups.entries()].map(([k, v]) => ({
    key: k, label: k, value: v, color: k === 'Extraordinárias' ? 'var(--text-secondary)' : palette.group(k),
  }))
  const past = s.months.filter((m) => !m.is_future).length || 1
  return (
    <>
      <div className="span-12 kpis">
        <Kpi accent label={`Despesas ${s.year}`} value={fmt.eur(tot.expenses)} foot={`${fmt.eur(tot.expenses / past)} por mês em média`} />
        <Kpi label="Regulares" value={fmt.eur(tot.expenses_regular)} />
        <Kpi label="Extraordinárias" value={fmt.eur(tot.expenses_temporary)} foot="Não contam no total das despesas regulares" />
        <Kpi label="Taxa de poupança" value={fmt.pct(tot.savings_rate)} tone={tot.balance >= 0 ? 'good' : 'bad'} foot={`Poupado ${fmt.eur(tot.balance)}`} />
      </div>
      <section className="card span-5">
        <h3>Por grupo</h3>
        <p className="hint">Despesas regulares por grupo; as extraordinárias num só bloco.</p>
        <Donut slices={slices} center="despesas" title="Despesas por grupo" />
      </section>
      <section className="card span-7">
        <h3>Regulares por categoria</h3>
        <p className="hint">Total do ano: {fmt.eur(tot.expenses_regular)}.</p>
        <CategoryBars s={s} section="regular" />
      </section>
      <section className="card span-12">
        <h3>Extraordinárias</h3>
        <p className="hint">Não contam no total das despesas regulares; total do ano: {fmt.eur(tot.expenses_temporary)}.</p>
        <CategoryBars s={s} section="temporaria" />
      </section>
    </>
  )
}
