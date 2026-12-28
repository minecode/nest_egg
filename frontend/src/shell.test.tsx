import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { api, type Meta } from './api'
import type { EngineClient, EngineLoad } from './engine/client'
import { QueryState } from './QueryState'
import { fromKeyboard, hrefOf } from './routing'
import { Splash } from './Splash'
import { mockMediaQueries } from './test/mediaQuery'
import { PHONE } from './useMedia'
import { FolderContext, type FolderContextValue } from './storage/folderContext'
import type { FolderStore } from './storage/folderStore'
import { ToastProvider } from './Toast'

// the top bar <header> (the page head is a <header> inside <main>, which jsdom's role lookup also calls banner)
const topBar = () => document.querySelector<HTMLElement>('header.topbar')!
const pending = () => new Promise<never>(() => {})
const ws = { id: 'w1', name: 'Casa', created_at: '', updated_at: '', original_filename: null, settings: {} }
const meta = { workspace: ws, years: [2026], year_horizon: 10, hidden_years: [], tabs: [], people: ['A'], today: '2026-06-10' } as Meta

function renderApp() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><ToastProvider><App /></ToastProvider></QueryClientProvider>)
}

describe('shell navigation (M3)', () => {
  beforeEach(() => {
    localStorage.clear()
    history.replaceState(null, '', '/#receitas')
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
    vi.spyOn(api, 'workspaces').mockResolvedValue({ workspaces: [ws] } as Awaited<ReturnType<typeof api.workspaces>>)
    vi.spyOn(api, 'meta').mockResolvedValue(meta)
    // the pages' data never arrives: these tests are about the shell
    for (const k of ['summary', 'incomeHistory', 'income', 'categories', 'expenses', 'timeline', 'goals', 'accounts', 'analytics', 'alerts'] as const) {
      if (k in api) vi.spyOn(api as unknown as Record<string, () => unknown>, k).mockReturnValue(pending())
    }
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('page and section navigation are <nav> links with aria-current and real hash hrefs', async () => {
    renderApp()
    const pages = screen.getByRole('navigation', { name: 'Páginas' })
    const current = within(pages).getByRole('link', { name: 'Receitas' })
    expect(current.getAttribute('aria-current')).toBe('page')
    expect(current.getAttribute('href')).toBe('#receitas')
    expect(within(pages).getByRole('link', { name: 'Despesas' }).getAttribute('aria-current')).toBeNull()
    // Definições is the gear at the end of the bar, outside the five pages
    expect(within(pages).queryByRole('link', { name: 'Definições' })).toBeNull()
    expect(within(topBar()).getByRole('link', { name: 'Definições' }).getAttribute('href')).toBe('#definicoes')

    const sections = await screen.findByRole('navigation', { name: 'Secções de Receitas' })
    expect(within(sections).getByRole('link', { name: 'Vencimentos' }).getAttribute('href')).toBe('#receitas/vencimentos')
    expect(within(sections).queryByRole('link', { name: 'IRS' })).toBeNull()  // net salary only (#225)
    expect(within(sections).getByRole('link', { name: 'Resumo' }).getAttribute('aria-current')).toBe('page')
  })

  it('a click navigates inside the app (aria-current moves, the hash follows)', async () => {
    const user = userEvent.setup()
    renderApp()
    const pages = screen.getByRole('navigation', { name: 'Páginas' })
    await user.click(within(pages).getByRole('link', { name: 'Contas' }))
    expect(await screen.findByRole('heading', { level: 1, name: /Contas/ })).toBeTruthy()
    expect(within(pages).getByRole('link', { name: 'Contas' }).getAttribute('aria-current')).toBe('page')
    expect(location.hash).toBe('#contas')
  })

  it('from the keyboard, the page changes at once and the focus goes to its heading', async () => {
    const user = userEvent.setup()
    renderApp()
    const pages = screen.getByRole('navigation', { name: 'Páginas' })
    within(pages).getByRole('link', { name: 'Planear' }).focus()
    await user.keyboard('{Enter}')
    const h1 = await screen.findByRole('heading', { level: 1, name: /Planear/ })
    expect(document.activeElement).toBe(h1)
  })

  it('helpers: hrefOf leaves the default section out; fromKeyboard is detail 0', () => {
    expect(hrefOf('receitas')).toBe('#receitas')
    expect(hrefOf('receitas', 'vencimentos')).toBe('#receitas/vencimentos')
    expect(fromKeyboard({ detail: 0 })).toBe(true)
    expect(fromKeyboard({ detail: 1 })).toBe(false)
  })
})

describe('top bar (#173)', () => {
  const ws2 = { ...ws, id: 'w2', name: 'Casa da praia' }
  beforeEach(() => {
    localStorage.clear()
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
    vi.spyOn(api, 'workspaces').mockResolvedValue({ workspaces: [ws, ws2] } as Awaited<ReturnType<typeof api.workspaces>>)
    vi.spyOn(api, 'meta').mockResolvedValue({ ...meta, people: ['Ana', 'Bruno'] })
    for (const k of ['summary', 'incomeHistory', 'income', 'categories', 'expenses', 'timeline', 'goals', 'accounts', 'analytics', 'alerts'] as const) {
      if (k in api) vi.spyOn(api as unknown as Record<string, () => unknown>, k).mockReturnValue(pending())
    }
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('Tab order: skip link, brand, the five pages in order, the folder, Definições', async () => {
    history.replaceState(null, '', '/#dashboard')
    renderApp()
    await screen.findByRole('button', { name: /^Casa: Guardado/ })
    const banner = topBar()
    const focusables = [...document.querySelectorAll<HTMLElement>('a[href], button')]
      .filter((el) => el.classList.contains('skip-link') || banner.contains(el))
      .filter((el) => !el.closest('[popover]'))
      .map((el) => el.getAttribute('aria-label') ?? el.textContent)
    // «Por completar» is not there until its count is known and above 0 (the data never arrives here)
    expect(focusables).toEqual(['Saltar para o conteúdo', 'Pé-de-meia, Visão geral', 'Visão geral', 'Despesas', 'Receitas', 'Contas', 'Planear', 'Importar extrato', 'Casa: Guardado', 'Definições'])
    expect(within(banner).getByRole('navigation', { name: 'Páginas' })).toBeTruthy()
    expect(screen.getByRole('main').id).toBe('main-content')
  })

  it('the skip link moves the focus to the main region without changing the route', async () => {
    const user = userEvent.setup()
    history.replaceState(null, '', '/#contas')
    renderApp()
    await user.click(screen.getByRole('link', { name: 'Saltar para o conteúdo' }))
    expect(document.activeElement).toBe(screen.getByRole('main'))
    expect(location.hash).toBe('#contas')
  })

  it('no theme switch in the shell: only in Definições › Aparência', async () => {
    history.replaceState(null, '', '/#dashboard')
    renderApp()
    await screen.findByRole('heading', { level: 1, name: /Visão geral/ })
    expect(screen.queryByRole('radiogroup', { name: 'Tema' })).toBeNull()
  })

  it.each([
    ['#despesas', 'Adicionar despesa'], ['#receitas', 'Adicionar receita'], ['#dashboard', 'Adicionar'],
  ])('%s has the add button «%s»', async (hash, label) => {
    history.replaceState(null, '', `/${hash}`)
    renderApp()
    const main = screen.getByRole('main')
    expect(await within(main).findByRole('button', { name: label })).toBeTruthy()
  })

  it.each(['#extrato', '#planear', '#contas'])('%s has no add button', async (hash) => {
    history.replaceState(null, '', `/${hash}`)
    renderApp()
    await screen.findByRole('heading', { level: 1 })
    expect(within(screen.getByRole('main')).queryByRole('button', { name: /^Adicionar/ })).toBeNull()
  })

  it('an old link is shown under its new address, without a new history entry', async () => {
    history.replaceState(null, '', '/#despesas/extrato')
    const before = history.length
    renderApp()
    expect(await screen.findByRole('heading', { level: 1, name: /Importar extrato/ })).toBeTruthy()
    expect(location.hash).toBe('#extrato')
    expect(history.length).toBe(before)
    // a detail page: no page of the bar is current, no sections
    const pages = screen.getByRole('navigation', { name: 'Páginas' })
    expect(within(pages).queryByRole('link', { current: 'page' })).toBeNull()
    expect(screen.queryByRole('navigation', { name: /^Secções de/ })).toBeNull()
  })

  it.each(['#despesas', '#receitas', '#receitas/vencimentos', '#contas', '#planear', '#dashboard'])('%s: «Importar extrato» is in the top bar, not in the page (#193)', async (hash) => {
    history.replaceState(null, '', `/${hash}`)
    renderApp()
    await screen.findByRole('heading', { level: 1 })
    const group = await within(topBar()).findByRole('group', { name: 'Despesas e receitas' })
    expect(within(group).getByRole('link', { name: 'Importar extrato' }).getAttribute('href')).toBe('#extrato')
    expect(within(screen.getByRole('main')).queryByRole('link', { name: 'Importar extrato' })).toBeNull()
  })

  it('the statement page links back to the page it was opened from (review P2-2)', async () => {
    const user = userEvent.setup()
    history.replaceState(null, '', '/#despesas')
    renderApp()
    await screen.findByRole('heading', { level: 1, name: /Despesas/ })
    // from the keyboard: an instant navigation (jsdom has no view transitions)
    ;(await within(topBar()).findByRole('link', { name: 'Importar extrato' })).focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('heading', { level: 1, name: /Importar extrato/ })
    const back = screen.getByRole('link', { name: 'Voltar a Despesas' })
    expect(back.getAttribute('href')).toBe('#despesas')
    // a detail page: no year, no add action, no page of the bar marked current
    expect(screen.queryByLabelText('Ano')).toBeNull()
    expect(within(screen.getByRole('main')).queryByRole('button', { name: /^Adicionar/ })).toBeNull()
    expect(within(screen.getByRole('navigation', { name: 'Páginas' })).queryByRole('link', { current: 'page' })).toBeNull()
    // the import side of the top bar is the current one there
    expect(within(topBar()).getByRole('link', { name: 'Importar extrato' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeTruthy()
    back.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('heading', { level: 1, name: /Despesas/ })).toBeTruthy()
  })

  it('opened directly, the statement page links back to Visão geral', async () => {
    history.replaceState(null, '', '/#extrato')
    renderApp()
    await screen.findByRole('heading', { level: 1, name: /Importar extrato/ })
    expect(screen.getByRole('link', { name: 'Voltar à Visão geral' }).getAttribute('href')).toBe('#dashboard')
    // visible «‹ Visão geral» (owner decision 2026-12-18); the name says what it does and contains it
    expect(screen.getByRole('link', { name: 'Voltar à Visão geral' }).textContent).toBe('‹ Visão geral')
  })

  it('?add=<kind> on a page without that kind opens nothing, now or later, and leaves the address (review P3-2, P3-3)', async () => {
    const user = userEvent.setup()
    history.replaceState(null, '', '/?add=despesa#contas')
    renderApp()
    await screen.findByRole('button', { name: /^Casa: Guardado/ })
    expect(location.search).toBe('')
    expect(location.hash).toBe('#contas')
    within(screen.getByRole('navigation', { name: 'Páginas' })).getByRole('link', { name: 'Despesas' }).focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('heading', { level: 1, name: /Despesas/ })
    await act(() => new Promise((r) => setTimeout(r, 150)))
    expect(screen.queryByRole('dialog', { name: 'Adicionar', hidden: true })).toBeNull()
  })

  it('?add=despesa on Despesas still opens the add dialog', async () => {
    history.replaceState(null, '', '/?add=despesa#despesas')
    renderApp()
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar', hidden: true })
    expect(location.search).toBe('')
    // «Importar extrato» is in every «Adicionar» (D2: on a phone it leaves the top bar)
    expect(within(dialog).getByRole('link', { name: 'Importar extrato', hidden: true }).getAttribute('href')).toBe('#extrato')
  })

  it('dev harness with no folder open keeps «Gerir pastas» in the bar (review P3-5)', async () => {
    vi.spyOn(api, 'workspaces').mockResolvedValue({ workspaces: [] } as unknown as Awaited<ReturnType<typeof api.workspaces>>)
    history.replaceState(null, '', '/#dashboard')
    renderApp()
    expect(await within(topBar()).findByRole('button', { name: 'Gerir pastas', hidden: true })).toBeTruthy()
  })

  it('#objetivos opens Planear › Objetivos', async () => {
    history.replaceState(null, '', '/#objetivos')
    renderApp()
    expect(await screen.findByRole('heading', { level: 1, name: /Planear/ })).toBeTruthy()
    expect(location.hash).toBe('#planear')
    const pages = screen.getByRole('navigation', { name: 'Páginas' })
    expect(within(pages).getByRole('link', { name: 'Planear' }).getAttribute('aria-current')).toBe('page')
  })

  it('Simular is reachable, tagged «Em preparação», and shows an empty state with no figures', async () => {
    history.replaceState(null, '', '/#planear/simular')
    renderApp()
    const sections = await screen.findByRole('navigation', { name: 'Secções de Planear' })
    const link = within(sections).getByRole('link', { name: 'Simular, em preparação' })
    expect(link.getAttribute('aria-current')).toBe('page')
    // Autonomia is built (#181): no tag any more
    expect(within(sections).getByRole('link', { name: 'Autonomia' })).toBeTruthy()
    expect(within(sections).queryByRole('link', { name: 'Autonomia, em preparação' })).toBeNull()
    expect(await screen.findByRole('heading', { level: 2, name: 'Simular uma despesa' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ver a projeção atual' }).getAttribute('href')).toBe('#dashboard/patrimonio')
    expect(screen.queryByLabelText('Ano')).toBeNull()
  })

  it('dev harness: the folder popover has the people, «Mudar de pasta» lists the folders and «Gerir pastas»', async () => {
    const user = userEvent.setup()
    history.replaceState(null, '', '/#dashboard')
    renderApp()
    const pill = await screen.findByRole('button', { name: /^Casa: Guardado/ })
    expect(pill.getAttribute('aria-haspopup')).toBe('dialog')
    const pop = document.getElementById(pill.getAttribute('popovertarget')!)!
    expect(pop.getAttribute('role')).toBe('dialog')
    expect(await within(pop).findByText('Ana e Bruno')).toBeTruthy()
    const toggle = within(pop).getByRole('button', { name: 'Mudar de pasta', hidden: true })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await user.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const current = within(pop).getByText('Aberta', { exact: true }).closest('li')!
    expect(current.getAttribute('aria-current')).toBe('true')
    expect(current.textContent).toContain('Casa')
    expect(within(pop).getByRole('button', { name: /Casa da praia/, hidden: true })).toBeTruthy()
    await user.click(within(pop).getByRole('button', { name: 'Gerir pastas', hidden: true }))
    expect(await screen.findByRole('dialog', { name: 'Pastas', hidden: true })).toBeTruthy()
  })
})

describe('«Por completar» and the page header (#193)', () => {
  // invented data: one expense with no description (March), one other income with no category (April)
  const expenses = { year: 2026, tab: 'D', rows: [{ section: 'regular', group: 'Casa', category: 'Luz', total: 12, months: { 3: { amount: 12, items: [{ expr: '12', amount: 12, note: null }] } } }] }
  const incomeHist = { today: '2026-06-10', people: [], categories: [], years: [], items: [{ year: 2026, month: 4, is_future: false, index: 0, expr: '40', amount: 40, note: null, category: null, description: 'Venda' }] }
  const complete = { ...incomeHist, items: [{ ...incomeHist.items[0], category: 'Vendas' }] }
  function mockData(h: object = incomeHist, e: object = expenses) {
    vi.spyOn(api, 'expenses').mockResolvedValue(e as unknown as Awaited<ReturnType<typeof api.expenses>>)
    vi.spyOn(api, 'incomeHistory').mockResolvedValue(h as unknown as Awaited<ReturnType<typeof api.incomeHistory>>)
    vi.spyOn(api, 'income').mockResolvedValue({ year: 2026, tab: 'R', people: [], payslips: [] })
  }
  beforeEach(() => {
    localStorage.clear()
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
    vi.spyOn(api, 'workspaces').mockResolvedValue({ workspaces: [ws] } as Awaited<ReturnType<typeof api.workspaces>>)
    vi.spyOn(api, 'meta').mockResolvedValue(meta)
    for (const k of ['summary', 'categories', 'timeline', 'goals', 'accounts', 'analytics'] as const) {
      if (k in api) vi.spyOn(api as unknown as Record<string, () => unknown>, k).mockReturnValue(pending())
    }
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('the counter says how many, with the year; it opens a non-modal side panel; Esc closes it and the focus goes back', async () => {
    const user = userEvent.setup()
    mockData()
    history.replaceState(null, '', '/#contas')
    renderApp()
    const counter = await within(topBar()).findByRole('button', { name: 'Por completar · 2: 1 despesa e 1 receita por completar em 2026' })
    expect(counter.textContent).toContain('2')
    expect(counter.getAttribute('aria-expanded')).toBe('false')
    await user.click(counter)
    const panel = screen.getByRole('dialog', { name: 'Por completar' })
    expect(counter.getAttribute('aria-expanded')).toBe('true')
    expect(counter.getAttribute('aria-controls')).toBe(panel.id)
    expect(within(panel).getByText('Despesas e receitas sem descrição ou sem categoria, até hoje.')).toBeTruthy()
    // one name with commas (the parts are not read glued together)
    expect(within(panel).getByRole('button', { name: 'mar 2026, Luz, sem descrição, 12,00\u00a0€' })).toBeTruthy()
    expect(within(panel).getByRole('button', { name: /^abr 2026, Venda, sem categoria, / })).toBeTruthy()
    expect(document.activeElement).toBe(within(panel).getByRole('button', { name: 'Fechar' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(counter)
  })

  it('changing the year with the panel open keeps it mounted and leaves the focus on the year (review P2-1)', async () => {
    const user = userEvent.setup()
    mockData()
    vi.spyOn(api, 'meta').mockResolvedValue({ ...meta, years: [2025, 2026] })
    // the other year's answers take a while: the panel must not unmount meanwhile
    let release = () => {}
    vi.spyOn(api, 'expenses').mockImplementation((_ws, y) => y === 2026
      ? Promise.resolve(expenses as unknown as Awaited<ReturnType<typeof api.expenses>>)
      : new Promise((ok) => { release = () => ok({ ...expenses, year: 2025 } as unknown as Awaited<ReturnType<typeof api.expenses>>) }))
    history.replaceState(null, '', '/#despesas')
    renderApp()
    await user.click(await within(topBar()).findByRole('button', { name: /^Por completar · 2/ }))
    const panel = screen.getByRole('dialog', { name: 'Por completar' })
    const prev = within(screen.getByRole('group', { name: 'Ano' })).getByRole('button', { name: 'Ano anterior' })
    await user.click(prev)
    expect(await within(screen.getByRole('group', { name: 'Ano' })).findByText('2025')).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Por completar' })).toBe(panel)
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 20)) })
    expect(screen.getByRole('dialog', { name: 'Por completar' })).toBe(panel)
    expect(document.activeElement).toBe(prev)
  })

  it('when the counter is gone (everything complete), closing the panel gives the focus to «Importar extrato» (review P3-1)', async () => {
    const user = userEvent.setup()
    mockData()
    history.replaceState(null, '', '/#contas')
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={qc}><ToastProvider><App /></ToastProvider></QueryClientProvider>)
    await user.click(await within(topBar()).findByRole('button', { name: /^Por completar · 2/ }))
    // everything gets completed (e.g. in another window), and the answers come back
    vi.spyOn(api, 'expenses').mockResolvedValue({ year: 2026, tab: 'D', rows: [] } as unknown as Awaited<ReturnType<typeof api.expenses>>)
    vi.spyOn(api, 'incomeHistory').mockResolvedValue(complete as unknown as Awaited<ReturnType<typeof api.incomeHistory>>)
    // not awaited: the pages' own queries never answer in these tests
    act(() => { void qc.invalidateQueries() })
    const panel = screen.getByRole('dialog', { name: 'Por completar' })
    expect(await within(panel).findByText('Está tudo completo.')).toBeTruthy()
    expect(within(topBar()).queryByRole('button', { name: /^Por completar/ })).toBeNull()
    await user.click(within(panel).getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(within(topBar()).getByRole('link', { name: 'Importar extrato' }))
  })

  it('a row leads to where the entry is completed and closes the panel', async () => {
    const user = userEvent.setup()
    mockData()
    history.replaceState(null, '', '/#contas')
    renderApp()
    await user.click(await within(topBar()).findByRole('button', { name: /^Por completar · 2/ }))
    within(screen.getByRole('dialog')).getByRole('button', { name: /Luz/ }).focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('heading', { level: 1, name: /Despesas/ })).toBeTruthy()
    expect(location.hash).toBe('#despesas')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('at 0 the counter is not there; «Importar extrato» still is', async () => {
    mockData(complete, { year: 2026, tab: 'D', rows: [] })
    history.replaceState(null, '', '/#dashboard')
    renderApp()
    const group = await within(topBar()).findByRole('group', { name: 'Despesas e receitas' })
    await waitFor(() => expect(api.income).toHaveBeenCalled())
    await act(() => new Promise((r) => setTimeout(r, 20)))
    expect(within(group).queryByRole('button', { name: /^Por completar/ })).toBeNull()
    expect(within(group).getByRole('link', { name: 'Importar extrato' })).toBeTruthy()
  })

  it('header slots, left to right: h1 and sections | year | action, freshness, Desfazer, «Ler o ficheiro outra vez»', async () => {
    mockData()
    history.replaceState(null, '', '/#despesas')
    renderApp()
    await screen.findByRole('group', { name: 'Ano' })
    const head = screen.getByRole('heading', { level: 1, name: /Despesas/ }).closest('header')!
    await waitFor(() => expect(head.querySelector('[data-slot=fresh]')).toBeTruthy())
    const slots = [...head.querySelectorAll('[data-slot]')].map((el) => el.getAttribute('data-slot'))
    expect(slots).toEqual(['title', 'year', 'action', 'fresh', 'undo', 'refresh'])
    // the h1 keeps the year for screen readers; no description under it
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Despesas 2026')
    expect(head.querySelector('p:not([data-slot])')).toBeNull()
    // the action keeps the width of its widest label: the others are in it, hidden, out of its name
    const action = within(head).getByRole('button', { name: 'Adicionar despesa' })
    expect([...action.querySelectorAll('.page-action-ghost')].map((el) => el.textContent)).toEqual(['Adicionar', 'Adicionar receita'])
    // the phone's short text («Adicionar», telemovel.md §3.4) is out of the name too: the name keeps the full label
    expect(action.querySelector('.page-action-short[aria-hidden]')!.textContent).toBe('Adicionar')
    expect(head.querySelector('[data-slot=fresh]')!.textContent).toMatch(/^Despesas de junho · ficheiro lido às \d\d:\d\d/)
    expect(within(head).getByRole('button', { name: 'Ler o ficheiro outra vez' })).toBeTruthy()
    // the sections reserve their bold width
    const sections = within(head).getByRole('navigation', { name: 'Secções de Despesas' })
    expect(sections.querySelector('[aria-current] .subnav-label')!.getAttribute('data-label')).toBe('Mês a mês')
  })

  it.each([['#planear'], ['#extrato'], ['#definicoes']])('%s: no action, no year, the persistent controls are still there', async (hash) => {
    mockData()
    history.replaceState(null, '', `/${hash}`)
    renderApp()
    const head = (await screen.findByRole('heading', { level: 1 })).closest('header')!
    await waitFor(() => expect(head.querySelector('[data-slot=undo]')).toBeTruthy())
    expect(head.querySelector('[data-slot=action]')).toBeNull()
    expect(head.querySelector('[data-slot=year]')).toBeNull()
    expect(head.querySelector('[data-slot=refresh]')).toBeTruthy()
  })

  it('an old Receitas › IRS link opens Resumo, under its own address (#225)', async () => {
    mockData()
    history.replaceState(null, '', '/#receitas/irs')
    renderApp()
    expect(await screen.findByRole('group', { name: 'Ano' })).toBeTruthy()
    expect(location.hash).toBe('#receitas')
    const sections = await screen.findByRole('navigation', { name: 'Secções de Receitas' })
    expect(within(sections).getByRole('link', { name: 'Resumo' }).getAttribute('aria-current')).toBe('page')
  })

  const renderWithFolder = (state: object) => {
    const value = { state, store: { getState: () => state, subscribe: () => () => {} } as unknown as FolderStore } as FolderContextValue
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<FolderContext.Provider value={value}><QueryClientProvider client={qc}><ToastProvider><App /></ToastProvider></QueryClientProvider></FolderContext.Provider>)
  }

  it('Desfazer stays, aria-disabled with the reason, in a folder with no backups yet', async () => {
    mockData()
    history.replaceState(null, '', '/#planear')
    renderWithFolder({ status: 'ready', name: 'Casa', ws: 'w1', save: { state: 'idle' }, backups: 0 })
    await within(topBar()).findByRole('group', { name: 'Despesas e receitas' }) // the folder is open
    const undo = await screen.findByRole('button', { name: 'Desfazer' })
    expect(undo.getAttribute('aria-disabled')).toBe('true')
    expect(undo.hasAttribute('disabled')).toBe(false) // still focusable
    expect(document.getElementById(undo.getAttribute('aria-describedby')!)?.textContent).toBe('Não há nada para desfazer.')
  })

  it.each([
    ['limited mode', { status: 'limited', name: 'data.xlsx', ws: 'w1', demo: false, dirty: 0, firstDirtyAt: null, leaving: false }, /^Ficheiro aberto às \d\d:\d\d$/],
    ['the demo', { status: 'limited', name: 'Exemplo', ws: 'w1', demo: true, dirty: 0, firstDirtyAt: null, leaving: false }, /^Dados de exemplo$/],
  ])('%s: Desfazer is enabled (the engine keeps its backups in memory); its own freshness text', async (_, state, fresh) => {
    mockData()
    history.replaceState(null, '', '/#planear')
    renderWithFolder(state)
    const undo = await screen.findByRole('button', { name: 'Desfazer' })
    await waitFor(() => expect(undo.getAttribute('aria-disabled')).toBeNull())
    const slot = await waitFor(() => { const el = document.querySelector('[data-slot=fresh] .page-fresh-long'); if (!el) throw new Error('no freshness'); return el })
    expect(slot.textContent).toMatch(fresh)
  })

  it('folder mode never shows the legacy workspaces dialog, not even when the folder\'s file went away (#139)', async () => {
    mockData()
    vi.spyOn(api, 'workspaces').mockResolvedValue({ workspaces: [] } as unknown as Awaited<ReturnType<typeof api.workspaces>>)
    history.replaceState(null, '', '/#dashboard')
    renderWithFolder({ status: 'ready', name: 'Casa', ws: 'w1', save: { state: 'idle' }, backups: 1 })
    await waitFor(() => expect(api.workspaces).toHaveBeenCalled())
    await screen.findByRole('heading', { level: 1 })
    // the dialog is a lazy chunk: give it the time it takes to load in the harness case below
    await expect(screen.findByRole('dialog', { name: 'Pastas', hidden: true }, { timeout: 500 })).rejects.toThrow()
    expect(within(topBar()).queryByRole('button', { name: 'Gerir pastas', hidden: true })).toBeNull()
  })

  it('the dev harness with no workspace still opens the workspaces dialog to create one', async () => {
    vi.spyOn(api, 'workspaces').mockResolvedValue({ workspaces: [] } as unknown as Awaited<ReturnType<typeof api.workspaces>>)
    history.replaceState(null, '', '/#dashboard')
    renderApp()
    expect(await screen.findByRole('dialog', { name: 'Pastas', hidden: true })).toBeTruthy()
  })

  it('the dev harness can undo: Desfazer is enabled', async () => {
    mockData()
    history.replaceState(null, '', '/#planear')
    renderApp()
    await within(topBar()).findByRole('group', { name: 'Despesas e receitas' })
    expect(screen.getByRole('button', { name: 'Desfazer' }).getAttribute('aria-disabled')).toBeNull()
  })
})

describe('on a phone (#282, telemovel.md §3)', () => {
  let media: ReturnType<typeof mockMediaQueries>
  beforeEach(() => {
    localStorage.clear()
    media = mockMediaQueries({ [PHONE]: true })
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
    vi.spyOn(api, 'workspaces').mockResolvedValue({ workspaces: [ws] } as Awaited<ReturnType<typeof api.workspaces>>)
    vi.spyOn(api, 'meta').mockResolvedValue(meta)
    for (const k of ['summary', 'incomeHistory', 'income', 'categories', 'expenses', 'timeline', 'goals', 'accounts', 'analytics', 'alerts'] as const) {
      if (k in api) vi.spyOn(api as unknown as Record<string, () => unknown>, k).mockReturnValue(pending())
    }
  })
  afterEach(() => { vi.restoreAllMocks(); media.restore() })

  it('the five pages are one <nav> at the bottom, after <main>, with aria-current; none in the top bar', async () => {
    history.replaceState(null, '', '/#despesas')
    renderApp()
    const navs = screen.getAllByRole('navigation', { name: 'Páginas' })
    expect(navs).toHaveLength(1)
    const pages = navs[0]
    expect(pages.classList.contains('bottomnav')).toBe(true)
    expect(topBar().contains(pages)).toBe(false)
    // Tab order: top bar → content → pages
    const main = document.querySelector('main')!
    expect(main.compareDocumentPosition(pages) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(pages).getAllByRole('link').map((a) => a.textContent)).toEqual(['Visão geral', 'Despesas', 'Receitas', 'Contas', 'Planear'])
    expect(within(pages).getByRole('link', { name: 'Despesas' }).getAttribute('aria-current')).toBe('page')
    expect(within(pages).getByRole('link', { name: 'Receitas' }).getAttribute('aria-current')).toBeNull()
    // Definições stays the gear in the top bar
    expect(within(topBar()).getByRole('link', { name: 'Definições' })).toBeTruthy()
  })

  it('the top bar: brand, the folder first, no «Importar extrato» (D2)', async () => {
    history.replaceState(null, '', '/#despesas')
    renderApp()
    const pill = await within(topBar()).findByRole('button', { name: /^Casa: Guardado/ })
    const focusable = [...topBar().querySelectorAll<HTMLElement>('a[href], button')]
    expect(focusable.indexOf(pill)).toBe(1)
    expect(within(topBar()).queryByRole('link', { name: /Importar extrato/ })).toBeNull()
  })

  it('the freshness and «Ler o ficheiro outra vez» leave the page header for the folder popover (D3)', async () => {
    history.replaceState(null, '', '/#despesas')
    renderApp()
    const head = (await screen.findByRole('heading', { level: 1, name: /Despesas/ })).closest('header')!
    const pill = await within(topBar()).findByRole('button', { name: /^Casa: Guardado/ })
    const pop = document.getElementById(pill.getAttribute('popovertarget')!)!
    await waitFor(() => expect(pop.querySelector('[data-slot=fresh]')).toBeTruthy())
    expect(pop.querySelector('[data-slot=fresh]')!.textContent).toMatch(/ficheiro lido às \d\d:\d\d/)
    expect(within(pop).getByRole('button', { name: 'Ler o ficheiro outra vez', hidden: true })).toBeTruthy()
    expect(head.querySelector('[data-slot=fresh]')).toBeNull()
    expect(head.querySelector('[data-slot=refresh]')).toBeNull()
    // Desfazer and the main action stay in the header
    expect(head.querySelector('[data-slot=undo]')).toBeTruthy()
    expect(within(head).getByRole('button', { name: 'Adicionar despesa' })).toBeTruthy()
  })

  it('back to a wide window: the pages return to the top bar, the bottom bar goes', async () => {
    history.replaceState(null, '', '/#receitas')
    renderApp()
    expect(screen.getByRole('navigation', { name: 'Páginas' }).classList.contains('bottomnav')).toBe(true)
    act(() => media.set(PHONE, false))
    const pages = screen.getByRole('navigation', { name: 'Páginas' })
    expect(topBar().contains(pages)).toBe(true)
    expect(document.querySelector('.bottomnav')).toBeNull()
  })
})

describe('QueryState while loading', () => {
  it('shows a busy skeleton that says «A carregar…» to screen readers', () => {
    render(<QueryState query={{ data: undefined, error: null }}>{() => null}</QueryState>)
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('A carregar…')
    expect(status.closest('[aria-busy="true"]')).toBeTruthy()
    expect(status.className).toContain('ui-skeleton')
  })
})

describe('Splash', () => {
  function fakeEngine(initial: EngineLoad) {
    let load = initial
    const listeners = new Set<() => void>()
    const engine = {
      getLoad: () => load,
      subscribeLoad: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } },
    } as unknown as EngineClient
    return { engine, set(next: EngineLoad) { load = next; listeners.forEach((l) => l()) } }
  }

  it('without the engine (dev server): the brand, a bar without a value and «A preparar a app…»', () => {
    render(<Splash engine={null} />)
    expect(screen.getByText('Pé-de-meia')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('A preparar a app…')
    expect(screen.getByRole('progressbar', { name: 'A preparar a app' }).hasAttribute('value')).toBe(false)
  })

  it('the engine is ready and the file is still opening: the bar waits at 90%, it does not go back to empty (#351)', () => {
    const f = fakeEngine({ state: 'loading', done: 4, total: 5 })
    render(<Splash engine={f.engine} />)
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('80')
    act(() => f.set({ state: 'ready', ms: 1 }))
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('90')
    expect(screen.getByRole('status').textContent).toBe('A preparar a app… 90%')
  })

  it('follows the engine: percentage in the bar and in the text («60%», no space), then the failure', () => {
    const f = fakeEngine({ state: 'loading', done: 3, total: 5 })
    render(<Splash engine={f.engine} />)
    expect(screen.getByRole('status').textContent).toBe('A preparar a app… 60%')
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('60')
    act(() => f.set({ state: 'failed' }))
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('Não foi possível preparar a app. Recarrega a página para tentar outra vez.')
    expect(screen.queryByRole('progressbar')).toBeNull()
    // engine_load_failed (mensagens.md): with a «Recarregar» button that reloads the tab
    const reload = vi.fn()
    const loc = vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload })
    within(alert).getByRole('button', { name: 'Recarregar' }).click()
    expect(reload).toHaveBeenCalledTimes(1)
    loc.mockRestore()
  })
})
