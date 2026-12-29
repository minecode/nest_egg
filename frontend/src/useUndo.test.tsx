import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './api'
import { FolderContext, type FolderContextValue } from './storage/folderContext'
import type { FolderState } from './storage/folderStore'
import { ToastProvider } from './Toast'
import { UNDONE_PAST_DAMAGED, useUndo } from './useUndo'

function Writer() {
  const { notifyWrite, undo } = useUndo('pasta')
  return <><button onClick={() => notifyWrite('Despesa adicionada')}>gravar</button><button onClick={undo}>voltar</button></>
}

function renderWriter(state: Extract<FolderState, { ws: string }> | null, click = 'gravar', duration?: number) {
  const folder = state && { state, store: { getState: () => state } } as unknown as FolderContextValue
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider duration={duration}><FolderContext value={folder}><Writer /></FolderContext></ToastProvider>
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByText(click))
}

const base = { name: 'Casa Teste', ws: 'pasta' }

describe('useUndo: the toast after a write', () => {
  it.each<[string, Extract<FolderState, { ws: string }> | null]>([
    ['a saved change', { ...base, status: 'ready', save: { state: 'saved', at: 1 }, backups: 1 }],
    ['the dev harness (no folder)', null],
  ])('%s gets it, with «Desfazer»', (_what, state) => {
    renderWriter(state)
    expect(screen.getByRole('status').textContent).toContain('Despesa adicionada')
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeTruthy()
  })

  it.each<Extract<FolderState, { ws: string }>>([
    { ...base, status: 'ready', save: { state: 'failed', reason: 'io' }, backups: 1 },
    { ...base, status: 'lost' },
  ])('a change that is not in the folder yet is not reported as done (QA-D11): $status', (state) => {
    renderWriter(state)
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('useUndo: Desfazer', () => {
  afterEach(() => vi.restoreAllMocks())

  it('says that the last change was undone', async () => {
    vi.spyOn(api, 'undo').mockResolvedValue({ restored: 'data-1.xlsx', skipped: 0 })
    renderWriter(null, 'voltar')
    expect((await screen.findByRole('status')).textContent).toContain('Última alteração desfeita.')
  })

  it('past a damaged copy, says that it may have undone more, until it is closed (#362)', async () => {
    vi.spyOn(api, 'undo').mockResolvedValue({ restored: 'data-1.xlsx', skipped: 1 })
    renderWriter(null, 'voltar', 10)
    expect((await screen.findByRole('alert')).textContent).toContain(UNDONE_PAST_DAMAGED)
    await new Promise((r) => setTimeout(r, 60))
    expect(screen.getByRole('alert').textContent).toContain(UNDONE_PAST_DAMAGED)
    expect(screen.queryByText(/Última alteração desfeita/)).toBeNull()
  })
})
