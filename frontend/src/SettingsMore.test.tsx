import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type WriteResult } from './api'
import { ConfirmProvider } from './primitives/Confirm'
import { PeopleSettings } from './SettingsMore'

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
