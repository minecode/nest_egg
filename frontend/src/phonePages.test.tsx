import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountMonths } from './AccountMonths'
import { api, fmt, type Accounts, type Meta, type StatementResult, type StatementTx } from './api'
import { ChartFrame } from './ChartFrame'
import { PagedList } from './DashGrid'
import { Choice } from './primitives/Choice'
import { Field } from './primitives/Field'
import { StatementImport } from './Statement'
import { mockMediaQueries } from './test/mediaQuery'
import { PHONE } from './useMedia'

// The pages on a phone (#284, telemovel.md §6–§7): what changes in the DOM. The layout is measured in
// e2e/tests/phone-pages.spec.ts. Invented data only.
let media: ReturnType<typeof mockMediaQueries>
beforeEach(() => { media = mockMediaQueries({ [PHONE]: true }) })
afterEach(() => { media.restore(); vi.restoreAllMocks() })

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })

describe('Choice: a Segmented that becomes a select on a phone (§7.9)', () => {
  const options = [['a', 'Primeira'], ['b', 'Segunda']] as const

  it('a select on a phone, a radio group on a wide window, with the same name and options', async () => {
    const onChange = vi.fn()
    const view = render(<Choice value="a" options={options} onChange={onChange} label="Medida" />)
    const select = screen.getByRole('combobox', { name: 'Medida' })
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Primeira', 'Segunda'])
    await userEvent.selectOptions(select, 'b')
    expect(onChange).toHaveBeenLastCalledWith('b')
    view.unmount()

    media.set(PHONE, false)
    render(<Choice value="a" options={options} onChange={onChange} label="Medida" />)
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(within(screen.getByRole('radiogroup', { name: 'Medida' })).getAllByRole('radio')).toHaveLength(2)
  })

  it('inside a Field, the label names it on both', () => {
    const view = render(<Field label="Conta"><Choice value="a" options={options} onChange={() => {}} /></Field>)
    expect(screen.getByRole('combobox', { name: 'Conta' })).toBeTruthy()
    view.unmount()
    media.set(PHONE, false)
    render(<Field label="Conta"><Choice value="a" options={options} onChange={() => {}} /></Field>)
    expect(screen.getByRole('radiogroup', { name: 'Conta' })).toBeTruthy()
  })
})

describe('PagedList on a phone: a fixed number of rows, not what fits in the card (§6.1)', () => {
  const items = Array.from({ length: 12 }, (_, i) => `Linha ${i + 1}`)
  const list = (phoneRows?: 5 | 10 | 'all') => render(<PagedList items={items} keyOf={(s) => s} render={(s) => s} label="Linhas" phoneRows={phoneRows} />)

  it.each([[undefined, 5], [10, 10], ['all', 12]] as const)('phoneRows %s: %i rows', (rows, shown) => {
    list(rows)
    expect(within(screen.getByRole('list', { name: 'Linhas' })).getAllByRole('listitem')).toHaveLength(shown)
  })
})

describe('the table of a chart on a phone (§6.2)', () => {
  const frame = (columns: string[], values: (number | string)[]) =>
    render(<ChartFrame title="Saldos" table={{ columns, rows: [{ label: 'jan 2026', values }] }} height={200}>{() => <div />}</ChartFrame>)

  it('up to 3 columns it is a table; with more, a block for each row, each value next to its column', async () => {
    const view = frame(['Mês', 'Um', 'Dois'], [1, 2])
    await userEvent.click(screen.getByRole('button', { name: 'Ver como tabela' }))
    expect(screen.getByRole('table', { name: 'Saldos' })).toBeTruthy()
    view.unmount()

    frame(['Mês', 'Um', 'Dois', 'Três'], [1, 2, 'previsto'])
    await userEvent.click(screen.getByRole('button', { name: 'Ver como tabela' }))
    expect(screen.queryByRole('table')).toBeNull()
    const block = within(screen.getByRole('list', { name: 'Saldos' })).getByRole('listitem')
    expect(block.textContent).toContain('jan 2026')
    expect([...block.querySelectorAll('dl > div')].map((d) => d.textContent)).toEqual([`Um${fmt.eur(1)}`, `Dois${fmt.eur(2)}`, 'Trêsprevisto'])
  })
})

describe('Contas › Mês a mês (§7.5, D6): only to read', () => {
  const point = (year: number, month: number, saldo: number, entradas = 0) => ({ year, month, reforco: entradas, rendimento: 0, liquidacao: 0, entradas, saidas: 0, saldo })
  const acc = {
    types: [{ row: 2, name: 'Depósito', bucket: 'Poupança' }], buckets: ['Investimento', 'Poupança', 'Outras contas'],
    accounts: [{ row: 2, name: 'Cofre', type: 'Depósito', bucket: 'Poupança', initial: 0, active: true, note: null }],
    movements: [], entries: [], balances: { Cofre: Array.from({ length: 12 }, (_, i) => point(2026, i + 1, 200 + i, i === 2 ? 50 : 0)) },
    main: Array.from({ length: 12 }, (_, i) => ({ year: 2026, month: i + 1, saldo: 20, is_future: i > 2 })), today: '2026-03-20',
  } as unknown as Accounts

  it('one month at a time, this month first; its button shows the movements of that month', async () => {
    const onPick = vi.fn()
    const user = userEvent.setup()
    render(<AccountMonths acc={acc} year={2026} onPick={onPick} />)
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    const row = () => within(screen.getByRole('region', { name: 'Poupança' })).getByRole('listitem').textContent
    expect(row()).toContain(fmt.eur(202))
    expect(row()).toContain(`Entradas${fmt.eurSigned(50)}`)
    await user.click(screen.getByRole('button', { name: 'Mês seguinte' }))
    expect(row()).toContain(fmt.eur(203))
    expect(row()).not.toContain('Entradas') // nothing moved
    await user.click(screen.getByRole('button', { name: 'Ver movimentos de abril' }))
    expect(onPick).toHaveBeenCalledWith({ month: 4, account: null })
  })
})

describe('Importar extrato on a phone: a block for each movement (§7.10)', () => {
  const tx = (id: number, day: string, description: string, amount: number, extra: Partial<StatementTx> = {}): StatementTx => ({
    id, date: `2026-03-${day}`, description, amount, balance: null, sign_source: 'coluna', year: 2026, month: 3,
    status: 'em_falta', merchant: description.toLowerCase(), ...extra,
  })
  const res: StatementResult = {
    month_end: [{ year: 2026, month: 3, date: '2026-03-31', balance: 900 }], period: ['2026-03-01', '2026-03-31'], warnings: [], counts: { em_falta: 2 },
    transactions: [tx(1, '04', 'Mercado Exemplo', -12.5), tx(2, '09', 'Farmácia Exemplo', -8)],
    assigned_period: { year: 2026, month: 3 }, unmatched_items: [],
    excluded: [{ date: '2026-02-27', description: 'Padaria Exemplo', amount: -3.2, reason: 'outside_period' }],
    categories: { 2026: [{ section: 'regular', group: null, category: 'Supermercado' }] },
  }

  it('its category, «Incluir» with its text, no views to switch, and the action under the list', async () => {
    vi.spyOn(api, 'meta').mockResolvedValue({ today: '2026-03-20', years: [2026], tabs: [], people: [], workspace: { settings: {} } } as unknown as Meta)
    vi.spyOn(api, 'incomeHistory').mockResolvedValue({ today: '2026-03-20', people: [], categories: [], years: [], items: [] })
    vi.spyOn(api, 'reconciliation').mockResolvedValue({ main: 0, rows: [[]] } as never)
    vi.spyOn(api, 'readStatement').mockResolvedValue(res)
    const apply = vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], income_added: 0, moves_added: 0, salaries_updated: 0 } as never)
    const user = userEvent.setup()
    render(<QueryClientProvider client={client()}><StatementImport ws="w1" onDone={vi.fn()} /></QueryClientProvider>)
    await user.click(screen.getByRole('radio', { name: 'Anual' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Ano do extrato' }), '2026')
    await user.upload(screen.getByLabelText('Extrato do banco (PDF)'), new File(['%PDF'], 'x.pdf', { type: 'application/pdf' }))
    await user.click(screen.getByRole('button', { name: 'Ler extrato' }))

    const list = await screen.findByRole('list', { name: 'Débitos' })
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Mostrar' })).toBeNull()
    const [first, second] = within(list).getAllByRole('listitem')
    expect(first.textContent).toContain('Mercado Exemplo')
    expect(first.textContent).toContain(fmt.eur(-12.5))
    expect(first.textContent).toContain('4 mar 2026')
    // choosing the category ticks «Incluir»; the other movement stays out
    const include = within(first).getByRole<HTMLInputElement>('checkbox', { name: 'Incluir: Mercado Exemplo' })
    expect(include.checked).toBe(false)
    await user.selectOptions(within(first).getByRole('combobox', { name: 'Categoria de Mercado Exemplo' }), 'regular|Supermercado')
    expect(include.checked).toBe(true)
    expect(within(second).getByRole<HTMLInputElement>('checkbox').checked).toBe(false)
    expect(screen.getByText('Padaria Exemplo')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Adicionar 1 movimento' }))
    await waitFor(() => expect(apply).toHaveBeenCalledWith('w1', expect.objectContaining({ items: [expect.objectContaining({ description: 'Mercado Exemplo', month: 3, category: 'Supermercado' })] })))
  })
})
