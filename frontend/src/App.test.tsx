import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { api, type ExpensesDetail, type Meta } from './api'
import { ToastProvider } from './Toast'

const pending = () => new Promise<never>(() => {})
const ws = { id: 'w1', name: 'Casa', created_at: '', updated_at: '', original_filename: null, settings: {} }
const meta = { workspace: ws, years: [2025, 2026], year_horizon: 10, hidden_years: [], tabs: [], people: ['A'], today: '2027-01-10' } as Meta
const expenses: ExpensesDetail = {
  year: 2026, tab: 'Despesas 26',
  rows: [{ section: 'regular', group: 'Casa', category: 'Renda', total: 100, months: { 1: { amount: 100, items: [{ expr: '100', amount: 100, note: 'jan' }] } } }],
} as unknown as ExpensesDetail

function renderApp() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><ToastProvider><App /></ToastProvider></QueryClientProvider>)
}

describe('App shell (smoke)', () => {
  beforeEach(() => {
    localStorage.clear()
    history.replaceState(null, '', '/#despesas')
    vi.spyOn(api, 'workspaces').mockResolvedValue({ workspaces: [ws] } as Awaited<ReturnType<typeof api.workspaces>>)
    vi.spyOn(api, 'meta').mockResolvedValue(meta)
    vi.spyOn(api, 'expenses').mockResolvedValue(expenses)
    for (const k of ['summary', 'incomeHistory', 'income', 'categories', 'analytics', 'timeline'] as const) vi.spyOn(api, k).mockReturnValue(pending())
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('shows the last year with a notice when the file does not have the current year', async () => {
    renderApp()
    expect(await screen.findByText('O ficheiro não tem o ano 2027. Estás a ver 2026.')).toBeTruthy()
    // the year in the header (#193): «‹ 2026 ›»; no next year in the file, so «›» says why it is disabled
    const year = screen.getByRole('group', { name: 'Ano' })
    expect(within(year).getByText('2026')).toBeTruthy()
    const next = within(year).getByRole('button', { name: 'Ano seguinte' })
    expect(next.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(next.getAttribute('aria-describedby')!)?.textContent).toBe('Só vês os anos até 2026. Podes mostrar mais em Definições › Projeção.')
    fireEvent.click(within(year).getByRole('button', { name: 'Ano anterior' }))
    expect(await within(year).findByText('2025')).toBeTruthy()
  })

  it('a file that starts after today (#195): the first year, and the notice says when the data starts', async () => {
    vi.spyOn(api, 'meta').mockResolvedValue({ ...meta, years: [2027, 2028], today: '2026-12-24' })
    renderApp()
    expect(await screen.findByText('Os teus dados começam em 2027.')).toBeTruthy()
    expect(within(screen.getByRole('group', { name: 'Ano' })).getByText('2027')).toBeTruthy()
    expect(screen.queryByText(/separador/)).toBeNull()
  })

  it('«Por completar» (#327): an expense with no category opens the panel of its own month, also the second one chosen', async () => {
    const item = (amount: number, note: string) => ({ amount, items: [{ expr: `${amount}`, amount, note }] })
    vi.spyOn(api, 'expenses').mockResolvedValue({ year: 2026, tab: 'Despesas 26', rows: [
      { section: 'temporaria', group: null, category: 'Sem categoria', total: 12, months: { 3: item(5, 'Loja de março'), 11: item(7, 'Loja de novembro') } }] } as unknown as ExpensesDetail)
    vi.spyOn(api, 'incomeHistory').mockResolvedValue({ today: '2027-01-10', people: [], categories: [], years: [], items: [] })
    vi.spyOn(api, 'income').mockResolvedValue({ year: 2026, tab: 'Receitas 26', payslips: [], household: [] } as never)
    renderApp()
    for (const [entry, title] of [[/Loja de março/, 'Março'], [/Loja de novembro/, 'Novembro'], [/Loja de novembro/, 'Novembro']] as const) {
      fireEvent.click(await screen.findByRole('button', { name: /^Por completar · 2/ }))
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Por completar' })).getByRole('button', { name: entry }))
      const panel = await screen.findByRole('dialog', { name: `Sem categoria · ${title} de 2026` })
      fireEvent.click(within(panel).getByRole('button', { name: 'Fechar' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
  })

  it('Despesas (#221): a past year opens on December; «Ano inteiro» cells are buttons that open the cell panel', async () => {
    renderApp()
    expect(await screen.findByRole('heading', { name: 'Despesas de dezembro' })).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Ano inteiro' }))
    const cell = await screen.findByRole('button', { name: /^Renda, jan: 100/ })
    expect(screen.getAllByRole('button', { name: /^Renda, / })).toHaveLength(12)
    fireEvent.click(cell)
    expect(cell.getAttribute('aria-expanded')).toBe('true')
    expect(await screen.findByRole('dialog', { name: 'Renda · Janeiro de 2026' })).toBeTruthy()
  })
})
