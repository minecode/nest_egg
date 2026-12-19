import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { api, type Meta } from './api'
import { lazyNamed, PAGE_MODULES } from './lazyPage'
import { missingCurrentYear, ymOf } from './period'
import { QueryState } from './QueryState'
import { qk } from './queryKeys'
import { isYearly, type Go, type Page, type Route } from './routing'
import type { SettingsSection } from './Settings'
import { EmptyState } from './primitives/Feedback'
import { MotionSwitch, ThemeSwitch } from './theme'
import { NavLink } from './TopBar'
import type { ThemePref } from './themePref'
import type { AlertTarget } from './incomplete'

const load = PAGE_MODULES

const AccountsPage = lazyNamed(load.accounts, 'AccountsPage')
const AnalysisPage = lazyNamed(load.analysis, 'AnalysisPage')
const AutonomyPage = lazyNamed(load.autonomy, 'AutonomyPage')
const OverviewGeneral = lazyNamed(load.overview, 'OverviewGeneral')
const NetWorthDetail = lazyNamed(load.overview, 'NetWorthDetail')
const OverviewYear = lazyNamed(load.year, 'OverviewYear')
const IncomeSummary = lazyNamed(load.dashboard, 'IncomeSummary')
const ExpensesMonthPage = lazyNamed(load.expenses, 'ExpensesMonthPage')
const ExpenseCategoriesPage = lazyNamed(load.expenseCategories, 'ExpenseCategoriesPage')
const AllCategoriesPage = lazyNamed(load.expenseCategories, 'AllCategoriesPage')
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
export function PageBody({ ws, meta, year, route, focus, go, notify, onEditSalary, theme, setTheme }: PageProps) {
  const { page, sub } = route
  const on = year != null
  const summary = useQuery({ queryKey: qk.summary(ws, year), queryFn: () => api.summary(ws, year!), enabled: on })
  const income = useQuery({ queryKey: qk.income(ws, year), queryFn: () => api.income(ws, year!), enabled: on && page === 'receitas' && sub === 'vencimentos' })
  const expenses = useQuery({ queryKey: qk.expenses(ws, year), queryFn: () => api.expenses(ws, year!), enabled: on && page === 'despesas' })
  const wide = page === 'planear' && sub === 'objetivos'
  const timeline = useQuery({ queryKey: qk.timeline(ws), queryFn: () => api.timeline(ws), enabled: wide })
  const goals = useQuery({ queryKey: qk.goals(ws), queryFn: () => api.goals(ws), enabled: wide })
  const currentYear = ymOf(meta.today).year
  const missing = missingCurrentYear(meta.today, meta.years)

  let body: ReactNode = null
  switch (page) {
    case 'dashboard':
      body = sub === 'ano/comparar'
        ? <div className="grid"><AnalysisPage ws={ws} year={currentYear} /></div>
        : sub === 'ano'
          ? year != null && <OverviewYear ws={ws} year={year} todayIso={meta.today} go={go} />
          : sub === 'patrimonio'
            ? <NetWorthDetail ws={ws} go={go} />
            : <OverviewGeneral ws={ws} meta={meta} go={go} />
      break
    case 'planear':
      body = sub === 'objetivos'
        ? (
          <div className="grid">
            <QueryState query={timeline}>
              {(t) => <GoalsPanel key={`${ws}|${route.intent ?? ''}`} ws={ws} goals={goals.data?.goals ?? []} rows={t.rows} today={t.today} startAdding={route.intent === 'novo'} />}
            </QueryState>
          </div>
        )
        : sub === 'autonomia'
          ? <AutonomyPage ws={ws} meta={meta} go={go} notify={notify} />
          : <NotYet section={sub} go={go} />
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
      body = (
        <QueryState query={expenses}>
          {(d) => sub === 'analise/categorias'
            ? <AllCategoriesPage key={d.year} d={d} ws={ws} />
            : sub === 'analise'
              ? <ExpenseCategoriesPage key={d.year} d={d} ws={ws} todayIso={meta.today} go={go} />
              : <ExpensesMonthPage key={`${focus ?? ''}|${d.year}`} d={d} ws={ws} todayIso={meta.today} onDone={notify} highlight={focus === 'despesas_sem_nota'} />}
        </QueryState>
      )
      break
    case 'extrato':
      body = <StatementImport ws={ws} onDone={notify} />
      break
    case 'contas':
      body = year != null && <AccountsPage key={ws} ws={ws} year={year} onDone={notify} />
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
          O ano {missing} ainda não existe no ficheiro: estás a ver {year}. Para registar despesas e receitas de {missing}, acrescenta
          ao ficheiro os separadores de {missing} (por exemplo, a partir dos de {meta.years.at(-1)}) e carrega em «Ler o ficheiro outra vez».
        </div>
      )}
      {page === 'dashboard' && sub === 'ano' && summary.data && summary.data.warnings.length > 0 && (
        <div className="notice">Diferenças entre o total da folha e o calculado: {summary.data.warnings.join(' · ')}</div>
      )}
      {body}
    </>
  )
}

/** Planear › Simular (#180) is not built yet (barra-topo.md §7): an honest empty
 *  state, with no disabled forms, invented figures or promised dates, and a link to what exists. */
const NOT_YET: Record<string, { title: string; text: string; link: [string, Page, string?] }> = {
  simular: {
    title: 'Simular uma despesa',
    text: 'Aqui vais poder experimentar uma despesa, de uma vez ou todos os meses, e ver o efeito no património, na previsão e nos objetivos antes de decidir. Nada do que simulares fica guardado.',
    // IA-4 (painel.md): the projection lives in «Evolução do património»
    link: ['Ver a projeção atual', 'dashboard', 'patrimonio'],
  },
}

function NotYet({ section, go }: { section: string; go: Go }) {
  const { title, text, link: [label, page, sub] } = NOT_YET[section] ?? NOT_YET.simular
  return (
    <div className="card span-12 not-yet">
      <EmptyState title={title} level={2}
        action={<NavLink page={page} sub={sub} current={false} go={go} className="ui-button ui-button--secondary" focusHeading>{label}</NavLink>}>
        <p>{text}</p>
      </EmptyState>
    </div>
  )
}
