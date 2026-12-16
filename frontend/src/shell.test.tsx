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
    expect(within(pages).getByRole('link', { name: 'Definições' }).getAttribute('href')).toBe('#definicoes')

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
    within(pages).getByRole('link', { name: 'Objetivos' }).focus()
    await user.keyboard('{Enter}')
    const h1 = await screen.findByRole('heading', { level: 1, name: /Objetivos/ })
    expect(document.activeElement).toBe(h1)
  })

  it('helpers: hrefOf leaves the default section out; fromKeyboard is detail 0', () => {
    expect(hrefOf('receitas')).toBe('#receitas')
    expect(hrefOf('receitas', 'irs')).toBe('#receitas/irs')
    expect(fromKeyboard({ detail: 0 })).toBe(true)
    expect(fromKeyboard({ detail: 1 })).toBe(false)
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
