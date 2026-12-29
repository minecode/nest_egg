import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddEntryDialog } from './AddEntry'
import { api, type Meta } from './api'

const meta = (today: string, years: number[]) =>
  ({ today, years, tabs: [], people: ['A'], workspace: { settings: {} } }) as unknown as Meta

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

  it('a current year the file does not have: selects it, explains it and offers no form', () => {
    renderDialog(meta('2027-01-10', [2025, 2026]))
    expect(yearSelect().value).toBe('2027')
    expect(monthSelect().value).toBe('1')
    expect(screen.getByRole('alert').textContent).toBe('O ficheiro não tem o ano 2027. Para registares noutro ano, escolhe-o acima.')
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

// the start wizard accepts a first month up to the end of next year: on 24 December the file may start in January
describe('AddEntryDialog with a file that starts after today (#195)', () => {
  const startsIn2027 = () => meta('2026-12-24', [2027, 2028, 2029])
  beforeEach(() => { vi.spyOn(api, 'expenses').mockReturnValue(new Promise(() => {})) })
  afterEach(() => { vi.restoreAllMocks() })

  it('stays on the current month, says when the data starts and asks for nothing in the file', () => {
    renderDialog(startsIn2027())
    expect(yearSelect().value).toBe('2026')
    expect(monthSelect().value).toBe('12')
    expect(yearSelect().selectedOptions[0].textContent).toBe('2026 (sem dados)')
    const text = screen.getByRole('alert').textContent!
    expect(text).toContain('Os teus dados começam em 2027. Não dá para registar em 2026.')
    expect(text).not.toMatch(/separador|prepara|ficheiro/i)
    expect(screen.queryByRole('button', { name: /Adicionar despesa/ })).toBeNull()
    expect(api.expenses).not.toHaveBeenCalled()
  })

  it('«Registar em 2027» goes to January of 2027, never to December, and the form takes the focus', () => {
    renderDialog(startsIn2027())
    fireEvent.click(screen.getByRole('button', { name: 'Registar em 2027' }))
    expect(yearSelect().value).toBe('2027')
    expect(monthSelect().value).toBe('1')
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Valor (€)' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: /Adicionar despesa/ })).toBeTruthy()
    expect(api.expenses).toHaveBeenCalledWith('w1', 2027)
  })

  it('choosing the year in the list also goes to January, unless the month was chosen first', () => {
    renderDialog(startsIn2027())
    fireEvent.change(yearSelect(), { target: { value: '2028' } })
    expect(monthSelect().value).toBe('1')
    // between two years with data the month stays
    fireEvent.change(monthSelect(), { target: { value: '5' } })
    fireEvent.change(yearSelect(), { target: { value: '2027' } })
    expect(monthSelect().value).toBe('5')
  })

  it('keeps the month chosen before the year', () => {
    renderDialog(startsIn2027())
    fireEvent.change(monthSelect(), { target: { value: '3' } })
    fireEvent.change(yearSelect(), { target: { value: '2027' } })
    expect(monthSelect().value).toBe('3')
  })
})

// in January, «dezembro» is the month that just went by, not the one eleven months ahead
describe('AddEntryDialog at the start of a year (#120)', () => {
  const january = () => meta('2027-01-02', [2025, 2026, 2027, 2028])
  const pick = (el: HTMLSelectElement, value: number) => fireEvent.change(el, { target: { value: String(value) } })
  const note = () => screen.getByRole('status').textContent
  beforeEach(() => { vi.spyOn(api, 'expenses').mockResolvedValue({ year: 2026, tab: 'Despesas 26', rows: [{ section: 'regular', group: 'Casa', category: 'Super', total: 0, months: {} }] } as never) })
  afterEach(() => { vi.restoreAllMocks() })

  it('«dezembro» goes to December of last year, says it, and that is what is saved', async () => {
    const add = vi.spyOn(api, 'addExpense').mockResolvedValue({ recalculated: 1, backup: 'b', cell: 'B3' })
    renderDialog(january())
    expect(note()).toBe('')
    pick(monthSelect(), 12)
    expect(yearSelect().value).toBe('2026')
    expect(note()).toBe('Fica em dezembro de 2026. Se queres dezembro de 2027, muda o ano.')
    await screen.findByRole('option', { name: 'Super' })
    fireEvent.change(screen.getByLabelText(/^Valor/), { target: { value: '12,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar despesa' }))
    await vi.waitFor(() => expect(add).toHaveBeenCalled())
    expect(add.mock.calls[0][1]).toMatchObject({ year: 2026, month: 12, amount: 12.5 })
  })

  it('another month goes back to this year', () => {
    renderDialog(january())
    pick(monthSelect(), 11)
    expect(yearSelect().value).toBe('2026')
    pick(monthSelect(), 2)
    expect(yearSelect().value).toBe('2027')
    expect(note()).toBe('')
  })

  it('a year chosen by the person stays, whatever the month', () => {
    renderDialog(january())
    pick(monthSelect(), 12)
    pick(yearSelect(), 2027)
    expect([yearSelect().value, monthSelect().value, note()]).toEqual(['2027', '12', ''])
    pick(monthSelect(), 1)
    pick(monthSelect(), 10)
    expect([yearSelect().value, note()]).toEqual(['2027', ''])
  })

  it('a payslip opened to edit keeps its year', () => {
    vi.spyOn(api, 'income').mockReturnValue(new Promise(() => {}))
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AddEntryDialog ws="w1" meta={january()} kinds={['salario']} initialKind="salario" initialYear={2027} initialMonth={12} initialPerson={0} onClose={() => {}} onDone={() => {}} />
      </QueryClientProvider>,
    )
    expect([yearSelect().value, monthSelect().value, note()]).toEqual(['2027', '12', ''])
  })

  it('a form open across midnight stays in the month it was opened in', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const tree = (m: Meta) => <QueryClientProvider client={qc}><AddEntryDialog ws="w1" meta={m} kinds={['despesa']} onClose={() => {}} onDone={() => {}} /></QueryClientProvider>
    const { rerender } = render(tree(meta('2026-12-31', [2025, 2026, 2027])))
    rerender(tree(january()))
    expect([yearSelect().value, monthSelect().value, note()]).toEqual(['2026', '12', ''])
    pick(monthSelect(), 3)
    expect([yearSelect().value, note()]).toEqual(['2026', ''])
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
    fireEvent.change(screen.getByLabelText(/^Valor/), { target: { value: '12,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar despesa' }))
    await vi.waitFor(() => expect(add).toHaveBeenCalled())
    expect(add.mock.calls[0][1]).toMatchObject({ year: 2026, month: 11, amount: 12.5, date: '2026-11-07', category: 'Super' })
  })

  it('expense: a refund typed without a minus key (#328)', async () => {
    vi.spyOn(api, 'expenses').mockResolvedValue(detail as never)
    const add = vi.spyOn(api, 'addExpense').mockResolvedValue({ recalculated: 1, backup: 'b', cell: 'B3' })
    renderDialog(meta('2026-12-10', [2026]))
    await screen.findByRole('option', { name: 'Super' })
    fireEvent.click(screen.getByRole('button', { name: 'Trocar o sinal: Valor (€)' }))
    expect((screen.getByRole('button', { name: 'Adicionar despesa' }) as HTMLButtonElement).disabled).toBe(true)  // only a sign
    fireEvent.change(screen.getByLabelText(/^Valor/), { target: { value: '-20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar despesa' }))
    await vi.waitFor(() => expect(add).toHaveBeenCalled())
    expect(add.mock.calls[0][1]).toMatchObject({ amount: -20 })
  })

  it('expense without a date: no date sent', async () => {
    vi.spyOn(api, 'expenses').mockResolvedValue(detail as never)
    const add = vi.spyOn(api, 'addExpense').mockResolvedValue({ recalculated: 1, backup: 'b', cell: 'B3' })
    renderDialog(meta('2026-12-10', [2026]))
    await screen.findByRole('option', { name: 'Super' })
    fireEvent.change(screen.getByLabelText(/^Valor/), { target: { value: '3' } })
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
    fireEvent.change(screen.getByLabelText(/^Valor/), { target: { value: '40' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar receita' }))
    await vi.waitFor(() => expect(add).toHaveBeenCalled())
    expect(add.mock.calls[0][1]).toMatchObject({ year: 2026, month: 12, amount: 40, date: '2026-12-03' })
  })
})
