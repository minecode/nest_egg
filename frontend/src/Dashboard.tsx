import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { api, fmt, MONTH_SHORT, SERIES, type Accounts, type Goal, type Summary, type Timeline } from './api'
import { qk } from './queryKeys'
import { useColor, usePalette } from './colorsContext'
import { ProjectionPicker } from './Projection'
import { CategoryBars, CumulativeChart, Donut, IncomeBySourceChart, IncomeVsExpensesChart, NetWorthChart, YearsChart, type Slice, type YearPoint } from './charts'
import { goalPlan } from './goalPlan'
import { goalBadge, goalDateLabel } from './goalText'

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
export function Section({ title, hint, children, action, tag }: { title: string; hint?: ReactNode; children: ReactNode; action?: ReactNode; tag?: ReactNode }) {
  return (
    <>
      <div className="section-head span-12">
        <div>
          <h2>{title}{tag && <span className="section-tag">{tag}</span>}</h2>
          {hint && <p>{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </>
  )
}

/** Visão geral › Geral: where the money is today and how it moved; does not depend on the year. */
export function DashboardGeneral({ t, goals, acc, ws, onGoals, onProjection }: { t?: Timeline; goals: Goal[]; acc?: Accounts; ws: string; onGoals: () => void; onProjection?: () => void }) {
  const color = useColor()
  const rows = t?.rows ?? []
  const now = rows.filter((r) => !r.is_future).at(-1)
  const first = rows[0]
  const yearAgo = now ? rows.find((r) => r.year === now.year - 1 && r.month === now.month) : undefined
  const prevMonth = now ? rows[rows.indexOf(now) - 1] : undefined
  const change12 = now && yearAgo?.total != null ? (now.total ?? 0) - yearAgo.total : null
  const where: Slice[] = now ? [
    { key: 'available', label: 'Disponível (conta principal)', value: now.available ?? 0, color: SERIES[6] },
    { key: 'savings', label: 'Poupança', value: now.savings ?? 0, color: SERIES[0] },
    { key: 'investments', label: 'Investimento', value: now.investments ?? 0, color: SERIES[2] },
    { key: 'other', label: 'Outras contas', value: now.other_accounts ?? 0, color: SERIES[3] },
  ] : []
  const perAccount: Slice[] = acc?.enabled && now ? [
    { key: '__main', label: 'Conta principal (Disponível)', value: now.available ?? 0, color: 'var(--series-7)' },
    ...acc.accounts.map((a, i) => ({
      key: a.name, label: `${a.name} · ${a.type}`, color: color('accounts', a.name, SERIES[i % SERIES.length]),
      value: acc.balances[a.name]?.find((p) => p.year === now.year && p.month === now.month)?.saldo ?? 0,
    })),
  ] : []
  if (!t) return <div className="grid"><div className="span-12 empty">A carregar…</div></div>
  return (
    <div className="grid">
      <div className="span-12 kpis">
        <Kpi label="Património hoje" value={fmt.eur(now?.total)} foot={now ? `${MONTH_SHORT[now.month - 1]} ${now.year}` : undefined} />
        <AvailableKpi now={now} prev={prevMonth} />
        <Kpi label="Últimos 12 meses" value={change12 == null ? '—' : `${change12 >= 0 ? '+' : '−'}${fmt.eur(Math.abs(change12))}`} tone={change12 == null ? undefined : change12 >= 0 ? 'good' : 'bad'}
          foot={yearAgo ? `Variação do património desde ${MONTH_SHORT[yearAgo.month - 1]} ${yearAgo.year}` : undefined} />
        <Kpi label="Desde o início" value={fmt.eur((now?.total ?? 0) - (first?.total ?? 0))}
          foot={first ? `Desde ${MONTH_SHORT[first.month - 1]} ${first.year}` : undefined} />
      </div>
      <section className="card span-12">
        <div className="card-head">
          <div>
            <h3>Evolução do património</h3>
            <p className="hint">Do separador Sumário; depois de “hoje” é a projeção da própria folha (despesa = média dos últimos 12 meses){t.rows.some((r) => r.extrapolated) && t.sheet_end ? `, e depois de ${MONTH_SHORT[t.sheet_end.month - 1]} ${t.sheet_end.year} a projeção da app, que continua a folha` : ''}. Os círculos são os objetivos.</p>
          </div>
          <ProjectionPicker ws={ws} t={t} onSettings={onProjection} />
        </div>
        <NetWorthChart rows={t.rows} today={t.today} goals={goals} sheetEnd={t.sheet_end} title="Evolução do património" />
      </section>
      <section className="card span-6">
        <h3>Onde está</h3>
        <p className="hint">{now ? `${MONTH_SHORT[now.month - 1]} ${now.year}, colunas do Sumário.` : ''}</p>
        <Donut slices={where} center="património" title="Onde está o património" />
      </section>
      <section className="card span-6">
        <h3>Por conta</h3>
        <p className="hint">{acc?.enabled ? 'Conta principal (o Disponível) e o saldo de cada conta (inicial + reforços + rendimentos − liquidações).' : 'Ativa as contas para ver o investimento e a poupança por conta.'}</p>
        {acc?.enabled ? <Donut slices={perAccount} center="em contas" title="Património por conta" /> : <div className="empty">Contas por ativar.</div>}
      </section>
      {goals.length > 0 && <GoalsStrip goals={goals} onOpen={onGoals} t={t} />}
      <YearsSection t={t} ws={ws} />
    </div>
  )
}

/** Visão geral › Ano: the chosen year month by month. */
export function DashboardYear({ s }: { s: Summary }) {
  const tot = s.totals
  const pastMonths = s.months.filter((m) => !m.is_future).length
  const events = s.months.filter((m) => m.event)
  const withExp = s.months.filter((m) => m.expenses).length || 1
  return (
    <div className="grid">
      <div className="span-12 kpis">
        <Kpi accent label={incomeLabel(s)} value={fmt.eur(tot.income)} foot={incomeFoot(s, pastMonths)} />
        <Kpi label={`Despesas ${s.year}`} value={s.has_expenses ? fmt.eur(tot.expenses) : '—'}
          foot={s.has_expenses ? `Regulares ${fmt.eurShort(tot.expenses_regular)} · extraordinárias ${fmt.eurShort(tot.expenses_temporary)}` : 'Separador de despesas não encontrado'} />
        <Kpi label={tot.income_forecast ? `Poupança prevista ${s.year}` : `Poupado em ${s.year}`} value={s.has_expenses ? fmt.eur(tot.balance) : '—'} tone={s.has_expenses ? (tot.balance >= 0 ? 'good' : 'bad') : undefined}
          foot={s.has_expenses ? `Taxa de poupança ${fmt.pct(tot.savings_rate)}` : 'Requer despesas'} />
        <Kpi label="Despesa média / mês" value={s.has_expenses ? fmt.eur(tot.expenses / withExp) : '—'}
          foot={s.has_expenses ? `Regular: ${fmt.eurShort(tot.expenses_regular / withExp)} · ${withExp} mês(es) com despesas` : undefined} />
      </div>
      {events.length > 0 && (
        <div className="span-12 events">
          {events.map((m) => <span key={m.month} className="event-chip">★ {m.event} <small>{MONTH_SHORT[m.month - 1]}</small></span>)}
        </div>
      )}
      <section className="card span-7">
        <h3>Receitas e despesas</h3>
        <p className="hint">Até ao mês atual conta a receita marcada como recebida; nos meses futuros, a prevista. Despesas extraordinárias empilhadas sobre as regulares.</p>
        {s.has_expenses ? <IncomeVsExpensesChart s={s} title="Receitas e despesas" /> : <NoExpenses />}
      </section>
      <section className="card span-5">
        <h3>Saldo acumulado</h3>
        <p className="hint">Receitas menos despesas, acumulado ao longo do ano.</p>
        {s.has_expenses ? <CumulativeChart s={s} title="Saldo acumulado" /> : <NoExpenses />}
      </section>
    </div>
  )
}

/** Receita do ano: recebida até ao mês atual; nos meses futuros conta o que se espera receber. */
function incomeLabel(s: Summary) {
  const t = s.totals
  return t.income_forecast && t.income_forecast >= t.income - 0.005 ? `Receita prevista ${s.year}`
    : t.income_forecast ? `Receita ${s.year}` : `Receita recebida ${s.year}`
}
function incomeFoot(s: Summary, pastMonths?: number) {
  const t = s.totals
  const parts = []
  if (t.income_forecast && t.income_forecast < t.income - 0.005) parts.push(`Recebida ${fmt.eurShort(t.income - t.income_forecast)} · prevista ${fmt.eurShort(t.income_forecast)}`)
  else if (t.income_forecast) parts.push('O que esperas receber (meses futuros)')
  if (t.pending) parts.push(`por receber ${fmt.eurShort(t.pending)}`)
  return parts.length ? parts.join(' · ') : pastMonths != null ? `${pastMonths} meses decorridos` : undefined
}

/** Money at hand: the main account's balance in the Sumário, plus savings for a wider view. */
function AvailableKpi({ now, prev }: { now?: Timeline['rows'][number]; prev?: Timeline['rows'][number] }) {
  if (!now) return <Kpi label="Disponível" value="—" foot="A carregar…" />
  const delta = prev?.available != null && now.available != null ? now.available - prev.available : null
  const quick = (now.available ?? 0) + (now.savings ?? 0)
  return (
    <Kpi accent label="Disponível" value={fmt.eur(now.available)}
      foot={<>
        {MONTH_SHORT[now.month - 1]} {now.year}
        {delta != null && <> · <span className={delta >= 0 ? 'up' : 'down'}>{delta >= 0 ? '▲' : '▼'} {fmt.eurShort(Math.abs(delta))}</span></>}
        {now.savings ? <><br />+ poupança: <b>{fmt.eurShort(quick)}</b></> : null}
      </>} />
  )
}

function GoalsStrip({ goals, onOpen, t }: { goals: Goal[]; onOpen: () => void; t?: Timeline }) {
  return (
    <section className="card span-12">
      <div className="card-head">
        <h3>Objetivos</h3>
        <button className="link" onClick={onOpen}>Ver detalhe →</button>
      </div>
      <div className="goal-strip">
        {goals.map((g) => (
          <button key={g.row} className="goal-mini" onClick={onOpen}>
            <div className="goal-top"><b>{g.name}</b>{t && (() => { const b = goalBadge(g, goalPlan(g, t.rows, t.today)); return <span className={`badge ${b.cls}`}>{b.label}</span> })()}</div>
            <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.min(1, g.progress ?? 0) * 100}%`, background: 'var(--accent)' }} /></div>
            <div className="hint">{fmt.eur(g.current)} de {fmt.eur(g.value)} · {goalDateLabel(g)}</div>
          </button>
        ))}
      </div>
    </section>
  )
}

function YearsSection({ t, ws }: { t: Timeline; ws: string }) {
  const today = new Date(t.today)
  const cy = today.getFullYear()
  // income still to be received this year (months up to today marked "n") is part of the projection
  const current = useQuery({ queryKey: qk.summary(ws, cy), queryFn: () => api.summary(ws, cy) })
  const pending = current.data?.totals.pending ?? 0
  const byYear = new Map<number, typeof t.rows>()
  for (const r of t.rows) byYear.set(r.year, [...(byYear.get(r.year) ?? []), r])
  const sum = (rows: typeof t.rows, k: 'income' | 'expenses') => rows.reduce((a, r) => a + (r[k] ?? 0), 0)
  const data: YearPoint[] = [...byYear.entries()].map(([y, rows], i, all) => {
    const past = rows.filter((r) => !r.is_future), fut = rows.filter((r) => r.is_future)
    const end = rows.at(-1)?.total ?? null
    const prevEnd = i > 0 ? all[i - 1][1].at(-1)?.total ?? null : rows[0].total ?? null
    const pend = y === cy ? pending : 0
    return {
      year: y,
      income: sum(past, 'income'), incomeProj: sum(fut, 'income') + pend,
      expenses: sum(past, 'expenses'), expensesProj: sum(fut, 'expenses'),
      end, change: end != null && prevEnd != null ? end - prevEnd : null,
      status: !past.length ? 'projecao' : fut.length || pend ? 'parcial' : 'real',
    }
  })
  return (
    <section className="card span-12">
      <h3>Por ano</h3>
      <p className="hint">Todos os anos registados. A parte às riscas é previsão.</p>
      <YearsChart data={data} title="Receitas e despesas por ano" />
    </section>
  )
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
