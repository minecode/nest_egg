import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { EngineClient, EngineLoad } from '../engine/client'
import { loadEntryScreens } from '../test/entryScreens'
import { ToastProvider } from '../Toast'
import { FolderGate } from './FolderGate'
import type { FolderState, FolderStore } from './folderStore'

beforeAll(loadEntryScreens)

/** A store and an engine that only answer what the entry screen reads (invented folder name). */
function renderGate(state: FolderState) {
  const store = {
    getState: () => state, subscribe: () => () => {}, setOpenedListener: vi.fn(), openCopy: vi.fn(async () => {}), recheck: vi.fn(), markLeaving: vi.fn(), choose: vi.fn(), reopen: vi.fn(async () => {}), downloadUnsaved: vi.fn(),
  } as unknown as FolderStore
  const load = { state: 'ready' }
  const engine = { subscribeLoad: () => () => {}, getLoad: () => load } as unknown as EngineClient
  render(<ToastProvider><FolderGate store={store} engine={engine}><p>app</p></FolderGate></ToastProvider>)
  return store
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

  it('a file that cannot be read may be readable in a moment: «Tentar outra vez», next to «Escolher outra pasta» (QA-D13)', () => {
    const store = renderGate({ status: 'unreadable', name: 'Casa Teste' })
    fireEvent.click(screen.getByRole('button', { name: 'Tentar outra vez' }))
    expect(store.reopen).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Escolher outra pasta' }))
    expect(store.choose).toHaveBeenCalledTimes(1)
  })

  it('with a change that is only in this window: it says so and gives the file, and no button there loses it (QA-D15)', () => {
    const store = renderGate({ status: 'unreadable', name: 'Casa Teste', unsaved: true })
    expect(screen.getByText('As alterações que ainda não foram guardadas continuam aqui.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Descarregar ficheiro' }))
    expect(store.downloadUnsaved).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Tentar outra vez' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Escolher outra pasta' })).toBeNull()
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true })), 'closing the tab asks').toBe(false)
  })

  const offer = { copies: 7, copy: { name: 'data-x.xlsx', at: '2025-12-12T09:05:41', skipped: 0 }, stamp: { size: 3, lastModified: 1 } }

  it('with copies in the folder: how many, the date of the newest, where the damaged file goes, and the button is the main one (#322)', () => {
    const store = renderGate({ status: 'unreadable', name: 'Casa Teste', offer })
    expect(screen.getByText(/^Encontrámos 7 cópias de segurança nesta pasta\. A mais recente é de 12 dez 2025 às 09:05/)).toBeTruthy()
    expect(screen.getByText(/fica guardado numa pasta chamada «danificados»/)).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Abrir a cópia mais recente' })
    expect(screen.getAllByRole('button').filter((b) => b.classList.contains('primary'))).toEqual([button])
    fireEvent.click(button)
    expect(store.openCopy).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Tentar outra vez' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Escolher outra pasta' })).toBeTruthy()
  })

  it('copies that do not open: it says so, and there is no button for them', () => {
    renderGate({ status: 'unreadable', name: 'Casa Teste', offer: { ...offer, copy: null } })
    expect(screen.getByText(/mas não conseguimos abrir nenhuma\.$/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Abrir a cópia mais recente' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Tentar outra vez' }).className).toBe('primary')
  })

  it('a copy that did not open: the reason is announced and the button is still there', () => {
    renderGate({ status: 'unreadable', name: 'Casa Teste', offer, problem: 'busy' })
    expect(screen.getByRole('alert').textContent).toBe('Não foi possível abrir a cópia. Fecha o ficheiro no Excel e tenta outra vez.')
    expect(screen.getByRole('button', { name: 'Abrir a cópia mais recente' })).toBeTruthy()
  })

  it('another format is not read by trying again: no such button', () => {
    renderGate({ status: 'unreadable', name: 'Casa Teste', format: 'old' })
    expect(screen.queryByRole('button', { name: 'Tentar outra vez' })).toBeNull()
  })
})

describe('FolderGate: one loading screen (#351)', () => {
  it('the folder opens behind the splash the page started with: the same bar, no card and no other text', () => {
    let state: FolderState = { status: 'checking' }
    let load: EngineLoad = { state: 'loading', done: 2, total: 5 }
    const listeners = new Set<() => void>()
    const subscribe = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn) }
    const go = (change: () => void) => act(() => { change(); listeners.forEach((l) => l()) })
    const store = { getState: () => state, subscribe, setOpenedListener: vi.fn() } as unknown as FolderStore
    const engine = { getLoad: () => load, subscribeLoad: subscribe } as unknown as EngineClient
    render(<ToastProvider><FolderGate store={store} engine={engine}><p>app</p></FolderGate></ToastProvider>)
    const bar = screen.getByRole('progressbar', { name: 'A preparar a app' })
    const seen = () => [bar.isConnected, bar.getAttribute('value'), bar.parentElement?.querySelector('[role="status"]')?.textContent]
    expect(seen()).toEqual([true, '40', 'A preparar a app… 40%'])
    go(() => { state = { status: 'opening', name: 'Casa Teste' } })
    expect(seen()).toEqual([true, '40', 'A preparar a app… 40%'])
    expect(screen.queryByRole('heading')).toBeNull()
    go(() => { load = { state: 'loading', done: 4, total: 5 } })
    expect(seen()).toEqual([true, '80', 'A preparar a app… 80%'])
    go(() => { load = { state: 'ready', ms: 1 } })  // the file is still being read: the bar waits, it does not empty
    expect(seen()).toEqual([true, '90', 'A preparar a app… 90%'])
    go(() => { state = { status: 'ready', name: 'Casa Teste', ws: 'pasta', save: { state: 'saved', at: null }, backups: 0 } as unknown as FolderState })
    expect(screen.getByText('app')).toBeTruthy()
    expect(bar.isConnected).toBe(false)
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

describe('FolderGate: a change that is not in the folder yet (QA-D11)', () => {
  const ready = (save: Extract<FolderState, { status: 'ready' }>['save']): FolderState => ({ status: 'ready', name: 'Casa Teste', ws: 'pasta', save, backups: 1 })
  const failed = ready({ state: 'failed', reason: 'disk_full' })
  function renderMoving(first: FolderState) {
    let state = first
    const listeners = new Set<() => void>()
    const store = {
      getState: () => state, subscribe: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn) },
      setOpenedListener: vi.fn(), recheck: vi.fn(), markLeaving: vi.fn(), retrySave: vi.fn(async () => {}), grant: vi.fn(async () => {}), useFileVersion: vi.fn(async () => {}),
    }
    const load = { state: 'ready' }
    const engine = { subscribeLoad: () => () => {}, getLoad: () => load } as unknown as EngineClient
    render(<ToastProvider><FolderGate store={store as unknown as FolderStore} engine={engine}><p>app</p></FolderGate></ToastProvider>)
    return { store, go: (next: FolderState) => act(() => { state = next; listeners.forEach((l) => l()) }) }
  }

  it('says so in a toast that stays, with «Tentar outra vez», and goes away once it is saved', () => {
    const { store, go } = renderMoving(ready({ state: 'saved', at: 1 }))
    expect(screen.queryByRole('alert')).toBeNull()
    go(failed)
    expect(screen.getByRole('alert').textContent).toContain('Não foi possível guardar. O disco está cheio. As tuas alterações continuam aqui.')
    fireEvent.click(screen.getByRole('button', { name: 'Tentar outra vez' }))
    expect(store.retrySave).toHaveBeenCalledTimes(1)
    // the retry fails too: said again
    go(ready({ state: 'saving' }))
    expect(screen.queryByRole('alert')).toBeNull()
    go(failed)
    expect(screen.getByRole('alert')).toBeTruthy()
    // saved by another route (the indicator, the next change): the toast does not stay to say otherwise
    go(ready({ state: 'saved', at: 2 }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('closed by the person, a repeated failure of the same save does not bring it back', () => {
    const { go } = renderMoving(failed)
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    go({ ...failed })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('access lost: «Dar acesso outra vez»', () => {
    const { store } = renderMoving({ status: 'lost', name: 'Casa Teste', ws: 'pasta' })
    expect(screen.getByRole('alert').textContent).toContain('Sem acesso à pasta «Casa Teste». As alterações que ainda não foram guardadas continuam aqui.')
    fireEvent.click(screen.getByRole('button', { name: 'Dar acesso outra vez' }))
    expect(store.grant).toHaveBeenCalledTimes(1)
    // the browser's question was refused: still lost, and the toast is still there to try again
    expect(screen.getByRole('button', { name: 'Dar acesso outra vez' })).toBeTruthy()
  })

  it('changed outside the app too: says where the change made here goes, and how to get it back', () => {
    const { store, go } = renderMoving(failed)
    go({ status: 'external-change', name: 'Casa Teste', ws: 'pasta', unsaved: true })
    expect(screen.getByRole('alert').textContent).toContain('a tua versão vai para uma cópia de segurança. Depois de usares a versão do ficheiro, «Desfazer» volta à tua.')
    fireEvent.click(screen.getByRole('button', { name: 'Usar a versão do ficheiro' }))
    expect(store.useFileVersion).toHaveBeenCalledTimes(1)
    // the copy of the version made here could not be written: says why, and the same button tries again (QA-D13)
    go({ status: 'external-change', name: 'Casa Teste', ws: 'pasta', unsaved: true, failed: 'disk_full' })
    expect(screen.getByRole('alert').textContent).toContain('O ficheiro foi alterado noutro programa. Não foi possível guardar. O disco está cheio. As tuas alterações continuam aqui.')
    expect(screen.getByRole('button', { name: 'Usar a versão do ficheiro' })).toBeTruthy()
    // nothing made here is at stake: the indicator is enough
    go({ status: 'external-change', name: 'Casa Teste', ws: 'pasta' })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('closing the tab asks while a change is only in this window, and never with everything saved (QA-D14)', () => {
    const asks = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented }
    const saved = ready({ state: 'saved', at: 1 })
    const folder = { name: 'Casa Teste', ws: 'pasta' }
    const { go } = renderMoving(saved)
    expect(asks()).toBe(false)
    const cases: [string, FolderState, boolean][] = [
      ['a save under way', ready({ state: 'saving' }), true],
      ['a failed save', failed, true],
      ['access lost with a change pending', { status: 'lost', ...folder, unsaved: true }, true],
      ['access lost, everything saved', { status: 'lost', ...folder, unsaved: false }, false],
      ['changed outside the app with a change pending', { status: 'external-change', ...folder, unsaved: true }, true],
      ['changed outside the app, everything saved', { status: 'external-change', ...folder, unsaved: false }, false],
      ['another window has the folder', { status: 'locked-elsewhere', ...folder }, false],
      ['another window has the folder and a change is only here', { status: 'locked-elsewhere', ...folder, unsaved: true }, true],
    ]
    for (const [what, state, expected] of cases) {
      go(state)
      expect(asks(), what).toBe(expected)
      go(saved)
      expect(asks(), `saved after: ${what}`).toBe(false)
    }
  })
})
