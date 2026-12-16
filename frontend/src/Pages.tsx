import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { api, type Meta } from './api'
import { lazyNamed, PAGE_MODULES } from './lazyPage'
import { missingCurrentYear, ymOf } from './period'
import { QueryState } from './QueryState'
import { qk } from './queryKeys'
import { isYearly, type Go, type Route } from './routing'
import type { SettingsSection } from './Settings'
import { MotionSwitch, ThemeSwitch } from './theme'
import type { ThemePref } from './themePref'
import type { AlertTarget } from './AlertsBanner'

const load = PAGE_MODULES

const AccountsPage = lazyNamed(load.accounts, 'AccountsPage')
const AnalysisPage = lazyNamed(load.analysis, 'AnalysisPage')
const DashboardGeneral = lazyNamed(load.dashboard, 'DashboardGeneral')
const DashboardYear = lazyNamed(load.dashboard, 'DashboardYear')
const ExpenseAnalysis = lazyNamed(load.dashboard, 'ExpenseAnalysis')
const IncomeSummary = lazyNamed(load.dashboard, 'IncomeSummary')
const ExpensesMatrix = lazyNamed(load.expenses, 'ExpensesMatrix')
const GoalsPanel = lazyNamed(load.goals, 'GoalsPanel')
const IncomeHistoryCards = lazyNamed(load.income, 'IncomeHistoryCards')
const IrsPage = lazyNamed(load.income, 'IrsPage')
const OtherIncomePage = lazyNamed(load.income, 'OtherIncomePage')
const Payslips = lazyNamed(load.payslips, 'Payslips')
const SettingsPage = lazyNamed(load.settings, 'SettingsPage')
const StatementImport = lazyNamed(load.statement, 'StatementImport')

export type PageProps = {
  ws: string; meta: Meta; year: number | null; route: Route; focus: AlertTarget | null; go: Go
  /** Report a successful write (toast with "Desfazer"). */
  notify: (message: string) => void
  onEditSalary: (month: number, person: number) => void
  theme: ThemePref; setTheme: (p: ThemePref) => void
}

/** The body of the current page: its data and the page component. */
export function PageBody({ ws, meta, year, route: { page, sub }, focus, go, notify, onEditSalary, theme, setTheme }: PageProps) {
  const on = year != null
  const summary = useQuery({ queryKey: qk.summary(ws, year), queryFn: () => api.summary(ws, year!), enabled: on })
  const income = useQuery({ queryKey: qk.income(ws, year), queryFn: () => api.income(ws, year!), enabled: on && page === 'receitas' && sub === 'vencimentos' })
  const expenses = useQuery({ queryKey: qk.expenses(ws, year), queryFn: () => api.expenses(ws, year!), enabled: on && page === 'despesas' })
  const wide = page === 'dashboard' || page === 'objetivos'
  const timeline = useQuery({ queryKey: qk.timeline(ws), queryFn: () => api.timeline(ws), enabled: wide })
  const goals = useQuery({ queryKey: qk.goals(ws), queryFn: () => api.goals(ws), enabled: wide })
  const accounts = useQuery({ queryKey: qk.accounts(ws), queryFn: () => api.accounts(ws), enabled: page === 'dashboard' })
  const currentYear = ymOf(meta.today).year
  const missing = missingCurrentYear(meta.today, meta.years)

  let body: ReactNode = null
  switch (page) {
    case 'dashboard':
      body = sub === 'analise'
        ? <div className="grid"><AnalysisPage ws={ws} year={currentYear} /></div>
        : sub === 'ano'
          ? <QueryState query={summary}>{(s) => <DashboardYear s={s} />}</QueryState>
          : <DashboardGeneral t={timeline.data} goals={goals.data?.goals ?? []} acc={accounts.data} ws={ws} onGoals={() => go('objetivos')} onProjection={() => go('definicoes', 'projecao')} />
      break
    case 'objetivos':
      body = (
        <div className="grid">
          <QueryState query={timeline}>
            {(t) => <GoalsPanel key={ws} ws={ws} goals={goals.data?.goals ?? []} rows={t.rows} today={t.today} />}
          </QueryState>
        </div>
      )
      break
    case 'receitas':
      body = sub === 'vencimentos'
        ? income.data
          ? <Payslips d={income.data} ws={ws} focus={focus} todayIso={meta.today} gross={meta.salary_mode === 'bruto'} onDone={notify} onEdit={onEditSalary} />
          : <div className="grid"><QueryState query={income}>{() => null}</QueryState></div>
        : (
          <div className="grid">
            {sub === 'resumo' && <><QueryState query={summary}>{(s) => <IncomeSummary s={s} />}</QueryState><IncomeHistoryCards ws={ws} /></>}
            {sub === 'outras' && <OtherIncomePage key={focus ?? ''} ws={ws} year={year!} onDone={notify} focus={focus} />}
            {sub === 'irs' && <IrsPage ws={ws} onDone={notify} />}
          </div>
        )
      break
    case 'despesas':
      body = sub === 'analise'
        ? <div className="grid"><QueryState query={summary}>{(s) => <ExpenseAnalysis s={s} />}</QueryState></div>
        : <QueryState query={expenses}>{(d) => <ExpensesMatrix key={focus ?? ''} d={d} ws={ws} onDone={notify} highlight={focus === 'despesas_sem_nota'} />}</QueryState>
      break
    case 'contas':
      body = year != null && <AccountsPage key={ws} ws={ws} year={year} onDone={notify} />
      break
    case 'extrato':
      body = <StatementImport ws={ws} onDone={notify} />
      break
    case 'definicoes':
      body = (
        <SettingsPage key={ws} ws={ws} years={meta.years} defaultYear={year ?? currentYear} onDone={notify}
          section={sub as SettingsSection}
          appearance={<>
            <section className="card span-12">
              <h3>Tema</h3>
              <p className="hint">Claro, escuro ou igual ao do sistema operativo. Fica guardado neste browser.</p>
              <ThemeSwitch pref={theme} onChange={setTheme} labels />
            </section>
            <section className="card span-12">
              <h3>Animações</h3>
              <p className="hint">Reduzidas mostra as mudanças sem deslocações nem contagens. Sistema segue a opção “reduzir movimento” do sistema operativo. Fica guardado neste browser.</p>
              <MotionSwitch />
            </section>
          </>} />
      )
      break
  }

  return (
    <>
      {missing != null && isYearly(page, sub) && year !== missing && (
        <div className="notice" role="status">
          O ano {missing} ainda não existe no ficheiro: estás a ver {year}. Para registar movimentos de {missing}, acrescenta
          ao ficheiro os separadores de {missing} (por exemplo, a partir dos de {meta.years.at(-1)}) e carrega em Atualizar.
        </div>
      )}
      {page === 'dashboard' && sub === 'ano' && summary.data && summary.data.warnings.length > 0 && (
        <div className="notice">Diferenças entre o total da folha e o calculado: {summary.data.warnings.join(' · ')}</div>
      )}
      {body}
    </>
  )
}
