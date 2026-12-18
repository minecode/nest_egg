import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type Accounts, type Analytics, type AnalyticsMonth, type Meta, type Timeline, type TimelineRow } from './api'
import { ALONE_NOTE, AutonomyPage, NO_ACCOUNTS_NOTE, SELL_NOTE } from './AutonomyPage'
import { OverviewGeneral } from './Overview'
import { setMotionPref } from './motion'

// invented data only
const NB = ' '
const sp = (t: string) => t.replace(/ /g, ' ')
const TODAY = '2026-12-17'
const ws = { id: 'w1', name: 'Casa', created_at: '', updated_at: '', original_filename: null, settings: {} }
const meta = { workspace: ws, years: [2025, 2026], tabs: [], people: ['Ana'], today: TODAY, salary_mode: 'bruto' } as Meta

/** 24 months: Disponível 2 000 €, savings 5 000 €, investments 1 000 €; the Sumário forecasts `forecast` for January. */
function tl(forecast: number | null = 800): Timeline {
  const rows: TimelineRow[] = []
  for (let i = 0; i < 25; i++) {
    const y = 2025 + Math.floor(i / 12), m = (i % 12) + 1
    const jan = y === 2027
    rows.push({ year: y, month: m, is_future: jan, event: null, income: 3000, expenses: jan ? 0 : 600, expenses_forecast: jan ? forecast : 600,
      balance: null, savings: 5000, investments: 1000, available: 2000 + (jan ? 0 : 0), other_accounts: null, total: 8000, total_forecast: null })
  }
  return { today: TODAY, rows, sheet_end: { year: 2027, month: 1 }, projection: { until: null, income_growth: 0, expense_growth: 0, return_savings: 0, return_investments: 0 } }
}
const am = (year: number, month: number, regular: number): AnalyticsMonth => ({
  year, month, is_future: false, is_current: year === 2026 && month === 12, income: 0, income_forecast: 0, income_expected: 0, pending: 0,
  by_person: {}, other_income: 0, other_by_category: {}, expenses: regular, expenses_regular: regular, expenses_temporary: 0, expenses_projected: regular,
  expenses_forecast_avg: null, by_category: { 'regular|Casa': regular }, net_worth: null, savings: null, investments: null, available: null, event: null,
})
function an(n = 12): Analytics {
  const months = Array.from({ length: n }, (_, k) => { const i = 2026 * 12 + 11 - n + k; return am(Math.floor(i / 12), (i % 12) + 1, 500 + (k % 2) * 40) })
  months.push(am(2026, 12, 300))
  return { today: TODAY, people: [], other_categories: [], categories: [{ key: 'regular|Casa', section: 'regular', group: null, category: 'Casa' }], months }
}
const off: Accounts = { enabled: false, types: [], accounts: [], movements: [], buckets: [], balances: {}, main: [], today: TODAY }
const pt = (saldo: number) => [{ year: 2026, month: 12, reforco: 0, rendimento: 0, liquidacao: 0, saldo }]
const on = {
  ...off, enabled: true,
  accounts: [
    { row: 1, name: 'Conta poupança', type: 'Depósito a prazo', bucket: 'Poupança', initial: 0, active: true, note: null },
    { row: 2, name: 'Fundo global', type: 'Fundos', bucket: 'Investimento', initial: 0, active: true, note: null },
    { row: 3, name: 'Ações', type: 'Ações', bucket: 'Investimento', initial: 0, active: true, note: null },
  ],
  balances: { 'Conta poupança': pt(4000), 'Fundo global': pt(1600), Ações: pt(-100) },
} as unknown as Accounts

function renderPage(node = <AutonomyPage ws="w1" meta={meta} go={vi.fn()} />) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>)
}
const rowsOf = () => within(screen.getByRole('list', { name: 'Quanto dura cada origem' })).getAllByRole('listitem').map((li) => sp(li.textContent ?? ''))

describe('Planear › Autonomia (#181)', () => {
  beforeEach(() => {
    setMotionPref('reduced')
    vi.spyOn(api, 'timeline').mockResolvedValue(tl())
    vi.spyOn(api, 'analytics').mockResolvedValue(an())
    vi.spyOn(api, 'accounts').mockResolvedValue(off)
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('the total, the date it runs out, the monthly expense it uses and the assumptions', async () => {
    renderPage()
    const total = await screen.findByRole('region', { name: 'Se as receitas parassem hoje' })
    // 8 000 € at the forecast of 800 € a month (January's: December already shows its registered expenses)
    expect(await within(total).findByText('10,0 meses')).toBeTruthy()
    expect(within(total).getByText('até outubro de 2027')).toBeTruthy()
    expect(within(total).getByText(sp(`Ao ritmo de 800,00${NB}€ por mês (despesa prevista), com o Disponível, as poupanças e os investimentos.`))).toBeTruthy()
    expect(within(total).getByText(SELL_NOTE)).toBeTruthy()
    expect(within(total).getByText(/^entre \d+ e \d+ meses|^Não muda com a variação das despesas\.$/)).toBeTruthy()
  })

  it('each source on its own, without the accounts sheet: the Sumário\'s totals, and how to see each account', async () => {
    renderPage()
    await screen.findByRole('list', { name: 'Quanto dura cada origem' })
    expect(rowsOf()).toEqual([
      // one decimal; the dates from the exact months (2,5 months from 17 December: March)
      sp(`Disponível2${NB}000,00${NB}€2,5 mesesaté mar 2027`),
      sp(`Poupanças5${NB}000,00${NB}€6,3 mesesaté jun 2027`),
      sp(`Investimentos1${NB}000,00${NB}€1,3 mesesaté jan 2027`),
      sp(`Total8${NB}000,00${NB}€10,0 mesesaté out 2027`),
    ])
    const card = screen.getByRole('region', { name: 'Quanto dura cada origem' })
    expect(within(card).getByText(`${ALONE_NOTE} ${NO_ACCOUNTS_NOTE}`)).toBeTruthy()
    expect(within(card).getByRole('link', { name: 'Ver contas' }).getAttribute('href')).toBe('#contas')
  })

  it('with the accounts sheet: each account, the bucket totals; a negative balance is 0 months and «sem reserva»', async () => {
    vi.spyOn(api, 'accounts').mockResolvedValue(on)
    renderPage()
    await screen.findByRole('list', { name: 'Quanto dura cada origem' })
    expect(rowsOf()).toEqual([
      sp(`Disponível2${NB}000,00${NB}€2,5 mesesaté mar 2027`),
      sp(`Conta poupança4${NB}000,00${NB}€5,0 mesesaté mai 2027`),
      sp(`Total das poupanças4${NB}000,00${NB}€5,0 mesesaté mai 2027`),
      sp(`Fundo global1${NB}600,00${NB}€2,0 mesesaté fev 2027`),
      sp(`Ações−100,00${NB}€0 mesessem reserva`),
      sp(`Total dos investimentos1${NB}600,00${NB}€2,0 mesesaté fev 2027`),
      sp(`Total7${NB}600,00${NB}€9,5 mesesaté out 2027`),
    ])
    expect(screen.queryByText(new RegExp(NO_ACCOUNTS_NOTE))).toBeNull()
  })

  it('no forecast: the habitual month, said so', async () => {
    vi.spyOn(api, 'timeline').mockResolvedValue(tl(null))
    renderPage()
    const total = await screen.findByRole('region', { name: 'Se as receitas parassem hoje' })
    expect(await within(total).findByText(/^Ao ritmo de 520,00.€ por mês \(mês habitual\)/)).toBeTruthy()
    expect(within(total).getByText('15,4 meses')).toBeTruthy()
  })

  it('no forecast and no history: no months, the reason; the values still listed', async () => {
    vi.spyOn(api, 'timeline').mockResolvedValue(tl(null))
    vi.spyOn(api, 'analytics').mockResolvedValue(an(0))
    renderPage()
    const total = await screen.findByRole('region', { name: 'Se as receitas parassem hoje' })
    expect(await within(total).findByText('Ainda não há meses anteriores para calcular a autonomia.')).toBeTruthy()
    await screen.findByRole('list', { name: 'Quanto dura cada origem' })
    expect(rowsOf()[0]).toBe(sp(`Disponível2${NB}000,00${NB}€——`))
    expect(screen.getByText('Ainda não há meses suficientes para mostrar a evolução.')).toBeTruthy()
  })

  it('the last 12 months: a chart with its table (the toggle in the card\'s header)', async () => {
    const user = userEvent.setup()
    renderPage()
    const card = await screen.findByRole('region', { name: 'Nos últimos 12 meses' })
    expect(await within(card).findByRole('figure', { name: 'Autonomia nos últimos 12 meses' })).toBeTruthy()
    await user.click(within(card).getByRole('button', { name: 'Ver como tabela' }))
    const table = within(card).getByRole('table', { name: 'Autonomia nos últimos 12 meses' })
    const body = within(table).getAllByRole('row').slice(1)
    expect(body).toHaveLength(13)
    expect(sp(body.at(-1)!.textContent ?? '')).toBe(sp(`dez 202610,0 meses8${NB}000,00${NB}€`))
  })

  it('the same total as the overview\'s Autonomia card (whole months there, one decimal here)', async () => {
    vi.spyOn(api, 'goals').mockResolvedValue({ goals: [] })
    vi.spyOn(api, 'summary').mockRejectedValue(new Error('x'))
    renderPage(<><AutonomyPage ws="w1" meta={meta} go={vi.fn()} /><OverviewGeneral ws="w1" meta={meta} go={vi.fn()} /></>)
    const card = await screen.findByRole('region', { name: 'Autonomia' })
    expect(await within(card).findByText('10 meses')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Se as receitas parassem hoje' })).getByText('10,0 meses')).toBeTruthy()
    expect(within(card).getByRole('link', { name: 'Ver autonomia' }).getAttribute('href')).toBe('#planear/autonomia')
  })

  it('a failed answer: a short message and «Tentar novamente», never the error text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(api, 'timeline').mockRejectedValue(new Error('secret 123 €'))
    renderPage()
    expect((await screen.findAllByText('Não foi possível carregar estes dados.')).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: 'Tentar novamente' }).length).toBeGreaterThan(0)
    expect(screen.queryByText(/secret/)).toBeNull()
  })
})
