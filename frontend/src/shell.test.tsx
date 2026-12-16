import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { api, type Meta } from './api'
import type { EngineClient, EngineLoad } from './engine/client'
import { QueryState } from './QueryState'
import { fromKeyboard, hrefOf } from './routing'
import { Splash } from './Splash'
import { ToastProvider } from './Toast'

// the top bar <header> (the page head is a <header> inside <main>, which jsdom's role lookup also calls banner)
const topBar = () => document.querySelector<HTMLElement>('header.topbar')!
const pending = () => new Promise<never>(() => {})
const ws = { id: 'w1', name: 'Casa', created_at: '', updated_at: '', original_filename: null, settings: {} }
const meta = { workspace: ws, years: [2026], tabs: [], people: ['A'], today: '2026-06-10', salary_mode: 'bruto' } as Meta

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
    const irs = within(sections).getByRole('link', { name: 'IRS' })
    expect(irs.getAttribute('href')).toBe('#receitas/irs')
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
    expect(hrefOf('receitas', 'irs')).toBe('#receitas/irs')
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
    expect(focusables).toEqual(['Saltar para o conteúdo', 'Pé-de-meia, Visão geral', 'Visão geral', 'Despesas', 'Receitas', 'Contas', 'Planear', 'Casa: Guardado', 'Definições'])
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

  it.each(['#extrato', '#receitas/irs', '#planear', '#contas'])('%s has no add button', async (hash) => {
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

  it.each([['#despesas', 'Despesas'], ['#receitas', 'Receitas']])('%s links to the statement page from its header', async (hash, title) => {
    history.replaceState(null, '', `/${hash}`)
    renderApp()
    await screen.findByRole('heading', { level: 1, name: new RegExp(title) })
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Importar extrato' }).getAttribute('href')).toBe('#extrato')
    const sections = screen.getByRole('navigation', { name: `Secções de ${title}` })
    expect(within(sections).queryByRole('link', { name: 'Importar extrato' })).toBeNull()
  })

  it('#receitas/irs has no statement link (review P3-1)', async () => {
    history.replaceState(null, '', '/#receitas/irs')
    renderApp()
    await screen.findByRole('heading', { level: 1, name: /Receitas/ })
    expect(within(screen.getByRole('main')).queryByRole('link', { name: 'Importar extrato' })).toBeNull()
  })

  it('the statement page links back to the page it was opened from (review P2-2)', async () => {
    const user = userEvent.setup()
    history.replaceState(null, '', '/#despesas')
    renderApp()
    await screen.findByRole('heading', { level: 1, name: /Despesas/ })
    // from the keyboard: an instant navigation (jsdom has no view transitions)
    within(screen.getByRole('main')).getByRole('link', { name: 'Importar extrato' }).focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('heading', { level: 1, name: /Importar extrato/ })
    const back = screen.getByRole('link', { name: 'Voltar a Despesas' })
    expect(back.getAttribute('href')).toBe('#despesas')
    // a detail page: no year, no add action, no page of the bar marked current
    expect(screen.queryByLabelText('Ano')).toBeNull()
    expect(within(screen.getByRole('main')).queryByRole('button', { name: /^Adicionar/ })).toBeNull()
    expect(within(screen.getByRole('navigation', { name: 'Páginas' })).queryByRole('link', { current: 'page' })).toBeNull()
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
    expect(await screen.findByRole('dialog', { name: 'Adicionar', hidden: true })).toBeTruthy()
    expect(location.search).toBe('')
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
    expect(within(sections).getByRole('link', { name: 'Autonomia, em preparação' })).toBeTruthy()
    expect(await screen.findByRole('heading', { level: 2, name: 'Simular uma despesa' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ver a Análise' }).getAttribute('href')).toBe('#dashboard/analise')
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
