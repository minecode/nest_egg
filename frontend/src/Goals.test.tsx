import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type Goal } from './api'
import { GoalsPanel } from './Goals'
import { ConfirmProvider } from './primitives/Confirm'
import { EngineError } from './transport/errors'

// invented data only
function renderPanel(startAdding?: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}><ConfirmProvider>
      <GoalsPanel ws="w1" goals={[]} rows={[]} today="2026-12-17" startAdding={startAdding} />
    </ConfirmProvider></QueryClientProvider>,
  )
}

describe('Planear › Objetivos: «Adicionar objetivo» (#201)', () => {
  it('without goals: the button and the empty sentence in the voz.md style', async () => {
    const user = userEvent.setup()
    renderPanel()
    expect(screen.getByText('Ainda não há objetivos. Por exemplo, «Entrada da casa: 60 000 € de poupança em 2028».')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Nome' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Adicionar objetivo' }))
    expect(screen.getByRole('textbox', { name: 'Nome' })).toBeTruthy()
    // opened by hand: the focus stays on the button's place (no jump)
    expect(document.activeElement).not.toBe(screen.getByRole('textbox', { name: 'Nome' }))
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeTruthy()
  })

  it('arriving through #planear/objetivos/novo: the form open, the focus on its first field', () => {
    renderPanel(true)
    const name = screen.getByRole('textbox', { name: 'Nome' })
    expect(document.activeElement).toBe(name)
    expect(screen.queryByRole('button', { name: 'Adicionar objetivo' })).toBeNull()
  })
})

describe('Planear › Objetivos: only the goal on screen is changed (#75)', () => {
  afterEach(() => vi.restoreAllMocks())

  const goal = (o: Partial<Goal> = {}): Goal => ({
    row: 3, name: 'Férias', value: 900, date: '2027-06', target_date: '2027-06-30', precision: 'mes', metric: 'poupanca',
    metric_label: 'Poupança', note: 'Verão', current: 100, progress: 0.11, projected: null, beyond_projection: false,
    months_left: 6, missing: 800, monthly_needed: 133, status: 'sem_projecao', created: '2026-12-01', ...o,
  } as Goal)
  const SHOWN = { name: 'Férias', value: 900, when: '2027-06', metric: 'poupanca', note: 'Verão' }
  const CHANGED = 'Isto mudou entretanto. Mostramos agora a versão mais recente. Tenta outra vez.'

  function panel(first: Goal[]) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const refreshed = vi.spyOn(qc, 'invalidateQueries')
    const ui = (goals: Goal[]) => (
      <QueryClientProvider client={qc}><ConfirmProvider>
        <GoalsPanel ws="w1" goals={goals} rows={[]} today="2026-12-17" />
      </ConfirmProvider></QueryClientProvider>
    )
    const { rerender } = render(ui(first))
    return { refreshed, read: (goals: Goal[]) => rerender(ui(goals)) }
  }

  it('editing sends the goal the form was opened with, also when its row holds another one by then', async () => {
    const user = userEvent.setup()
    const update = vi.spyOn(api, 'updateGoal').mockRejectedValue(new EngineError('conflict', CHANGED, { status: 400 }))
    const { read, refreshed } = panel([goal()])
    await user.click(screen.getByRole('button', { name: 'Editar' }))
    const value = screen.getByRole('textbox', { name: /^Valor objetivo/ })
    await user.clear(value)
    await user.type(value, '1000')
    // the list is read again under the open form, and that row holds another goal by then
    read([goal({ name: 'Barco', value: 5000, note: null })])
    await user.click(screen.getByRole('button', { name: 'Guardar alterações' }))
    expect(update).toHaveBeenCalledWith('w1', 3, { name: 'Férias', value: 1000, when: '2027-06', metric: 'poupanca', note: 'Verão', expected: SHOWN })

    // refused: the form closes, the list is read again, and it says why at the top, where the focus goes
    expect((await screen.findByRole('alert')).textContent).toContain(CHANGED)
    expect(screen.queryByRole('button', { name: 'Guardar alterações' })).toBeNull()
    expect(refreshed).toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Objetivos' }))
    // the next try starts clean
    await user.click(screen.getByRole('button', { name: 'Editar' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Nome' }).value).toBe('Barco')
  })

  it('deleting sends the goal the question named; one that changed stays, with the reason', async () => {
    const user = userEvent.setup()
    const del = vi.spyOn(api, 'deleteGoal').mockRejectedValueOnce(new EngineError('conflict', CHANGED, { status: 400 })).mockResolvedValue({} as never)
    const { read, refreshed } = panel([goal()])
    await user.click(screen.getByRole('button', { name: 'Apagar' }))
    await screen.findByRole('alertdialog', { name: 'Apagar o objetivo «Férias»?' })
    read([goal({ name: 'Barco' })])
    await user.click(screen.getByRole('button', { name: 'Apagar objetivo' }))
    expect(del).toHaveBeenCalledWith('w1', 3, SHOWN)
    expect((await screen.findByRole('alert')).textContent).toContain(CHANGED)
    expect(refreshed).toHaveBeenCalledOnce()

    await user.click(screen.getByRole('button', { name: 'Apagar' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'Apagar objetivo' }))
    await waitFor(() => expect(refreshed).toHaveBeenCalledTimes(2))
    expect(del).toHaveBeenLastCalledWith('w1', 3, { ...SHOWN, name: 'Barco' })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a delete under way: no second one, and its error shows even with a form opened meanwhile, until a save works', async () => {
    const user = userEvent.setup()
    let fail: (e: unknown) => void = () => {}
    const del = vi.spyOn(api, 'deleteGoal').mockReturnValue(new Promise((_, no) => { fail = no }))
    vi.spyOn(api, 'updateGoal').mockResolvedValue({} as never)
    panel([goal(), goal({ row: 4, name: 'Barco' })])
    await user.click(screen.getAllByRole('button', { name: 'Apagar' })[0])
    await user.click(await screen.findByRole('button', { name: 'Apagar objetivo' }))
    for (const b of screen.getAllByRole<HTMLButtonElement>('button', { name: 'Apagar' })) expect(b.disabled).toBe(true)
    await user.click(screen.getAllByRole('button', { name: 'Editar' })[1])
    fail(new EngineError('write_refused', 'Não foi possível guardar.', { status: 500 }))
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível guardar.')
    expect(del).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Guardar alterações' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar alterações' })).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a refused edit says its own reason, over an older error', async () => {
    const user = userEvent.setup()
    vi.spyOn(api, 'deleteGoal').mockRejectedValue(new EngineError('write_refused', 'Não foi possível guardar.', { status: 500 }))
    vi.spyOn(api, 'updateGoal').mockRejectedValue(new EngineError('conflict', CHANGED, { status: 400 }))
    panel([goal(), goal({ row: 4, name: 'Barco' })])
    await user.click(screen.getAllByRole('button', { name: 'Editar' })[0])
    await user.click(screen.getByRole('button', { name: 'Apagar' }))
    await user.click(await screen.findByRole('button', { name: 'Apagar objetivo' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível guardar.')
    await user.click(screen.getByRole('button', { name: 'Guardar alterações' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(CHANGED))
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Objetivos' }))
  })

  it('a goal that leaves the list under its open form: it says so, and its row does not open another one later', async () => {
    const user = userEvent.setup()
    const { read } = panel([goal()])
    await user.click(screen.getByRole('button', { name: 'Editar' }))
    read([])
    expect((await screen.findByRole('alert')).textContent).toBe(CHANGED)
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Objetivos' }))
    read([goal({ name: 'Barco' })])
    expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Nome' })).toBeNull()
  })
})
