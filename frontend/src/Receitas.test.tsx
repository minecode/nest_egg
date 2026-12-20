import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type IncomeDetail, type IncomeHistory, type IrsCheck, type OtherIncomeItem, type Payslip, type Summary } from './api'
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
  month, person, base: 1200, taxa_irs: 0.1, retencao_irs: 120, taxa_ss: 0.11, contribuicao_ss: 132, liquido: 1000,
  duodecimos: false, recebido: true, status: 'recebido', extra_items: [], extra_total: 0, irs_tabela: null, irs_acerto: null, irs_acerto_note: null,
  ...more,
})

const detail: IncomeDetail = {
  year: 2026, tab: 'Receitas 26', people: ['Ana', 'Bruno'], irs_table: [],
  payslips: [
    ...Array.from({ length: 12 }, (_, i) => slip('Ana', i + 1, i === 11 ? { status: 'por_receber', recebido: false } : {})),
    ...Array.from({ length: 12 }, (_, i) => slip('Bruno', i + 1, { liquido: 800, extra_items: i === 4 ? [{ amount: 30, note: null }] : [], extra_total: i === 4 ? 30 : 0 })),
  ],
}
const check: IrsCheck = { first_official: '2026-01', months: [] }

function renderSlips(props: Partial<Parameters<typeof Payslips>[0]> = {}) {
  vi.spyOn(api, 'irsCheck').mockResolvedValue(check)
  vi.spyOn(api, 'irsTables').mockResolvedValue({})
  const onEdit = vi.fn()
  wrap(<Payslips d={detail} ws="w1" todayIso="2026-12-31" onDone={() => {}} onEdit={onEdit} {...props} />)
  return { onEdit }
}

describe('Receitas › Vencimentos (#223, decision 46)', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('one person at a time; only the essential columns; the state in words', () => {
    renderSlips()
    const list = screen.getByRole('list', { name: 'Vencimentos de Ana em 2026' })
    expect(within(list).getAllByRole('button')).toHaveLength(12)
    expect(document.querySelector('.dash-rec__cols')!.textContent).toBe('MêsBrutoIRS descontadoSegurança SocialLíquidoEstado')
    expect(within(list).getByRole('button', { name: /^Dezembro: líquido .*, por receber, bruto/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Bruno' }))
    expect(screen.getByRole('list', { name: 'Vencimentos de Bruno em 2026' })).toBeTruthy()
  })

  it('in net mode, only the net and the state', () => {
    renderSlips({ gross: false })
    expect(document.querySelector('.dash-rec__cols')!.textContent).toBe('MêsLíquidoEstado')
  })

  it('coming from «Por completar», the person with another payslip value without a description', () => {
    renderSlips({ focus: 'extras_sem_nota' })
    expect(screen.getByRole('list', { name: 'Vencimentos de Bruno em 2026' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Maio: .*, um outro valor sem descrição$/ })).toBeTruthy()
  })

  it('a month opens its panel: the payslip, its details; marking it as received writes that month', async () => {
    const set = vi.spyOn(api, 'setReceived').mockResolvedValue({ recalculated: 1, backup: 'b' })
    renderSlips()
    fireEvent.click(screen.getByRole('button', { name: /^Dezembro: / }))
    const panel = screen.getByRole('dialog', { name: 'Ana · Dezembro de 2026' })
    expect(within(panel).getByRole('rowheader', { name: 'IRS descontado' })).toBeTruthy()
    expect(within(panel).getByText('Duodécimos')).toBeTruthy()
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
})

function summary(year: number, income: number): Summary {
  const months = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1, label: `m${i + 1}`, is_future: false, income_by_person: { Ana: income / 12 }, income_by_person_expected: { Ana: income / 12 },
    other_income: 0, income: income / 12, income_expected: income / 12, income_forecast: 0, pending: 0,
  }))
  return {
    year, people: ['Ana'], today: '2026-12-31', months,
    totals: { income, income_expected: income, income_forecast: 0, pending: 0, income_by_person: { Ana: income }, other_income: 0,
      gross_by_person: { Ana: income * 1.3 }, irs_withheld_by_person: { Ana: income * 0.15 }, social_security_by_person: { Ana: income * 0.11 } },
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
    fireEvent.click(screen.getByRole('button', { name: /Por pessoa e do bruto ao líquido/ }))
    const panel = screen.getByRole('dialog', { name: 'Por pessoa e do bruto ao líquido' })
    expect(within(panel).getByRole('rowheader', { name: 'Ana' })).toBeTruthy()
  })

  it('without the year before, says so (no comparison invented)', async () => {
    const spy = vi.spyOn(api, 'summary').mockImplementation(async (_ws, year) => summary(year, 24000))
    wrap(<IncomeSummaryPage ws="w1" year={2026} years={[2026]} go={() => {}} />)
    expect(await screen.findByText('Sem receitas de 2025 para comparar.')).toBeTruthy()
    expect(spy.mock.calls.map((c) => c[1])).toEqual([2026])
  })
})
