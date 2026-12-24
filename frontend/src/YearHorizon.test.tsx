import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type Meta } from './api'
import { YearHorizonSettings } from './SettingsMore'

const ws = { id: 'w', name: 'Casa', created_at: '', updated_at: '', original_filename: null, settings: {} }
const meta = (over: Partial<Meta> = {}) => ({
  workspace: ws, years: [2025, 2026], year_horizon: 10, hidden_years: [], tabs: [], people: ['Ana'], today: '2026-06-10', ...over,
}) as Meta

function setup(m: Meta) {
  vi.spyOn(api, 'meta').mockResolvedValue(m)
  const set = vi.spyOn(api, 'setYearHorizon').mockResolvedValue({ recalculated: 0, backup: 'b' })
  const onDone = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><YearHorizonSettings ws="w" onDone={onDone} /></QueryClientProvider>)
  return { set, onDone }
}

afterEach(() => vi.restoreAllMocks())

describe('YearHorizonSettings (P0-2, #49)', () => {
  it('shows the horizon as years after this one and saves a new number', async () => {
    const { set, onDone } = setup(meta())
    const field = await screen.findByLabelText('Anos depois de 2026')
    expect((field as HTMLInputElement).value).toBe('10')
    expect(screen.getByText('Vês os anos até 2036.')).toBeTruthy()
    await userEvent.clear(field)
    await userEvent.type(field, '3')
    expect(screen.getByText('Vês os anos até 2029.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(set).toHaveBeenCalledWith('w', 3)
    expect(onDone).toHaveBeenCalledWith('Passas a ver os anos até 2029.')
  })

  it('refuses a number outside 0 to 50 without saving', async () => {
    const { set } = setup(meta())
    const field = await screen.findByLabelText('Anos depois de 2026')
    await userEvent.clear(field)
    await userEvent.type(field, '51')
    expect(screen.getByRole('alert').textContent).toBe('Escreve um número de 0 a 50.')
    expect((screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement).disabled).toBe(true)
    expect(set).not.toHaveBeenCalled()
  })

  it('says that years after the horizon are hidden, never deleted', async () => {
    setup(meta({ year_horizon: 1, hidden_years: [2030, 2031] }))
    expect(await screen.findByText(/O ficheiro tem anos depois deste limite \(2030, 2031\)\. Ficam escondidos, mas não são apagados\./)).toBeTruthy()
  })
})
