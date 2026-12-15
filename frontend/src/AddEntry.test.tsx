import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddEntryDialog } from './AddEntry'
import { api, type Meta } from './api'

const meta = (today: string, years: number[]) =>
  ({ today, years, tabs: [], people: ['A'], workspace: { settings: {} }, salary_mode: 'bruto' }) as unknown as Meta

function renderDialog(m: Meta) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <AddEntryDialog ws="w1" meta={m} kinds={['despesa']} onClose={() => {}} onDone={() => {}} />
    </QueryClientProvider>,
  )
}

const yearSelect = () => screen.getAllByRole('combobox')[0] as HTMLSelectElement
const monthSelect = () => screen.getAllByRole('combobox')[1] as HTMLSelectElement

describe('AddEntryDialog default period (P0-12)', () => {
  beforeEach(() => { vi.spyOn(api, 'expenses').mockReturnValue(new Promise(() => {})) })
  afterEach(() => { vi.restoreAllMocks() })

  it('January without the new year tab: selects the missing year, explains it and offers no form', () => {
    renderDialog(meta('2027-01-10', [2025, 2026]))
    expect(yearSelect().value).toBe('2027')
    expect(monthSelect().value).toBe('1')
    expect(screen.getByRole('alert').textContent).toContain('O ano 2027 ainda não existe no ficheiro.')
    expect(screen.queryByRole('button', { name: /Adicionar despesa/ })).toBeNull()
    expect(api.expenses).not.toHaveBeenCalled()
  })

  it('choosing an existing year explicitly brings the form back', () => {
    renderDialog(meta('2027-01-10', [2025, 2026]))
    fireEvent.change(yearSelect(), { target: { value: '2026' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: /Adicionar despesa/ })).toBeTruthy()
    expect(api.expenses).toHaveBeenCalledWith('w1', 2026)
  })

  it('January with the new year tab: January of the new year, form available', () => {
    renderDialog(meta('2027-01-10', [2025, 2026, 2027]))
    expect(yearSelect().value).toBe('2027')
    expect(monthSelect().value).toBe('1')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: /Adicionar despesa/ })).toBeTruthy()
  })
})
