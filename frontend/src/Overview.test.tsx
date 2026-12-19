import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type Analytics, type AnalyticsMonth, type ExpensesDetail, type Goal, type Meta, type SavingsRule, type Summary, type Timeline, type TimelineRow } from './api'
import { setMotionPref } from './motion'
import { NetWorthDetail, OverviewGeneral } from './Overview'

// invented data only
const NB = '\u00a0'
/** Testing Library normalises whitespace (NBSP too) in the text it searches: match with plain spaces. */
const sp = (t: string) => t.replace(/\u00a0/g, ' ')
const TODAY = '2026-12-17'
const ws = { id: 'w1', name: 'Casa', created_at: '', updated_at: '', original_filename: null, settings: {} }
const meta = { workspace: ws, years: [2025, 2026], tabs: [], people: ['Ana', 'Bruno'], today: TODAY, salary_mode: 'bruto' } as Meta

/** 24 months of 2025–2026. December has a forecast of its own (`forecast`, not the registered 2 000 €): 561,67 €, the
 *  Sumário's rule over Dec 2025..Nov 2026 of an() (Renda 500 + Cafés 740 / 12), so its categories add up to it; null:
 *  no forecast in the file. */
function tl(forecast: number | null = 561.67): Timeline {
  const rows: TimelineRow[] = []
  for (let i = 0; i < 24; i++) {
    const y = 2025 + Math.floor(i / 12), m = (i % 12) + 1
    rows.push({ year: y, month: m, is_future: false, event: null, income: 3000, expenses: 2000, expenses_forecast: i === 23 ? forecast : null, balance: null,
      savings: 5000, investments: 1000, available: 2000 + 100 * i, other_accounts: null, total: 40000 + 1000 * i, total_forecast: null })
  }
  return { today: TODAY, rows, sheet_end: { year: 2026, month: 12 }, projection: { until: null, income_growth: 0, expense_growth: 0, return_savings: 0, return_investments: 0 } }
}
const am = (year: number, month: number, byCat: Record<string, number>): AnalyticsMonth => {
  const reg = Object.values(byCat).reduce((s, v) => s + v, 0)
  return { year, month, is_future: false, is_current: year === 2026 && month === 12, income: 0, income_forecast: 0, income_expected: 0, pending: 0,
    by_person: {}, other_income: 0, other_by_category: {}, expenses: reg, expenses_regular: reg, expenses_temporary: 0, expenses_projected: reg,
    expenses_forecast_avg: null, by_category: byCat, net_worth: null, savings: null, investments: null, available: null, event: null }
}
function an(): Analytics {
  const months: AnalyticsMonth[] = []
  for (let m = 1; m <= 11; m++) months.push(am(2026, m, { 'regular|Renda': 500, 'regular|Cafés': 40 + (m % 2) * 40 }))
  months.unshift(am(2025, 12, { 'regular|Renda': 500, 'regular|Cafés': 60 }))
  months.push(am(2026, 12, { 'regular|Renda': 500, 'regular|Cafés': 150 }))
  return { today: TODAY, people: ['Ana', 'Bruno'], other_categories: [], months,
    categories: [{ key: 'regular|Renda', section: 'regular', group: 'Casa', category: 'Renda' }, { key: 'regular|Cafés', section: 'regular', group: 'Lazer', category: 'Cafés' }] }
}
const summary = {
  year: 2026, people: ['Ana', 'Bruno'], months: [{ month: 12, income_by_person: { Ana: 1800, Bruno: 0 }, income_by_person_expected: { Ana: 1800, Bruno: 1400 },
    other_income: 0, income: 1800, income_expected: 3200, pending: 1400 }], totals: { pending: 1400 },
} as unknown as Summary
const goal = (row: number, name: string, value: number, target: string): Goal => ({
  row, name, value, date: target, target_date: target, precision: 'mes', metric: 'total', metric_label: 'Património', note: null,
  current: null, progress: null, projected: null, beyond_projection: false, months_left: 0, missing: null, monthly_needed: null,
  status: 'no_caminho', created: null, tracking: null,
})
const expenses = { year: 2026, tab: 'Despesas 26', rows: [
  { section: 'regular', group: 'Lazer', category: 'Cafés', total: 0, months: { 12: { amount: 150, items: [{ expr: '', amount: 150, note: 'Pastelaria' }] } } },
] } as unknown as ExpensesDetail

/** The amount (its accessible text) of the figure labelled `label` on the month card. */
function figure(card: HTMLElement, label: string): string {
  const block = [...card.querySelectorAll('.dash-month__label')].find((l) => l.textContent === label)!.parentElement!
  return sp(block.querySelector('.ui-money .sr-only')?.textContent ?? '')
}

/** The Disponível's limit (#216), invented. */
const rule = (limit: number | null): SavingsRule => ({
  configurable: true, limit, legacy: false, from: { year: 2026, month: 12 }, past_transfers: [], dropped_count: 0, accounts_enabled: false, savings_accounts: [],
})

function renderPage(node = <OverviewGeneral ws="w1" meta={meta} go={vi.fn()} />) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>)
}

describe('Visão geral › Geral (#197)', () => {
  beforeEach(() => {
    localStorage.clear()
    setMotionPref('reduced') // the numbers show their value at once (no count-up)
    vi.spyOn(api, 'timeline').mockResolvedValue(tl())
    vi.spyOn(api, 'analytics').mockResolvedValue(an())
    vi.spyOn(api, 'summary').mockResolvedValue(summary)
    vi.spyOn(api, 'goals').mockResolvedValue({ goals: [goal(1, 'Carro', 30000, '2030-06-01'), goal(2, 'Viagem', 200000, '2027-03-01')] })
    vi.spyOn(api, 'expenses').mockResolvedValue(expenses)
    // no accounts sheet: Autonomia splits by the Sumário's totals
    vi.spyOn(api, 'accounts').mockResolvedValue({ enabled: false, types: [], accounts: [], movements: [], buckets: [], balances: {}, main: [], today: '2026-12-15' })
    vi.spyOn(api, 'savingsRule').mockResolvedValue(rule(null))
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('top row: Disponível with its change this month, Património with 12 months, the month with its state in words', async () => {
    renderPage()
    const disp = await screen.findByRole('region', { name: 'Disponível agora' })
    expect((await within(disp).findAllByText(sp(`4${NB}300,00${NB}€`))).length).toBeGreaterThan(0)
    expect(within(disp).getByText(sp(`+100,00${NB}€ desde o início do mês`))).toBeTruthy()
    const nw = screen.getByRole('region', { name: 'Património' })
    expect(within(nw).getAllByText(sp(`63${NB}000,00${NB}€`))[0]).toBeTruthy()
    expect(within(nw).getByText(sp(`+12${NB}000,00${NB}€ em 12 meses`))).toBeTruthy()
    // the four totals of the Sumário as a ring, with a legend (name and share) (#201)
    // no table toggle (owner, 2026-12-18): the legend carries the values
    expect(within(nw).queryByRole('button', { name: 'Ver como tabela' })).toBeNull()
    const legend = within(nw).getByRole('list', { name: 'Onde está o património' })
    expect(within(legend).getAllByRole('listitem').map((li) => sp(li.textContent ?? ''))).toEqual([
      sp(`Poupanças5${NB}000,00${NB}€48,5%`), sp(`Disponível4${NB}300,00${NB}€41,7%`), sp(`Investimentos1${NB}000,00${NB}€9,7%`),
    ])
    expect(within(nw).getByRole('link', { name: 'Ver evolução' }).getAttribute('href')).toBe('#dashboard/patrimonio')
    const month = await screen.findByRole('region', { name: 'Despesas mensais' })
    expect(await within(month).findByText(sp(`88,33${NB}€ acima do previsto`))).toBeTruthy()
    expect(within(month).getByRole('img', { name: `Total: 650,00${NB}€, face ao previsto de 561,67${NB}€` })).toBeTruthy()
    expect(within(month).getByText(sp(`Total face ao previsto de 561,67${NB}€`))).toBeTruthy()
    expect(within(month).getByText(/^\+ 0,00.€ de despesas extraordinárias$/)).toBeTruthy()
    expect(within(month).getByRole('button', { name: 'Cafés' })).toBeTruthy()
    // no extraordinary spending: the same two figures (nothing moves), the total equal to the regulars
    expect(figure(month, 'Despesas regulares')).toBe(sp(`650,00${NB}€`))
    expect(figure(month, 'Total')).toBe(sp(`650,00${NB}€`))
    // the names chosen by the owner: never «Total do mês», «Despesa habitual» nor «Despesa total»; no «habitual» left
    // (ADR-0006 decision 13)
    expect(within(month).queryByText(/Total do mês|Despesa habitual|Despesa total/)).toBeNull()
    expect(month.textContent).not.toMatch(/habitual/)
    // above the forecast, a category past the threshold: a row with «acima», its name a button to its panel
    const movers = within(month).getByRole('list', { name: 'Categorias mais afastadas do previsto' })
    expect(within(movers).getAllByText('acima').length).toBeGreaterThan(0)
    expect(within(month).getAllByRole('listitem').length).toBeGreaterThan(0)
    // above the forecast: no «o mês ainda não acabou» on the card (always in the panel)
    expect(within(month).queryByText(/O mês ainda não acabou/)).toBeNull()
  })

  it('the Disponível above its limit (#216): the alert with an icon takes the change\'s place; at or below it, no alert', async () => {
    vi.mocked(api.savingsRule).mockResolvedValue(rule(4000))
    renderPage()
    const disp = await screen.findByRole('region', { name: 'Disponível agora' })
    const alert = await within(disp).findByText(sp(`Tens 300,00${NB}€ acima do limite de 4${NB}000,00${NB}€ no Disponível. Podes passar para a poupança.`))
    expect(alert.closest('.dash-limit')!.querySelector('.ui-icon')).toBeTruthy()
    expect(within(disp).queryByText(sp(`+100,00${NB}€ desde o início do mês`))).toBeNull()
  })

  it('the old automatic transfer still on (#216 review): no alert, even above the limit', async () => {
    vi.mocked(api.savingsRule).mockResolvedValue({ ...rule(4000), legacy: true })
    renderPage()
    const disp = await screen.findByRole('region', { name: 'Disponível agora' })
    expect(await within(disp).findByText(sp(`+100,00${NB}€ desde o início do mês`))).toBeTruthy()
    await waitFor(() => expect(api.savingsRule).toHaveBeenCalled())
    expect(within(disp).queryByText(/acima do limite/)).toBeNull()
  })

  it('the Disponível at its limit (#216): no alert, the change since the start of the month', async () => {
    vi.mocked(api.savingsRule).mockResolvedValue(rule(4300))
    renderPage()
    const disp = await screen.findByRole('region', { name: 'Disponível agora' })
    expect(await within(disp).findByText(sp(`+100,00${NB}€ desde o início do mês`))).toBeTruthy()
    await waitFor(() => expect(api.savingsRule).toHaveBeenCalled())
    expect(within(disp).queryByText(/acima do limite/)).toBeNull()
  })

  it('bottom row: income per source with its state, every goal (late first), autonomy', async () => {
    renderPage()
    const inc = await screen.findByRole('region', { name: 'Receitas mensais' })
    await within(inc).findByText(sp(`de 3${NB}200,00${NB}€ recebidos`))
    // no aggregate badge any more (#201): only the state of each income
    expect(within(inc).queryByText('Por receber')).toBeNull()
    expect(within(inc).queryByText('Tudo recebido')).toBeNull()
    const sources = within(inc).getByRole('list', { name: 'Receitas de dezembro' })
    expect(within(sources).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      `Ana · vencimentorecebido1${NB}800,00${NB}€`, `Bruno · vencimentopor receber1${NB}400,00${NB}€`,
    ])
    const goals = screen.getByRole('region', { name: 'Objetivos' })
    const items = await within(goals).findAllByRole('button')
    expect(items.map((b) => b.querySelector('.dash-goal__name')?.textContent)).toEqual(['Viagem', 'Carro'])
    const auto = screen.getByRole('region', { name: 'Autonomia' })
    // (4 300 + 5 000 + 1 000 of investments, owner 2026-12-18) / the forecast of 561,67 €
    expect(within(auto).getByText('18 meses')).toBeTruthy()
    // the interval as the spending varies (#201), centred on the forecast: 10 300 € / (561,67 + 19,92) and / (561,67 − 19,92)
    expect(within(auto).getByText('entre 17 e 19 meses')).toBeTruthy()
    expect(within(auto).getByText(', conforme as despesas variam')).toBeTruthy()
    // where the months come from, by account type (owner, 2026-12-18): the Disponível and the savings
    const parts = within(within(auto).getByRole('list', { name: 'De onde vêm os meses' })).getAllByRole('listitem').map((li) => li.textContent)
    expect(parts).toEqual(['Disponível7 meses', 'Poupanças9 meses', 'Investimentos2 meses'])
  })

  it('another forecast (ADR-0006, owner decisions 5 and 9): the month\'s total against it, the Disponível and Autonomia on it', async () => {
    const user = userEvent.setup()
    const t = tl()
    // December forecasts 900 € (a value of its own, not the registered 2 000 €)
    t.rows = t.rows.map((r) => (r.year === 2026 && r.month === 12 ? { ...r, expenses_forecast: 900 } : r))
    vi.spyOn(api, 'timeline').mockResolvedValue(t)
    renderPage()
    const month = await screen.findByRole('region', { name: 'Despesas mensais' })
    // 650 € in total against 900 €: the total is compared, and the box says so
    expect(await within(month).findByText(sp(`250,00${NB}€ abaixo do previsto`))).toBeTruthy()
    expect(within(month).getByText(sp(`Total face ao previsto de 900,00${NB}€`))).toBeTruthy()
    expect(within(month).getByRole('img', { name: /^Total: 650,00.€, face ao previsto de 900,00.€$/ })).toBeTruthy()
    // each category against its own forecast
    expect(within(month).getByRole('list', { name: 'Categorias mais afastadas do previsto' })).toBeTruthy()
    // 4 300 € today + 1 400 € to receive − (900 − 650) € still to spend
    const disp = screen.getByRole('region', { name: 'Disponível agora' })
    expect(within(disp).getByRole('group', { name: /^Disponível previsto no final de dezembro: cerca de 5.450,00.€, mais 1.150,00.€ do que hoje$/ })).toBeTruthy()
    await user.click(within(disp).getByRole('button', { name: 'Ver últimos meses' }))
    expect(within(screen.getByRole('dialog', { name: 'Disponível agora' })).getByText(/para chegar à despesa prevista\. A despesa prevista inclui as despesas extraordinárias\.$/)).toBeTruthy()
    await user.keyboard('{Escape}')
    // 10 300 € / 900 € = 11 months; the interval around 900 € does not change the whole months
    const auto = screen.getByRole('region', { name: 'Autonomia' })
    expect(within(auto).getByText('11 meses')).toBeTruthy()
    expect(within(auto).getByText('Não muda com a variação das despesas.')).toBeTruthy()
  })

  it('Disponível: the end of the month, with the pending incomes and the spending still missing (#201, decision 5)', async () => {
    const user = userEvent.setup()
    renderPage()
    const disp = await screen.findByRole('region', { name: 'Disponível agora' })
    // 4 300 € today + 1 400 € still to receive − 0 € (650 € spent, past the forecast of 561,67 €)
    const end = await within(disp).findByRole('group', { name: /^Disponível previsto no final de dezembro: cerca de 5.700,00.€, mais 1.400,00.€ do que hoje$/ })
    expect(within(end).getByText(sp(`Previsão de 5${NB}700,00${NB}€ no final de dezembro`))).toBeTruthy()
    expect(within(end).getByText(sp(`mais 1${NB}400,00${NB}€ do que hoje`))).toBeTruthy()
    // no new count-up: the forecast is plain text
    expect(end.querySelector('.ui-money')).toBeNull()
    expect(within(disp).queryByText(/Saldo previsto/)).toBeNull()
    await user.click(within(disp).getByRole('button', { name: 'Ver últimos meses' }))
    const panel = screen.getByRole('dialog', { name: 'Disponível agora' })
    expect(within(panel).getByText(/^Previsão no final do mês: o Disponível de hoje, mais as receitas por receber, menos o que falta do total das despesas do mês para chegar à despesa prevista\. A despesa prevista inclui as despesas extraordinárias\.$/)).toBeTruthy()
  })

  it('no forecast in the file (ADR-0006, owner decision 13): «Sem previsão» on the Disponível, the month and Autonomia, no other estimate', async () => {
    const user = userEvent.setup()
    // twelve months of history, but no month the Sumário still forecasts
    vi.spyOn(api, 'timeline').mockResolvedValue(tl(null))
    renderPage()
    const disp = await screen.findByRole('region', { name: 'Disponível agora' })
    const end = await within(disp).findByRole('group', { name: 'Disponível previsto no final de dezembro: sem previsão' })
    expect(within(end).getByText('Sem previsão para o final de dezembro')).toBeTruthy()
    expect(within(end).getByText('Ainda não há despesa prevista.')).toBeTruthy()
    // Despesas mensais: the figures, «Sem previsão» and why; no bar, no rows, no other reference
    const month = screen.getByRole('region', { name: 'Despesas mensais' })
    expect(within(month).getByText('Sem previsão')).toBeTruthy()
    expect(within(month).getByText('Ainda não há despesa prevista para comparar.')).toBeTruthy()
    expect(within(month).getByText('Total face ao previsto')).toBeTruthy()
    expect(within(month).queryByRole('img')).toBeNull()
    expect(within(month).queryByRole('list')).toBeNull()
    expect(figure(month, 'Total')).toBe(sp(`650,00${NB}€`))
    expect(month.textContent).not.toMatch(/habitual|acima|abaixo|Dentro/)
    // Autonomia: «Sem previsão» and why; no months, no interval, no ring
    const auto = screen.getByRole('region', { name: 'Autonomia' })
    expect(within(auto).getByText('Sem previsão')).toBeTruthy()
    expect(within(auto).getByText('Ainda não há despesa prevista para contar os meses.')).toBeTruthy()
    expect(within(auto).queryByText(/meses?$/)).toBeNull()
    expect(within(auto).queryByText(/^entre/)).toBeNull()
    expect(within(auto).queryByRole('list')).toBeNull()
    // the Disponível panel says there is none
    await user.click(within(disp).getByRole('button', { name: 'Ver últimos meses' }))
    expect(within(screen.getByRole('dialog', { name: 'Disponível agora' })).getByText('Sem previsão para o final do mês: ainda não há despesa prevista.')).toBeTruthy()
    await user.keyboard('{Escape}')
    // the month panel: what was spent, without the «Previsto» column; the category panel: «sem previsão»
    await user.click(within(month).getByRole('button', { name: 'Ver categorias e últimas despesas' }))
    const panel = screen.getByRole('dialog', { name: 'Dezembro até agora' })
    expect(within(panel).getByText(/^Ainda não há despesa prevista para comparar\. O mês ainda não acabou/)).toBeTruthy()
    const cats = within(panel).getByRole('table', { name: 'Categorias do mês' })
    expect(within(cats).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Categoria', 'Gasto'])
    expect(panel.textContent).not.toMatch(/habitual|Previsto/)
  })

  it('Objetivos without goals: an icon, the sentence and «Adicionar objetivo» to Planear › Objetivos with the form open (#201)', async () => {
    vi.spyOn(api, 'goals').mockResolvedValue({ goals: [] })
    const go = vi.fn()
    renderPage(<OverviewGeneral ws="w1" meta={meta} go={go} />)
    const goals = await screen.findByRole('region', { name: 'Objetivos' })
    expect(await within(goals).findByText('Ainda não há objetivos.')).toBeTruthy()
    const add = within(goals).getByRole('link', { name: 'Adicionar objetivo' })
    expect(add.getAttribute('href')).toBe('#planear/objetivos/novo')
    await userEvent.setup().click(add)
    expect(go).toHaveBeenCalledWith('planear', 'objetivos', null, { intent: 'novo' })
  })

  it('Autonomia with fewer than 6 months of expenses: the note in the interval\'s place', async () => {
    const few = an()
    few.months = few.months.slice(-5) // 4 earlier months and the current one
    vi.spyOn(api, 'analytics').mockResolvedValue(few)
    renderPage()
    const auto = await screen.findByRole('region', { name: 'Autonomia' })
    expect(await within(auto).findByText('Ainda não há 6 meses de despesas para mostrar a variação.')).toBeTruthy()
    expect(within(auto).queryByText(/^entre/)).toBeNull()
  })

  it('below the forecast (owner, 2026-12-18): the gap in euros, the category furthest below, no month-not-over note on the card', async () => {
    const low = an()
    low.months[low.months.length - 1] = am(2026, 12, { 'regular|Renda': 200 })
    vi.spyOn(api, 'analytics').mockResolvedValue(low)
    renderPage()
    const month = await screen.findByRole('region', { name: 'Despesas mensais' })
    expect(await within(month).findByText(sp(`361,67${NB}€ abaixo do previsto`))).toBeTruthy()
    expect(within(within(month).getByRole('list', { name: 'Categorias mais afastadas do previsto' })).getAllByText('abaixo').length).toBeGreaterThan(0)
    expect(within(month).queryByText(/O mês ainda não acabou/)).toBeNull()
  })

  it('extraordinary categories (#200): a line on the card, their own group in the panel, their expenses listed', async () => {
    const user = userEvent.setup()
    const a = an()
    a.categories.push({ key: 'temporaria|Obras', section: 'temporaria', group: 'Despesas temporárias', category: 'Obras' })
    const dec = a.months[a.months.length - 1]
    dec.by_category['temporaria|Obras'] = 1234.56
    dec.expenses_temporary = 1234.56
    vi.spyOn(api, 'analytics').mockResolvedValue(a)
    vi.spyOn(api, 'expenses').mockResolvedValue({ ...expenses, rows: [...expenses.rows,
      { section: 'temporaria', group: 'Despesas temporárias', category: 'Obras', total: 1234.56, months: { 12: { amount: 1234.56, items: [{ expr: '', amount: 1234.56, note: 'Cozinha' }] } } },
    ] } as unknown as ExpensesDetail)
    renderPage()
    const month = await screen.findByRole('region', { name: 'Despesas mensais' })
    // the total = regular + extraordinary, same size as the regulars; the state and the bar are of the total
    expect(await within(month).findByText(sp(`1${NB}322,89${NB}€ acima do previsto`))).toBeTruthy()
    expect(figure(month, 'Total')).toBe(sp(`1${NB}884,56${NB}€`))
    expect(figure(month, 'Despesas regulares')).toBe(sp(`650,00${NB}€`))
    expect(within(month).getByText(sp(`+ 1${NB}234,56${NB}€ de despesas extraordinárias`))).toBeTruthy()
    expect(within(month).getByRole('img', { name: `Total: 1${NB}884,56${NB}€, face ao previsto de 561,67${NB}€` })).toBeTruthy()
    // the extraordinary category is never among the rows, only regular ones (owner, 2026-12-18, #211)
    expect(within(month).queryByRole('button', { name: 'Obras' })).toBeNull()
    // the two figures share one style (MoneyDisplay, the same classes)
    const nums = month.querySelectorAll('.dash-month .dash-num')
    expect(nums).toHaveLength(2)
    expect(nums[0].className).toBe(nums[1].className)
    await user.click(within(month).getByRole('button', { name: 'Ver categorias e últimas despesas' }))
    const panel = screen.getByRole('dialog', { name: 'Dezembro até agora' })
    expect(within(panel).getByRole('heading', { name: 'Extraordinárias' })).toBeTruthy()
    expect(within(panel).queryByText('Ficam fora das médias.')).toBeNull()
    const total = within(panel).getByRole('table', { name: 'Resumo do mês' })
    expect(within(total).getAllByRole('row').map((r) => sp(r.textContent ?? ''))).toEqual([
      sp(`Despesas regulares650,00${NB}€`), sp(`Extraordinárias1${NB}234,56${NB}€`), sp(`Total1${NB}884,56${NB}€`),
    ])
    // in the forecast like the others (ADR-0006 decision 13), in their own table
    const extra = within(panel).getByRole('table', { name: 'Categorias extraordinárias do mês' })
    expect(within(extra).getAllByRole('row').map((r) => sp(r.textContent ?? ''))).toEqual([
      'CategoriaGastoPrevistoDiferença', sp(`Obras1${NB}234,56${NB}€0,00${NB}€+1${NB}234,56${NB}€`),
      sp(`Total das extraordinárias1${NB}234,56${NB}€0,00${NB}€+1${NB}234,56${NB}€`),
    ])
    expect(within(within(panel).getByRole('table', { name: 'Categorias do mês face ao previsto' })).queryByText('Obras')).toBeNull()
    expect(await within(panel).findByText('Cozinha')).toBeTruthy()
    expect(within(panel).getByText(/· extraordinária/)).toBeTruthy()
  })

  it('removed from Geral: rings, «Desde o início», «Por ano», the big net-worth chart', async () => {
    renderPage()
    await screen.findByRole('region', { name: 'Disponível agora' })
    for (const gone of [/Desde o início/, /^Por ano$/, /Onde está/, /^Por conta$/, /Últimos 12 meses/]) expect(screen.queryByText(gone)).toBeNull()
    expect(document.querySelector('figure.chart-frame')).toBeNull()
  })

  it('«Ver categorias e últimas despesas» opens the non-modal side panel; Esc closes it and gives the focus back', async () => {
    const user = userEvent.setup()
    renderPage()
    const open = await screen.findByRole('button', { name: 'Ver categorias e últimas despesas' })
    await user.click(open)
    const panel = screen.getByRole('dialog', { name: 'Dezembro até agora' })
    expect(open.getAttribute('aria-expanded')).toBe('true')
    expect(within(panel).getByRole('rowheader', { name: 'Cafés' })).toBeTruthy()
    // each category against its own forecast: the «Previsto» column (ADR-0006 decision 13); the regular ones add up to it
    const cats = within(panel).getByRole('table', { name: 'Categorias do mês face ao previsto' })
    expect(within(cats).getAllByRole('row').map((r) => sp(r.textContent ?? ''))).toEqual([
      'CategoriaGastoPrevistoDiferença', sp(`Cafés150,00${NB}€61,67${NB}€+88,33${NB}€`), sp(`Renda500,00${NB}€500,00${NB}€0,00${NB}€`),
    ])
    expect(within(panel).getByText(/^Categorias face ao previsto\. O mês ainda não acabou/)).toBeTruthy()
    expect(panel.textContent).not.toMatch(/habitual/)
    // no extraordinary spending this month: no «Extraordinárias» group; the total is the regular one
    expect(within(panel).queryByRole('heading', { name: 'Extraordinárias' })).toBeNull()
    expect(within(within(panel).getByRole('table', { name: 'Resumo do mês' })).getAllByRole('row')).toHaveLength(2)
    expect(await within(panel).findByText('Pastelaria')).toBeTruthy()
    expect(within(panel).getByText(/O mês ainda não acabou e pode haver despesas por registar\./)).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(open)
  })

  it('«Últimas despesas» (#189): the dated ones newest first with the day, the undated ones apart', async () => {
    const user = userEvent.setup()
    vi.spyOn(api, 'expenses').mockResolvedValue({ ...expenses, rows: [
      { section: 'regular', group: 'Lazer', category: 'Cafés', total: 0, months: { 12: { amount: 150, items: [
        { expr: '', amount: 50, note: 'Pastelaria', date: null },
        { expr: '', amount: 40, note: 'Esplanada', date: '2026-12-03' },
        { expr: '', amount: 60, note: 'Bolos', date: '2026-12-11' },
      ] } } },
    ] } as unknown as ExpensesDetail)
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Ver categorias e últimas despesas' }))
    const panel = screen.getByRole('dialog', { name: 'Dezembro até agora' })
    expect(await within(panel).findByRole('heading', { name: 'Últimas despesas' })).toBeTruthy()
    const lists = panel.querySelectorAll('.dash-panel-list')
    expect([...lists[0].querySelectorAll('li')].map((li) => sp(li.textContent ?? ''))).toEqual([
      sp(`11 dezBolos · Cafés60,00${NB}€`), sp(`3 dezEsplanada · Cafés40,00${NB}€`)])
    expect(within(panel).getByRole('heading', { name: 'Sem data' })).toBeTruthy()
    expect(within(lists[1] as HTMLElement).getByText('Pastelaria')).toBeTruthy()
  })

  it('a goal opens its detail in the panel; the category of the sentence opens its 12 months', async () => {
    const user = userEvent.setup()
    renderPage()
    const goals = await screen.findByRole('region', { name: 'Objetivos' })
    await user.click((await within(goals).findAllByRole('button'))[0])
    const panel = screen.getByRole('dialog', { name: 'Viagem' })
    expect(within(panel).getByText('Falta')).toBeTruthy()
    expect(within(panel).getByText('Precisas de pôr')).toBeTruthy()
    expect(within(panel).getByText('Com base em')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cafés' }))
    // one panel at a time: the category replaces the goal
    expect(screen.queryByRole('dialog', { name: 'Viagem' })).toBeNull()
    const cat = screen.getByRole('dialog', { name: 'Cafés' })
    expect(within(cat).getByText(sp(`Últimos 12 meses · previsto 61,67${NB}€ por mês`))).toBeTruthy()
  })

  it('1 January before the year is prepared, with the app\'s projection in January: real months only; Autonomia without a forecast', async () => {
    const t = tl()
    t.today = '2027-01-01'
    // the projection after the end of the file (projection.extend): never a figure of the overview
    t.rows.push({ ...t.rows.at(-1)!, year: 2027, month: 1, is_future: true, extrapolated: true, available: 999999, total: 999999, savings: 999999 })
    vi.spyOn(api, 'timeline').mockResolvedValue(t)
    vi.spyOn(api, 'analytics').mockResolvedValue({ ...an(), today: '2027-01-01' })
    renderPage(<OverviewGeneral ws="w1" meta={{ ...meta, today: '2027-01-01', years: [2025, 2026] }} go={vi.fn()} />)
    expect(await screen.findByText('2027 ainda não está preparado.')).toBeTruthy()
    expect(api.summary).not.toHaveBeenCalled()
    const disp = screen.getByRole('region', { name: 'Disponível agora' })
    expect((await within(disp).findAllByText(sp(`4${NB}300,00${NB}€`))).length).toBeGreaterThan(0)
    expect(within(disp).getByText('Valor de dezembro de 2026.')).toBeTruthy()
    expect(screen.queryByText(/999/)).toBeNull()
    // no January in the file: the month card says so; no forecast of January, so Autonomia has none (never the mean of
    // 2026 instead: ADR-0006 decision 13)
    const month = screen.getByRole('region', { name: 'Despesas mensais' })
    expect(within(month).getByText('Ainda não há despesas registadas em janeiro.')).toBeTruthy()
    const auto = screen.getByRole('region', { name: 'Autonomia' })
    expect(within(auto).getByText('Sem previsão')).toBeTruthy()
    expect(within(auto).queryByText('18 meses')).toBeNull()
    expect(within(auto).queryByText(/^Sem receitas/)).toBeNull()
  })

  it('a failed answer: a short message and «Tentar novamente», never the error text', async () => {
    vi.spyOn(api, 'timeline').mockRejectedValue(new Error('valor secreto 123'))
    renderPage()
    const disp = await screen.findByRole('region', { name: 'Disponível agora' })
    expect(await within(disp).findByRole('alert')).toBeTruthy()
    expect(within(disp).getByRole('button', { name: 'Tentar novamente' })).toBeTruthy()
    expect(screen.queryByText(/valor secreto/)).toBeNull()
  })
})

describe('Evolução do património (#dashboard/patrimonio)', () => {
  beforeEach(() => {
    setMotionPref('reduced')
    vi.spyOn(api, 'timeline').mockResolvedValue(tl())
    vi.spyOn(api, 'goals').mockResolvedValue({ goals: [] })
    vi.spyOn(api, 'summary').mockResolvedValue(summary)
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('the chart with its table toggle, and each year', async () => {
    renderPage(<NetWorthDetail ws="w1" go={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('figure', { name: 'Evolução do património' })).toBeTruthy())
    expect(screen.getByRole('heading', { name: 'Cada ano' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Ver como tabela' }).length).toBeGreaterThan(0)
  })
})
