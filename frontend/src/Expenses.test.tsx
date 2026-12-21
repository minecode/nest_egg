import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type Analytics, type ExpensesDetail, type Timeline } from './api'
import { ExpensesMonthPage } from './Expenses'
import { ConfirmProvider } from './primitives/Confirm'

// invented data only
const detail = { year: 2026, tab: 'Despesas 26', sheet_totals: {}, rows: [
  { section: 'regular', group: 'Casa', category: 'Super', total: 60, months: { 12: { amount: 60, items: [
    { expr: '10', amount: 10, note: 'Sem dia', date: null },
    { expr: '20', amount: 20, note: 'Feira', date: '2026-12-09' },
    { expr: '30', amount: 30, note: 'Mercado', date: '2026-12-02' },
  ] } } },
] } as unknown as ExpensesDetail

const analytics = { today: '2026-12-17', people: [], other_categories: [], categories: [], months: [] } as Analytics
const timeline = { today: '2026-12-17', rows: [] } as unknown as Timeline

/** The page on December (the current month), with the cell «Super · dezembro» open in its side panel. */
function renderMatrix() {
  vi.spyOn(api, 'analytics').mockResolvedValue(analytics)
  vi.spyOn(api, 'timeline').mockResolvedValue(timeline)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><ExpensesMonthPage d={detail} ws="w1" todayIso="2026-12-17" onDone={() => {}} /></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: /^Super, dezembro: 60,00/ }))
  expect(screen.getByRole('dialog', { name: 'Super · Dezembro de 2026' })).toBeTruthy()
}

describe('Despesas: dates in the cell panel (#189)', () => {
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

  it('dated items by day with «3 dez», the undated ones apart under «Sem data»', () => {
    renderMatrix()
    const lists = document.querySelectorAll('.item-list')
    expect(lists).toHaveLength(2)
    expect([...lists[0].querySelectorAll('li')].map((li) => li.querySelector('.item-date')?.textContent)).toEqual(['2 dez', '9 dez'])
    expect(within(lists[0] as HTMLElement).getAllByText(/Mercado|Feira/).map((n) => n.textContent)).toEqual(['Mercado', 'Feira'])
    expect(screen.getByRole('heading', { name: 'Sem data' })).toBeTruthy()
    expect(within(lists[1] as HTMLElement).getByText('Sem dia')).toBeTruthy()
  })

  it('editing keeps the sheet index; the date goes only when changed, null when cleared', async () => {
    const edit = vi.spyOn(api, 'editExpenseItem').mockResolvedValue({ recalculated: 1, backup: 'b' })
    renderMatrix()
    // «Feira» is shown second but is the sheet's item 1
    const feira = within(screen.getByRole('dialog')).getByText('Feira').closest('li')!
    fireEvent.click(within(feira).getByRole('button', { name: 'Editar' }))
    const date = screen.getByLabelText('Data (opcional)') as HTMLInputElement
    expect(date.value).toBe('2026-12-09')
    expect([date.min, date.max]).toEqual(['2026-12-01', '2026-12-31'])
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await vi.waitFor(() => expect(edit).toHaveBeenCalledTimes(1))
    expect(edit.mock.calls[0][1]).toMatchObject({ index: 1, expected: 20 })
    expect('date' in edit.mock.calls[0][1]).toBe(false)  // untouched: the engine keeps it
  })

  it('clearing the date sends null; adding starts with an empty date', async () => {
    const edit = vi.spyOn(api, 'editExpenseItem').mockResolvedValue({ recalculated: 1, backup: 'b' })
    renderMatrix()
    const mercado = within(screen.getByRole('dialog')).getByText('Mercado').closest('li')!
    fireEvent.click(within(mercado).getByRole('button', { name: 'Editar' }))
    fireEvent.change(screen.getByLabelText('Data (opcional)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await vi.waitFor(() => expect(edit).toHaveBeenCalledTimes(1))
    expect(edit.mock.calls[0][1]).toMatchObject({ index: 2, date: null })
  })

  it('quick add: an empty date limited to the cell\'s month', () => {
    renderMatrix()
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar despesa' }))
    const date = screen.getByLabelText('Data (opcional)') as HTMLInputElement
    expect(date.value).toBe('')
    expect([date.min, date.max]).toEqual(['2026-12-01', '2026-12-31'])
  })
})

describe('Despesas › Mês a mês on the grid (#221)', () => {
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

  it('«Um mês»: the current month by default, ‹ › change the month, and «Ano inteiro» shows the grid', () => {
    vi.spyOn(api, 'analytics').mockResolvedValue(analytics)
    vi.spyOn(api, 'timeline').mockResolvedValue(timeline)
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={qc}><ExpensesMonthPage d={detail} ws="w1" todayIso="2026-12-17" onDone={() => {}} /></QueryClientProvider>)
    expect(screen.getByRole('heading', { name: 'Despesas de dezembro' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Total de dezembro' })).toBeTruthy()
    // the largest first, each with its description
    const largestList = screen.getByRole('list', { name: 'Maiores despesas de dezembro' })
    expect(within(largestList).getAllByRole('button').map((b) => b.getAttribute('aria-label')?.replace(/\u00a0/g, ' ')))
      .toEqual(['Mercado, Super: 30,00 €, 2 dez', 'Feira, Super: 20,00 €, 9 dez', 'Sem dia, Super: 10,00 €'])
    expect(screen.getByRole('button', { name: 'Mês seguinte' }).getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    expect(screen.getByRole('heading', { name: 'Despesas de novembro' })).toBeTruthy()
    expect(screen.getByText('Ainda não há despesas registadas neste mês.')).toBeTruthy()

    fireEvent.click(screen.getByRole('radio', { name: 'Ano inteiro' }))
    const grid = screen.getByRole('table', { name: 'Despesas de 2026 por categoria e por mês' })
    expect(within(grid).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Categoria', ...'jan fev mar abr mai jun jul ago set out nov dez'.split(' '), 'Ano'])
    fireEvent.click(within(grid).getByRole('button', { name: /^Super, dez: 60,00/ }))
    expect(screen.getByRole('dialog', { name: 'Super · Dezembro de 2026' })).toBeTruthy()
  })
})

describe('Despesas: a value written by hand (#229, S4 of ADR-0008)', () => {
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

  it('offers «Transformar em despesa», asks first, and sends the amount shown', async () => {
    vi.spyOn(api, 'analytics').mockResolvedValue(analytics)
    vi.spyOn(api, 'timeline').mockResolvedValue(timeline)
    const replace = vi.spyOn(api, 'replaceExpenseCellWithValue').mockResolvedValue({ recalculated: 1, backup: 'b' })
    const hand = { ...detail, rows: [{ ...detail.rows[0], total: 91.5, months: { 12: { amount: 91.5, items: null } } }] } as unknown as ExpensesDetail
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={qc}><ConfirmProvider>
      <ExpensesMonthPage d={hand} ws="w1" todayIso="2026-12-17" onDone={() => {}} />
    </ConfirmProvider></QueryClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: /^Super, dezembro: 91,50/ }))
    const panel = screen.getByRole('dialog', { name: 'Super · Dezembro de 2026' })
    expect(within(panel).queryByText(/Excel|Google Sheets/)).toBeNull()
    expect(within(panel).queryByRole('button', { name: 'Adicionar despesa' })).toBeNull()
    fireEvent.click(within(panel).getByRole('button', { name: 'Transformar em despesa' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Transformar este valor numa despesa?' })
    expect(replace).not.toHaveBeenCalled()
    fireEvent.click(within(ask).getByRole('button', { name: 'Transformar em despesa' }))
    await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1))
    expect(replace.mock.calls[0]).toEqual(['w1', { year: 2026, month: 12, section: 'regular', category: 'Super', expected: 91.5 }])
  })
})
