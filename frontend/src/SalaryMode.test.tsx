import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddEntryDialog } from './AddEntry'
import { api, type Meta, type SalaryMode } from './api'
import { SalaryModeSettings } from './SalaryModeSettings'

const meta = (salary_mode: SalaryMode) =>
  ({ today: '2026-12-10', years: [2026], tabs: [], people: ['Ana'], workspace: { settings: {} }, salary_mode }) as unknown as Meta

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

describe('salary mode (P1-14)', () => {
  beforeEach(() => {
    const never = () => new Promise<never>(() => {})
    vi.spyOn(api, 'income').mockImplementation(never)
    vi.spyOn(api, 'simulate').mockImplementation(never)
    vi.spyOn(api, 'irsSituation').mockImplementation(never)
    vi.spyOn(api, 'irsTables').mockImplementation(never)
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('net mode: the salary form asks only for the net, with no IRS fields', () => {
    wrap(<AddEntryDialog ws="w1" meta={meta('liquido')} kinds={['salario']} onClose={() => {}} onDone={() => {}} />)
    expect(screen.queryByText('Bruto (IRS Portugal)')).toBeNull()
    expect(screen.queryByText(/Vencimento base bruto/)).toBeNull()
    expect(screen.getByText(/Vencimento líquido \(€\)/)).toBeTruthy()
  })

  it('gross mode: the form offers gross (with IRS) and net', () => {
    wrap(<AddEntryDialog ws="w1" meta={meta('bruto')} kinds={['salario']} onClose={() => {}} onDone={() => {}} />)
    expect(screen.getByText('Bruto (IRS Portugal)')).toBeTruthy()
    expect(screen.getByText(/Vencimento base bruto/)).toBeTruthy()
  })

  it('Definições › Vencimento saves the chosen mode', async () => {
    vi.spyOn(api, 'meta').mockResolvedValue(meta('bruto'))
    const save = vi.spyOn(api, 'setSalaryMode').mockResolvedValue({ salary_mode: 'liquido' } as Awaited<ReturnType<typeof api.setSalaryMode>>)
    const done = vi.fn()
    wrap(<SalaryModeSettings ws="w1" onDone={done} />)
    const net = await screen.findByRole('radio', { name: /Vencimento líquido/ })
    await waitFor(() => expect((screen.getByRole('radio', { name: /Vencimento bruto/ }) as HTMLInputElement).checked).toBe(true))
    fireEvent.click(net)
    await waitFor(() => expect(save).toHaveBeenCalledWith('w1', 'liquido'))
    await waitFor(() => expect(done).toHaveBeenCalledWith(expect.stringContaining('líquido')))
  })
})
