import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type IncomeDetail, type IncomeHistory, type OtherIncomeItem, type Payslip, type Summary } from './api'
import { OtherIncomePage } from './Income'
import { IncomeSummaryPage } from './IncomeResumo'
import { Payslips } from './Payslips'
import { ConfirmProvider } from './primitives/Confirm'

// invented data only

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><ConfirmProvider>{ui}</ConfirmProvider></QueryClientProvider>)
}

const slip = (person: string, month: number, more: Partial<Payslip> = {}): Payslip => ({
  month, person, liquido: 1000, recebido: true, status: 'recebido', extra_items: [], extra_total: 0,
  ...more,
})

const detail: IncomeDetail = {
  year: 2026, tab: 'Receitas 26', people: ['Ana', 'Bruno'],
  payslips: [
    ...Array.from({ length: 12 }, (_, i) => slip('Ana', i + 1, i === 11 ? { status: 'por_receber', recebido: false } : {})),
    ...Array.from({ length: 12 }, (_, i) => slip('Bruno', i + 1, { liquido: 800, extra_items: i === 4 ? [{ amount: 30, note: null }] : [], extra_total: i === 4 ? 30 : 0 })),
  ],
}

function renderSlips(props: Partial<Parameters<typeof Payslips>[0]> = {}) {
  const onEdit = vi.fn()
  wrap(<Payslips d={detail} ws="w1" todayIso="2026-12-31" onDone={() => {}} onEdit={onEdit} {...props} />)
  return { onEdit }
}

describe('Receitas › Vencimentos (#223; net only, #225)', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('one person at a time; the month, the net and the state in words; no gross or IRS', () => {
    renderSlips()
    const list = screen.getByRole('list', { name: 'Vencimentos de Ana em 2026' })
    expect(within(list).getAllByRole('button')).toHaveLength(12)
    expect(document.querySelector('.dash-rec__cols')!.textContent).toBe('MêsLíquidoEstado')
    expect(within(list).getByRole('button', { name: /^Dezembro: líquido .*, por receber$/ })).toBeTruthy()
    expect(screen.queryByText(/bruto|IRS/i)).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Bruno' }))
    expect(screen.getByRole('list', { name: 'Vencimentos de Bruno em 2026' })).toBeTruthy()
  })

  it('coming from «Por completar», the person with another payslip value without a description', () => {
    renderSlips({ focus: 'extras_sem_nota' })
    expect(screen.getByRole('list', { name: 'Vencimentos de Bruno em 2026' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Maio: .*, um outro valor sem descrição$/ })).toBeTruthy()
  })

  it('a month opens its panel: the net and the other payslip values; marking it as received writes that month', async () => {
    const set = vi.spyOn(api, 'setReceived').mockResolvedValue({ recalculated: 1, backup: 'b' })
    renderSlips()
    fireEvent.click(screen.getByRole('button', { name: /^Dezembro: / }))
    const panel = screen.getByRole('dialog', { name: 'Ana · Dezembro de 2026' })
    expect(within(panel).getByRole('rowheader', { name: 'Líquido' })).toBeTruthy()
    expect(within(panel).getByRole('rowheader', { name: 'Outros valores do recibo' })).toBeTruthy()
    expect(within(panel).queryByText(/IRS|Bruto|Duodécimos|Segurança Social/)).toBeNull()
    fireEvent.click(within(panel).getByRole('button', { name: 'Marcar como recebido' }))
    await vi.waitFor(() => expect(set).toHaveBeenCalledTimes(1))
    expect(set.mock.calls[0][1]).toEqual({ year: 2026, month: 12, person_index: 0, recebido: true })
  })

  it('«Editar vencimento» closes the panel and opens the salary editor for that month and person', () => {
    const { onEdit } = renderSlips()
    fireEvent.click(screen.getByRole('radio', { name: 'Bruno' }))
    fireEvent.click(screen.getByRole('button', { name: /^Março: / }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Editar vencimento' }))
    expect(onEdit).toHaveBeenCalledWith(3, 1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('future months marked as received: a notice and one action that marks them as still to receive', async () => {
    const fix = vi.spyOn(api, 'markFuturePending').mockResolvedValue({ changed: 2, recalculated: 1, backup: 'b' } as never)
    renderSlips({ todayIso: '2026-10-15' })
    expect(screen.getByText(/^3 vencimentos de meses que ainda não chegaram/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como por receber' }))
    await vi.waitFor(() => expect(fix).toHaveBeenCalledTimes(1))
  })
})

const item = (month: number, index: number, more: Partial<OtherIncomeItem> = {}): OtherIncomeItem => ({
  year: 2026, month, is_future: false, index, expr: '10', amount: 10, note: null, category: 'Vendas', description: 'Venda', date: null, ...more,
})
const history = {
  today: '2026-12-31', people: ['Ana'], categories: ['Vendas', 'Juros'], years: [],
  items: [item(3, 0, { amount: 40 }), item(12, 0, { description: null, category: null }), item(12, 1, { date: '2026-12-20', amount: 5, category: 'Juros', description: 'Juros' })],
} as IncomeHistory

describe('Receitas › Outras receitas (#223)', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('the list by month, the latest first; a category filters it and shows how to see all again', async () => {
    vi.spyOn(api, 'incomeHistory').mockResolvedValue(history)
    wrap(<OtherIncomePage ws="w1" year={2026} onDone={() => {}} />)
    const list = await screen.findByRole('list', { name: 'Outras receitas de 2026' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(5)
    expect([rows[0].textContent, rows[3].textContent]).toEqual(['Dezembro', 'Março'])
    const juros = screen.getByRole('button', { name: /^Juros/, pressed: false })
    fireEvent.click(juros)
    expect(screen.getByRole('button', { name: /^Juros/, pressed: true })).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Outras receitas de 2026' })).getAllByRole('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar todas' }))
    expect(within(screen.getByRole('list', { name: 'Outras receitas de 2026' })).getAllByRole('button')).toHaveLength(3)
  })

  it('coming from «Por completar» (sem descrição), the list opens filtered', async () => {
    vi.spyOn(api, 'incomeHistory').mockResolvedValue(history)
    wrap(<OtherIncomePage ws="w1" year={2026} onDone={() => {}} focus="receitas_sem_descricao" />)
    const list = await screen.findByRole('list', { name: 'Outras receitas de 2026' })
    expect(within(list).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([expect.stringMatching(/^Sem descrição, Sem categoria, dezembro: /)])
    expect(screen.getByRole('button', { name: /^Sem descrição/, pressed: true })).toBeTruthy()
  })

  it('an item opens its panel; saving keeps the sheet index, and the date goes only when changed', async () => {
    vi.spyOn(api, 'incomeHistory').mockResolvedValue(history)
    const edit = vi.spyOn(api, 'editOtherIncome').mockResolvedValue({ recalculated: 1, backup: 'b' })
    wrap(<OtherIncomePage ws="w1" year={2026} onDone={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: /^Juros, Juros, 20 de dezembro: / }))
    const panel = screen.getByRole('dialog', { name: 'Juros' })
    fireEvent.change(within(panel).getByLabelText('Descrição'), { target: { value: 'Juros do depósito' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Guardar' }))
    await vi.waitFor(() => expect(edit).toHaveBeenCalledTimes(1))
    expect(edit.mock.calls[0][1]).toMatchObject({ year: 2026, month: 12, index: 1, expected: 5, note: 'Juros do depósito', category: 'Juros' })
    expect('date' in edit.mock.calls[0][1]).toBe(false)
    expect('to_month' in edit.mock.calls[0][1]).toBe(false)
  })

  describe('an income that is something else (#348)', () => {
    const open = async (name: RegExp, items = history.items) => {
      vi.spyOn(api, 'incomeHistory').mockResolvedValue({ ...history, items })
      vi.spyOn(api, 'accounts').mockResolvedValue({ accounts: [{ name: 'Poupança', active: true }, { name: 'Conta antiga', active: false }] } as never)
      vi.spyOn(api, 'income').mockResolvedValue({ year: 2026, tab: '', people: ['Ana', 'Bruno'], payslips: [
        { month: 12, person: 'Bruno', liquido: 1200, recebido: false, status: 'por_receber', extra_items: [], extra_total: 100 },
        { month: 3, person: 'Bruno', liquido: 1200, recebido: true, status: 'recebido', extra_items: [], extra_total: 0 }] })
      const convert = vi.spyOn(api, 'convertOtherIncome').mockResolvedValue({ recalculated: 1, backup: 'b' }), edit = vi.spyOn(api, 'editOtherIncome')
      const onDone = vi.fn()
      wrap(<OtherIncomePage ws="w1" year={2026} onDone={onDone} />)
      fireEvent.click(await screen.findByRole('button', { name }))
      const panel = screen.getByRole('dialog'), kind = await within(panel).findByLabelText<HTMLSelectElement>('O que é')
      return { panel, kind, convert, edit, onDone, text: () => within(panel).getByRole('status').textContent!.replace(/\s/g, ' ') }
    }

    it('money of another account: says what happens, and goes with its description and no category', async () => {
      const { panel, kind, convert, edit, onDone, text } = await open(/^Juros, Juros, 20 de dezembro: /)
      expect(kind.value).toBe('')
      expect([...kind.options].map((o) => o.text)).toEqual(['Receita', 'Poupança', 'Vencimento de Ana', 'Vencimento de Bruno'])  // only the active accounts
      fireEvent.change(kind, { target: { value: 'account:Poupança' } })
      expect(text()).toBe('De «Poupança» para a conta principal. Não conta como receita.')
      expect(within(panel).queryByLabelText('Categoria')).toBeNull()
      fireEvent.click(within(panel).getByRole('button', { name: 'Guardar' }))
      await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith('A receita passou a ser um movimento com «Poupança».'))
      expect(convert.mock.calls[0][1]).toEqual({ year: 2026, month: 12, index: 1, expected: 5, amount: 5, account: 'Poupança', note: 'Juros' })
      expect(edit).not.toHaveBeenCalled()
    })

    it('a salary: from how much to how much, in the month chosen, before it is saved', async () => {
      const { panel, kind, convert, onDone, text } = await open(/^Juros, Juros, 20 de dezembro: /)
      fireEvent.change(kind, { target: { value: 'salary:Bruno' } })
      expect(text()).toBe('O vencimento de Bruno em dez 2026 passa de 1 200,00 € para 5,00 € e fica como recebido. Inclui 100,00 € de outros valores do recibo, que não mudam.')
      expect([within(panel).queryByLabelText('Descrição'), within(panel).queryByLabelText(/^Data/)]).toEqual([null, null])
      fireEvent.change(within(panel).getByLabelText('Mês'), { target: { value: '3' } })
      expect(text()).toBe('O vencimento de Bruno em mar 2026 passa de 1 200,00 € para 5,00 €.')
      fireEvent.change(kind, { target: { value: 'salary:Ana' } })
      expect(text()).toBe('O vencimento de Ana em mar 2026 fica com 5,00 € e como recebido.')
      fireEvent.click(within(panel).getByRole('button', { name: 'Guardar' }))
      await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith('A receita passou a ser o vencimento de Ana em mar 2026.'))
      expect(convert.mock.calls[0][1]).toEqual({ year: 2026, month: 12, index: 1, expected: 5, amount: 5, person_index: 0, to_year: 2026, to_month: 3 })
    })

    it('an amount below 0 went to the account, and is nobody\'s salary', async () => {
      const { kind, text } = await open(/^Acerto, /, [item(3, 0, { amount: -4, description: 'Acerto' })])
      expect([...kind.options].map((o) => o.text)).toEqual(['Receita', 'Poupança'])
      fireEvent.change(kind, { target: { value: 'account:Poupança' } })
      expect(text()).toBe('Da conta principal para «Poupança». Não conta como receita.')
    })

    it('the day of the money says whether the salary was received: one of a month to come can be paid already', async () => {
      const { kind, text } = await open(/^Pago antes, /, [item(12, 0, { is_future: true, description: 'Pago antes', date: '2026-11-30' })])
      fireEvent.change(kind, { target: { value: 'salary:Ana' } })
      expect(text()).toBe('O vencimento de Ana em dez 2026 fica com 10,00 € e como recebido.')
    })

    it('an income still to come is a salary still to be received; back to «Receita» it is edited as before', async () => {
      const { panel, kind, convert, edit, text } = await open(/^Previsto, /, [item(12, 0, { is_future: true, description: 'Previsto' })])
      fireEvent.change(kind, { target: { value: 'salary:Ana' } })
      expect(text()).toBe('O vencimento de Ana em dez 2026 fica com 10,00 € e por receber.')
      fireEvent.change(kind, { target: { value: '' } })
      edit.mockResolvedValue({ recalculated: 1, backup: 'b' })
      fireEvent.click(within(panel).getByRole('button', { name: 'Guardar' }))
      await vi.waitFor(() => expect(edit).toHaveBeenCalledTimes(1))
      expect(convert).not.toHaveBeenCalled()
    })
  })
})

function summary(year: number, income: number): Summary {
  const months = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1, label: `m${i + 1}`, is_future: false, income_by_person: { Ana: income / 12 }, income_by_person_expected: { Ana: income / 12 },
    other_income: 0, income: income / 12, income_expected: income / 12, income_forecast: 0, pending: 0,
  }))
  return {
    year, people: ['Ana'], today: '2026-12-31', months,
    totals: { income, income_expected: income, income_forecast: 0, pending: 0, income_by_person: { Ana: income }, other_income: 0 },
  } as unknown as Summary
}

describe('Receitas › Resumo (#223)', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('three numbers, the average against the year before, and the people panel', async () => {
    vi.spyOn(api, 'summary').mockImplementation(async (_ws, year) => summary(year, year === 2026 ? 24000 : 21600))
    wrap(<IncomeSummaryPage ws="w1" year={2026} years={[2025, 2026]} go={() => {}} />)
    expect(await screen.findByText('Está tudo recebido em 2026.')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Receitas de 2026' })).toBeTruthy()
    const avg = screen.getByRole('region', { name: 'Média por mês' })
    await vi.waitFor(() => expect(avg.textContent?.replace(/\s/g, ' ')).toContain('+200,00 € por mês face a 2025'))
    fireEvent.click(screen.getByRole('button', { name: /Por pessoa/ }))
    const panel = screen.getByRole('dialog', { name: 'Por pessoa' })
    expect(within(panel).getByRole('rowheader', { name: 'Ana' })).toBeTruthy()
    expect(within(panel).getByRole('cell', { name: /24\s000,00\s€/ })).toBeTruthy()
    expect(within(panel).queryByText(/IRS|Bruto|Segurança Social/)).toBeNull()
  })

  it('without the year before, says so (no comparison invented)', async () => {
    const spy = vi.spyOn(api, 'summary').mockImplementation(async (_ws, year) => summary(year, 24000))
    wrap(<IncomeSummaryPage ws="w1" year={2026} years={[2026]} go={() => {}} />)
    expect(await screen.findByText('Sem receitas de 2025 para comparar.')).toBeTruthy()
    expect(spy.mock.calls.map((c) => c[1])).toEqual([2026])
  })
})
