// @vitest-environment jsdom
// #311: the main account's opening balance, changed from Contas and from Definições › Contas with one dialog.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AccountsPage, AccountsSettings } from './Accounts'
import { api, fmt, type Accounts, type MainOpening, type WriteResult } from './api'
import { MAIN } from './mainAccountText'
import { ConfirmProvider } from './primitives/Confirm'
import { EngineError } from './transport/errors'

const OPENING: MainOpening = { value: 800.5, year: 2026, month: 12, editable: true }
const accounts = (main_opening: MainOpening | null): Accounts => ({
  types: [{ row: 2, name: 'Conta poupança', bucket: 'Poupança', note: null }], buckets: ['Investimento', 'Poupança', 'Outras contas'],
  accounts: [{ row: 2, name: 'Cofre', type: 'Conta poupança', bucket: 'Poupança', initial: 100, active: true, note: null }],
  movements: [], entries: [], balances: { Cofre: [{ year: 2026, month: 12, reforco: 0, rendimento: 0, liquidacao: 0, entradas: 0, saidas: 0, saldo: 100 }] },
  main: [{ year: 2026, month: 12, saldo: 950, is_future: false }], main_opening, today: '2026-12-28',
})

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const pages = [
  ['Contas', AccountsPage, 'Alterar saldo inicial'],
  ['Definições › Contas', AccountsSettings, 'Editar o saldo inicial da conta principal'],
] as const

function setup(Page: (typeof pages)[number][1], opening: MainOpening | null = OPENING) {
  const load = vi.spyOn(api, 'accounts').mockResolvedValue(accounts(opening))
  const save = vi.spyOn(api, 'setMainOpening').mockResolvedValue({ recalculated: 0 } as WriteResult)
  const onDone = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider><Page ws="w1" year={2026} onDone={onDone} /></ConfirmProvider>
    </QueryClientProvider>)
  return { load, save, onDone, qc, user: userEvent.setup() }
}

describe.each(pages)('the main account in %s', (_, Page, button) => {
  it('shows the opening balance with its month, and changes it', async () => {
    const { load, save, onDone, user } = setup(Page)
    const open = await screen.findByRole('button', { name: button })
    expect(document.body.textContent).toContain('Saldo no início de dezembro de 2026')
    expect(document.body.textContent).toContain(fmt.eur(800.5))
    await user.click(open)
    const dialog = screen.getByRole('dialog', { name: MAIN.title })
    const field = within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Saldo no início de dezembro de 2026' })
    expect(field.value).toBe('800,50')
    expect(document.activeElement).toBe(field)
    await user.clear(field)
    await user.type(field, '-1234,5')
    load.mockResolvedValue(accounts({ ...OPENING, value: -1234.5 }))
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(save.mock.calls).toEqual([['w1', -1234.5]])
    expect(onDone.mock.calls).toEqual([[MAIN.saved]])
    expect(document.body.textContent).toContain(fmt.eur(-1234.5)) // read again after the save
    expect(document.activeElement).toBe(screen.getByRole('button', { name: button }))
  })

  it('left empty it is 0; the same value saves nothing', async () => {
    const { save, onDone, user } = setup(Page)
    await user.click(await screen.findByRole('button', { name: button }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(save).not.toHaveBeenCalled()
    expect(onDone).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: button }))
    await user.clear(screen.getByRole('textbox', { name: /^Saldo no início/ }))
    await user.keyboard('{Enter}')
    await waitFor(() => expect(save.mock.calls).toEqual([['w1', null]]))
  })

  it('what is not a number is not saved, and an error of the engine keeps the dialog open', async () => {
    const { save, onDone, user } = setup(Page)
    save.mockRejectedValue(new EngineError('cell_not_editable', MAIN.locked))
    await user.click(await screen.findByRole('button', { name: button }))
    const field = screen.getByRole('textbox', { name: /^Saldo no início/ })
    await user.clear(field)
    await user.type(field, 'muito')
    expect(within(screen.getByRole('dialog')).getByRole<HTMLButtonElement>('button', { name: 'Guardar' }).disabled).toBe(true)
    await user.keyboard('{Enter}')
    expect(save).not.toHaveBeenCalled()
    await user.clear(field)
    await user.type(field, '10')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
    expect(await within(screen.getByRole('dialog')).findByText(MAIN.locked)).toBeTruthy()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('read again while the dialog is open: an untouched field does not write the old value back', async () => {
    const { load, save, user, qc } = setup(Page)
    await user.click(await screen.findByRole('button', { name: button }))
    load.mockResolvedValue(accounts({ ...OPENING, value: 1200 }))
    await act(() => qc.invalidateQueries())
    await waitFor(() => expect(document.body.textContent).toContain(fmt.eur(1200)))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(save).not.toHaveBeenCalled()
  })

  it('while it saves, the dialog waits: Cancelar and Esc do not close it, a second Guardar does not save twice', async () => {
    const { save, onDone, user } = setup(Page)
    let finish = (_: WriteResult) => {}
    save.mockReturnValue(new Promise((ok) => { finish = ok }))
    await user.click(await screen.findByRole('button', { name: button }))
    const dialog = screen.getByRole('dialog')
    await user.clear(within(dialog).getByRole('textbox'))
    await user.type(within(dialog).getByRole('textbox'), '900')
    const guardar = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Guardar' })
    await user.click(guardar)
    await waitFor(() => expect(guardar.getAttribute('aria-busy')).toBe('true'))
    expect(guardar.disabled).toBe(false) // busy, not disabled: a browser would take the focus away
    expect(document.activeElement).toBe(guardar)
    await user.click(guardar)
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeTruthy()
    finish({ recalculated: 0 } as WriteResult)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(save).toHaveBeenCalledTimes(1)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a balance the app cannot change is shown with the reason, without a button', async () => {
    setup(Page, { ...OPENING, editable: false })
    expect(await screen.findByText((t) => t.includes(MAIN.locked))).toBeTruthy()
    expect(document.body.textContent).toContain(fmt.eur(800.5))
    expect(screen.queryByRole('button', { name: button })).toBeNull()
  })

  it('without a balance to read, the page is as it was', async () => {
    setup(Page, null)
    await screen.findAllByText('Cofre')
    expect(screen.queryByRole('button', { name: button })).toBeNull()
    expect(document.body.textContent).not.toContain('Saldo no início')
  })
})
