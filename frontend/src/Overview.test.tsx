import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type Analytics, type AnalyticsMonth, type ExpensesDetail, type Goal, type Meta, type Summary, type Timeline, type TimelineRow } from './api'
import { setMotionPref } from './motion'
import { NetWorthDetail, OverviewGeneral } from './Overview'

// invented data only
const NB = '\u00a0'
/** Testing Library normalises whitespace (NBSP too) in the text it searches: match with plain spaces. */
const sp = (t: string) => t.replace(/\u00a0/g, ' ')
const TODAY = '2026-12-17'
const ws = { id: 'w1', name: 'Casa', created_at: '', updated_at: '', original_filename: null, settings: {} }
const meta = { workspace: ws, years: [2025, 2026], tabs: [], people: ['Ana', 'Bruno'], today: TODAY, salary_mode: 'bruto' } as Meta

function tl(): Timeline {
  const rows: TimelineRow[] = []
  for (let i = 0; i < 24; i++) {
    const y = 2025 + Math.floor(i / 12), m = (i % 12) + 1
    rows.push({ year: y, month: m, is_future: false, event: null, income: 3000, expenses: 2000, expenses_forecast: null, balance: null,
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
    expect(within(nw).getByRole('img', { name: /^Património de dez 2025 a dez 2026/ })).toBeTruthy()
    expect(within(nw).getByRole('link', { name: 'Ver evolução' }).getAttribute('href')).toBe('#dashboard/patrimonio')
    const month = await screen.findByRole('region', { name: 'Dezembro até agora' })
    await within(month).findByText('Acima do habitual')
    expect(within(month).getByRole('img', { name: /^Despesas regulares: 650,00.€, face ao mês habitual de 5\d\d,\d\d.€$/ })).toBeTruthy()
    expect(within(month).getByText(/^Regulares face ao mês habitual de 5\d\d,\d\d.€$/)).toBeTruthy()
    expect(within(month).getByText(/^\+ 0,00.€ de extraordinárias$/)).toBeTruthy()
    expect(within(month).getByRole('button', { name: 'Cafés' })).toBeTruthy()
    // no extraordinary spending: the same two figures (nothing moves), the total equal to the regulars
    expect(figure(month, 'Despesas regulares')).toBe(sp(`650,00${NB}€`))
    expect(figure(month, 'Total')).toBe(sp(`650,00${NB}€`))
    // the names chosen by the owner: never «Total do mês», «Despesa habitual» nor «Despesa total»
    expect(within(month).queryByText(/Total do mês|Despesa habitual|Despesa total/)).toBeNull()
    // above the habitual, a category past the threshold: the sentence in the explanation place
    expect(within(month).getByText(/^Mais do que o habitual:/)).toBeTruthy()
    // above the habitual: no «o mês ainda não acabou» on the card (always in the panel)
    expect(within(month).queryByText(/O mês ainda não acabou/)).toBeNull()
  })

  it('bottom row: income per source with its state, every goal (late first), autonomy', async () => {
    renderPage()
    const inc = await screen.findByRole('region', { name: 'Receitas de dezembro' })
    await within(inc).findByText('Por receber')
    const sources = within(inc).getByRole('list', { name: 'Receitas de dezembro' })
    expect(within(sources).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      `Ana · vencimentorecebido1${NB}800,00${NB}€`, `Bruno · vencimentopor receber1${NB}400,00${NB}€`,
    ])
    const goals = screen.getByRole('region', { name: 'Objetivos' })
    const items = await within(goals).findAllByRole('button')
    expect(items.map((b) => b.querySelector('.dash-goal__name')?.textContent)).toEqual(['Viagem', 'Carro'])
    const auto = screen.getByRole('region', { name: 'Autonomia' })
    expect(within(auto).getByText('Sem receitas, dava para')).toBeTruthy()
    // (4 300 + 5 000) / habitual of about 560 €
    expect(within(auto).getByText('16 meses')).toBeTruthy()
  })

  it('the incomplete-month warning: on the card only when the month is below the whole habitual month', async () => {
    const low = an()
    low.months[low.months.length - 1] = am(2026, 12, { 'regular|Renda': 200 })
    vi.spyOn(api, 'analytics').mockResolvedValue(low)
    renderPage()
    const month = await screen.findByRole('region', { name: 'Dezembro até agora' })
    expect(await within(month).findByText('Abaixo do habitual')).toBeTruthy()
    expect(within(month).getByText('O mês ainda não acabou e o mês habitual é um mês completo.')).toBeTruthy()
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
    const month = await screen.findByRole('region', { name: 'Dezembro até agora' })
    // the total = regular + extraordinary, same size as the regulars; the bar and the state stay regular-only
    expect(await within(month).findByText('Acima do habitual')).toBeTruthy()
    expect(figure(month, 'Total')).toBe(sp(`1${NB}884,56${NB}€`))
    expect(figure(month, 'Despesas regulares')).toBe(sp(`650,00${NB}€`))
    expect(within(month).getByText(sp(`+ 1${NB}234,56${NB}€ de extraordinárias`))).toBeTruthy()
    expect(within(month).getByRole('img', { name: /^Despesas regulares: 650,00.€, face ao mês habitual de/ })).toBeTruthy()
    // the two figures share one style (MoneyDisplay, the same classes)
    const nums = month.querySelectorAll('.dash-month .dash-num')
    expect(nums).toHaveLength(2)
    expect(nums[0].className).toBe(nums[1].className)
    await user.click(within(month).getByRole('button', { name: 'Ver categorias e últimas despesas' }))
    const panel = screen.getByRole('complementary', { name: 'Dezembro até agora' })
    expect(within(panel).getByRole('heading', { name: 'Extraordinárias' })).toBeTruthy()
    expect(within(panel).getByText('Ficam fora das médias.')).toBeTruthy()
    const total = within(panel).getByRole('table', { name: 'Resumo do mês' })
    expect(within(total).getAllByRole('row').map((r) => sp(r.textContent ?? ''))).toEqual([
      sp(`Despesas regulares650,00${NB}€`), sp(`Extraordinárias1${NB}234,56${NB}€`), sp(`Total1${NB}884,56${NB}€`),
    ])
    const extra = within(panel).getByRole('table', { name: 'Categorias extraordinárias do mês' })
    expect(within(extra).getByRole('rowheader', { name: 'Obras' })).toBeTruthy()
    // not in the habitual comparison
    expect(within(within(panel).getByRole('table', { name: 'Categorias do mês face ao mês habitual' })).queryByText('Obras')).toBeNull()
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
    const panel = screen.getByRole('complementary', { name: 'Dezembro até agora' })
    expect(open.getAttribute('aria-expanded')).toBe('true')
    expect(within(panel).getByRole('rowheader', { name: 'Cafés' })).toBeTruthy()
    // no extraordinary spending this month: no «Extraordinárias» group; the total is the regular one
    expect(within(panel).queryByRole('heading', { name: 'Extraordinárias' })).toBeNull()
    expect(within(within(panel).getByRole('table', { name: 'Resumo do mês' })).getAllByRole('row')).toHaveLength(2)
    expect(await within(panel).findByText('Pastelaria')).toBeTruthy()
    expect(within(panel).getByText(/O mês ainda não acabou e pode haver despesas por registar\./)).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(document.activeElement).toBe(open)
  })

  it('a goal opens its detail in the panel; the category of the sentence opens its 12 months', async () => {
    const user = userEvent.setup()
    renderPage()
    const goals = await screen.findByRole('region', { name: 'Objetivos' })
    await user.click((await within(goals).findAllByRole('button'))[0])
    const panel = screen.getByRole('complementary', { name: 'Viagem' })
    expect(within(panel).getByText('Falta')).toBeTruthy()
    expect(within(panel).getByText('Precisas de pôr')).toBeTruthy()
    expect(within(panel).getByText('Com base em')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cafés' }))
    // one panel at a time: the category replaces the goal
    expect(screen.queryByRole('complementary', { name: 'Viagem' })).toBeNull()
    expect(screen.getByRole('complementary', { name: 'Cafés' })).toBeTruthy()
  })

  it('1 January before the year is prepared, with the app\'s projection in January: real months only; Autonomia still there', async () => {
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
    // no January in the file: the month card says so, Autonomia comes from the 12 months of 2026
    const month = screen.getByRole('region', { name: 'Janeiro até agora' })
    expect(within(month).getByText('Ainda não há despesas registadas em janeiro.')).toBeTruthy()
    const auto = screen.getByRole('region', { name: 'Autonomia' })
    expect(within(auto).getByText('16 meses')).toBeTruthy()
    expect(within(auto).getByText(/^com o Disponível e as poupanças, ao ritmo de/)).toBeTruthy()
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
