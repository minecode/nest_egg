import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type Analytics, type AnalyticsMonth, type ExpensesDetail, type Timeline } from './api'
import { AllCategoriesPage, ExpenseCategoriesPage } from './ExpenseCategories'

// invented data only
const sp = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ')
const cell = (amount: number) => ({ amount, items: [{ expr: String(amount), amount, note: 'x' }] })
const detail = {
  year: 2026, tab: 'Despesas 26',
  rows: [
    { section: 'regular', group: 'Casa', category: 'Renda', total: 6000, months: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), cell(500)])) },
    { section: 'regular', group: 'Lazer', category: 'Cafés', total: 1200, months: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), cell(100)])) },
    { section: 'temporaria', group: null, category: 'Obras', total: 900, months: { 3: cell(900) } },
  ],
} as unknown as ExpensesDetail
const am = (year: number, month: number, by: Record<string, number>): AnalyticsMonth => ({
  year, month, is_future: false, is_current: false, income: 0, income_forecast: 0, income_expected: 0, pending: 0, by_person: {},
  other_income: 0, other_by_category: {}, expenses: 0, expenses_regular: 0, expenses_temporary: 0, expenses_projected: 0,
  expenses_forecast_avg: null, by_category: by, net_worth: null, savings: null, investments: null, available: null, event: null,
})
function an(): Analytics {
  const months: AnalyticsMonth[] = []
  for (let m = 1; m <= 12; m++) months.push(am(2025, m, { 'regular|Renda': 500, 'regular|Cafés': 60 }))
  for (let m = 1; m <= 12; m++) months.push(am(2026, m, { 'regular|Renda': 500, 'regular|Cafés': 100, ...(m === 3 ? { 'temporaria|Obras': 900 } : {}) }))
  return {
    today: '2026-12-31', people: [], other_categories: [], months,
    categories: [
      { key: 'regular|Renda', section: 'regular', group: 'Casa', category: 'Renda' },
      { key: 'regular|Cafés', section: 'regular', group: 'Lazer', category: 'Cafés' },
      { key: 'temporaria|Obras', section: 'temporaria', group: null, category: 'Obras' },
    ],
  }
}
function renderWith(node: React.ReactNode) {
  vi.spyOn(api, 'analytics').mockResolvedValue(an())
  vi.spyOn(api, 'timeline').mockResolvedValue({ today: '2026-12-31', rows: [] } as unknown as Timeline)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>)
}

afterEach(() => vi.restoreAllMocks())

describe('Despesas › Por categoria (#221)', () => {
  it('«Ano até hoje» against the same months of the year before; a category opens its panel', async () => {
    renderWith(<ExpenseCategoriesPage d={detail} ws="w1" todayIso="2026-12-31" go={vi.fn()} />)
    // without a forecast, «Este mês» says why
    expect(await screen.findByText('Ainda não há despesa prevista para este mês.')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Ano até hoje' }))
    const list = screen.getByRole('list', { name: 'Categorias que mais mudaram' })
    const rows = within(list).getAllByRole('button')
    expect(rows.map((b) => sp(b.getAttribute('aria-label')))).toEqual(['Cafés: 1 100,00 €, mais 440,00 € do que em 2025 (660,00 €)'])
    expect(screen.getByText('De janeiro a novembro, face aos mesmos meses de 2025.')).toBeTruthy()
    fireEvent.click(rows[0])
    expect(screen.getByRole('dialog', { name: 'Cafés' })).toBeTruthy()
    // the year's regular and extraordinary spending
    expect(screen.getByRole('heading', { name: 'Despesas regulares de 2026' })).toBeTruthy()
    expect(sp(screen.getByRole('list', { name: 'Despesas extraordinárias de 2026' }).textContent)).toBe('Obras900,00 €')
    expect(screen.getByRole('link', { name: 'Ver todas' }).getAttribute('href')).toBe('#despesas/analise/categorias')
  })

  it('a past year: the whole year against the one before, no «Este mês»', async () => {
    renderWith(<ExpenseCategoriesPage d={detail} ws="w1" todayIso="2027-01-01" go={vi.fn()} />)
    expect(await screen.findByText('O ano todo, face a 2025.')).toBeTruthy()
    expect(screen.queryByRole('radio', { name: 'Este mês' })).toBeNull()
    expect(screen.getByText('2026 face a 2025')).toBeTruthy()
  })
})

describe('Todas as categorias (#221)', () => {
  it('search and sort; the share of each section', async () => {
    renderWith(<AllCategoriesPage d={detail} ws="w1" />)
    const table = screen.getByRole('table', { name: 'Despesas de 2026 por categoria' })
    expect(within(table).getAllByRole('rowheader').map((c) => c.textContent)).toEqual(['Renda', 'Cafés', 'Obras'])
    fireEvent.click(screen.getByRole('radio', { name: 'Nome' }))
    expect(within(table).getAllByRole('rowheader').map((c) => c.textContent)).toEqual(['Cafés', 'Obras', 'Renda'])
    fireEvent.change(screen.getByLabelText('Procurar'), { target: { value: 'lazer' } })
    expect(within(screen.getByRole('table')).getAllByRole('rowheader').map((c) => c.textContent)).toEqual(['Cafés'])
    expect(screen.getByText('1 categoria')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Procurar'), { target: { value: 'zzz' } })
    expect(screen.getByText('Nenhuma categoria tem esse nome.')).toBeTruthy()
  })
})
