import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountsPage } from './Accounts'
import { api, fmt, type AccountEntry, type Accounts, type WriteResult } from './api'
import { accountEnd, MAIN_END, OUTSIDE } from './entriesData'
import { ConfirmProvider } from './primitives/Confirm'
import { mockMediaQueries } from './test/mediaQuery'
import { EngineError } from './transport/errors'
import { PHONE } from './useMedia'

// Contas › Movimentos (#334): the list, the form and the grid that only shows totals. Invented data only.
let media: ReturnType<typeof mockMediaQueries>
beforeEach(() => { media = mockMediaQueries({ [PHONE]: false }) })
afterEach(() => { media.restore(); vi.restoreAllMocks() })

const [cofre, corretora] = [accountEnd('Cofre'), accountEnd('Corretora')]
const entry = (row: number, month: number, amount: number, over: Partial<AccountEntry> = {}): AccountEntry => ({
  row, type: 'movimento', year: 2026, month, amount, source: MAIN_END, target: cofre, note: null, income: null, editable: true, fixed_note: false, ...over,
})
const ENTRIES = [
  entry(2, 1, 100, { note: 'Plano' }), entry(3, 3, 30, { source: cofre, target: corretora }),
  entry(5, 3, -4.5, { type: 'rendimento', source: null, target: corretora }), entry(6, 5, 20, { source: cofre, target: OUTSIDE }),
]
const points = (saldo: number) => Array.from({ length: 12 }, (_, i) => ({ year: 2026, month: i + 1, reforco: 0, rendimento: 0, liquidacao: 0, entradas: i === 0 ? 100 : 0, saidas: 0, saldo }))
const account = (row: number, name: string, active = true) => ({ row, name, type: 'Depósito', bucket: 'Poupança' as const, initial: 0, active, note: null })
const data = (over: Partial<Accounts> = {}): Accounts => ({
  types: [{ row: 2, name: 'Depósito', bucket: 'Poupança', note: null }], buckets: ['Investimento', 'Poupança', 'Outras contas'],
  accounts: [account(2, 'Cofre'), account(3, 'Corretora'), account(4, 'Antiga', false)], movements: [], entries: ENTRIES,
  balances: { Cofre: points(50), Corretora: points(80), Antiga: points(0) },
  main: points(500).map((p) => ({ year: p.year, month: p.month, saldo: p.saldo, is_future: p.month > 3 })), main_opening: null, today: '2026-03-20', ...over,
} as Accounts)

async function setup(over: Partial<Accounts> = {}, year = 2026) {
  const read = vi.spyOn(api, 'accounts').mockResolvedValue(data(over))
  const ok = { recalculated: 0 } as WriteResult
  const add = vi.spyOn(api, 'addMovement').mockResolvedValue(ok)
  const update = vi.spyOn(api, 'updateMovement').mockResolvedValue(ok)
  const remove = vi.spyOn(api, 'deleteMovement').mockResolvedValue(ok)
  const onDone = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(<QueryClientProvider client={qc}><ConfirmProvider><AccountsPage ws="w1" year={year} onDone={onDone} /></ConfirmProvider></QueryClientProvider>)
  await screen.findByRole('heading', { name: `Movimentos de ${year}` })
  return { user: userEvent.setup(), read, add, update, remove, onDone }
}
const select = (name: string) => within(screen.getByRole('dialog')).getByRole<HTMLSelectElement>('combobox', { name })
const choices = (name: string) => within(select(name)).getAllByRole('option').map((o) => o.textContent)
const amount = () => screen.getByRole('textbox', { name: 'Valor em euros' })
/** The table of the list; the grid of totals is another table. */
const list = () => within(screen.getAllByRole('table').find((t) => within(t).queryByRole('columnheader', { name: 'Para' }))!)
const rows = () => list().getAllByRole('row').slice(1).map((r) => r.textContent)

describe('the list', () => {
  it('every movement and income of the year, by month: this month first, the ones to come last', async () => {
    await setup()
    const text = rows()
    expect(text).toHaveLength(7) // 3 months, 4 entries
    expect(text[0]).toBe('Março de 2026')
    expect(text[1]).toContain(`CofreCorretora${fmt.eur(30)}`)
    expect(text[2]).toContain(`RendimentoCorretora${fmt.eurSigned(-4.5)}`)
    expect(text[3]).toBe('Janeiro de 2026')
    expect(text[4]).toContain(`Conta principalCofre${fmt.eur(100)}Plano`)
    expect(text[5]).toBe('Maio de 2026por vir')
    expect(text[6]).toContain('CofreFora das contas')
    expect(screen.getByText('4 registos')).toBeTruthy()
  })

  it('a month or an account of the grid shows its movements, and the focus goes to the list', async () => {
    const { user } = await setup()
    expect(screen.queryByRole('textbox')).toBeNull() // nothing to type in the grid
    await user.click(screen.getByRole('button', { name: 'janeiro: ver os movimentos' }))
    expect(rows()).toHaveLength(2)
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Movimentos de 2026' }))
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Mês' }).value).toBe('1')
    await user.click(screen.getByRole('button', { name: 'Corretora: ver os movimentos' }))
    expect(rows()).toHaveLength(3)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Mês' }), 'fevereiro')
    expect(screen.getByText('Sem movimentos em fevereiro de 2026 em «Corretora».')).toBeTruthy()
  })

  it('on a phone, a list that starts in this month', async () => {
    media.set(PHONE, true)
    const { user } = await setup()
    expect(screen.queryByRole('table')).toBeNull()
    const march = screen.getByRole('region', { name: 'Março de 2026' })
    expect(within(march).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByRole('region', { name: 'Janeiro de 2026' })).toBeNull()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Mês' }), 'Ano inteiro')
    expect(screen.getByRole('region', { name: 'Janeiro de 2026' })).toBeTruthy()
  })
})

describe('a new movement', () => {
  it('from the main account to another, repeated until a month, in one save', async () => {
    const { user, add, onDone } = await setup()
    await user.click(screen.getByRole('button', { name: '+ Movimento' }))
    expect(select('De').value).toBe('main')
    // from the main account, only to another account: spending from it is an expense
    expect(choices('Para')).toEqual(['Escolhe a conta…', 'Cofre', 'Corretora'])
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Adicionar' })
    expect(save.disabled).toBe(true)
    await user.selectOptions(select('Para'), 'Cofre')
    expect(screen.getByText('O Disponível desce e «Cofre» sobe.')).toBeTruthy()
    await user.type(amount(), '1 250,5')
    expect(select('Mês (2026)').value).toBe('3')
    await user.click(screen.getByRole('checkbox', { name: 'Repetir nos meses seguintes' }))
    expect(select('Até').value).toBe('12')
    await user.selectOptions(select('Até'), 'junho')
    expect(screen.getByText('Fica um registo em cada mês, de mar a jun 2026.')).toBeTruthy()
    await user.click(save)
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(`Movimento de ${fmt.eur(1250.5)} adicionado em cada mês, de mar a jun 2026`))
    expect(add).toHaveBeenCalledTimes(1)
    expect(add).toHaveBeenCalledWith('w1', { type: 'movimento', year: 2026, month: 3, amount: 1250.5, source: MAIN_END, target: cofre, note: null, income: null, until_month: 6 })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('from another account: to the main one, to a third one or out of the accounts, never to itself', async () => {
    const { user, add } = await setup()
    await user.click(screen.getByRole('button', { name: '+ Movimento' }))
    await user.selectOptions(select('Para'), 'Cofre')
    await user.selectOptions(select('De'), 'Cofre')
    expect(select('Para').value).toBe('') // it was the same account
    expect(choices('Para')).toEqual(['Escolhe a conta…', 'Conta principal', 'Corretora', 'Fora das contas'])
    await user.selectOptions(select('Para'), 'Fora das contas')
    await user.type(amount(), '60')
    expect(screen.getByText(/maior do que o saldo da conta em mar 2026/)).toBeTruthy()
    await user.selectOptions(select('De'), 'Conta principal')
    expect(select('Para').value).toBe('')
    await user.selectOptions(select('De'), 'Cofre')
    await user.selectOptions(select('Para'), 'Fora das contas')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))
    await waitFor(() => expect(add).toHaveBeenCalledWith('w1', expect.objectContaining({ amount: 60, source: cofre, target: OUTSIDE, until_month: null })))
  })

  it('from outside the accounts: only into one of them, never into the main one, whose money is an income (#344)', async () => {
    const { user, add } = await setup()
    await user.click(screen.getByRole('button', { name: '+ Movimento' }))
    await user.selectOptions(select('De'), 'Cofre')
    await user.selectOptions(select('Para'), 'Conta principal')
    await user.selectOptions(select('De'), 'Fora das contas')
    expect(select('Para').value).toBe('')
    expect(choices('Para')).toEqual(['Escolhe a conta…', 'Cofre', 'Corretora'])
    await user.selectOptions(select('Para'), 'Cofre')
    expect(screen.getByText('«Cofre» sobe com dinheiro que veio de fora. O Disponível não muda e não conta como receita.')).toBeTruthy()
    await user.type(amount(), '60')
    await user.selectOptions(select('De'), 'Conta principal')
    expect(select('Para').value).toBe('account:Cofre')  // still makes sense
    await user.selectOptions(select('De'), 'Fora das contas')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))
    await waitFor(() => expect(add).toHaveBeenCalledWith('w1', expect.objectContaining({ amount: 60, source: OUTSIDE, target: cofre, until_month: null })))
  })

  it('money already recorded as an income is linked to it, so it does not count twice', async () => {
    const { user, add } = await setup()
    vi.spyOn(api, 'incomeHistory').mockResolvedValue({ today: '2026-03-20', people: [], categories: [], years: [], items: [
      { year: 2026, month: 2, index: 0, amount: 45, category: 'Venda', description: 'Bicicleta', note: null, is_future: false },
    ] } as never)
    await user.click(screen.getByRole('button', { name: '+ Movimento' }))
    await user.selectOptions(select('De'), 'Cofre')
    await user.selectOptions(select('Para'), 'Conta principal')
    await user.click(screen.getByRole('checkbox', { name: 'Já o registei como receita' }))
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Adicionar' }).disabled).toBe(true)
    expect(screen.queryByRole('checkbox', { name: 'Repetir nos meses seguintes' })).toBeNull()
    await screen.findByRole('option', { name: /Bicicleta/ })
    await user.selectOptions(select('Receita de 2026'), within(select('Receita de 2026')).getByRole('option', { name: /Bicicleta/ }))
    await user.click(screen.getByRole('button', { name: 'Adicionar' })) // the amount came from the income
    await waitFor(() => expect(add).toHaveBeenCalledWith('w1', expect.objectContaining({
      amount: 45, source: cofre, target: MAIN_END, income: `Receitas 26 · fev · Venda · Bicicleta · ${fmt.eur(45)}`,
    })))
  })
})

it('a new income has no origin; a loss is chosen, not typed with a minus sign (the iPhone has no minus key)', async () => {
  const { user, add, onDone } = await setup()
  await user.click(screen.getByRole('button', { name: '+ Rendimento' }))
  expect(within(screen.getByRole('dialog')).queryByRole('combobox', { name: 'De' })).toBeNull()
  await user.selectOptions(select('Conta'), 'Corretora')
  await user.type(amount(), '12,34')
  await user.click(screen.getByRole('radio', { name: 'Perdeu valor' }))
  await user.click(screen.getByRole('button', { name: 'Adicionar' }))
  await waitFor(() => expect(onDone).toHaveBeenCalledWith(`Rendimento de ${fmt.eurSigned(-12.34)} adicionado em mar 2026`))
  expect(add).toHaveBeenCalledWith('w1', expect.objectContaining({ type: 'rendimento', amount: -12.34, source: null, target: corretora }))
})

describe('an existing one', () => {
  const button = (name: RegExp) => screen.getByRole('button', { name })

  it('is edited with everything it has, and sent with what the screen showed', async () => {
    const { user, update, onDone } = await setup()
    await user.click(button(/^Editar: Cofre para Corretora/))
    expect([select('De').value, select('Para').value, select('Mês (2026)').value]).toEqual(['account:Cofre', 'account:Corretora', '3'])
    expect(screen.queryByRole('checkbox', { name: 'Repetir nos meses seguintes' })).toBeNull()
    await user.clear(amount())
    await user.type(amount(), '35')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(`Movimento de ${fmt.eur(35)} alterado em mar 2026`))
    expect(update).toHaveBeenCalledWith('w1', 3, {
      type: 'movimento', year: 2026, month: 3, amount: 35, source: cofre, target: corretora, note: null, income: null,
      expected: { type: 'movimento', year: 2026, month: 3, amount: 30, source: cofre, target: corretora, note: null, income: null },
    })
  })

  it('a loss opens as a loss', async () => {
    const { user, update } = await setup()
    await user.click(button(/^Editar: rendimento de Corretora/))
    expect(screen.getByRole('radio', { name: 'Perdeu valor' }).getAttribute('aria-checked')).toBe('true')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith('w1', 5, expect.objectContaining({ amount: -4.5, source: null })))
  })

  it('is deleted after asking', async () => {
    const { user, remove, onDone } = await setup()
    await user.click(button(/^Apagar: Conta principal para Cofre/))
    expect(remove).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Apagar movimento' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Movimento apagado'))
    expect(remove).toHaveBeenCalledWith('w1', 2, { type: 'movimento', year: 2026, month: 1, amount: 100, source: MAIN_END, target: cofre, note: 'Plano', income: null })
  })

  it('that changed in the meantime: nothing is saved, the list is read again and says so', async () => {
    const { user, update, read, onDone } = await setup()
    update.mockRejectedValue(new EngineError('conflict', 'Isto mudou entretanto.', { status: 400 }))
    await user.click(button(/^Editar: Cofre para Corretora/))
    expect(screen.queryByRole('alert')).toBeNull() // no empty warning on the page
    const before = read.mock.calls.length
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Isto mudou entretanto.'))
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Movimentos de 2026' })) // in view, wherever the row was
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(read.mock.calls.length).toBe(before + 1))
    expect(onDone).not.toHaveBeenCalled()
  })

  it('of an account that was deleted needs another account before it can be saved', async () => {
    const { user } = await setup({ entries: [entry(9, 3, 15, { source: accountEnd('Vendida'), target: cofre })] })
    await user.click(button(/^Editar: Vendida para Cofre/))
    expect(within(select('De')).getByRole<HTMLOptionElement>('option', { name: 'Vendida (conta apagada)' }).selected).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Guardar' }).disabled).toBe(true)
    expect(screen.getByText(/A conta «Vendida» já não existe/)).toBeTruthy()
    await user.selectOptions(select('De'), 'Corretora')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Guardar' }).disabled).toBe(false)
  })

  it('that moved to another row leaves the focus on the list, not nowhere', async () => {
    const { user, read, onDone } = await setup()
    await user.click(button(/^Editar: Cofre para Corretora/))
    read.mockResolvedValue(data({ entries: [entry(30, 1, 30, { source: cofre, target: corretora })] }))
    await user.selectOptions(select('Mês (2026)'), 'janeiro')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Movimentos de 2026' })))
  })

  it('written by hand in a way the app does not know can only be deleted, and says so', async () => {
    await setup({ entries: [entry(9, 3, 15, { source: cofre, target: MAIN_END, editable: false })] })
    expect(screen.queryByRole('button', { name: /^Editar: Cofre/ })).toBeNull()
    expect(button(/^Apagar: Cofre/)).toBeTruthy()
    expect(screen.getByText(/Escrito à mão no ficheiro/)).toBeTruthy()
  })

  it('an old automatic transfer keeps its note', async () => {
    const { user } = await setup({ entries: [entry(9, 3, 15, { note: 'transferência automática', fixed_note: true })] })
    await user.click(button(/^Editar: Conta principal para Cofre/))
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Nota (opcional)' }).readOnly).toBe(true)
  })
})

it.each([[2025, 'dezembro'], [2026, 'março'], [2027, 'janeiro']])('in %i, a new movement starts in %s', async (year, month) => {
  const { user } = await setup({}, year)
  await user.click(screen.getByRole('button', { name: '+ Movimento' }))
  expect(select(`Mês (${year})`).selectedOptions[0].textContent).toBe(month)
})
