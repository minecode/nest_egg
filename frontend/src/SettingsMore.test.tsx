import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type SavingsRule, type WriteResult } from './api'
import { ConfirmProvider } from './primitives/Confirm'
import { AvailableLimitSettings, PeopleSettings } from './SettingsMore'

// Invented people. Regression for the native confirm() these pages used (FE-7): removing a person now
// asks in the app's own dialog, and nothing is written unless the person confirms.
function setup() {
  vi.spyOn(api, 'people').mockResolvedValue({ people: ['Ana Teste', 'Rui Teste'] })
  const remove = vi.spyOn(api, 'removePerson').mockResolvedValue({ recalculated: 0 } as WriteResult)
  const native = vi.spyOn(window, 'confirm')
  const onDone = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><ConfirmProvider><PeopleSettings ws="ws-teste" onDone={onDone} /></ConfirmProvider></QueryClientProvider>)
  return { remove, native, onDone }
}

afterEach(() => { vi.restoreAllMocks() })

describe('PeopleSettings: removing a person', () => {
  it('asks first, in the app dialog, and «Cancelar» writes nothing', async () => {
    const { remove, native } = setup()
    const [first] = await screen.findAllByRole('button', { name: 'Apagar' })
    await userEvent.click(first)
    const dialog = screen.getByRole('alertdialog', { name: 'Apagar «Ana Teste»?' })
    expect(dialog.textContent).toContain('Os vencimentos de Ana Teste em todos os anos deixam de contar.')
    // no promise of undo: removing a person is not one commit yet (engine.remove_person saves twice)
    expect(dialog.textContent).not.toContain('desfazer')
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(remove).not.toHaveBeenCalled()
    expect(native).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(first)
  })

  it('confirming removes that person and reports it', async () => {
    const { remove, onDone } = setup()
    await userEvent.click((await screen.findAllByRole('button', { name: 'Apagar' }))[1])
    await userEvent.click(screen.getByRole('button', { name: 'Apagar Rui Teste' }))
    await waitFor(() => expect(remove).toHaveBeenCalledWith('ws-teste', 'Rui Teste'))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Pessoa «Rui Teste» apagada'))
  })
})

// #216: the Disponível's limit, and the one-time conversion of the old automatic transfer (invented values)
const savingsRule = (over: Partial<SavingsRule> = {}): SavingsRule => ({
  configurable: true, limit: 6000, legacy: true, from: { year: 2026, month: 12 },
  past_transfers: [{ year: 2026, month: 10, amount: 300, previous_available: 6100 }, { year: 2026, month: 11, amount: 300, previous_available: 6200 }],
  dropped_count: 4, accounts_enabled: true, savings_accounts: ['Conta Teste', 'Poupança Teste'], ...over,
})

function setupLimit(rule: SavingsRule) {
  vi.spyOn(api, 'savingsRule').mockResolvedValue(rule)
  const convert = vi.spyOn(api, 'convertSavingsRule').mockResolvedValue({ recalculated: 0, kept: [], account: null, mode: 'accounts' } as unknown as Awaited<ReturnType<typeof api.convertSavingsRule>>)
  const save = vi.spyOn(api, 'setAvailableLimit').mockResolvedValue({ recalculated: 0 } as WriteResult)
  const onDone = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><ConfirmProvider><AvailableLimitSettings ws="ws-teste" onDone={onDone} /></ConfirmProvider></QueryClientProvider>)
  return { convert, save, onDone }
}

describe('AvailableLimitSettings: the limit of the Disponível (#216)', () => {
  it('an old workbook: the limit is fixed until the conversion, which asks first with what it keeps; «Cancelar» writes nothing', async () => {
    const { convert, save } = setupLimit(savingsRule())
    const input = await screen.findByRole('textbox', { name: 'Limite' })
    expect(input).toHaveProperty('disabled', true)
    expect(input.getAttribute('aria-describedby')).toBe('available-limit-why')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Registar em' }), 'Conta Teste')
    await userEvent.click(screen.getByRole('button', { name: 'Desligar passagem automática' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Desligar a passagem automática?' })
    const text = dialog.textContent!.replace(/ /g, ' ')
    expect(text).toContain('As 2 transferências até novembro de 2026, no total de 600,00 €, ficam na poupança, registadas em «Conta Teste».')
    expect(text).toContain('A partir de dezembro de 2026 o dinheiro deixa de passar sozinho para a poupança, e a previsão da poupança desce.')
    expect(text).toContain('Podes desfazer logo a seguir.')
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(convert).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })

  it('confirming converts once, into the chosen account', async () => {
    const { convert, onDone } = setupLimit(savingsRule())
    await userEvent.click(await screen.findByRole('button', { name: 'Desligar passagem automática' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Desligar passagem automática' }))
    await waitFor(() => expect(convert).toHaveBeenCalledWith('ws-teste', 'Poupança Teste'))
    expect(convert).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Passagem automática desligada.'))
  })

  it('without the accounts sheet: no account to pick, the transfers stay in the totals', async () => {
    const { convert } = setupLimit(savingsRule({ accounts_enabled: false, savings_accounts: [] }))
    await userEvent.click(await screen.findByRole('button', { name: 'Desligar passagem automática' }))
    expect(screen.queryByRole('combobox', { name: 'Registar em' })).toBeNull()
    expect(screen.getByRole('alertdialog').textContent!.replace(/ /g, ' ')).toContain('no total de 600,00 €, ficam na poupança.')
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Desligar passagem automática' }))
    await waitFor(() => expect(convert).toHaveBeenCalledWith('ws-teste', null))
  })

  it('after the conversion: the limit is editable, and empty means no alert', async () => {
    const { save, onDone } = setupLimit(savingsRule({ legacy: false, past_transfers: [], dropped_count: 0 }))
    expect(screen.queryByRole('button', { name: 'Desligar passagem automática' })).toBeNull()
    const input = await screen.findByRole('textbox', { name: 'Limite' })
    // pt-PT, grouped, two decimals (review of #216)
    expect(input).toHaveProperty('value', '6\u00a0000,00')
    await userEvent.clear(input)
    await userEvent.type(input, '1.234,50')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar limite' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith('ws-teste', 1234.5))
    await userEvent.clear(input)
    await userEvent.type(input, '4 500,50')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar limite' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith('ws-teste', 4500.5))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Limite do Disponível guardado.'))
    await userEvent.clear(input)
    await userEvent.type(input, '0')
    expect(screen.getByRole('alert').textContent).toBe('Escreve um valor acima de 0, ou deixa vazio para não teres aviso.')
    expect(screen.getByRole('button', { name: 'Guardar limite' })).toHaveProperty('disabled', true)
    await userEvent.clear(input)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar limite' }))
    await waitFor(() => expect(save).toHaveBeenLastCalledWith('ws-teste', null))
  })
})
