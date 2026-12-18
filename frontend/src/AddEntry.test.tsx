import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddEntryDialog } from './AddEntry'
import { api, type Meta } from './api'

const meta = (today: string, years: number[]) =>
  ({ today, years, tabs: [], people: ['A'], workspace: { settings: {} }, salary_mode: 'bruto' }) as unknown as Meta

function renderDialog(m: Meta) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <AddEntryDialog ws="w1" meta={m} kinds={['despesa']} onClose={() => {}} onDone={() => {}} />
    </QueryClientProvider>,
  )
}

const yearSelect = () => screen.getAllByRole('combobox')[0] as HTMLSelectElement
const monthSelect = () => screen.getAllByRole('combobox')[1] as HTMLSelectElement

describe('AddEntryDialog default period (P0-12)', () => {
  beforeEach(() => { vi.spyOn(api, 'expenses').mockReturnValue(new Promise(() => {})) })
  afterEach(() => { vi.restoreAllMocks() })

  it('January without the new year tab: selects the missing year, explains it and offers no form', () => {
    renderDialog(meta('2027-01-10', [2025, 2026]))
    expect(yearSelect().value).toBe('2027')
    expect(monthSelect().value).toBe('1')
    expect(screen.getByRole('alert').textContent).toContain('O ano 2027 ainda não existe no ficheiro.')
    expect(screen.queryByRole('button', { name: /Adicionar despesa/ })).toBeNull()
    expect(api.expenses).not.toHaveBeenCalled()
  })

  it('choosing an existing year explicitly brings the form back', () => {
    renderDialog(meta('2027-01-10', [2025, 2026]))
    fireEvent.change(yearSelect(), { target: { value: '2026' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: /Adicionar despesa/ })).toBeTruthy()
    expect(api.expenses).toHaveBeenCalledWith('w1', 2026)
  })

  it('January with the new year tab: January of the new year, form available', () => {
    renderDialog(meta('2027-01-10', [2025, 2026, 2027]))
    expect(yearSelect().value).toBe('2027')
    expect(monthSelect().value).toBe('1')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: /Adicionar despesa/ })).toBeTruthy()
  })
})

describe('AddEntryDialog: the optional date (#189)', () => {
  afterEach(() => { vi.restoreAllMocks() })

  const detail = { year: 2026, tab: 'Despesas 26', rows: [
    { section: 'regular', group: 'Casa', category: 'Super', total: 0, months: {} },
  ] }

  it('expense: empty by default, limited to the chosen month, cleared when the month changes, sent when set', async () => {
    vi.spyOn(api, 'expenses').mockResolvedValue(detail as never)
    const add = vi.spyOn(api, 'addExpense').mockResolvedValue({ recalculated: 1, backup: 'b', cell: 'B3' })
    renderDialog(meta('2026-12-10', [2026]))
    const date = screen.getByLabelText('Data (opcional)') as HTMLInputElement
    expect(date.type).toBe('date')
    expect(date.value).toBe('')  // owner decision 4: always empty, also in the current month
    expect([date.min, date.max]).toEqual(['2026-12-01', '2026-12-31'])
    fireEvent.change(date, { target: { value: '2026-12-05' } })
    fireEvent.change(monthSelect(), { target: { value: '11' } })
    expect((screen.getByLabelText('Data (opcional)') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Data (opcional)') as HTMLInputElement).max).toBe('2026-11-30')
    await screen.findByRole('option', { name: 'Super' })
    fireEvent.change(screen.getByLabelText('Data (opcional)'), { target: { value: '2026-11-07' } })
    fireEvent.change(screen.getByLabelText(/Valor/), { target: { value: '12,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar despesa' }))
    await vi.waitFor(() => expect(add).toHaveBeenCalled())
    expect(add.mock.calls[0][1]).toMatchObject({ year: 2026, month: 11, amount: 12.5, date: '2026-11-07', category: 'Super' })
  })

  it('expense without a date: no date sent', async () => {
    vi.spyOn(api, 'expenses').mockResolvedValue(detail as never)
    const add = vi.spyOn(api, 'addExpense').mockResolvedValue({ recalculated: 1, backup: 'b', cell: 'B3' })
    renderDialog(meta('2026-12-10', [2026]))
    await screen.findByRole('option', { name: 'Super' })
    fireEvent.change(screen.getByLabelText(/Valor/), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar despesa' }))
    await vi.waitFor(() => expect(add).toHaveBeenCalled())
    expect(add.mock.calls[0][1].date).toBeUndefined()
  })

  it('«Outra receita»: the same date field, sent with the income', async () => {
    vi.spyOn(api, 'incomeHistory').mockResolvedValue({ today: '2026-12-10', people: [], categories: [], years: [], items: [] })
    const add = vi.spyOn(api, 'addOtherIncome').mockResolvedValue({ recalculated: 1, backup: 'b' })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <AddEntryDialog ws="w1" meta={meta('2026-12-10', [2026])} kinds={['outra']} onClose={() => {}} onDone={() => {}} />
      </QueryClientProvider>,
    )
    const date = screen.getByLabelText('Data (opcional)') as HTMLInputElement
    expect(date.value).toBe('')
    expect([date.min, date.max]).toEqual(['2026-12-01', '2026-12-31'])
    fireEvent.change(date, { target: { value: '2026-12-03' } })
    fireEvent.change(screen.getByLabelText(/Valor/), { target: { value: '40' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar receita' }))
    await vi.waitFor(() => expect(add).toHaveBeenCalled())
    expect(add.mock.calls[0][1]).toMatchObject({ year: 2026, month: 12, amount: 40, date: '2026-12-03' })
  })
})
