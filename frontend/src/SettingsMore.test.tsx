import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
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

// #216/#212: the Disponível's limit (invented values). The current format has no automatic transfer: no conversion here.
const savingsRule = (over: Partial<SavingsRule> = {}): SavingsRule => ({ configurable: true, limit: 6000, ...over })

function setupLimit(rule: SavingsRule) {
  vi.spyOn(api, 'savingsRule').mockResolvedValue(rule)
  const save = vi.spyOn(api, 'setAvailableLimit').mockResolvedValue({ recalculated: 0 } as WriteResult)
  const onDone = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><ConfirmProvider><AvailableLimitSettings ws="ws-teste" onDone={onDone} /></ConfirmProvider></QueryClientProvider>)
  return { save, onDone }
}

describe('AvailableLimitSettings: the limit of the Disponível (#216)', () => {
  it('no old-workbook conversion in the app (#212): only the limit', async () => {
    setupLimit(savingsRule())
    expect(await screen.findByRole('textbox', { name: 'Limite' })).toHaveProperty('disabled', false)
    expect(screen.queryByRole('button', { name: /passagem automática/ })).toBeNull()
    expect(screen.queryByText(/passa dinheiro para a poupança sozinho/)).toBeNull()
  })

  it('a workbook without the place for the limit shows nothing', async () => {
    setupLimit(savingsRule({ configurable: false }))
    await waitFor(() => expect(api.savingsRule).toHaveBeenCalled())
    expect(screen.queryByRole('heading', { name: 'Limite do Disponível' })).toBeNull()
  })

  it('the limit is editable, and empty means no alert', async () => {
    const { save, onDone } = setupLimit(savingsRule())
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
