import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type Analytics, type AnalyticsMonth } from './api'
import { OverviewYear } from './Year'

// invented data only
const sp = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ')
const TODAY = '2026-12-31'

function am(year: number, month: number, cats: Record<string, number>, o: Partial<AnalyticsMonth> = {}): AnalyticsMonth {
  const total = Object.values(cats).reduce((s, v) => s + v, 0)
  const temporary = Object.entries(cats).filter(([k]) => k.startsWith('temporaria|')).reduce((s, [, v]) => s + v, 0)
  return {
    year, month, is_future: false, is_current: false, income: 1000, income_forecast: 0, income_expected: 1000, pending: 0,
    by_person: {}, other_income: 0, other_by_category: {}, expenses: total, expenses_regular: total - temporary, expenses_temporary: temporary,
    expenses_projected: total, expenses_forecast_avg: null, by_category: cats, net_worth: null, savings: null, investments: null,
    available: null, event: null, ...o,
  }
}
function an(withPrevious = true): Analytics {
  const months: AnalyticsMonth[] = []
  if (withPrevious) for (let m = 1; m <= 12; m++) months.push(am(2025, m, { 'regular|Renda': 500, 'regular|Cafés': 100 }))
  for (let m = 1; m <= 12; m++) {
    months.push(am(2026, m, { 'regular|Renda': 500, 'regular|Cafés': 150, ...(m === 3 ? { 'temporaria|Obras': 300 } : {}) },
      m === 12 ? { is_current: true, expenses_forecast_avg: 650 } : {}))
  }
  return {
    today: TODAY, people: [], other_categories: [], months, forecast: [],
    categories: [
      { key: 'regular|Renda', section: 'regular', group: 'Casa', category: 'Renda' },
      { key: 'regular|Cafés', section: 'regular', group: 'Lazer', category: 'Cafés' },
      { key: 'temporaria|Obras', section: 'temporaria', group: null, category: 'Obras' },
    ],
  }
}

function renderYear(data: Analytics) {
  vi.spyOn(api, 'analytics').mockResolvedValue(data)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><OverviewYear ws="w1" year={2026} todayIso={TODAY} go={vi.fn()} /></QueryClientProvider>)
}
/** The page once the data is in: the month buttons are there. */
const loaded = () => screen.findByRole('button', { name: 'Ver janeiro de 2026' })
const card = (title: string) => screen.getByRole('heading', { name: title }).closest('.dash-card') as HTMLElement

afterEach(() => vi.restoreAllMocks())

describe('Visão geral › Ano (#198)', () => {
  it('answers «Como vai o ano?» with the three numbers against the year before', async () => {
    renderYear(an())
    await loaded()
    // income 12 000 € both years: the same
    expect(sp(card('Receitas em 2026').textContent)).toContain('Igual a 2025')
    // expenses: 11 × 650 + 300 (Obras) + December at its forecast 650 against 7 200 €
    const exp = sp(card('Despesas em 2026').textContent)
    expect(exp).toContain('+900,00 € do que em 2025')
    expect(exp).toContain('Inclui 300,00 € de despesas extraordinárias.')
    expect(sp(card('Saldo previsto em 2026').textContent)).toContain('−900,00 € do que em 2025')
  })

  it('answers «O que mudou?»: the saldo, the categories that rose (a button to their panel) and the extraordinary apart', async () => {
    const user = userEvent.setup()
    renderYear(an())
    await loaded()
    const changes = card('O que mudou face a 2025')
    const text = sp(changes.textContent)
    expect(text).toContain('Com a previsão, poupas menos 900,00 € do que em 2025.')
    expect(text).toContain('Subiram mais: Cafés (+550,00 €).')
    expect(text).toContain('Nenhuma categoria desceu.')
    // the extraordinary amount without a sign: it is not a difference
    expect(text).toContain('Extraordinárias à parte: 300,00 € (Obras (300,00 €)).')
    expect(text).toContain('De jan a nov, face aos mesmos meses de 2025.')
    const cafes = within(changes).getByRole('button', { name: 'Cafés' })
    await user.click(cafes)
    const panel = await screen.findByRole('dialog', { name: 'Cafés' })
    expect(sp(panel.textContent)).toContain('+550,00 €')
  })

  it('a month button opens its panel against the same month of the year before', async () => {
    const user = userEvent.setup()
    renderYear(an())
    await user.click(await screen.findByRole('button', { name: 'Ver março de 2026' }))
    const panel = await screen.findByRole('dialog', { name: 'Março de 2026' })
    const t = sp(panel.textContent)
    expect(t).toContain('Face a mar de 2025.')
    expect(t).toContain('Obras')
    expect(t).toContain('Extraordinárias')
  })

  it('without the year before, says why instead of comparing', async () => {
    renderYear(an(false))
    await loaded()
    expect(screen.getAllByText((_, el) => el?.tagName === 'P' && sp(el.textContent) === 'Ainda não há 2025 no ficheiro para comparar.').length).toBe(3)
    expect(sp(card('O que mudou face a 2025').textContent)).toContain('Ainda não há 2025 no ficheiro para comparar.')
    expect(screen.queryByRole('button', { name: 'Cafés' })).toBeNull()
  })

  it('a year the file does not have', async () => {
    const a = an()
    a.months = a.months.filter((m) => m.year === 2025)
    renderYear(a)
    expect((await screen.findAllByText('Ainda não há dados de 2026.')).length).toBe(5)
  })

  it('a failed load: a short message and «Tentar novamente», never the error text', async () => {
    vi.spyOn(api, 'analytics').mockRejectedValue(new Error('detalhe interno 1234'))
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={qc}><OverviewYear ws="w1" year={2026} todayIso={TODAY} go={vi.fn()} /></QueryClientProvider>)
    expect((await screen.findAllByText('Não foi possível carregar estes dados.')).length).toBe(5)
    expect(screen.queryByText(/detalhe interno/)).toBeNull()
  })
})
