import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FolderContext, type FolderContextValue } from './storage/folderContext'
import type { FolderState } from './storage/folderStore'
import { ToastProvider } from './Toast'
import { useUndo } from './useUndo'

function Writer() {
  const { notifyWrite } = useUndo('pasta')
  return <button onClick={() => notifyWrite('Despesa adicionada')}>gravar</button>
}

function renderWriter(state: Extract<FolderState, { ws: string }> | null) {
  const folder = state && { state, store: { getState: () => state } } as unknown as FolderContextValue
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider><FolderContext value={folder}><Writer /></FolderContext></ToastProvider>
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByText('gravar'))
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
