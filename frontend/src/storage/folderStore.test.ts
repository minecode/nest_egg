import { describe, expect, it, vi } from 'vitest'
import type { EngineClient } from '../engine/client'
import type { BootSource, ControlMessage, CopyTarget, CreateResult, CreateTarget, EngineEvent, OpenCopyResult, SetupBody } from '../engine/protocol'
import { EngineError, type EngineResult } from '../transport'
import { FolderStore, writeBlock, type FolderDeps, type Locks } from './folderStore'
import { GatedTransport } from './gatedTransport'
import { fakeLocks } from '../test/fakeLocks'
import type { HandleStore, SavedFolder } from './handles'
import { hasUnsaved, onlyInWindow } from './indicator'

const tick = () => new Promise((r) => setTimeout(r, 0))

function fakeHandle(name: string, perm: PermissionState = 'granted') {
  return {
    kind: 'directory', name, perm,
    queryPermission: vi.fn(async function (this: { perm: PermissionState }) { return this.perm }),
    requestPermission: vi.fn(async function (this: { perm: PermissionState }) { this.perm = 'granted'; return 'granted' as const }),
    isSameEntry: async (o: unknown) => (o as { name: string }).name === name,
  } as unknown as FileSystemDirectoryHandle & { perm: PermissionState }
}

function fakeEngine() {
  const listeners = new Set<(e: EngineEvent) => void>()
  const onCrash = new Set<() => void>()
  const engine = {
    /** the page's copy of what a failed save left out of the folder */
    unsaved: null as ArrayBuffer | null,
    crash: () => onCrash.forEach((l) => l()),
    booted: [] as BootSource[],
    controls: [] as ControlMessage[],
    /** what the engine was told about the folder's lock, in order */
    locks: [] as boolean[],
    created: [] as { target: CreateTarget; answers: SetupBody }[],
    createAnswer: (t: CreateTarget): Promise<CreateResult & { bytes?: ArrayBuffer }> =>
      Promise.resolve({ ws_id: 'pasta', name: t.name, household: 'Casa Nova', previous_backups: t.kind === 'folder' ? 3 : 0, backups: 0, ...(t.kind === 'memory' ? { bytes: new ArrayBuffer(4) } : {}) }),
    bootAnswer: (s: BootSource): Promise<{ ws_id: string; name: string; backups?: number }> =>
      Promise.resolve({ ws_id: 'pasta', name: s.kind === 'folder' ? s.name : s.kind === 'file' ? s.name.replace('.xlsx', '') : 'Dados de exemplo', backups: 2 }),
    copied: [] as CopyTarget[],
    copyAnswer: (t: CopyTarget): Promise<OpenCopyResult> => Promise.resolve({ ws_id: 'pasta', name: t.name, backups: 1, copy_opened: true }),
    controlAnswer: (_c: ControlMessage): Promise<EngineResult> => Promise.resolve({ status: 200, body: { ok: true } }),
    emit: (e: EngineEvent) => listeners.forEach((l) => l(e)),
    client: null as unknown as EngineClient,
  }
  engine.client = {
    transport: null as never,
    getLoad: () => ({ state: 'ready', ms: 1 }),
    subscribeLoad: () => () => {},
    onEvent: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
    boot: (s) => { engine.booted.push(s); return engine.bootAnswer(s) },
    create: (t, answers) => { engine.created.push({ target: t, answers }); return engine.createAnswer(t) },
    openCopy: (t) => { engine.copied.push(t); return engine.copyAnswer(t) },
    control: (c) => { engine.controls.push(c); return engine.controlAnswer(c) },
    setLock: (held) => { engine.locks.push(held) },
    onCrash: (fn) => { onCrash.add(fn); return () => onCrash.delete(fn) },
    unsavedFile: () => engine.unsaved,
  }
  return engine
}

function memoryHandles(initial: SavedFolder | null = null): HandleStore & { value: SavedFolder | null; open: SavedFolder[] } {
  const h = {
    value: initial,
    open: [] as SavedFolder[],
    get: async () => h.value,
    put: async (f: SavedFolder) => { h.value = f },
    clear: async () => { h.value = null },
    others: async () => h.open,
    putOthers: async (list: SavedFolder[]) => { h.open = list },
  }
  return h
}

function setup(over: Partial<FolderDeps> = {}, saved: SavedFolder | null = null) {
  const engine = fakeEngine()
  const handles = memoryHandles(saved)
  const deps: FolderDeps = {
    engine: engine.client, handles, recovery: null, locks: null,
    pickDirectory: async () => fakeHandle('Casa Teste') as FileSystemDirectoryHandle,
    onDataReplaced: vi.fn(), onOpened: vi.fn(), saveFile: vi.fn(), now: () => 1_000, newId: () => 'id-1',
    ...over,
  }
  return { store: new FolderStore(deps), engine, handles, deps }
}

describe('FolderStore: entry', () => {
  it('first visit: no folder; choosing one boots it, saves the handle and announces it', async () => {
    const { store, engine, handles, deps } = setup()
    await store.init()
    expect(store.getState()).toEqual({ status: 'no-folder' })
    await store.choose()
    expect(store.getState()).toMatchObject({ status: 'ready', name: 'Casa Teste', ws: 'pasta', save: { state: 'saved', at: 1_000 }, backups: 2 })
    expect(engine.booted[0]).toMatchObject({ kind: 'folder', name: 'Casa Teste' })
    expect(handles.value).toMatchObject({ id: 'id-1', name: 'Casa Teste' })
    expect(deps.onOpened).toHaveBeenCalledWith('Casa Teste')
  })

  it('cancelling the picker is not an error', async () => {
    const { store } = setup({ pickDirectory: async () => { throw new DOMException('x', 'AbortError') } })
    await store.init()
    await store.choose()
    expect(store.getState()).toEqual({ status: 'no-folder' })
  })

  it('next visit with permission kept opens directly; without it asks with one click', async () => {
    const granted = setup({}, { id: 'a', name: 'Casa Teste', handle: fakeHandle('Casa Teste', 'granted') })
    await granted.store.init()
    expect(granted.store.getState().status).toBe('ready')
    expect(granted.deps.onOpened).not.toHaveBeenCalled()

    const prompt = setup({}, { id: 'a', name: 'Casa Teste', handle: fakeHandle('Casa Teste', 'prompt') })
    await prompt.store.init()
    expect(prompt.store.getState()).toEqual({ status: 'needs-permission', name: 'Casa Teste' })
    await prompt.store.grant()
    expect(prompt.store.getState().status).toBe('ready')
  })

  it('a folder without data.xlsx goes to the empty screen; a chosen file seeds it', async () => {
    const { store, engine } = setup()
    engine.bootAnswer = (s) => s.kind === 'folder' && !s.seed
      ? Promise.reject(new EngineError('folder_empty', 'vazia', { status: 409, params: { other_files: true, backups: 7 } }))
      : Promise.resolve({ ws_id: 'pasta', name: 'Casa Teste' })
    await store.init()
    await store.choose()
    // the copies of a previous file are counted for the 3a warning (owner decision Q3)
    expect(store.getState()).toEqual({ status: 'empty', name: 'Casa Teste', otherFiles: true, backups: 7 })
    await store.seed(new File(['inventado'], 'livro.xlsx'))
    expect(store.getState().status).toBe('ready')
    expect(engine.booted.at(-1)).toMatchObject({ kind: 'folder', seed: { name: 'livro.xlsx' } })
  })

  it('an unreadable data file shows the §3d screen', async () => {
    const { store, engine } = setup()
    engine.bootAnswer = () => Promise.reject(new EngineError('file_invalid', 'x', { status: 400 }))
    await store.init()
    await store.choose()
    expect(store.getState()).toEqual({ status: 'unreadable', name: 'Casa Teste' })
  })

  it.each([['file_old_format', 'old'], ['file_newer_format', 'newer']] as const)(
    'a data file of another format (%s, ADR-0007): the same screen, with why; the app never converts it', async (code, format) => {
      const { store, engine } = setup()
      engine.bootAnswer = () => Promise.reject(new EngineError(code, 'x', { status: 400 }))
      await store.init()
      await store.choose()
      expect(store.getState()).toEqual({ status: 'unreadable', name: 'Casa Teste', format })
    })

  it('without File System Access: limited mode explanation', async () => {
    const { store } = setup({ pickDirectory: null })
    await store.init()
    expect(store.getState()).toEqual({ status: 'unsupported' })
  })
})

describe('FolderStore: saving and problems', () => {
  async function ready() {
    const s = setup()
    await s.store.init()
    await s.store.choose()
    return s
  }

  it('follows the engine: saving → saved (the engine count of backups) → write_failed → retry', async () => {
    const { store, engine } = await ready()
    engine.emit({ type: 'saving' })
    expect(store.getState()).toMatchObject({ save: { state: 'saving' } })
    engine.emit({ type: 'saved', at: 2_000, backups: 3 })
    expect(store.getState()).toMatchObject({ save: { state: 'saved', at: 2_000 }, backups: 3 })
    engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'disk_full' })
    expect(store.getState()).toMatchObject({ status: 'ready', save: { state: 'failed', reason: 'disk_full' } })
    engine.controlAnswer = async () => ({ status: 200, body: { ok: true, backups: 4 } })
    await store.retrySave()
    expect(engine.controls).toEqual([{ op: 'sync' }])
    expect(store.getState()).toMatchObject({ status: 'ready', save: { state: 'saved' }, backups: 4 })
  })

  it('the backup count comes from the engine, never a running sum: Desfazer and rotation lower it, the cap holds (#270)', async () => {
    const { store, engine } = await ready()
    engine.emit({ type: 'saved', at: 2_000, backups: 20 })  // the 21st action: one rotated out
    engine.emit({ type: 'saved', at: 3_000, backups: 20 })
    expect(store.getState()).toMatchObject({ backups: 20 })
    engine.emit({ type: 'saved', at: 4_000, backups: 19 })  // Desfazer: one backup used (it went to backups/redo/)
    expect(store.getState()).toMatchObject({ backups: 19 })
    engine.emit({ type: 'saved', at: 5_000, backups: 0 })
    expect(store.getState()).toMatchObject({ backups: 0 })
  })

  it('lost access blocks writes; giving access back resyncs', async () => {
    const { store, engine } = await ready()
    engine.emit({ type: 'save_failed', code: 'permission_lost' })
    expect(store.getState().status).toBe('lost')
    expect(writeBlock(store.getState())?.code).toBe('permission_lost')
    engine.controlAnswer = async () => ({ status: 200, body: { ok: true, backups: 5 } })
    await store.grant()
    expect(engine.controls).toEqual([{ op: 'sync' }])
    expect(store.getState()).toMatchObject({ status: 'ready', backups: 5 })  // not lost while access was gone
  })

  it('access given back but the disk is full: says the save failed, not «Sem acesso» again (QA-D11)', async () => {
    const { store, engine } = await ready()
    engine.emit({ type: 'save_failed', code: 'permission_lost' })
    engine.controlAnswer = async () => { throw new EngineError('write_failed', 'x', { status: 500, params: { reason: 'disk_full' } }) }
    await store.grant()
    expect(store.getState()).toMatchObject({ status: 'ready', save: { state: 'failed', reason: 'disk_full' } })
    expect(hasUnsaved(store.getState())).toBe(true)
  })

  it('«Dar acesso outra vez» clicked twice, the disk is full: the second answer does not open the folder again over the change (#304)', async () => {
    const { store, engine, handles, deps } = await ready()
    engine.emit({ type: 'save_failed', code: 'permission_lost' })
    engine.controlAnswer = async () => { throw new EngineError('write_failed', 'x', { status: 500, params: { reason: 'disk_full' } }) }
    const answers: ((p: PermissionState) => void)[] = []
    const handle = handles.value!.handle as unknown as { requestPermission: () => Promise<PermissionState> }
    handle.requestPermission = () => new Promise((r) => { answers.push(r) })
    vi.mocked(deps.onDataReplaced!).mockClear()
    engine.booted.length = 0
    const clicks = [store.grant(), store.grant()]
    answers[0]('granted')
    await clicks[0]
    expect(store.getState()).toMatchObject({ status: 'ready', save: { state: 'failed' } })
    answers[1]('granted')
    await clicks[1]
    expect(engine.booted).toEqual([])
    expect(deps.onDataReplaced).not.toHaveBeenCalled()
    expect(hasUnsaved(store.getState())).toBe(true)
  })

  it('a save that fails says how many copies there are too: the change just made can be undone (#304)', async () => {
    const { store, engine } = await ready()
    engine.emit({ type: 'saved', at: 2_000, backups: 0 })
    engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'busy', backups: 1 })
    expect(store.getState()).toMatchObject({ save: { state: 'failed' }, backups: 1 })
    // the access is lost and given back, and the save fails again: the count is not lost on the way
    engine.emit({ type: 'save_failed', code: 'permission_lost', backups: 1 })
    engine.controlAnswer = async () => { throw new EngineError('write_failed', 'x', { status: 500, params: { reason: 'disk_full', backups: 1 } }) }
    await store.grant()
    expect(store.getState()).toMatchObject({ status: 'ready', save: { state: 'failed' }, backups: 1 })
  })

  it('a change made in Excel blocks writes until "Usar a versão do ficheiro"', async () => {
    const { store, engine, deps } = await ready()
    store.onRequestError(new EngineError('external_change', 'x', { status: 409 }))
    expect(store.getState().status).toBe('external-change')
    expect(writeBlock(store.getState())?.code).toBe('external_change')
    vi.mocked(deps.onDataReplaced!).mockClear()
    engine.controlAnswer = async () => ({ status: 200, body: { ws_id: 'pasta', name: 'Casa Teste', backups: 3 } })
    await store.useFileVersion()
    expect(engine.controls).toEqual([{ op: 'reload' }])
    expect(store.getState()).toMatchObject({ status: 'ready', backups: 3 })  // the app's version is one of them
    expect(deps.onDataReplaced).toHaveBeenCalled()
  })

  describe('«Usar a versão do ficheiro» that cannot read the file (QA-D13)', () => {
    async function changedOutside() {
      const t = await ready()
      t.engine.emit({ type: 'save_failed', code: 'external_change' })
      t.engine.booted.length = 0
      return t
    }
    const err = (code: 'file_invalid' | 'file_old_format' | 'folder_empty' | 'permission_lost' | 'write_failed' | 'precondition' | 'external_change', params?: Record<string, unknown>) =>
      new EngineError(code, 'x', { status: 409, params })
    const closed = { closed: true }

    it('the folder is opened again, and the screen says what happened', async () => {
      const cases = [
        [err('file_invalid'), { status: 'unreadable', name: 'Casa Teste' }],
        [err('write_failed', { reason: 'io' }), { status: 'unreadable', name: 'Casa Teste' }],
        [err('file_old_format'), { status: 'unreadable', format: 'old' }],
        [err('permission_lost'), { status: 'needs-permission', name: 'Casa Teste' }],
        [err('folder_empty', { other_files: false, backups: 2 }), { status: 'empty', backups: 2 }],
      ] as const
      for (const [e, screen] of cases) {
        const { store, engine } = await changedOutside()
        engine.controlAnswer = () => Promise.reject(err(e.code as 'file_invalid', { ...e.params, ...closed }))
        engine.bootAnswer = () => Promise.reject(e)
        await store.useFileVersion()
        expect(store.getState(), e.code).toMatchObject(screen)
        // and trying again from there works once the file can be read
        engine.bootAnswer = () => Promise.resolve({ ws_id: 'pasta', name: 'Casa Teste', backups: 3 })
        await store.reopen()
        expect(store.getState(), e.code).toMatchObject({ status: 'ready', save: { state: 'saved' }, backups: 3 })
      }
    })

    it('a file that was only being written is read by that second opening', async () => {
      const { store, engine, deps } = await changedOutside()
      vi.mocked(deps.onDataReplaced!).mockClear()
      engine.controlAnswer = () => Promise.reject(err('write_failed', { reason: 'io', ...closed }))
      await store.useFileVersion()
      expect(engine.booted).toHaveLength(1)
      expect(store.getState()).toMatchObject({ status: 'ready', backups: 2 })
      expect(deps.onDataReplaced).toHaveBeenCalled()
    })

    it('two clicks are one', async () => {
      const { store, engine } = await changedOutside()
      engine.controlAnswer = () => Promise.reject(err('file_invalid', closed))
      engine.bootAnswer = () => Promise.reject(err('file_invalid'))
      await Promise.all([store.useFileVersion(), store.useFileVersion()])
      expect(engine.controls).toEqual([{ op: 'reload' }])
      expect(engine.booted).toHaveLength(1)
    })

    it('the copy of the app\'s version could not be written: the folder stays open, never read over it, and says why', async () => {
      const { store, engine } = await changedOutside()
      engine.controlAnswer = () => Promise.reject(err('write_failed', { reason: 'disk_full' }))
      await store.useFileVersion()
      expect(engine.booted).toEqual([])
      // still an outside change (writes stay blocked), and the app's version is only in this window now
      expect(store.getState()).toMatchObject({ status: 'external-change', unsaved: true, failed: 'disk_full' })
      expect(writeBlock(store.getState())?.code).toBe('external_change')
      engine.controlAnswer = () => Promise.resolve({ status: 200, body: { backups: 3 } })
      await store.useFileVersion()
      expect(store.getState()).toMatchObject({ status: 'ready', save: { state: 'saved' }, backups: 3 })
    })

    it('another request that fails to look at the file does not hide the outside change', async () => {
      const { store } = await changedOutside()
      store.onRequestError(err('write_failed', { reason: 'io' }))
      expect(store.getState().status).toBe('external-change')
    })

    it('no folder open in the engine (it restarted and could not read the file): never «Guardado», the folder is opened again, once', async () => {
      const lost = err('precondition', closed)
      const by: [string, (t: Awaited<ReturnType<typeof ready>>) => Promise<unknown>][] = [
        ['a request', async ({ store }) => { store.onRequestError(lost); store.onRequestError(lost); await tick() }],
        ['back on the tab', ({ store }) => store.recheck()],
        ['«Tentar outra vez», twice', ({ store }) => Promise.all([store.retrySave(), store.retrySave()])],
      ]
      for (const [what, act] of by) {
        const t = await ready()
        t.engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'io' })
        t.engine.booted.length = 0
        t.engine.controlAnswer = () => Promise.reject(lost)
        t.engine.bootAnswer = () => Promise.reject(err('file_invalid'))
        await act(t)
        await tick()
        expect(t.engine.booted, what).toHaveLength(1)
        expect(t.store.getState(), what).toEqual({ status: 'unreadable', name: 'Casa Teste' })
      }
      // the engine uses the same code for a step missing in a form: the folder is fine
      const { store, engine } = await ready()
      engine.booted.length = 0
      store.onRequestError(err('precondition'))
      expect(engine.booted).toEqual([])
      expect(store.getState().status).toBe('ready')
    })

    it('the folder was forgotten meanwhile: a late answer does not bring it back', async () => {
      for (const answer of [() => Promise.resolve({ status: 200, body: {} }), () => Promise.reject(err('file_invalid', closed)), () => Promise.reject(err('write_failed', { reason: 'io' }))]) {
        const { store, engine } = await changedOutside()
        engine.controlAnswer = answer
        const pending = store.useFileVersion()
        await store.forget()
        await pending
        expect(store.getState()).toEqual({ status: 'no-folder' })
        expect(engine.booted).toEqual([])
      }
    })
  })

  it('back on the tab: a changed file is noticed', async () => {
    const { store, engine } = await ready()
    engine.controlAnswer = async () => ({ status: 200, body: { changed: true } })
    await store.recheck()
    expect(store.getState().status).toBe('external-change')
  })

  it('a retry refused because the file changed outside the app: nothing is confirmed as saved, and the change here counts as unsaved (QA-D9)', async () => {
    const { store, engine } = await ready()
    engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'busy' })
    engine.controlAnswer = async () => { throw new EngineError('external_change', 'x', { status: 409 }) }
    await store.retrySave()
    expect(store.getState()).toMatchObject({ status: 'external-change', unsaved: true })
    expect(hasUnsaved(store.getState())).toBe(true)
    // the version kept as a backup by «Usar a versão do ficheiro» is no longer unsaved
    engine.controlAnswer = async () => ({ status: 200, body: { ws_id: 'pasta', name: 'Casa Teste', backups: 3 } })
    await store.useFileVersion()
    expect(hasUnsaved(store.getState())).toBe(false)
  })

  it('the engine refuses a save on its own (a read that repeats it): external change, and later answers keep it unsaved (QA-D9)', async () => {
    const { store, engine } = await ready()
    engine.emit({ type: 'save_failed', code: 'external_change' })
    expect(store.getState()).toMatchObject({ status: 'external-change', unsaved: true })
    store.onRequestError(new EngineError('external_change', 'x', { status: 409 }))
    expect(hasUnsaved(store.getState())).toBe(true)
  })

  it('noticed on coming back to the tab: unsaved only after a failed save (QA-D9)', async () => {
    for (const failed of [false, true]) {
      const { store, engine } = await ready()
      if (failed) engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'busy' })
      engine.controlAnswer = async () => ({ status: 200, body: { changed: true } })
      await store.recheck()
      expect(store.getState().status).toBe('external-change')
      expect(hasUnsaved(store.getState())).toBe(failed)
    }
  })

  it('access lost: knows whether a change is pending, so that closing the tab asks only then (QA-D14)', async () => {
    const denied = new EngineError('permission_lost', 'x', { status: 403 })
    const lose = async (t: Awaited<ReturnType<typeof ready>>) => {
      ;(t.handles.value!.handle as unknown as { perm: PermissionState }).perm = 'prompt'
      await t.store.recheck()
    }
    // noticed on coming back to the tab, or by a write refused before the engine made it: nothing is pending
    let t = await ready()
    await lose(t)
    expect(t.store.getState()).toMatchObject({ status: 'lost', unsaved: false })
    t = await ready()
    t.store.onRequestError(denied)
    expect(t.store.getState()).toMatchObject({ status: 'lost', unsaved: false })
    // the save of a change that was made
    t = await ready()
    t.engine.emit({ type: 'save_failed', code: 'permission_lost' })
    expect(t.store.getState()).toMatchObject({ status: 'lost', unsaved: true })
    t.store.onRequestError(denied)  // «Dar acesso outra vez» that did not work: still pending
    expect(t.store.getState()).toMatchObject({ status: 'lost', unsaved: true })
    // noticed after a failed save, or in the middle of one
    for (const e of [{ type: 'save_failed', code: 'write_failed', reason: 'busy' }, { type: 'saving' }] as const) {
      t = await ready()
      t.engine.emit(e)
      await lose(t)
      expect(t.store.getState(), e.type).toMatchObject({ status: 'lost', unsaved: true })
    }
    // or while the browser was being asked
    const late = await ready()
    const asking = lose(late)
    late.engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'busy' })
    await asking
    expect(late.store.getState()).toMatchObject({ status: 'lost', unsaved: true })
    // that save ends after the access was seen as lost: its result counts
    t.engine.emit({ type: 'saved', at: 2_000, backups: 3 })
    expect(t.store.getState()).toMatchObject({ status: 'lost', unsaved: false })
    t.engine.emit({ type: 'save_failed', code: 'permission_lost' })
    expect(t.store.getState()).toMatchObject({ status: 'lost', unsaved: true })
  })

  describe('the engine dies (§5.9, QA-D15)', () => {
    const dead = () => Promise.reject(new EngineError('engine_crash', 'x'))
    const syncs = (engine: ReturnType<typeof fakeEngine>) => engine.controls.filter((c) => c.op === 'sync').length

    it('in the middle of a save: the next engine says how things are, and nothing stays «A guardar…»', async () => {
      const { store, engine } = await ready()
      engine.emit({ type: 'saving' })
      engine.controlAnswer = () => Promise.resolve({ status: 200, body: { ok: true, backups: 3 } })
      engine.crash()
      await tick()
      expect(store.getState()).toMatchObject({ status: 'ready', save: { state: 'saved' }, backups: 3 })
      expect(onlyInWindow(store.getState()), 'closing the tab does not ask').toBe(false)
    })

    it('with a save that had failed: tried again, and still an error while it cannot be saved', async () => {
      const { store, engine } = await ready()
      engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'disk_full' })
      engine.unsaved = new ArrayBuffer(4)
      engine.controlAnswer = () => Promise.reject(new EngineError('write_failed', 'x', { status: 500, params: { reason: 'disk_full' } }))
      engine.crash()
      await tick()
      expect(syncs(engine)).toBe(1)
      expect(store.getState()).toMatchObject({ save: { state: 'failed', reason: 'disk_full' } })
      engine.controlAnswer = () => Promise.resolve({ status: 200, body: { ok: true } })
      engine.crash()
      await tick()
      expect(store.getState()).toMatchObject({ save: { state: 'saved' } })
    })

    it('for good, in the middle of a save: an error only if the page has a change to give back', async () => {
      const a = await ready()
      a.engine.controlAnswer = dead
      a.engine.emit({ type: 'saving' })
      a.engine.crash()
      await tick()
      expect(a.store.getState()).toMatchObject({ status: 'ready', save: { state: 'idle' } })
      a.store.downloadUnsaved()
      expect(a.deps.saveFile).not.toHaveBeenCalled()

      const b = await ready()
      b.engine.controlAnswer = dead
      b.engine.unsaved = new ArrayBuffer(4)
      b.engine.emit({ type: 'saving' })
      b.engine.crash()
      await tick()
      expect(b.store.getState()).toMatchObject({ status: 'ready', save: { state: 'failed' } })
      b.store.downloadUnsaved()
      expect(b.deps.saveFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'Casa Teste.xlsx' }))
    })

    it('with everything saved: nothing changes', async () => {
      const { store, engine } = await ready()
      const before = store.getState()
      engine.crash()
      await tick()
      expect(store.getState()).toBe(before)
      expect(engine.controls).toEqual([])
    })

    it.each(['permission_lost', 'external_change'] as const)('after %s: the change is still here only if the page kept it', async (code) => {
      const { store, engine } = await ready()
      engine.emit({ type: 'save_failed', code })
      engine.unsaved = new ArrayBuffer(4)
      engine.crash()
      expect(store.getState()).toMatchObject({ unsaved: true })
      engine.unsaved = null
      engine.crash()
      expect(store.getState()).toMatchObject({ status: code === 'permission_lost' ? 'lost' : 'external-change', unsaved: false })
      expect(syncs(engine)).toBe(0)
    })

    it.each(['permission_lost', 'external_change'] as const)('after %s: the next one finds the change in the folder after all, and closing the tab does not ask', async (code) => {
      const { store, engine } = await ready()
      engine.emit({ type: 'save_failed', code })
      engine.unsaved = new ArrayBuffer(4)
      engine.crash()
      engine.emit({ type: 'unsaved', kept: { files: {}, removed: [], stamp: null } })
      expect(onlyInWindow(store.getState())).toBe(true)
      engine.emit({ type: 'unsaved', kept: null })
      expect(onlyInWindow(store.getState())).toBe(false)
    })

    describe('and the next one cannot start with the change that is only here', () => {
      const closed = () => new EngineError('precondition', 'x', { status: 409, params: { closed: true } })
      const refused = () => Promise.reject(new EngineError('engine_crash', 'x', { status: 500 }))
      /** A failed save, then an engine that has no folder open: it is opened again. */
      async function reopened(bootAnswer: 'refused' | 'opens') {
        const t = await ready()
        const { engine } = t
        engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'disk_full' })
        engine.unsaved = new ArrayBuffer(4)
        let open = false
        const opens = async () => { open = true; return { ws_id: 'pasta', name: 'Casa Teste', backups: 1 } }
        engine.bootAnswer = bootAnswer === 'refused' ? refused : opens
        engine.controlAnswer = () => (open ? Promise.resolve({ status: 200, body: { ok: true, backups: 2 } }) : Promise.reject(closed()))
        engine.crash()
        expect(onlyInWindow(t.store.getState())).toBe(true)
        await tick()
        return { ...t, opens }
      }

      it('opened again with it: saved, not «Guardado» before that', async () => {
        const { store, engine } = await reopened('opens')
        expect(engine.controls.map((c) => c.op), 'the first one had no folder').toEqual(['sync', 'sync'])
        expect(store.getState()).toMatchObject({ status: 'ready', save: { state: 'saved' }, backups: 2 })

        const full = await ready()
        full.engine.unsaved = new ArrayBuffer(4)
        full.engine.controlAnswer = () => Promise.reject(new EngineError('write_failed', 'x', { status: 500, params: { reason: 'disk_full' } }))
        full.store.onRequestError(closed())
        expect(full.store.getState()).toEqual({ status: 'opening', name: 'Casa Teste', unsaved: true })
        await tick()
        expect(full.store.getState()).toMatchObject({ status: 'ready', save: { state: 'failed', reason: 'disk_full' } })
      })

      it('refused again: the screen has it to download, closing the tab asks, and «Tentar outra vez» saves it', async () => {
        const { store, engine, deps, opens } = await reopened('refused')
        expect(store.getState()).toEqual({ status: 'unreadable', name: 'Casa Teste', unsaved: true })
        expect(onlyInWindow(store.getState())).toBe(true)
        store.downloadUnsaved()
        expect(deps.saveFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'Casa Teste.xlsx' }))
        engine.bootAnswer = opens
        await store.reopen()
        expect(store.getState()).toMatchObject({ status: 'ready', save: { state: 'saved' } })
      })
    })
  })

  it('forgetting the folder only drops the handle', async () => {
    const { store, handles } = await ready()
    await store.forget()
    expect(handles.value).toBeNull()
    expect(store.getState()).toEqual({ status: 'no-folder' })
  })
})

describe('FolderStore: one writer per folder', () => {
  it('a second tab reads but cannot write; "Usar aqui" takes over and the first tab stops writing', async () => {
    const locks = fakeLocks()
    const saved = (): SavedFolder => ({ id: 'same', name: 'Casa Teste', handle: fakeHandle('Casa Teste') })
    const a = setup({ locks }, saved())
    const b = setup({ locks }, saved())
    await a.store.init()
    await b.store.init()
    expect(a.store.getState().status).toBe('ready')
    expect(b.store.getState().status).toBe('locked-elsewhere')
    expect(writeBlock(b.store.getState())?.code).toBe('locked_elsewhere')

    await b.store.useHere()
    await tick()
    expect(b.store.getState().status).toBe('ready')
    expect(a.store.getState().status).toBe('locked-elsewhere')
  })

  // ---- the window that loses the folder with a change not in it yet (QA-D12)
  /** A has the folder and B only reads it; `take`: «Usar aqui» in the other window. */
  async function pair() {
    const locks = fakeLocks()
    const saved = (): SavedFolder => ({ id: 'same', name: 'Casa Teste', handle: fakeHandle('Casa Teste') })
    const a = setup({ locks }, saved())
    const b = setup({ locks }, saved())
    await a.store.init()
    await b.store.init()
    const takeWith = (w: typeof a) => async () => { await w.store.useHere(); await tick() }
    return { a, b, takeB: takeWith(b), takeA: takeWith(a) }
  }
  const outside = () => new EngineError('external_change', 'x', { status: 409 })

  it('the window that loses the folder with a change not saved keeps saying so, and «Usar aqui» there saves it', async () => {
    const { a, b, takeB, takeA } = await pair()
    a.engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'disk_full', backups: 3 })
    await takeB()
    expect(a.store.getState()).toEqual({ status: 'locked-elsewhere', name: 'Casa Teste', ws: 'pasta', unsaved: true })
    expect([hasUnsaved(a.store.getState()), onlyInWindow(a.store.getState())], 'leaving the folder or the tab asks').toEqual([true, true])
    expect([a.engine.locks, b.engine.locks], 'each engine knows whether it may write').toEqual([[true, false], [false, true]])

    // late answers do not take the folder back
    for (const code of ['external_change', 'permission_lost', 'write_failed'] as const) a.store.onRequestError(new EngineError(code, 'x', { status: 409 }))
    await a.store.retrySave()
    expect(a.store.getState()).toMatchObject({ status: 'locked-elsewhere', unsaved: true })
    expect(a.engine.controls).toEqual([])

    // back here: the change is saved, never read over
    a.engine.controlAnswer = async () => ({ status: 200, body: { ok: true, backups: 4 } })
    await takeA()
    expect(a.engine.controls).toEqual([{ op: 'check' }, { op: 'sync' }])
    expect(a.engine.booted, 'the folder is not opened again').toHaveLength(1)
    expect(a.engine.locks.at(-1)).toBe(true)
    expect(a.store.getState()).toMatchObject({ status: 'ready', save: { state: 'saved' }, backups: 4 })
    expect(b.store.getState()).toMatchObject({ status: 'locked-elsewhere', unsaved: false })
  })

  it('«Usar aqui» back in it after the other window wrote: «Alterado fora da app», with the change still there', async () => {
    const { a, takeB, takeA } = await pair()
    a.engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'busy' })
    await takeB()
    a.engine.controlAnswer = (c) => c.op === 'sync' ? Promise.reject(outside()) : Promise.resolve({ status: 200, body: { changed: true } })
    await takeA()
    expect(a.store.getState()).toMatchObject({ status: 'external-change', unsaved: true })
    expect(a.engine.booted).toHaveLength(1)
  })

  it('the folder is taken during a save: what the engine says next decides whether the change is only here', async () => {
    const { a, takeB, takeA } = await pair()
    a.engine.emit({ type: 'saving' })
    await takeB()
    expect(a.store.getState()).toMatchObject({ status: 'locked-elsewhere', unsaved: true })
    a.engine.emit({ type: 'saved', at: 2_000, backups: 3 })  // it was already in the folder
    expect(a.store.getState()).toMatchObject({ status: 'locked-elsewhere', unsaved: false })
    a.engine.emit({ type: 'save_failed', code: 'locked_elsewhere' })  // or it was not
    expect(a.store.getState()).toMatchObject({ status: 'locked-elsewhere', unsaved: true })
    a.engine.emit({ type: 'saved', at: 2_000, backups: 3 })
    // with nothing at stake, «Usar aqui» reads the files again, as always
    await takeA()
    expect(a.engine.controls).toEqual([{ op: 'check' }])
    expect(a.engine.booted).toHaveLength(2)
  })

  it('opened again with a change only here while another window has the folder: it is not written, and it says so (QA-D15)', async () => {
    const { a, takeB } = await pair()
    a.engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'busy' })
    a.engine.unsaved = new ArrayBuffer(4)
    await takeB()
    a.store.onRequestError(new EngineError('precondition', 'x', { status: 409, params: { closed: true } }))
    await tick()
    expect(a.engine.booted).toHaveLength(2)
    expect(a.store.getState()).toEqual({ status: 'locked-elsewhere', name: 'Casa Teste', ws: 'pasta', unsaved: true })
    expect(a.engine.controls).toEqual([])
  })

  it('«Usar aqui» with no engine any more: an error with the change still here, never «A guardar…» for good (QA-D15)', async () => {
    const { a, takeB, takeA } = await pair()
    a.engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'busy' })
    a.engine.unsaved = new ArrayBuffer(4)
    await takeB()
    a.engine.controlAnswer = () => Promise.reject(new EngineError('engine_crash', 'x'))
    a.engine.crash()
    await takeA()
    expect(a.store.getState()).toMatchObject({ status: 'ready', save: { state: 'failed' } })
  })

  const until = () => { let go = () => {}; const wait = new Promise<void>((r) => { go = r }); return { wait, go } }

  it('«Usar aqui» while a change sent before is still in the engine waits to know whether it was saved', async () => {
    for (const failed of [true, false]) {
      const { a, b, takeB } = await pair()
      await takeB()  // the engine had not said anything of the change yet
      expect(a.store.getState()).toMatchObject({ status: 'locked-elsewhere', unsaved: false })
      const busy = until()
      a.engine.controlAnswer = (c) => c.op === 'check'
        ? busy.wait.then(() => { if (failed) a.engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'disk_full' }); return { status: 200, body: { changed: false } } })
        : Promise.reject(new EngineError('write_failed', 'x', { status: 500, params: { reason: 'disk_full', backups: 3 } }))
      const back = [a.store.useHere(), a.store.useHere()]  // and two clicks are one
      await tick()
      expect(a.engine.booted, 'nothing is read over it meanwhile').toHaveLength(1)
      busy.go()
      await Promise.all(back)
      await tick()
      expect(a.engine.booted).toHaveLength(failed ? 1 : 2)
      expect(a.engine.controls.filter((c) => c.op === 'sync')).toHaveLength(failed ? 1 : 0)
      expect(a.store.getState()).toMatchObject({ status: 'ready', save: { state: failed ? 'failed' : 'saved' } })
      expect(b.store.getState().status).toBe('locked-elsewhere')
    }
  })

  it('the folder is taken again while «Usar aqui» waits: this window is the one that only reads', async () => {
    const { a, b, takeB } = await pair()
    a.engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'busy' })
    await takeB()
    const busy = until()
    a.engine.controlAnswer = () => busy.wait.then(() => ({ status: 200, body: {} }))
    const back = a.store.useHere()
    await tick()
    await takeB()
    busy.go()
    await back
    expect(a.store.getState()).toMatchObject({ status: 'locked-elsewhere', unsaved: true })
    expect(a.engine.controls, 'nothing is saved from here').toEqual([{ op: 'check' }])
    expect(b.store.getState().status).toBe('ready')
  })

  it('the folder is taken while the engine works: the answer never makes this window one that writes', async () => {
    // «Tentar outra vez»
    const retry = await pair()
    retry.a.engine.emit({ type: 'save_failed', code: 'write_failed', reason: 'busy' })
    const synced = until()
    retry.a.engine.controlAnswer = () => synced.wait.then(() => ({ status: 200, body: { ok: true } }))
    const retrying = retry.a.store.retrySave()
    await retry.takeB()
    synced.go()
    await retrying
    expect(retry.a.store.getState().status).toBe('locked-elsewhere')

    // «Usar a versão do ficheiro»: refused by an engine that knows it lost the folder, or failed just before it knew
    for (const code of ['locked_elsewhere', 'write_failed'] as const) {
      const reload = await pair()
      reload.a.engine.emit({ type: 'save_failed', code: 'external_change' })
      const refused = until()
      reload.a.engine.controlAnswer = () => refused.wait.then(() => Promise.reject(new EngineError(code, 'x', { status: 423, params: { reason: 'busy' } })))
      const reloading = reload.a.store.useFileVersion()
      await reload.takeB()
      refused.go()
      await reloading
      expect(reload.a.store.getState(), code).toMatchObject({ status: 'locked-elsewhere', unsaved: true })
    }

    // opening the folder
    const open = await pair()
    const read = until()
    open.a.engine.bootAnswer = (s) => read.wait.then(() => ({ ws_id: 'pasta', name: s.kind === 'folder' ? s.name : '' }))
    const opening = open.a.store.reopen()
    await tick()
    await open.takeB()
    read.go()
    await opening
    expect(open.a.store.getState().status).toBe('locked-elsewhere')
  })

  it('back on the tab at the moment the folder is taken: not «Sem acesso à pasta»', async () => {
    const locks = fakeLocks()
    const handle = fakeHandle('Casa Teste')
    const a = setup({ locks }, { id: 'same', name: 'Casa Teste', handle })
    const b = setup({ locks }, { id: 'same', name: 'Casa Teste', handle: fakeHandle('Casa Teste') })
    await a.store.init()
    await b.store.init()
    handle.perm = 'prompt'
    const checking = a.store.recheck()
    void b.store.useHere()
    await checking
    await tick()
    expect(a.store.getState().status).toBe('locked-elsewhere')
  })

  it('a file chosen for a folder that another window is opening is not written there', async () => {
    const locks = fakeLocks()
    const { store, engine } = setup({ locks })
    engine.bootAnswer = () => Promise.reject(new EngineError('folder_empty', 'vazia', { status: 409, params: { other_files: false, backups: 0 } }))
    await store.init()
    await store.choose()
    void locks!.request('pe-de-meia:pasta:id-1', () => new Promise(() => {}))
    await store.seed(new File(['x'], 'meu.xlsx'))
    expect(engine.booted, 'the engine was not asked').toHaveLength(1)
    expect(store.getState()).toMatchObject({ status: 'empty', error: 'Esta pasta já tem um ficheiro de dados.' })
  })

  /** Two windows of one browser: the same IndexedDB and Web Locks, their own engine, and every id is a new one. */
  function windows(saved: SavedFolder | null = null, shared: Locks = fakeLocks()) {
    const handles = memoryHandles(saved)
    let n = 0
    const pick = { a: 'Casa Teste', b: 'Casa Teste', c: 'Casa Teste' }
    const open = (w: 'a' | 'b' | 'c') => {
      const mine = shared && 'window' in shared ? (shared as ReturnType<typeof fakeLocks>).window() : null
      return { ...setup({ locks: mine ?? shared, handles, newId: () => `id-${++n}`, pickDirectory: async () => fakeHandle(pick[w]) }), close: () => mine?.close() }
    }
    return { a: open('a'), b: open('b'), c: open('c'), handles, pick }
  }
  const statuses = (...w: { store: FolderStore }[]) => w.map((x) => x.store.getState().status)

  it('two windows with no saved folder choose the same one: one id, the second sees «aberto noutra janela» (#302)', async () => {
    const { a, b, handles } = windows()
    await a.store.init()
    await b.store.init()
    expect([a.store.getState().status, b.store.getState().status]).toEqual(['no-folder', 'no-folder'])
    await a.store.choose()
    await b.store.choose()
    expect(a.store.getState().status).toBe('ready')
    expect(b.store.getState().status).toBe('locked-elsewhere')
    expect(handles.value).toMatchObject({ id: 'id-1', name: 'Casa Teste' })

    await b.store.useHere()
    await tick()
    expect(b.store.getState().status).toBe('ready')
    expect(a.store.getState().status).toBe('locked-elsewhere')
  })

  it('both choose it at the same moment: still one id and one window that writes (#302)', async () => {
    const { a, b, handles } = windows()
    // IndexedDB answers late: without taking turns, both would see that nothing is saved yet
    const { get, put } = handles
    handles.get = async () => { await tick(); return get() }
    handles.put = async (f) => { await tick(); return put(f) }
    await Promise.all([a.store.init(), b.store.init()])
    await Promise.all([a.store.choose(), b.store.choose()])
    expect([a.store.getState().status, b.store.getState().status].sort()).toEqual(['locked-elsewhere', 'ready'])
    expect(handles.value?.id).toBe('id-1')
  })

  it('a window that knows another folder chooses the one a window saved since, or its own again: each keeps its id (#302)', async () => {
    const old = (): SavedFolder => ({ id: 'antiga', name: 'Casa Antiga', handle: fakeHandle('Casa Antiga', 'prompt') })
    const other = windows(old())
    await other.a.store.init()
    await other.b.store.init()
    await other.a.store.choose()
    await other.b.store.choose()  // «Casa Teste» too: this window only knew «Casa Antiga»
    expect([other.a.store.getState().status, other.b.store.getState().status]).toEqual(['ready', 'locked-elsewhere'])

    const own = windows(old())
    await own.a.store.init()
    await own.b.store.init()
    await own.a.store.choose()
    own.pick.b = 'Casa Antiga'  // not the saved one any more
    await own.b.store.choose()
    expect([own.a.store.getState().status, own.b.store.getState().status]).toEqual(['ready', 'ready'])
    expect(own.handles.value?.id).toBe('antiga')
  })

  it('choosing again the folder this window has open keeps its id and its lock', async () => {
    const { a, handles } = windows()
    await a.store.init()
    await a.store.choose()
    await a.store.choose()
    expect(a.store.getState().status).toBe('ready')
    expect(handles.value?.id).toBe('id-1')
  })

  it('without IndexedDB, or when the browser refuses the lock, the folder still opens', async () => {
    const noDb = windows()
    noDb.handles.get = () => Promise.reject(new Error('no IndexedDB'))
    noDb.handles.put = () => Promise.reject(new Error('no IndexedDB'))
    await noDb.a.store.init()
    await noDb.a.store.choose()
    expect(noDb.a.store.getState().status).toBe('ready')

    const locks = fakeLocks()!
    const request = locks.request as unknown as (name: string, ...rest: unknown[]) => Promise<unknown>
    for (const which of ['escolher-pasta', 'aberta:id-1']) {
      const refusing = { query: locks.query, request: ((name: string, ...rest: unknown[]) => name.endsWith(which) ? Promise.reject(new DOMException('x', 'SecurityError')) : request(name, ...rest)) as never }
      const refused = windows(null, refusing)
      await refused.a.store.init()
      await refused.a.store.choose()
      expect(refused.a.store.getState().status, which).toBe('ready')
      await refused.a.store.forget()
      expect(refused.a.store.getState().status, which).toBe('no-folder')
      await tick()
    }
  })

  describe('a window that leaves the folder and comes back (#320)', () => {
    /** A and B have «Casa Teste» open: A writes, B only reads. */
    async function both() {
      const w = windows(null, fakeLocks(true))
      await w.a.store.init()
      await w.b.store.init()
      await w.a.store.choose()
      await w.b.store.choose()
      expect(statuses(w.a, w.b)).toEqual(['ready', 'locked-elsewhere'])
      return w
    }

    it('chooses another folder and then the first one again: the same lock, and «Usar aqui» moves it', async () => {
      const { a, b, handles, pick } = await both()
      pick.b = 'Outra Casa'
      await b.store.choose()
      expect(statuses(a, b)).toEqual(['ready', 'ready'])  // two folders, a writer in each
      expect(handles.value?.name).toBe('Outra Casa')
      expect(handles.open.map((f) => f.id)).toEqual(['id-1'])  // A has it open
      pick.b = 'Casa Teste'
      await b.store.choose()
      expect(statuses(a, b)).toEqual(['ready', 'locked-elsewhere'])
      expect(handles.value).toMatchObject({ id: 'id-1', name: 'Casa Teste' })
      expect(handles.open).toEqual([])  // nobody has «Outra Casa» any more

      await b.store.useHere()
      await tick()
      expect(statuses(a, b)).toEqual(['locked-elsewhere', 'ready'])
    })

    it('forgets the folder and chooses it again: the same lock; the handle goes once no window has it open', async () => {
      const { a, b, handles } = await both()
      await b.store.forget()
      expect(statuses(a, b)).toEqual(['ready', 'no-folder'])
      expect(handles.value).toBeNull()  // the next visit does not open it
      expect(handles.open.map((f) => f.id)).toEqual(['id-1'])
      await b.store.choose()
      expect(statuses(a, b)).toEqual(['ready', 'locked-elsewhere'])
      expect(handles.value?.id).toBe('id-1')

      await a.store.forget()
      await b.store.forget()
      expect([handles.value, handles.open]).toEqual([null, []])
    })

    it.each(['chosen', 'opened with the app'])('the window that writes is closed: the one that only reads (%s) still has the folder, and its lock', async (how) => {
      const w = how === 'chosen' ? await both() : windows()
      const { a, b, c, handles, pick } = w
      if (how !== 'chosen') {
        await a.store.init()
        await a.store.choose()
        await b.store.init()  // a second tab: the saved folder, open in the first one
        expect(statuses(a, b)).toEqual(['ready', 'locked-elsewhere'])
      }
      a.close()
      pick.c = 'Outra Casa'
      await c.store.init()
      await c.store.choose()
      expect(handles.open.map((f) => f.id)).toEqual(['id-1'])  // nobody writes to it, but B has it open
      pick.c = 'Casa Teste'
      await c.store.choose()
      expect(statuses(b, c)).toEqual(['locked-elsewhere', 'ready'])
      await b.store.useHere()
      await tick()
      expect(statuses(b, c)).toEqual(['ready', 'locked-elsewhere'])  // never two that write
    })

    it('a window closed without leaving anything: the next one to open the app drops the handle', async () => {
      const { a, b, c, handles } = await both()
      await b.store.forget()
      expect(handles.open).toHaveLength(1)
      a.close()
      await c.store.init()
      expect(c.store.getState().status).toBe('no-folder')
      expect(handles.open).toEqual([])
    })

    it('a window opens the saved folder while another one changes it: the folder is not lost', async () => {
      const w = windows({ id: 'guardada', name: 'Casa Teste', handle: fakeHandle('Casa Teste') })
      await w.a.store.init()
      w.a.close()
      // B reads the saved folder, and by the time it says that it has it, C has chosen another one
      const { get } = w.handles
      let first = true
      w.handles.get = async () => {
        const v = await get()
        if (first) { first = false; for (let i = 0; i < 9; i++) await tick() }
        return v
      }
      w.pick.c = 'Outra Casa'
      await Promise.all([w.b.store.init(), w.c.store.choose()])
      expect(statuses(w.b, w.c)).toEqual(['ready', 'ready'])
      expect(w.handles.open.map((f) => f.id)).toEqual(['guardada'])
    })

    it('with no locks nothing is kept; when the browser cannot say who has them, everything is for now', async () => {
      const alone = windows(null, null)
      await alone.a.store.init()
      await alone.a.store.choose()
      alone.pick.a = 'Outra Casa'
      await alone.a.store.choose()
      expect(alone.handles.open).toEqual([])

      const locks = fakeLocks()
      const unsure = windows(null, { request: locks.request, query: () => Promise.reject(new Error('x')) })
      await unsure.a.store.init()
      await unsure.a.store.choose()
      unsure.pick.a = 'Outra Casa'
      await unsure.a.store.choose()
      expect(unsure.a.store.getState().status).toBe('ready')
      expect(unsure.handles.open.map((f) => f.name)).toEqual(['Casa Teste'])
    })
  })
})

describe('FolderStore: a copy for a file that cannot be read (#322)', () => {
  const stamp = { size: 3, lastModified: 1 }
  const copy = { name: 'data-20261212-090541-000001.xlsx', at: '2026-12-12T09:05:41', skipped: 0 }
  const damaged = (params: object = { copies: 7, copy, stamp }) => new EngineError('file_invalid', 'x', { status: 400, params: params as Record<string, unknown> })
  const OFFER = { status: 'unreadable', name: 'Casa Teste', offer: { copies: 7, copy, stamp } }

  /** The folder on screen, with a damaged data file. */
  async function broken(over: Partial<FolderDeps> = {}, params?: object) {
    const t = setup(over)
    t.engine.bootAnswer = () => Promise.reject(damaged(params))
    await t.store.init()
    await t.store.choose()
    return t
  }

  it('opens the copy that was offered, over the file that was read, and says which one it is', async () => {
    const { store, engine, deps, handles } = await broken()
    expect(store.getState()).toEqual(OFFER)
    vi.mocked(deps.onDataReplaced!).mockClear()
    await store.openCopy()
    expect(engine.copied).toEqual([{ handle: handles.value!.handle, name: 'Casa Teste', copy: copy.name, stamp }])
    expect(store.getState()).toMatchObject({ status: 'ready', ws: 'pasta', backups: 1, save: { state: 'saved' } })
    expect(deps.onDataReplaced).toHaveBeenCalledTimes(1)
    expect(deps.onOpened).toHaveBeenCalledExactlyOnceWith('Casa Teste', copy.at)
  })

  it('the file opened by itself after all: the folder is open, and no copy is mentioned', async () => {
    const { store, engine, deps } = await broken()
    engine.copyAnswer = async (t) => ({ ws_id: 'pasta', name: t.name, backups: 7 })
    await store.openCopy()
    expect(store.getState()).toMatchObject({ status: 'ready', backups: 7 })
    expect(deps.onOpened).toHaveBeenCalledExactlyOnceWith('Casa Teste', undefined)
  })

  it.each([
    ['no copies', { copies: 0, copy: null, stamp }, {}],
    ['a file of which nothing is known', { copies: 7, copy }, {}],
    ['copies that do not open', { copies: 7, copy: null, stamp }, { offer: { copies: 7, copy: null, stamp } }],
  ])('%s: there is nothing to open', async (_what, params, extra) => {
    const { store, engine } = await broken({}, params)
    expect(store.getState()).toEqual({ status: 'unreadable', name: 'Casa Teste', ...extra })
    await store.openCopy()
    expect(engine.copied).toEqual([])
  })

  it('never offered with a change that is only in this window: the copy would take its place (QA-D15)', async () => {
    const { store, engine } = setup()
    engine.unsaved = new ArrayBuffer(4)
    engine.bootAnswer = () => Promise.reject(damaged())
    await store.init()
    await store.choose()
    expect(store.getState()).toEqual({ status: 'unreadable', name: 'Casa Teste', unsaved: true })
    await store.openCopy()
    expect(engine.copied).toEqual([])
  })

  it('two clicks open it once', async () => {
    const { store, engine } = await broken()
    await Promise.all([store.openCopy(), store.openCopy()])
    expect(engine.copied).toHaveLength(1)
    expect(store.getState().status).toBe('ready')
  })

  it.each([
    ['busy', new EngineError('write_failed', 'x', { params: { reason: 'busy' } })],
    ['disk_full', new EngineError('write_failed', 'x', { params: { reason: 'disk_full' } })],
    ['failed', new EngineError('write_failed', 'x', { params: { reason: 'io' } })],
    ['locked', new EngineError('locked_elsewhere', 'x')],
    ['failed', new EngineError('engine_crash', 'x')],
    ['failed', new Error('x')],
  ])('it did not work (%s): the same offer, with why, and it can be tried again', async (problem, error) => {
    const { store, engine } = await broken()
    const works = engine.copyAnswer
    engine.copyAnswer = () => Promise.reject(error)
    await store.openCopy()
    expect(store.getState()).toEqual({ ...OFFER, problem })
    engine.copyAnswer = works
    await store.openCopy()
    expect(store.getState().status).toBe('ready')
  })

  it('the folder changed since the screen appeared: what there is now, with the new copy when there is one', async () => {
    const other = { ...copy, name: 'data-2.xlsx', at: '2026-12-11T10:00:00' }
    const cases: [EngineError, object][] = [
      [damaged({ copies: 6, copy: other, stamp }), { ...OFFER, offer: { copies: 6, copy: other, stamp }, problem: 'changed' }],
      [damaged({ copies: 0, copy: null, stamp }), { status: 'unreadable', name: 'Casa Teste', problem: 'changed' }],
      [new EngineError('folder_empty', 'x', { params: { other_files: false, backups: 7 } }), { status: 'empty', name: 'Casa Teste', otherFiles: false, backups: 7 }],
      [new EngineError('file_old_format', 'x'), { status: 'unreadable', name: 'Casa Teste', format: 'old' }],
      [new EngineError('permission_lost', 'x'), { status: 'needs-permission', name: 'Casa Teste' }],
    ]
    for (const [error, state] of cases) {
      const { store, engine } = await broken()
      engine.copyAnswer = () => Promise.reject(error)
      await store.openCopy()
      expect(store.getState()).toEqual(state)
    }
  })

  it('asks for the access when it is missing, and without it writes nothing', async () => {
    const handle = fakeHandle('Casa Teste')
    const { store, engine } = await broken({ pickDirectory: async () => handle })
    vi.mocked((handle as unknown as { requestPermission(): Promise<string> }).requestPermission).mockResolvedValueOnce('denied')
    await store.openCopy()
    expect(store.getState()).toEqual({ status: 'needs-permission', name: 'Casa Teste' })
    expect(engine.copied).toEqual([])
  })

  it('only in the window with the lock of the folder, which it keeps afterwards; a try that fails lets it go', async () => {
    const locks = fakeLocks()
    const { store, engine } = await broken({ locks })
    const key = 'pe-de-meia:pasta:id-1'
    expect(locks.held()).not.toContain(key)  // nothing is open here: another window may have the folder
    let release = () => {}
    const other = locks.window().request(key, () => new Promise<void>((r) => { release = r }))
    await store.openCopy()
    expect(store.getState()).toEqual({ ...OFFER, problem: 'locked' })
    expect(engine.copied).toEqual([])
    release()
    await other

    const works = engine.copyAnswer
    engine.copyAnswer = () => Promise.reject(new EngineError('write_failed', 'x', { params: { reason: 'io' } }))
    await store.openCopy()
    await tick()
    expect(locks.held()).not.toContain(key)
    engine.copyAnswer = works
    await store.openCopy()
    expect(store.getState().status).toBe('ready')
    expect(locks.held()).toContain(key)
  })
})

describe('FolderStore: limited mode', () => {
  it('counts changes, downloads the latest bytes and warns when leaving', async () => {
    const { store, engine, deps } = setup({ pickDirectory: null })
    await store.init()
    store.continueLimited()
    await store.openFile(new File(['v0'], 'livro.xlsx'))
    expect(store.getState()).toMatchObject({ status: 'limited', name: 'livro', demo: false, dirty: 0 })
    engine.emit({ type: 'changed', bytes: new TextEncoder().encode('v1').buffer, at: 5_000 })
    engine.emit({ type: 'changed', bytes: new TextEncoder().encode('v2').buffer, at: 6_000 })
    expect(store.getState()).toMatchObject({ dirty: 2, firstDirtyAt: 5_000 })
    store.markLeaving()
    expect(store.getState()).toMatchObject({ leaving: true })
    store.download()
    const file = vi.mocked(deps.saveFile!).mock.calls[0][0]
    expect(file.name).toBe('livro.xlsx')
    expect(await file.blob.text()).toBe('v2')
    expect(store.getState()).toMatchObject({ dirty: 0, firstDirtyAt: null, leaving: false })
  })

  it('a demo that cannot open is never silent (#253)', async () => {
    // full mode: the folder entry screen
    const full = setup()
    await full.store.init()
    expect(full.store.getState()).toMatchObject({ status: 'no-folder' })
    full.engine.bootAnswer = () => Promise.reject(new EngineError('unknown', 'engine asset 404'))
    await full.store.openDemo()
    expect(full.store.getState()).toEqual({ status: 'no-folder', problem: 'demo' })
    // limited mode: the pick screen keeps its own error
    const limited = setup({ pickDirectory: null })
    await limited.store.init()
    limited.engine.bootAnswer = () => Promise.reject(new EngineError('unknown', 'engine asset 404'))
    await limited.store.openDemo()
    expect(limited.store.getState()).toEqual({ status: 'limited-pick', error: 'Os dados de exemplo não estão disponíveis.' })
  })

  it('the demo never counts changes', async () => {
    const { store, engine } = setup({ pickDirectory: null })
    await store.init()
    await store.openDemo()
    engine.emit({ type: 'changed', bytes: new ArrayBuffer(1), at: 1 })
    expect(store.getState()).toMatchObject({ status: 'limited', demo: true, dirty: 0 })
  })
})

describe('FolderStore: link to the demo (?demo)', () => {
  it('opens the demo straight away, keeping the splash until it is up', async () => {
    const { store, engine } = setup({ startDemo: true })
    const states: string[] = []
    store.subscribe(() => states.push(store.getState().status))
    await store.init()
    expect(states).toEqual(['limited'])
    expect(store.getState()).toMatchObject({ status: 'limited', demo: true })
    expect(engine.booted).toEqual([{ kind: 'demo' }])
    await store.leaveDemo()
    expect(store.getState()).toEqual({ status: 'no-folder' })
  })

  it('does not open a saved folder, even with access kept; leaving the demo asks for it with one click', async () => {
    const { store, engine } = setup({ startDemo: true }, { id: 'a', name: 'Casa Teste', handle: fakeHandle('Casa Teste', 'granted') })
    await store.init()
    expect(store.getState()).toMatchObject({ status: 'limited', demo: true })
    expect(engine.booted.map((b) => b.kind)).toEqual(['demo'])
    await store.leaveDemo()
    expect(store.getState()).toEqual({ status: 'needs-permission', name: 'Casa Teste' })
  })

  it('works in limited mode too', async () => {
    const { store } = setup({ startDemo: true, pickDirectory: null })
    await store.init()
    expect(store.getState()).toMatchObject({ status: 'limited', demo: true })
    await store.leaveDemo()
    expect(store.getState()).toEqual({ status: 'limited-pick' })
  })

  it('when the demo cannot open, the entry screen says so (never silent, #253)', async () => {
    const fail = () => Promise.reject(new EngineError('unknown', 'engine asset 404'))
    const full = setup({ startDemo: true })
    full.engine.bootAnswer = fail
    await full.store.init()
    expect(full.store.getState()).toEqual({ status: 'no-folder', problem: 'demo' })

    const saved = setup({ startDemo: true }, { id: 'a', name: 'Casa Teste', handle: fakeHandle('Casa Teste', 'granted') })
    saved.engine.bootAnswer = fail
    await saved.store.init()
    expect(saved.store.getState()).toEqual({ status: 'needs-permission', name: 'Casa Teste', problem: 'demo' })

    const limited = setup({ startDemo: true, pickDirectory: null })
    limited.engine.bootAnswer = fail
    await limited.store.init()
    expect(limited.store.getState()).toEqual({ status: 'limited-pick', error: 'Os dados de exemplo não estão disponíveis.' })
  })
})

describe('GatedTransport', () => {
  it('refuses writes the folder cannot take without asking the engine; reads still go through', async () => {
    const inner = { request: vi.fn(async () => ({ status: 200, body: {} })) }
    const folder = { getState: () => ({ status: 'locked-elsewhere', name: 'Casa Teste', ws: 'pasta' }) as const, onRequestError: vi.fn() }
    const t = new GatedTransport(inner, folder)
    await expect(t.request({ method: 'POST', path: '/api/w/pasta/expenses', body: {} })).rejects.toMatchObject({ code: 'locked_elsewhere' })
    expect(inner.request).not.toHaveBeenCalled()
    await expect(t.request({ method: 'GET', path: '/api/w/pasta/meta' })).resolves.toMatchObject({ status: 200 })
  })

  it('passes storage errors to the folder state', async () => {
    const err = new EngineError('external_change', 'x', { status: 409 })
    const inner = { request: vi.fn(async () => { throw err }) }
    const folder = { getState: () => ({ status: 'ready', name: 'Casa Teste', ws: 'pasta', save: { state: 'idle' }, backups: 0 }) as const, onRequestError: vi.fn() }
    await expect(new GatedTransport(inner, folder).request({ method: 'POST', path: '/api/w/pasta/x' })).rejects.toBe(err)
    expect(folder.onRequestError).toHaveBeenCalledWith(err)
  })
})

describe('FolderStore: a new file from the setup (P0-1)', () => {
  const answers = {
    household: 'Casa Nova', people: [{ name: 'Ana', net: null }], start_year: 2026, start_month: 12,
    groups: [{ name: 'Casa', categories: ['Supermercado'] }], opening_available: 0, accounts: [],
  }
  const empty = () => {
    const t = setup()
    t.engine.bootAnswer = () => Promise.reject(new EngineError('folder_empty', 'vazia', { status: 409, params: { other_files: false, backups: 3 } }))
    return t
  }

  it('in the empty folder: the engine creates it there, the folder is ready, no toast', async () => {
    const { store, engine, deps } = empty()
    await store.init()
    await store.choose()
    expect(store.getState().status).toBe('empty')
    const r = await store.create(answers)
    expect(r).toEqual({ previousBackups: 3 })
    expect(engine.created[0].target).toMatchObject({ kind: 'folder', name: 'Casa Teste' })
    expect(engine.created[0].answers).toEqual(answers)
    expect(store.getState()).toMatchObject({ status: 'ready', name: 'Casa Teste', ws: 'pasta', save: { state: 'saved' }, backups: 0 })
    expect(deps.onOpened).not.toHaveBeenCalled()
    expect(deps.onDataReplaced).toHaveBeenCalled()
  })

  it('two calls at once are one creation, and both get its answer', async () => {
    const { store, engine } = empty()
    await store.init()
    await store.choose()
    const [a, b] = await Promise.all([store.create(answers), store.create(answers)])
    expect(engine.created).toHaveLength(1)
    expect(b).toEqual(a)
    expect(store.getState().status).toBe('ready')
  })

  it('the folder does not change while the file is being created in it', async () => {
    const { store, engine } = empty()
    await store.init()
    await store.choose()
    const creating = store.create(answers)
    await store.choose()
    expect(engine.booted).toHaveLength(1)
    await creating
    expect(store.getState()).toMatchObject({ status: 'ready', name: 'Casa Teste' })
    engine.bootAnswer = (s) => Promise.resolve({ ws_id: 'pasta', name: (s as { name: string }).name, backups: 0 })
    await store.choose()  // and it can again once it is done
    expect(engine.booted).toHaveLength(2)
  })

  it('a creation that fails while this window opens a file there leaves that file\'s lock alone', async () => {
    const locks = fakeLocks()
    const { store, engine } = setup({ locks })
    engine.bootAnswer = (s) => 'seed' in s
      ? new Promise((r) => setTimeout(r, 60)).then(() => ({ ws_id: 'pasta', name: 'Casa Teste', backups: 0 }))
      : Promise.reject(new EngineError('folder_empty', 'vazia', { status: 409, params: { other_files: false, backups: 0 } }))
    await store.init()
    await store.choose()
    const seeding = store.seed(new File(['x'], 'meu.xlsx'))
    await vi.waitFor(() => expect(engine.booted).toHaveLength(2), { interval: 1 })  // the file is opening: its lock is held
    engine.createAnswer = () => Promise.reject(new EngineError('conflict', 'já tem', { status: 409 }))
    await expect(store.create(answers)).rejects.toMatchObject({ code: 'conflict' })
    await seeding
    expect(store.getState().status).toBe('ready')
    const other = setup({ locks })
    await other.store.init()
    await other.store.choose()
    expect(other.store.getState().status).toBe('locked-elsewhere')
  })

  it('a try that stopped after the copies were aside: the next one still says how many the folder had', async () => {
    const { store, engine } = empty()
    engine.bootAnswer = () => Promise.reject(new EngineError('folder_empty', 'vazia', { status: 409, params: { other_files: false, backups: 2 } }))
    await store.init()
    await store.choose()
    engine.createAnswer = () => Promise.reject(new EngineError('write_failed', 'detalhe', { status: 500, params: { reason: 'disk_full' } }))
    await expect(store.create(answers)).rejects.toMatchObject({ code: 'write_failed' })
    engine.createAnswer = (t) => Promise.resolve({ ws_id: 'pasta', name: t.name, household: 'Casa Nova', previous_backups: 0, backups: 0 })
    expect(await store.create(answers)).toEqual({ previousBackups: 2 })
  })

  it('a refusal leaves the folder empty and reaches the caller with its code and params', async () => {
    const { store, engine } = empty()
    await store.init()
    await store.choose()
    engine.createAnswer = () => Promise.reject(new EngineError('validation', 'detalhe', { status: 400, params: { field: 'household', rule: 'required' } }))
    await expect(store.create(answers)).rejects.toMatchObject({ code: 'validation', params: { field: 'household', rule: 'required' } })
    expect(store.getState().status).toBe('empty')
  })

  it('another window holds the folder (it has a data file now): conflict, nothing asked of the engine', async () => {
    const locks = fakeLocks()
    const other = setup({ locks })
    await other.store.init()
    await other.store.choose()  // the other window opened the folder (with a data file): it holds the lock
    const { store, engine } = setup({ locks })
    engine.bootAnswer = () => Promise.reject(new EngineError('folder_empty', 'vazia', { status: 409, params: { other_files: false, backups: 0 } }))
    await store.init()
    await store.choose()
    await expect(store.create(answers)).rejects.toMatchObject({ code: 'conflict' })
    expect(engine.created).toEqual([])
  })

  it('limited mode: created in memory, the new file waits to be downloaded (and the browser asks before leaving)', async () => {
    const { store, engine, deps } = setup({ pickDirectory: null })
    await store.init()
    store.continueLimited()
    await store.create(answers)
    expect(engine.created[0].target).toEqual({ kind: 'memory', name: 'Casa Nova' })
    const s = store.getState()
    expect(s).toMatchObject({ status: 'limited', demo: false, dirty: 0, fresh: true, firstDirtyAt: 1_000 })
    store.markLeaving()
    expect(store.getState()).toMatchObject({ leaving: true })
    store.download()
    expect(deps.saveFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'data.xlsx' }))
    expect(store.getState()).toMatchObject({ fresh: false, leaving: false, firstDirtyAt: null })
  })
})
