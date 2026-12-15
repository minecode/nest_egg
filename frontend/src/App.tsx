import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { AccountsPage } from './Accounts'
import { AddEntryDialog, type Kind } from './AddEntry'
import { AlertsBanner, type AlertTarget } from './AlertsBanner'
import { api } from './api'
import { BRAND, Icon, Logo, type IconName } from './Brand'
import { ColorsProvider } from './colors'
import { AnalysisPage } from './Analysis'
import { DashboardGeneral, DashboardYear, ExpenseAnalysis, IncomeSummary } from './Dashboard'
import { ExpensesMatrix } from './Expenses'
import { GoalsPanel } from './Goals'
import { IncomeHistoryCards, IrsPage, OtherIncomePage } from './Income'
import { Payslips } from './Payslips'
import { SettingsPage, type SettingsSection } from './Settings'
import { StatementImport } from './Statement'
import { ThemeSwitch, useTheme } from './theme'
import { WorkspacesDialog } from './Workspaces'

type Page = 'dashboard' | 'objetivos' | 'receitas' | 'despesas' | 'contas' | 'extrato' | 'definicoes'
type NavItem = { page: Page; label: string; icon: IconName }
const NAV: { title?: string; items: NavItem[] }[] = [
  { items: [{ page: 'dashboard', label: 'Visão geral', icon: 'dashboard' }, { page: 'objetivos', label: 'Objetivos', icon: 'objetivos' }] },
  { title: 'Dinheiro', items: [
    { page: 'receitas', label: 'Receitas', icon: 'receitas' },
    { page: 'despesas', label: 'Despesas', icon: 'despesas' },
    { page: 'contas', label: 'Contas', icon: 'contas' },
  ] },
  { title: 'Ferramentas', items: [{ page: 'extrato', label: 'Importar extrato', icon: 'extrato' }] },
]
const PAGES: Page[] = ['dashboard', 'objetivos', 'receitas', 'despesas', 'contas', 'extrato', 'definicoes']

/** Sub-pages, shown as tabs under the page title. The first is the default. */
const SUBS: Partial<Record<Page, [string, string][]>> = {
  dashboard: [['geral', 'Geral'], ['ano', 'Ano'], ['analise', 'Análise']],
  receitas: [['resumo', 'Resumo'], ['vencimentos', 'Vencimentos'], ['outras', 'Outras receitas'], ['irs', 'IRS']],
  despesas: [['tabela', 'Mês a mês'], ['analise', 'Análise']],
  definicoes: [['categorias', 'Categorias'], ['contas', 'Contas e poupança'], ['pessoas', 'Pessoas'], ['irs', 'Tabelas de IRS'], ['projecao', 'Projeção'], ['aparencia', 'Aparência']],
}
const TITLES: Record<Page, [string, string]> = {
  dashboard: ['Visão geral', 'Onde está o dinheiro, como evoluiu e o ano em números.'],
  objetivos: ['Objetivos', 'Metas de património com a data e o caminho para lá chegar.'],
  receitas: ['Receitas', 'Vencimentos, outras receitas e o IRS de cada mês.'],
  despesas: ['Despesas', 'As despesas do agregado, categoria a categoria.'],
  contas: ['Contas', 'Saldos, reforços e rendimentos de cada conta.'],
  extrato: ['Importar extrato', 'Lê o PDF do banco, compara-o com a folha e lança o que falta.'],
  definicoes: ['Definições', 'Categorias, contas, pessoas, IRS, projeção e aparência.'],
}
/** What "+ Adicionar" offers on each page (nothing elsewhere). */
const ADD_KINDS: Partial<Record<Page, Kind[]>> = { despesas: ['despesa'], receitas: ['salario', 'outra'], dashboard: ['evento'] }
const ADD_LABEL: Record<Kind, string> = { despesa: 'Despesa', extrato: 'Extrato', salario: 'Vencimento', outra: 'Outra receita', evento: 'Evento' }
/** Pages (and sub-pages) that depend on the selected year: only these show the year selector. */
const isYearly = (page: Page, sub: string) =>
  (page === 'dashboard' && sub === 'ano') || (page === 'receitas' && sub !== 'irs') || page === 'despesas' || page === 'contas'
const WS_KEY = 'financial-tool:workspace'

type Route = { page: Page; sub: string }
function parseHash(): Route {
  const [p, s] = location.hash.slice(1).split('/')
  if (p === 'patrimonio') return { page: 'dashboard', sub: '' }
  if (p === 'dashboard' && s === 'resumo') return { page: 'dashboard', sub: 'geral' }
  if (p === 'vencimentos') return { page: 'receitas', sub: 'vencimentos' }
  const page = PAGES.includes(p as Page) ? p as Page : 'dashboard'
  const subs = SUBS[page]
  return { page, sub: subs ? (subs.some(([k]) => k === s) ? s : subs[0][0]) : '' }
}

export default function App() {
  const qc = useQueryClient()
  const [theme, setTheme] = useTheme()
  const workspaces = useQuery({ queryKey: ['workspaces'], queryFn: api.workspaces })
  const [ws, setWsState] = useState<string | null>(() => new URLSearchParams(location.search).get('ws') ?? localStorage.getItem(WS_KEY))
  const setWs = (id: string) => { localStorage.setItem(WS_KEY, id); setWsState(id); setYear(null) }
  const [year, setYear] = useState<number | null>(null)
  const [route, setRouteState] = useState<Route>(parseHash)
  const [focus, setFocus] = useState<AlertTarget | null>(null)
  const go = (page: Page, sub?: string, f: AlertTarget | null = null) => {
    const r = { page, sub: sub ?? SUBS[page]?.[0][0] ?? '' }
    setRouteState(r); setFocus(f)
    history.replaceState(null, '', `#${page}${r.sub && r.sub !== SUBS[page]?.[0][0] ? `/${r.sub}` : ''}`)
    window.scrollTo({ top: 0 })
  }
  useEffect(() => {
    const on = () => setRouteState(parseHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const { page, sub } = route
  const addParam = new URLSearchParams(location.search).get('add') as Kind | null
  const [dialog, setDialog] = useState<'workspaces' | 'add' | null>(addParam && addParam !== 'extrato' ? 'add' : null)
  const [toast, setToast] = useState<string | null>(null)
  const [salaryEdit, setSalaryEdit] = useState<{ month: number; person: number } | null>(null)
  useEffect(() => { if (addParam === 'extrato') go('extrato') }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  // pick a valid workspace
  useEffect(() => {
    const list = workspaces.data?.workspaces
    if (!list) return
    if (!list.length) { setDialog('workspaces'); return }
    if (!ws || !list.some((w) => w.id === ws)) setWs(list[0].id)
  }, [workspaces.data, ws])

  const meta = useQuery({ queryKey: [ws, 'meta'], queryFn: () => api.meta(ws!), enabled: !!ws })
  useEffect(() => {
    if (year == null && meta.data?.years.length) {
      const current = new Date(meta.data.today).getFullYear()
      setYear(meta.data.years.includes(current) ? current : meta.data.years.at(-1)!)
    }
  }, [meta.data, year])

  const on = !!ws && year != null
  const summary = useQuery({ queryKey: [ws, 'summary', year], queryFn: () => api.summary(ws!, year!), enabled: on })
  const income = useQuery({ queryKey: [ws, 'income', year], queryFn: () => api.income(ws!, year!), enabled: on && page === 'receitas' && sub === 'vencimentos' })
  const expenses = useQuery({ queryKey: [ws, 'expenses', year], queryFn: () => api.expenses(ws!, year!), enabled: on && page === 'despesas' })
  const wide = page === 'dashboard' || page === 'objetivos'
  const timeline = useQuery({ queryKey: [ws, 'timeline'], queryFn: () => api.timeline(ws!), enabled: !!ws && wide })
  const goals = useQuery({ queryKey: [ws, 'goals'], queryFn: () => api.goals(ws!), enabled: !!ws && wide })
  const accounts = useQuery({ queryKey: [ws, 'accounts'], queryFn: () => api.accounts(ws!), enabled: !!ws && page === 'dashboard' })
  const addKinds = ADD_KINDS[page]

  const refresh = useMutation({
    mutationFn: () => api.refresh(ws!),
    onSuccess: () => qc.invalidateQueries({ queryKey: [ws] }),
  })
  const undo = useMutation({
    mutationFn: () => api.undo(ws!),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: [ws] }); setToast('Última alteração desfeita.') },
    onError: (e) => setToast(e instanceof Error ? e.message : String(e)),
  })
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 7000)
    return () => clearTimeout(t)
  }, [toast])

  const [title, desc] = TITLES[page]
  const yearly = isYearly(page, sub)
  const subs = SUBS[page]
  const loading = (q: { error: unknown }) => <div className="span-12 empty">{q.error ? String((q.error as Error).message) : 'A carregar…'}</div>

  let body: ReactNode = null
  if (ws && meta.data) {
    const s = summary.data
    switch (page) {
      case 'dashboard':
        body = sub === 'analise'
          ? <div className="grid"><AnalysisPage ws={ws} year={new Date(meta.data.today).getFullYear()} /></div>
          : sub === 'ano'
            ? (s ? <DashboardYear s={s} /> : loading(summary))
            : <DashboardGeneral t={timeline.data} goals={goals.data?.goals ?? []} acc={accounts.data} ws={ws} onGoals={() => go('objetivos')} onProjection={() => go('definicoes', 'projecao')} />
        break
      case 'objetivos':
        body = (
          <div className="grid">
            {timeline.data
              ? <GoalsPanel key={ws} ws={ws} goals={goals.data?.goals ?? []} rows={timeline.data.rows} today={timeline.data.today} />
              : loading(timeline)}
          </div>
        )
        break
      case 'receitas':
        body = (
          <div className="grid">
            {sub === 'resumo' && <>{s ? <IncomeSummary s={s} /> : loading(summary)}<IncomeHistoryCards ws={ws} /></>}
            {sub === 'outras' && <OtherIncomePage key={focus ?? ''} ws={ws} year={year!} onDone={setToast} focus={focus} />}
            {sub === 'irs' && <IrsPage ws={ws} onDone={setToast} />}
            {sub === 'vencimentos' && !income.data && loading(income)}
          </div>
        )
        if (sub === 'vencimentos' && income.data) body = (
          <Payslips d={income.data} ws={ws} focus={focus} todayIso={meta.data.today} onDone={setToast}
            onEdit={(month, person) => { setSalaryEdit({ month, person }); setDialog('add') }} />
        )
        break
      case 'despesas':
        body = sub === 'analise'
          ? <div className="grid">{s ? <ExpenseAnalysis s={s} /> : loading(summary)}</div>
          : expenses.data
            ? <ExpensesMatrix key={focus ?? ''} d={expenses.data} ws={ws} onDone={setToast} highlight={focus === 'despesas_sem_nota'} />
            : loading(expenses)
        break
      case 'contas':
        body = year != null && <AccountsPage key={ws} ws={ws} year={year} onDone={setToast} />
        break
      case 'extrato':
        body = <StatementImport ws={ws} onDone={setToast} />
        break
      case 'definicoes':
        body = (
          <SettingsPage key={ws} ws={ws} years={meta.data.years} defaultYear={year ?? new Date().getFullYear()} onDone={setToast}
            section={sub as SettingsSection}
            appearance={
              <section className="card span-12">
                <h3>Tema</h3>
                <p className="hint">Claro, escuro ou igual ao do sistema operativo. Fica guardado neste browser.</p>
                <ThemeSwitch pref={theme} onChange={setTheme} labels />
              </section>
            } />
        )
        break
    }
  }

  return (
    <ColorsProvider value={{ map: meta.data?.workspace.settings.colors ?? {}, ws }}>
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <Logo />
          <div>
            <div className="brand-name">{BRAND.name}</div>
            <div className="brand-tag">{BRAND.tagline}</div>
          </div>
        </div>

        <div className="ws-switch">
          <label className="sr-only" htmlFor="ws-select">Workspace</label>
          <select id="ws-select" value={ws ?? ''} onChange={(e) => setWs(e.target.value)}>
            {workspaces.data?.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <button className="icon-btn" onClick={() => setDialog('workspaces')} title="Workspaces: criar, renomear, descarregar ou substituir ficheiros" aria-label="Gerir workspaces">
            <Icon name="folder" />
          </button>
        </div>
        {meta.data?.people.length ? <div className="ws-people">{meta.data.people.join(' & ')}</div> : null}

        <nav className="nav" aria-label="Páginas">
          {NAV.map((g, gi) => (
            <div className="nav-group" key={gi}>
              {g.title && <div className="nav-title">{g.title}</div>}
              {g.items.map((it) => (
                <button key={it.page} className={`nav-item${page === it.page ? ' active' : ''}`} aria-current={page === it.page ? 'page' : undefined} onClick={() => go(it.page)}>
                  <Icon name={it.icon} /><span>{it.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
          <button className={`nav-item${page === 'definicoes' ? ' active' : ''}`} aria-current={page === 'definicoes' ? 'page' : undefined} onClick={() => go('definicoes')}>
            <Icon name="definicoes" /><span>Definições</span>
          </button>
          <ThemeSwitch pref={theme} onChange={setTheme} />
        </div>
      </aside>

      <main className="main">
        <header className="page-head">
          <div className="page-title">
            <h1>{title}{yearly && year != null && <span className="title-year"> {year}</span>}</h1>
            <p>{desc}</p>
          </div>
          <div className="controls">
            {yearly && (
              <select className="year-select" value={year ?? ''} onChange={(e) => setYear(Number(e.target.value))} aria-label="Ano">
                {meta.data?.years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            )}
            <button className="icon-btn" onClick={() => undo.mutate()} disabled={!ws || undo.isPending} title="Desfazer: repor o ficheiro como estava antes da última alteração" aria-label="Desfazer">
              <Icon name="undo" />
            </button>
            <button className={`icon-btn${refresh.isPending ? ' spinning' : ''}`} onClick={() => refresh.mutate()} disabled={!ws || refresh.isPending} title="Voltar a ler o ficheiro" aria-label="Atualizar">
              <Icon name="refresh" />
            </button>
            {addKinds && (
              <button className="primary with-icon" onClick={() => { setSalaryEdit(null); setDialog('add') }} disabled={!meta.data}
                title={`Adicionar: ${addKinds.map((k) => ADD_LABEL[k].toLowerCase()).join(', ')}`}>
                <Icon name="plus" size={16} />{addKinds.length === 1 ? ADD_LABEL[addKinds[0]] : 'Adicionar'}
              </button>
            )}
          </div>
        </header>

        {subs && (
          <nav className="subnav" aria-label={`Secções de ${title}`}>
            {subs.map(([k, l]) => (
              <button key={k} className={sub === k ? 'active' : ''} aria-current={sub === k ? 'page' : undefined} onClick={() => go(page, k)}>{l}</button>
            ))}
          </nav>
        )}

        {ws && year != null && meta.data && page !== 'definicoes' && page !== 'extrato' && (
          <AlertsBanner ws={ws} year={year} today={meta.data.today} onGo={(t) => {
            if (t === 'despesas_sem_nota') go('despesas', 'tabela', t)
            else if (t === 'extras_sem_nota') go('receitas', 'vencimentos', t)
            else go('receitas', 'outras', t)
          }} />
        )}
        {workspaces.error && <div className="notice">Não foi possível ligar ao backend: {String(workspaces.error.message)}</div>}
        {meta.error && <div className="notice">{String(meta.error.message)}</div>}
        {page === 'dashboard' && sub === 'ano' && summary.data && summary.data.warnings.length > 0 && (
          <div className="notice">Diferenças entre o total da folha e o calculado: {summary.data.warnings.join(' · ')}</div>
        )}
        {body}
      </main>

      {dialog === 'workspaces' && workspaces.data && (
        <WorkspacesDialog workspaces={workspaces.data.workspaces} current={ws} onSelect={setWs} onClose={() => setDialog(null)} />
      )}
      {dialog === 'add' && meta.data && ws && (salaryEdit || addKinds) && (
        <AddEntryDialog ws={ws} meta={meta.data} defaultYear={year ?? new Date().getFullYear()}
          kinds={salaryEdit ? ['salario'] : addKinds!} initialKind={salaryEdit ? 'salario' : addParam ?? undefined}
          initialMonth={salaryEdit?.month} initialPerson={salaryEdit?.person}
          onClose={() => setDialog(null)} onDone={(msg) => setToast(msg)} />
      )}
      {toast && (
        <div className="toast" role="status">
          <span>{toast}</span>
          {!toast.startsWith('Última') && <button className="link" onClick={() => { setToast(null); undo.mutate() }}>Desfazer</button>}
          <button className="icon" onClick={() => setToast(null)} aria-label="Fechar">✕</button>
        </div>
      )}
    </div>
    </ColorsProvider>
  )
}
