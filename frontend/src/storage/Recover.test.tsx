import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EngineClient } from '../engine/client'
import { loadEntryScreens } from '../test/entryScreens'
import { ToastProvider } from '../Toast'
import { FolderContext, PRIVACY, PRIVACY_LIMITED, privacySentence } from './folderContext'
import { FolderGate } from './FolderGate'
import type { FolderState, FolderStore } from './folderStore'
import { indicatorView } from './indicator'
import type { CopyInfo } from './recovery'
import { StorageNotices } from './StorageNotices'

const now = Date.now()
const copy = (over: Partial<CopyInfo> = {}): CopyInfo => ({
  id: 'a', name: 'Casa Teste', fileName: 'casa.xlsx', changes: 3, fresh: false, firstAt: now - 600_000, lastAt: now - 180_000, downloadedAt: null, ...over,
})

async function gate(first: FolderState, load: 'ready' | 'failed' = 'ready') {
  let state = first
  const listeners = new Set<() => void>()
  const store = {
    getState: () => state, subscribe: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn) },
    setOpenedListener: vi.fn(), recheck: vi.fn(), markLeaving: vi.fn(), flushCopy: vi.fn(), restoreCopy: vi.fn(),
    resume: vi.fn(async () => {}), downloadCopy: vi.fn(), discardCopy: vi.fn(async () => true), leaveRecover: vi.fn(), showCopies: vi.fn(),
  }
  const loaded = { state: load }
  const engine = { subscribeLoad: () => () => {}, getLoad: () => loaded } as unknown as EngineClient
  render(<ToastProvider><FolderGate store={store as unknown as FolderStore} engine={engine}><p>app</p></FolderGate></ToastProvider>)
  // the screens under test are their own chunk
  await act(async () => { await import('./Recover') })
  return { store, move: (s: FolderState) => act(() => { state = s; listeners.forEach((l) => l()) }) }
}
const h1 = () => screen.getByRole('heading', { level: 1 })
const button = (name: string) => screen.getByRole('button', { name })
const buttons = () => screen.getAllByRole('button').map((b) => b.textContent)

beforeAll(loadEntryScreens)
beforeEach(() => {
  // jsdom has no <dialog> methods
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false }
})

describe('changes left in this browser (#294)', () => {
  it('says what there is and offers to go on, download, open another file or delete', async () => {
    const { store } = await gate({ status: 'recover', copies: [copy()] })
    expect(h1().textContent).toBe('Tens 3 alterações por descarregar')
    expect(document.activeElement).toBe(h1())
    expect(screen.getByText('«Casa Teste» · última alteração há 3 min')).toBeTruthy()
    expect(buttons()).toEqual(['Continuar com este ficheiro', 'Descarregar ficheiro', 'Abrir outro ficheiro', 'Apagar estas alterações'])
    fireEvent.click(button('Continuar com este ficheiro'))
    expect(store.resume).toHaveBeenCalledWith('a')
    fireEvent.click(button('Abrir outro ficheiro'))
    expect(store.leaveRecover).toHaveBeenCalled()
    expect(store.discardCopy).not.toHaveBeenCalled()
  })

  it('one change, and a new file, in their own words', async () => {
    const { move } = await gate({ status: 'recover', copies: [copy({ changes: 1 })] })
    expect(h1().textContent).toBe('Tens 1 alteração por descarregar')
    button('Apagar esta alteração')
    move({ status: 'recover', copies: [copy({ id: 'n', fresh: true, changes: 0 })] })
    expect(h1().textContent).toBe('Tens um ficheiro novo por descarregar')
    expect(screen.getByText('«Casa Teste» · criado há 3 min')).toBeTruthy()
    expect(screen.queryByText(/já não podes desfazer/)).toBeNull()
  })

  it('deleting asks first; Cancelar deletes nothing', async () => {
    const { store } = await gate({ status: 'recover', copies: [copy()] })
    fireEvent.click(button('Apagar estas alterações'))
    const ask = () => screen.getByRole('alertdialog')
    expect(ask().textContent).toContain('não podes voltar atrás')
    await act(async () => { fireEvent.click(within(ask()).getByRole('button', { name: 'Cancelar' })) })
    expect(store.discardCopy).not.toHaveBeenCalled()
    fireEvent.click(button('Apagar estas alterações'))
    await act(async () => { fireEvent.click(within(ask()).getByRole('button', { name: 'Apagar estas alterações' })) })
    expect(store.discardCopy).toHaveBeenCalledWith('a')
  })

  it('after a download it does not say it was saved: it asks the person to check, and says what confirming does', async () => {
    const { store, move } = await gate({ status: 'recover', copies: [copy()] })
    button('Descarregar ficheiro').focus()
    fireEvent.click(button('Descarregar ficheiro'))
    expect(store.downloadCopy).toHaveBeenCalledWith('a')
    move({ status: 'recover', copies: [copy({ downloadedAt: now })] })
    expect(h1().textContent).toBe('Confirma que o ficheiro ficou guardado')
    expect(document.activeElement, 'the focus stays on the button').toBe(button('Descarregar outra vez'))
    expect(screen.getByText(/«casa\.xlsx»/).textContent).toContain('apagamos a cópia deste navegador')
    expect(screen.getByText('Descarga pedida ao navegador. Confirma que o ficheiro ficou guardado.')).toBeTruthy()
    fireEvent.click(button('Já tenho o ficheiro'))
    expect(store.discardCopy).toHaveBeenCalledWith('a')
  })

  it('more than one: «Ver o ficheiro seguinte» goes round them, and the focus goes to the new title', async () => {
    const { store } = await gate({ status: 'recover', copies: [copy(), copy({ id: 'b', name: 'Outra Casa', changes: 1 })] })
    expect(screen.getByText('Há mais 1 ficheiro por descarregar.')).toBeTruthy()
    fireEvent.click(button('Ver o ficheiro seguinte'))
    expect(screen.getByText(/«Outra Casa»/)).toBeTruthy()
    expect(document.activeElement).toBe(h1())
    fireEvent.click(button('Continuar com este ficheiro'))
    expect(store.resume).toHaveBeenCalledWith('b')
  })

  it('a copy the app cannot open can still be downloaded; a newer format asks to reload', async () => {
    const { move } = await gate({ status: 'recover', copies: [copy(), copy({ id: 'b' })], shown: 'b', refused: { id: 'b', code: 'file_old_format' } })
    expect(h1().textContent).toBe('Não conseguimos abrir este ficheiro')
    expect(buttons().slice(0, 2)).toEqual(['Descarregar ficheiro', 'Abrir outro ficheiro'])
    move({ status: 'checking' })
    move({ status: 'recover', copies: [copy()], refused: { id: 'a', code: 'file_newer_format' } })
    expect(h1().textContent).toBe('Este ficheiro precisa de uma versão mais recente da app')
    expect(buttons().slice(0, 2)).toEqual(['Recarregar', 'Descarregar ficheiro'])
  })

  it('the engine stopped while opening: the same copy, what happened, and «Continuar» again', async () => {
    await gate({ status: 'recover', copies: [copy(), copy({ id: 'b', name: 'Outra Casa' })], shown: 'b', error: 'Não foi possível abrir. Tenta outra vez.' })
    expect(screen.getByText(/«Outra Casa»/)).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('Não foi possível abrir. Tenta outra vez.')
    expect(button('Continuar com este ficheiro')).toBeTruthy()
  })

  it('counts, and goes on to, only what is still to download; each file has its own count of downloads', async () => {
    const three = [copy(), copy({ id: 'b', name: 'B', downloadedAt: now }), copy({ id: 'c', name: 'C' })]
    const { move } = await gate({ status: 'recover', copies: three })
    expect(screen.getByText('Há mais 1 ficheiro por descarregar.')).toBeTruthy()
    fireEvent.click(button('Descarregar ficheiro'))
    move({ status: 'recover', copies: [copy({ downloadedAt: now }), ...three.slice(1)] })
    fireEvent.click(button('Ver o ficheiro seguinte'))
    expect(screen.getByText(/«C»/)).toBeTruthy()
    expect(screen.queryByText(/^Há mais/), 'the other two were downloaded').toBeNull()
    fireEvent.click(button('Descarregar ficheiro'))
    expect(screen.queryByText('Descarga pedida outra vez.')).toBeNull()
  })

  it('the app did not load: the copy can be downloaded, not opened', async () => {
    await gate({ status: 'recover', copies: [copy()] }, 'failed')
    expect(screen.queryByRole('button', { name: 'Continuar com este ficheiro' })).toBeNull()
    expect(button('Descarregar ficheiro').className).toBe('primary')
    expect(screen.getByRole('alert').textContent).toContain('Não foi possível preparar a app.')
  })

  it('L1: what still waits, and the last file whose download nobody confirmed', async () => {
    const { store } = await gate({ status: 'limited-pick', copies: [copy(), copy({ id: 'b', name: 'Outra Casa', downloadedAt: now })] })
    fireEvent.click(button('Voltar a este ficheiro'))
    expect(store.showCopies).toHaveBeenCalled()
    expect(screen.getByText(/Descarregaste «Outra Casa» agora mesmo\. Não encontras o ficheiro\?/)).toBeTruthy()
    fireEvent.click(button('Descarregar outra vez'))
    expect(store.downloadCopy).toHaveBeenCalledWith('b')
    fireEvent.click(button('Apagar a cópia'))
    await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Apagar a cópia' })) })
    expect(store.discardCopy).toHaveBeenCalledWith('b')
    // its button goes with it: the focus is not lost, and it is said
    expect(document.activeElement).toBe(h1())
    expect(screen.getByText('Cópia apagada.').closest('[aria-live]')).toBeTruthy()
  })

  it('L1: a download is said every time it is asked for', async () => {
    await gate({ status: 'limited-pick', copies: [copy({ downloadedAt: now })] })
    fireEvent.click(button('Descarregar outra vez'))
    const first = screen.getByText('Descarga pedida ao navegador.')
    fireEvent.click(button('Descarregar outra vez'))
    expect(screen.getByText('Descarga pedida ao navegador.'), 'a new element, so it is read again').not.toBe(first)
  })

  it('the page going to the background or away writes a copy that failed; back, it looks after its copy', async () => {
    const { store } = await gate({ status: 'unsupported' })
    window.dispatchEvent(new Event('pagehide'))
    expect(store.flushCopy).toHaveBeenCalledTimes(1)
    const visibility = (v: DocumentVisibilityState) => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(v)
      document.dispatchEvent(new Event('visibilitychange'))
    }
    visibility('hidden')
    expect(store.flushCopy).toHaveBeenCalledTimes(2)
    expect(store.restoreCopy).not.toHaveBeenCalled()
    visibility('visible')
    expect(store.restoreCopy).toHaveBeenLastCalledWith(false)
    vi.restoreAllMocks()
    const show = (persisted: boolean) => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }))
    show(false)
    expect(store.restoreCopy).toHaveBeenCalledTimes(1)
    show(true)
    expect(store.restoreCopy).toHaveBeenLastCalledWith(true)
  })
})

describe('the open file has no copy in this browser (#294)', () => {
  const limited = { status: 'limited' as const, name: 'livro', ws: 'pasta', demo: false, dirty: 1, firstDirtyAt: now, leaving: false }
  const strip = (state: Extract<FolderState, { ws: string }>) =>
    render(<FolderContext value={{ state, store: {} as FolderStore }}><StorageNotices /></FolderContext>).container.textContent

  it('says so at once, not after 3 minutes; never when there is nothing to lose', () => {
    expect(strip({ ...limited, copy: 'failed' })).toContain('Não conseguimos deixar uma cópia neste navegador.')
    expect(strip({ ...limited, copy: 'kept' })).toBe('')
    expect(strip({ ...limited, dirty: 0, copy: 'failed' })).toBe('')
  })

  it('the indicator keeps its label and tone, with another icon and detail', () => {
    const kept = indicatorView({ ...limited, copy: 'kept' }, now)!
    const failed = indicatorView({ ...limited, copy: 'failed' }, now)!
    expect(failed).toMatchObject({ label: kept.label, tone: kept.tone, title: kept.title, icon: 'alert' })
    expect(kept.detail).toContain('que o pode apagar sem avisar')
    expect(failed.detail).toContain('antes de fechares esta janela')
  })
})

describe('the privacy sentence (owner, 2026-12-28, #294)', () => {
  it('never says «na pasta» where there is no folder', async () => {
    const file: FolderState = { status: 'limited', name: 'livro', ws: 'pasta', demo: false, dirty: 0, firstDirtyAt: null, leaving: false }
    const ready: FolderState = { status: 'ready', name: 'Casa Teste', ws: 'pasta', save: { state: 'idle' }, backups: 0 }
    expect(privacySentence(ready, { limitedOnly: false })).toBe(PRIVACY)
    expect(privacySentence({ ...file, demo: true }, { limitedOnly: false }), 'the demo, where a folder comes next').toBe(PRIVACY)
    expect(privacySentence(file, { limitedOnly: false })).toBe(PRIVACY_LIMITED)
    expect(privacySentence({ ...file, demo: true }, { limitedOnly: true })).toBe(PRIVACY_LIMITED)
    await gate({ status: 'unsupported' })
    expect(screen.getByText(PRIVACY_LIMITED)).toBeTruthy()
  })
})
