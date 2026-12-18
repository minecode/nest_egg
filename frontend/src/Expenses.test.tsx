import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type ExpensesDetail } from './api'
import { ExpensesMatrix } from './Expenses'

// invented data only
const detail = { year: 2026, tab: 'Despesas 26', sheet_totals: {}, rows: [
  { section: 'regular', group: 'Casa', category: 'Super', total: 60, months: { 12: { amount: 60, items: [
    { expr: '10', amount: 10, note: 'Sem dia', date: null },
    { expr: '20', amount: 20, note: 'Feira', date: '2026-12-09' },
    { expr: '30', amount: 30, note: 'Mercado', date: '2026-12-02' },
  ] } } },
] } as unknown as ExpensesDetail

function renderMatrix() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><ExpensesMatrix d={detail} ws="w1" onDone={() => {}} /></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: /^Super, dez/ }))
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
    const feira = screen.getByText('Feira').closest('li')!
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
    const mercado = screen.getByText('Mercado').closest('li')!
    fireEvent.click(within(mercado).getByRole('button', { name: 'Editar' }))
    fireEvent.change(screen.getByLabelText('Data (opcional)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await vi.waitFor(() => expect(edit).toHaveBeenCalledTimes(1))
    expect(edit.mock.calls[0][1]).toMatchObject({ index: 2, date: null })
  })

  it('quick add: an empty date limited to the cell\'s month', () => {
    renderMatrix()
    fireEvent.click(screen.getByRole('button', { name: '+ Adicionar a Super' }))
    const date = screen.getByLabelText('Data (opcional)') as HTMLInputElement
    expect(date.value).toBe('')
    expect([date.min, date.max]).toEqual(['2026-12-01', '2026-12-31'])
  })
})
