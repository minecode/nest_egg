import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type Accounts, type EmergencyFundState, type Analytics, type AnalyticsMonth, type Meta, type Timeline, type TimelineRow } from './api'
import { ALONE_NOTE, AutonomyPage, NO_ACCOUNTS_NOTE, SELL_NOTE } from './AutonomyPage'
import { OverviewGeneral } from './Overview'
import { setMotionPref } from './motion'
import { ConfirmProvider } from './primitives/Confirm'
import { FUND } from './fundText'
import { withForecast } from './test/forecast'

// invented data only
const NB = ' '
const sp = (t: string) => t.replace(/ /g, ' ')
const TODAY = '2026-12-17'
const ws = { id: 'w1', name: 'Casa', created_at: '', updated_at: '', original_filename: null, settings: {} }
const meta = { workspace: ws, years: [2025, 2026], year_horizon: 10, hidden_years: [], tabs: [], people: ['Ana'], today: TODAY } as Meta

/** 24 months: Disponível 2 000 €, savings 5 000 €, investments 1 000 € (or `sums`). */
function tl(sums: { savings: number; investments: number } = { savings: 5000, investments: 1000 }): Timeline {
  const rows: TimelineRow[] = []
  for (let i = 0; i < 25; i++) {
    const y = 2025 + Math.floor(i / 12), m = (i % 12) + 1
    const jan = y === 2027
    rows.push({ year: y, month: m, is_future: jan, event: null, income: 3000, expenses: jan ? 0 : 600, expenses_forecast: 600,
      balance: null, ...sums, available: 2000, other_accounts: null, total: 2000 + sums.savings + sums.investments, total_forecast: null })
  }
  return { today: TODAY, rows, sheet_end: { year: 2027, month: 1 }, projection: { until: null, income_growth: 0, expense_growth: 0, return_savings: 0, return_investments: 0 } }
}
const am = (year: number, month: number, regular: number): AnalyticsMonth => ({
  year, month, is_future: false, is_current: year === 2026 && month === 12, income: 0, income_forecast: 0, income_expected: 0, pending: 0,
  by_person: {}, other_income: 0, other_by_category: {}, expenses: regular, expenses_regular: regular, expenses_temporary: 0, expenses_projected: regular,
  expenses_forecast_avg: null, by_category: { 'regular|Casa': regular }, net_worth: null, savings: null, investments: null, available: null, event: null,
})
/** `n` months before December; December's forecast is 800 € (or `forecast`; null: none), January's the mean of the 12. */
function an(n = 12, forecast: number | null = 800): Analytics {
  const months = Array.from({ length: n }, (_, k) => { const i = 2026 * 12 + 11 - n + k; return am(Math.floor(i / 12), (i % 12) + 1, 500 + (k % 2) * 40) })
  months.push(am(2026, 12, 300))
  return withForecast({ today: TODAY, people: [], other_categories: [], categories: [{ key: 'regular|Casa', section: 'regular', group: null, category: 'Casa' }], months }, forecast)
}
/** no account at all (the user deleted them all): the Sumário's totals */
const off: Accounts = { types: [], accounts: [], movements: [], entries: [], buckets: [], balances: {}, main: [], main_opening: null, today: TODAY }
const pt = (saldo: number) => [{ year: 2026, month: 12, reforco: 0, rendimento: 0, liquidacao: 0, entradas: 0, saidas: 0, saldo }]
const on = {
  ...off,
  accounts: [
    { row: 1, name: 'Conta poupança', type: 'Depósito a prazo', bucket: 'Poupança', initial: 0, active: true, note: null },
    { row: 2, name: 'Fundo global', type: 'Fundos', bucket: 'Investimento', initial: 0, active: true, note: null },
    { row: 3, name: 'Ações', type: 'Ações', bucket: 'Investimento', initial: 0, active: true, note: null },
  ],
  balances: { 'Conta poupança': pt(4000), 'Fundo global': pt(1600), Ações: pt(-100) },
} as unknown as Accounts
/** The Sumário's totals that `on`'s accounts add up to (the Sumário sums every account, the negative one too). */
const ON_SUMS = { savings: 4000, investments: 1500 }

function renderPage(node = <AutonomyPage ws="w1" meta={meta} go={vi.fn()} />) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><ConfirmProvider>{node}</ConfirmProvider></QueryClientProvider>)
}
const NO_FUND: EmergencyFundState = { fund: null, missing: false }
const rowsOf = () => within(screen.getByRole('list', { name: 'Quanto dura cada origem' })).getAllByRole('listitem').map((li) => sp(li.textContent ?? ''))

describe('Planear › Autonomia (#181)', () => {
  beforeEach(() => {
    setMotionPref('reduced')
    vi.spyOn(api, 'timeline').mockResolvedValue(tl())
    vi.spyOn(api, 'analytics').mockResolvedValue(an())
    vi.spyOn(api, 'accounts').mockResolvedValue(off)
    vi.spyOn(api, 'emergencyFund').mockResolvedValue(NO_FUND)
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('the total, the date it runs out, the monthly expense it uses and the assumptions', async () => {
    renderPage()
    const total = await screen.findByRole('region', { name: 'Se as receitas parassem hoje' })
    // 8 000 € at the forecast of 800 € a month (January's: December already shows its registered expenses)
    expect(await within(total).findByText('10,0 meses')).toBeTruthy()
    expect(within(total).getByText('até outubro de 2027')).toBeTruthy()
    // «, com o Disponível…» yields in the compact density (dash-y1); the investments note is in the sources' footer
    // now (owner decision 2, #182): it holds for both cards
    const basis = within(total).getByText(sp(`Ao ritmo de 800,00${NB}€ por mês (despesa prevista).`))
    expect(within(basis).getByText(', com o Disponível, as poupanças e os investimentos').classList.contains('dash-y1')).toBe(true)
    expect(within(total).queryByText(SELL_NOTE)).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Quanto dura cada origem' })).getByText(new RegExp(SELL_NOTE))).toBeTruthy()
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
    expect(within(card).getByText(`${ALONE_NOTE} ${SELL_NOTE} ${NO_ACCOUNTS_NOTE}`)).toBeTruthy()
    expect(within(card).getByRole('link', { name: 'Ver contas' }).getAttribute('href')).toBe('#contas')
  })

  it('with the accounts sheet: each account, the bucket totals; a negative balance is 0 months and «sem reserva»', async () => {
    vi.spyOn(api, 'timeline').mockResolvedValue(tl(ON_SUMS))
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

  it('the Sumário has savings no account holds (a value typed by hand, #231): only the accounts count', async () => {
    // the Sumário's savings are 5 000 €, the savings accounts hold 4 000 €
    vi.spyOn(api, 'timeline').mockResolvedValue(tl({ ...ON_SUMS, savings: 5000 }))
    vi.spyOn(api, 'accounts').mockResolvedValue(on)
    renderPage()
    await screen.findByRole('list', { name: 'Quanto dura cada origem' })
    expect(rowsOf().slice(1, 3)).toEqual([
      sp(`Conta poupança4${NB}000,00${NB}€5,0 mesesaté mai 2027`),
      sp(`Total das poupanças4${NB}000,00${NB}€5,0 mesesaté mai 2027`),
    ])
    expect(rowsOf().at(-1)).toBe(sp(`Total7${NB}600,00${NB}€9,5 mesesaté out 2027`))
    expect(screen.queryByText(/Outras poupanças/)).toBeNull()
  })

  it('no forecast, with a year of history (ADR-0006, owner decision 13): «Sem previsão» in the total, the sources and the history', async () => {
    vi.spyOn(api, 'analytics').mockResolvedValue(an(12, null))
    renderPage()
    const total = await screen.findByRole('region', { name: 'Se as receitas parassem hoje' })
    expect(await within(total).findByText('Sem previsão')).toBeTruthy()
    expect(within(total).getByText('Ainda não há despesa prevista para contar os meses.')).toBeTruthy()
    // no other estimate: no months, no date, no interval, no «Ao ritmo de»
    expect(within(total).queryByText(/\d meses?$|^até|^entre|Ao ritmo de|habitual/)).toBeNull()
    // the sources: the values still listed, no months
    await screen.findByRole('list', { name: 'Quanto dura cada origem' })
    expect(rowsOf()[0]).toBe(sp(`Disponível2${NB}000,00${NB}€——`))
    expect(rowsOf().at(-1)).toBe(sp(`Total8${NB}000,00${NB}€——`))
    const sources = screen.getByRole('region', { name: 'Quanto dura cada origem' })
    expect(within(sources).getByText(new RegExp('^Ainda não há despesa prevista para contar os meses\\. ' + ALONE_NOTE))).toBeTruthy()
    // the history: «Sem previsão», no chart, no table toggle
    const history = screen.getByRole('region', { name: 'Nos últimos 12 meses' })
    expect(within(history).getByText('Sem previsão')).toBeTruthy()
    expect(within(history).queryByRole('figure')).toBeNull()
    expect(within(history).queryByRole('button', { name: 'Ver como tabela' })).toBeNull()
  })

  it('no forecast and no history: the same «Sem previsão»', async () => {
    vi.spyOn(api, 'analytics').mockResolvedValue(an(0, null))
    renderPage()
    const total = await screen.findByRole('region', { name: 'Se as receitas parassem hoje' })
    expect(await within(total).findByText('Ainda não há despesa prevista para contar os meses.')).toBeTruthy()
    await screen.findByRole('list', { name: 'Quanto dura cada origem' })
    expect(rowsOf()[0]).toBe(sp(`Disponível2${NB}000,00${NB}€——`))
  })

  it('31 December: December\'s forecast; 1 January: January\'s, also without January in the file (#366)', async () => {
    // January's: the mean of the 12 months of 2026 in an(), six of 540 €, five of 500 € and December's 300 €
    for (const [today, inFile, expected, pace] of [['2026-12-31', true, '10,0 meses', '800,00'], ['2026-12-31', false, '10,0 meses', '800,00'],
      ['2027-01-01', true, '15,9 meses', '503,33'], ['2027-01-01', false, '15,9 meses', '503,33']] as const) {
      const all = tl()
      const t = { ...all, today, rows: all.rows.filter((r) => inFile || r.year < 2027) }
      vi.spyOn(api, 'timeline').mockResolvedValue(t)
      vi.spyOn(api, 'analytics').mockResolvedValue({ ...an(), today })
      const { unmount } = renderPage(<AutonomyPage ws="w1" meta={{ ...meta, today }} go={vi.fn()} />)
      const total = await screen.findByRole('region', { name: 'Se as receitas parassem hoje' })
      expect(await within(total).findByText(expected)).toBeTruthy()
      expect(within(total).getByText(sp(`Ao ritmo de ${pace}${NB}€ por mês (despesa prevista).`))).toBeTruthy()
      unmount()
    }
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

describe('Planear › Autonomia › Fundo de emergência (#182)', () => {
  const fundCard = () => screen.findByRole('region', { name: FUND.title })
  const text = (el: HTMLElement) => sp(el.textContent ?? '')
  beforeEach(() => {
    setMotionPref('reduced')
    vi.spyOn(api, 'timeline').mockResolvedValue(tl(ON_SUMS))
    vi.spyOn(api, 'analytics').mockResolvedValue(an())
    vi.spyOn(api, 'accounts').mockResolvedValue(on)
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('no fund: the sentence, «Definir fundo de emergência» in the body, nothing in the header, no tag', async () => {
    vi.spyOn(api, 'emergencyFund').mockResolvedValue(NO_FUND)
    renderPage()
    const card = await fundCard()
    expect(await within(card).findByText(FUND.empty)).toBeTruthy()
    expect(within(card).getByRole('button', { name: FUND.define })).toBeTruthy()
    expect(within(card).queryByRole('button', { name: FUND.edit })).toBeNull()
    await screen.findByRole('list', { name: 'Quanto dura cada origem' })
    expect(screen.queryByText('fundo')).toBeNull()
  })

  it('below the target: value, target, percent in words, the bar\'s name, what is missing, the months, where; the tag on its row', async () => {
    vi.spyOn(api, 'emergencyFund').mockResolvedValue({ fund: { target: { kind: 'amount', value: 9000 }, source: { kind: 'account', name: 'Conta poupança' } }, missing: false })
    renderPage()
    const card = await fundCard()
    const bar = await within(card).findByRole('img')
    expect(sp(bar.getAttribute('aria-label') ?? '')).toBe(sp(`4${NB}000,00${NB}€ de uma meta de 9${NB}000,00${NB}€, 44${NB}%`))
    expect(text(card)).toContain(sp(`4${NB}000,00${NB}€de 9${NB}000,00${NB}€44${NB}% da meta`))
    expect(text(card)).toContain(sp(`Faltam 5${NB}000,00${NB}€·dá para 5,0 meses·na Conta poupança`))
    expect(within(card).getByRole('button', { name: FUND.edit })).toBeTruthy()
    await screen.findByRole('list', { name: 'Quanto dura cada origem' })
    expect(rowsOf()[1]).toBe(sp(`Conta poupançafundo4${NB}000,00${NB}€5,0 mesesaté mai 2027`))
  })

  it('a months target reached: «Meta atingida» with its icon, no «Faltam»', async () => {
    vi.spyOn(api, 'emergencyFund').mockResolvedValue({ fund: { target: { kind: 'months', value: 2 }, source: { kind: 'savings' } }, missing: false })
    renderPage()
    const card = await fundCard()
    expect(await within(card).findByText(FUND.reached)).toBeTruthy()
    expect(text(card)).toContain(sp(`de 1${NB}600,00${NB}€ · 2 meses de despesa`))
    expect(text(card)).not.toContain('Faltam')
    expect(text(card)).toContain('dá para 5,0 meses·em todas as poupanças')
    await screen.findByRole('list', { name: 'Quanto dura cada origem' })
    expect(rowsOf()[2]).toMatch(/^Total das poupançasfundo/)
  })

  it('a months target without a forecast: «Sem previsão», the target «por calcular» (ADR-0006, owner decision 13)', async () => {
    vi.spyOn(api, 'timeline').mockResolvedValue(tl(ON_SUMS))
    vi.spyOn(api, 'analytics').mockResolvedValue(an(12, null)) // a year of history, but no forecast
    vi.spyOn(api, 'emergencyFund').mockResolvedValue({ fund: { target: { kind: 'months', value: 6 }, source: { kind: 'available' } }, missing: false })
    renderPage()
    const card = await fundCard()
    expect(await within(card).findByText(FUND.noBasis, { exact: false })).toBeTruthy()
    expect(text(card)).toContain(`Sem previsão. ${FUND.noBasis}`)
    expect(FUND.noBasis).toBe('A meta em meses fica por calcular.')
    expect(text(card)).toContain(sp(`2${NB}000,00${NB}€no Disponível · meta de 6 meses de despesa`))
    expect(within(card).queryByRole('img')).toBeNull()
  })

  it('a fund in one account while /accounts failed: «Tentar novamente», never a balance of 0 (#182 review)', async () => {
    vi.spyOn(api, 'accounts').mockRejectedValue(new Error('valor secreto'))
    vi.spyOn(api, 'emergencyFund').mockResolvedValue({ fund: { target: { kind: 'amount', value: 9000 }, source: { kind: 'account', name: 'Conta poupança' } }, missing: false })
    renderPage()
    const card = await fundCard()
    expect(await within(card).findByRole('button', { name: 'Tentar novamente' })).toBeTruthy()
    expect(within(card).queryByText(/Faltam/)).toBeNull()
    expect(within(card).queryByText(/valor secreto/)).toBeNull()
  })

  it('the account is gone: the warning, and «Escolher onde está» opens the dialog on the source with the error', async () => {
    const user = userEvent.setup()
    vi.spyOn(api, 'emergencyFund').mockResolvedValue({ fund: { target: { kind: 'amount', value: 9000 }, source: { kind: 'account', name: 'Depósito antigo' } }, missing: true })
    renderPage()
    const card = await fundCard()
    expect(await within(card).findByText('A conta «Depósito antigo» já não está disponível para o fundo.')).toBeTruthy()
    expect(within(card).getByText(FUND.pickAnother)).toBeTruthy()
    await user.click(within(card).getByRole('button', { name: FUND.pickSource }))
    const dialog = await screen.findByRole('dialog', { name: FUND.dialogEdit })
    const select = within(dialog).getByRole('combobox', { name: 'Onde está o fundo' }) as HTMLSelectElement
    expect(select.value).toBe('')
    expect(within(dialog).getByText('A conta «Depósito antigo» já não está disponível para o fundo. Escolhe outra.')).toBeTruthy()
    expect(select.getAttribute('aria-invalid')).toBe('true')
    expect(within(dialog).getByRole('button', { name: 'Guardar fundo' }).hasAttribute('disabled')).toBe(true)
  })

  it('define: months by default, the hint with the forecast, the sources in groups with today\'s values; one write and its toast', async () => {
    const user = userEvent.setup()
    const notify = vi.fn()
    const fund = vi.spyOn(api, 'emergencyFund').mockResolvedValue(NO_FUND)
    const set = vi.spyOn(api, 'setEmergencyFund').mockImplementation(async (_ws, body) => {
      fund.mockResolvedValue({ fund: body, missing: false })
      return { recalculated: 0, backup: 'b', fund: body, missing: false }
    })
    renderPage(<AutonomyPage ws="w1" meta={meta} go={vi.fn()} notify={notify} />)
    await user.click(await within(await fundCard()).findByRole('button', { name: FUND.define }))
    const dialog = await screen.findByRole('dialog', { name: FUND.define })
    expect(within(dialog).getByRole('radio', { name: 'Meses de despesa' }).getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(within(dialog).getByRole('radio', { name: 'Meses de despesa' }))
    expect(text(dialog)).toContain(sp(`6 × 800,00${NB}€ (despesa prevista) = 4${NB}800,00${NB}€. A meta acompanha a despesa prevista.`))
    const select = within(dialog).getByRole('combobox', { name: 'Onde está o fundo' }) as HTMLSelectElement
    expect([...select.querySelectorAll('optgroup')].map((g) => g.label)).toEqual(['Conta principal', 'Todas as contas de um tipo', 'Poupanças', 'Investimentos'])
    expect(select.value).toBe('savings')
    expect(text(dialog)).toContain(sp(`Hoje: 4${NB}000,00${NB}€`))
    await user.selectOptions(select, 'account|Fundo global')
    await user.clear(within(dialog).getByRole('textbox', { name: 'Meses de despesa' }))
    await user.type(within(dialog).getByRole('textbox', { name: 'Meses de despesa' }), '3')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar fundo' }))
    expect(set).toHaveBeenCalledTimes(1)
    expect(set).toHaveBeenCalledWith('w1', { target: { kind: 'months', value: 3 }, source: { kind: 'account', name: 'Fundo global' } })
    await waitFor(() => expect(notify).toHaveBeenCalledWith(FUND.saved))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const edit = await within(await fundCard()).findByRole('button', { name: FUND.edit })
    await waitFor(() => expect(document.activeElement).toBe(edit))
  })

  it('edit: the amount, its hint in months; out-of-range months refused before writing', async () => {
    const user = userEvent.setup()
    vi.spyOn(api, 'emergencyFund').mockResolvedValue({ fund: { target: { kind: 'amount', value: 9000 }, source: { kind: 'available' } }, missing: false })
    const set = vi.spyOn(api, 'setEmergencyFund')
    renderPage()
    await user.click(await within(await fundCard()).findByRole('button', { name: FUND.edit }))
    const dialog = await screen.findByRole('dialog', { name: FUND.dialogEdit })
    expect(within(dialog).getByRole('radio', { name: 'Valor' }).getAttribute('aria-checked')).toBe('true')
    expect(sp((within(dialog).getByRole('textbox', { name: 'Valor da meta' }) as HTMLInputElement).value)).toBe(sp(`9${NB}000,00`))
    expect(text(dialog)).toContain(sp(`Dá para 11,3 meses ao ritmo de 800,00${NB}€ por mês (despesa prevista).`))
    await user.click(within(dialog).getByRole('radio', { name: 'Meses de despesa' }))
    const months = within(dialog).getByRole('textbox', { name: 'Meses de despesa' })
    await user.clear(months)
    await user.type(months, '61')
    expect(within(dialog).getByText('Escolhe um número de 1 a 60.')).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: 'Guardar fundo' }).hasAttribute('disabled')).toBe(true)
    await user.keyboard('{Enter}')
    expect(set).not.toHaveBeenCalled()
  })

  it('remove: asks first (never a native dialog), then one write, its toast, and the focus on «Definir…»', async () => {
    const user = userEvent.setup()
    const notify = vi.fn()
    const fund = vi.spyOn(api, 'emergencyFund').mockResolvedValue({ fund: { target: { kind: 'months', value: 6 }, source: { kind: 'savings' } }, missing: false })
    const remove = vi.spyOn(api, 'removeEmergencyFund').mockImplementation(async () => {
      fund.mockResolvedValue(NO_FUND)
      return { recalculated: 0, backup: 'b', fund: null, missing: false }
    })
    renderPage(<AutonomyPage ws="w1" meta={meta} go={vi.fn()} notify={notify} />)
    await user.click(await within(await fundCard()).findByRole('button', { name: FUND.edit }))
    const dialog = await screen.findByRole('dialog', { name: FUND.dialogEdit })
    await user.click(within(dialog).getByRole('button', { name: 'Remover fundo' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Remover o fundo de emergência?' })
    expect(confirm.textContent).toContain('O dinheiro fica onde está. Só deixas de acompanhar a meta. Podes desfazer logo a seguir.')
    expect(remove).not.toHaveBeenCalled()
    await user.click(within(confirm).getByRole('button', { name: 'Remover fundo' }))
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(notify).toHaveBeenCalledWith(FUND.removed))
    const define = await within(await fundCard()).findByRole('button', { name: FUND.define })
    await waitFor(() => expect(document.activeElement).toBe(define))
  })
})
