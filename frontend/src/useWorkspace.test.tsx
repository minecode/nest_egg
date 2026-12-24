import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, type Meta } from './api'
import { qk } from './queryKeys'
import { useWorkspace } from './useWorkspace'

const ws = { id: 'w', name: 'Casa', created_at: '', updated_at: '', original_filename: null, settings: {} }
const meta = (years: number[]) => ({
  workspace: ws, years, year_horizon: 10, hidden_years: [], tabs: [], people: ['Ana'], today: '2026-06-10',
}) as Meta

afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

describe('useWorkspace: the year on screen', () => {
  it('falls back to the default when the year picked is no longer shown (horizon lowered, P0-2)', async () => {
    vi.spyOn(api, 'workspaces').mockResolvedValue({ workspaces: [ws] } as Awaited<ReturnType<typeof api.workspaces>>)
    const metaSpy = vi.spyOn(api, 'meta').mockResolvedValue(meta([2025, 2026, 2027, 2028, 2036]))
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useWorkspace(), { wrapper })
    await waitFor(() => expect(result.current.year).toBe(2026))
    act(() => result.current.setYear(2036))
    expect(result.current.year).toBe(2036)
    metaSpy.mockResolvedValue(meta([2025, 2026, 2027]))
    await act(() => qc.invalidateQueries({ queryKey: qk.meta('w') }))
    await waitFor(() => expect(result.current.year).toBe(2026))
  })
})
