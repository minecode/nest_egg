import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { EngineClient } from '../engine/client'
import { ToastProvider } from '../Toast'
import { FolderGate } from './FolderGate'
import type { FolderState, FolderStore } from './folderStore'

/** A store and an engine that only answer what the entry screen reads (invented folder name). */
function renderGate(state: FolderState) {
  const store = {
    getState: () => state, subscribe: () => () => {}, setOpenedListener: vi.fn(), recheck: vi.fn(), markLeaving: vi.fn(), choose: vi.fn(),
  } as unknown as FolderStore
  const load = { state: 'ready' }
  const engine = { subscribeLoad: () => () => {}, getLoad: () => load } as unknown as EngineClient
  render(<ToastProvider><FolderGate store={store} engine={engine}><p>app</p></FolderGate></ToastProvider>)
}

describe('FolderGate: a data file of another format (ADR-0007)', () => {
  it('an old format: says so, never converts, offers another folder', () => {
    renderGate({ status: 'unreadable', name: 'Casa Teste', format: 'old' })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('O ficheiro de dados desta pasta está num formato antigo')
    expect(screen.getByText(/já não abre este formato/).textContent).toContain('Não alterámos nada.')
    expect(screen.getByRole('button', { name: 'Escolher outra pasta' })).toBeTruthy()
  })

  it('a newer format: asks for a newer app', () => {
    renderGate({ status: 'unreadable', name: 'Casa Teste', format: 'newer' })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Este ficheiro precisa de uma versão mais recente da app')
  })

  it('a damaged file keeps the §3d text', () => {
    renderGate({ status: 'unreadable', name: 'Casa Teste' })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Não conseguimos ler o ficheiro de dados desta pasta')
  })
})

describe('FolderGate: the demo cannot open (#253)', () => {
  it('the folder entry says so, as an alert', () => {
    renderGate({ status: 'no-folder', problem: 'demo' })
    expect(screen.getByRole('alert').textContent).toBe('Os dados de exemplo não estão disponíveis.')
    expect(screen.getByRole('button', { name: 'Escolher pasta' })).toBeTruthy()
  })

  it('no alert before the demo is asked for', () => {
    renderGate({ status: 'no-folder' })
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
