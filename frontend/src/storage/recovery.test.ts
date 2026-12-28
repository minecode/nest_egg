import { describe, expect, it, vi } from 'vitest'
import type { EngineClient } from '../engine/client'
import type { BootSource, EngineEvent } from '../engine/protocol'
import { fakeIdb } from '../test/fakeIdb'
import { fakeLocks } from '../test/fakeLocks'
import { EngineError } from '../transport'
import { FolderStore, type FolderDeps, type FolderState } from './folderStore'
import { idbRecoveryStore, KEEP_DOWNLOADED_MS, type RecoveryCopy } from './recovery'

// Invented files: a few letters stand for a workbook.
const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer
const text = (b: ArrayBuffer) => new TextDecoder().decode(b)
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
const full = () => Promise.reject(new DOMException('full', 'QuotaExceededError'))

const never = <T>() => new Promise<T>(() => {})

/** What the browser keeps, shared by the windows of one test: the real store, over an IndexedDB in memory. */
function browserStorage() {
  const db = fakeIdb()
  return {
    db, store: idbRecoveryStore(db.idb), locks: fakeLocks(), ids: 0, now: 1_000_000,
    all: () => [...db.rows.values()] as RecoveryCopy[],
    /** a copy that a window left behind, already there when the test starts */
    left: (id: string, over: Partial<RecoveryCopy> = {}) => {
      db.rows.set(id, { id, name: id, fileName: `${id}.xlsx`, changes: 1, fresh: false, firstAt: 1, lastAt: 1, downloadedAt: null, bytes: bytes(id), ...over } as RecoveryCopy)
    },
  }
}
type Browser = ReturnType<typeof browserStorage>

const answers = { household: 'Casa Nova' } as never

/** One window of that browser. `close()`: it goes away as when a tab is closed or discarded (its locks go).
 *  `suspend()`: only its locks go, as in Safari's page cache; the page may come back. */
function openWindow(b: Browser, over: Partial<FolderDeps> = {}) {
  const listeners = new Set<(e: EngineEvent) => void>()
  const booted: BootSource[] = []
  const engine = {
    boot: async (s: BootSource) => { booted.push(s); return { ws_id: 'pasta', name: s.kind === 'demo' ? 'Dados de exemplo' : s.name.replace('.xlsx', '') } },
    create: async (t: { name: string }) => ({ ws_id: 'pasta', name: t.name, household: t.name, previous_backups: 0, bytes: bytes('novo') }),
  }
  const locks = b.locks.window()
  const saved: { name: string; blob: Blob }[] = []
  const store = new FolderStore({
    engine: { ...engine, boot: (s: BootSource) => engine.boot(s), create: (t: { name: string }) => engine.create(t), onEvent: (fn: (e: EngineEvent) => void) => { listeners.add(fn); return () => {} }, onCrash: () => () => {}, unsavedFile: () => null } as unknown as EngineClient,
    handles: { get: async () => null, put: async () => {}, clear: async () => {}, others: async () => [], putOthers: async () => {} },
    recovery: b.store,
    locks,
    pickDirectory: null, now: () => b.now, newId: () => `id-${++b.ids}`, saveFile: (f) => { saved.push(f) },
    ...over,
  })
  return {
    store, engine, booted, saved,
    state: () => store.getState(),
    change: async (to: string) => { listeners.forEach((l) => l({ type: 'changed', bytes: bytes(to), at: ++b.now })); await tick() },
    suspend: () => locks.close(),
    close: () => { listeners.clear(); locks.close() },
  }
}
const file = (content: string, name = 'livro.xlsx') => new File([content], name)
async function openedFile(b: Browser, content = 'v0') {
  const w = openWindow(b)
  await w.store.init()
  w.store.continueLimited()
  await w.store.openFile(file(content))
  return w
}
const recover = (s: FolderState) => { expect(s.status).toBe('recover'); return s as Extract<FolderState, { status: 'recover' }> }

describe('recovery copy: kept while something is not downloaded', () => {
  it('each change is kept; the next window goes on with it, its changes still to download', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    expect(b.all(), 'nothing changed: nothing kept').toEqual([])
    await w.change('v1')
    await w.change('v2')
    expect(w.state()).toMatchObject({ dirty: 2, copy: 'kept' })
    w.close()

    const next = openWindow(b)
    await next.store.init()
    const s = recover(next.state())
    expect(s.copies).toMatchObject([{ name: 'livro', fileName: 'livro.xlsx', changes: 2, fresh: false, downloadedAt: null }])
    expect(JSON.stringify(s), 'the bytes stay out of the state').not.toContain('bytes')
    await next.store.resume(s.copies[0].id)
    expect(next.state()).toMatchObject({ status: 'limited', name: 'livro', demo: false, dirty: 2, firstDirtyAt: 1_000_001, copy: 'kept' })
    expect(next.booted[0]).toMatchObject({ kind: 'file', name: 'livro.xlsx' })
    // still kept, and what comes next goes over the same copy
    await next.change('v3')
    expect(b.all().map((c) => [text(c.bytes), c.changes])).toEqual([['v3', 3]])
    next.store.download()
    expect(await next.saved[0].blob.text()).toBe('v3')
  })

  it('a new file from the setup is kept before its first change; the demo never is', async () => {
    const b = browserStorage()
    const w = openWindow(b)
    await w.store.init()
    w.store.continueLimited()
    await w.store.create(answers)
    await tick()
    expect(b.all()).toMatchObject([{ name: 'Casa Nova', fileName: 'data.xlsx', fresh: true, changes: 0 }])
    w.close()
    const next = openWindow(b)
    await next.store.init()
    await next.store.resume(recover(next.state()).copies[0].id)
    expect(next.state()).toMatchObject({ status: 'limited', name: 'Casa Nova', fresh: true, dirty: 0 })

    const other = browserStorage()
    const demo = openWindow(other, { startDemo: true })
    await demo.store.init()
    await demo.change('v1')
    demo.store.download()
    await tick()
    expect(other.all()).toEqual([])
  })

  it('a download only marks the copy: the next visit asks nothing, and L1 can download it again for a week', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    await w.change('v1')
    w.store.download()
    await tick()
    expect(w.state()).toMatchObject({ dirty: 0 })
    expect(b.all()).toMatchObject([{ downloadedAt: b.now }])
    w.close()

    const next = openWindow(b)
    await next.store.init()
    expect(next.state()).toEqual({ status: 'unsupported' })
    next.store.continueLimited()
    const s = next.state() as Extract<FolderState, { status: 'limited-pick' }>
    expect(s.copies).toMatchObject([{ downloadedAt: b.now }])
    next.store.downloadCopy(s.copies![0].id)
    expect(await next.saved[0].blob.text()).toBe('v1')
    next.close()

    b.now += KEEP_DOWNLOADED_MS + 1
    const later = openWindow(b)
    await later.store.init()
    later.store.continueLimited()
    expect(later.state()).toEqual({ status: 'limited-pick' })
    expect(b.all()).toEqual([])
  })

  it('a change after the download is to be recovered again; a change and a download at once end in the order they were made', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    void w.change('v1')
    w.store.download()
    await tick()
    expect(b.all()).toMatchObject([{ downloadedAt: b.now }])
    w.store.download()
    void w.change('v2')
    await tick()
    expect(b.all().map((c) => [text(c.bytes), c.changes, c.downloadedAt])).toEqual([['v2', 1, null]])
  })

  it('opening the downloaded file ends its copy; opening an older one does not', async () => {
    const b = browserStorage()
    const w = await openedFile(b, 'v0')
    await w.change('v1')
    w.store.download()
    await tick()
    w.close()
    const older = await openedFile(b, 'v0')
    expect(b.all()).toHaveLength(1)
    older.close()
    await openedFile(b, 'v1')
    await tick()
    expect(b.all()).toEqual([])
  })
})

describe('recovery copy: failures never cost a change', () => {
  it('no space: downloaded copies make room, the oldest first, never one still to download; then the window says it has no copy', async () => {
    const b = browserStorage()
    b.left('por-descarregar')
    b.left('novo', { downloadedAt: b.now })
    b.left('velho', { downloadedAt: b.now - 10 })
    const put = b.store.put
    b.store.put = (c) => (b.all().length > 2 ? full() : put(c))
    const w = await openedFile(b)
    await w.change('v1')
    expect(b.all().map((c) => c.name)).toEqual(['por-descarregar', 'novo', 'livro'])
    expect(w.state()).toMatchObject({ dirty: 1, copy: 'kept' })

    b.store.put = full
    await w.change('v2')
    expect(w.state()).toMatchObject({ dirty: 2, copy: 'failed' })
    expect(b.all().map((c) => text(c.bytes)), 'the copy before stays').toEqual(['por-descarregar', 'v1'])
    // going to the background tries again
    b.store.put = put
    w.store.flushCopy()
    await tick()
    expect(w.state()).toMatchObject({ dirty: 2, copy: 'kept' })
    expect(b.all().map((c) => text(c.bytes))).toEqual(['por-descarregar', 'v2'])
  })

  it('one error that is not about space deletes nothing', async () => {
    const b = browserStorage()
    b.left('descarregado', { downloadedAt: b.now })
    const w = await openedFile(b)
    b.db.disconnect(false)  // the next write finds the connection closed
    await w.change('v1')
    expect(b.all().map((c) => c.name)).toEqual(['descarregado', 'livro'])
    expect(w.state()).toMatchObject({ copy: 'kept' })
  })

  it('downloaded while no copy can be made: the older copy is not offered as changes to recover', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    await w.change('v1')
    const put = b.store.put
    b.store.put = full
    await w.change('v2')
    expect(w.state()).toMatchObject({ copy: 'failed' })
    w.store.download()
    await tick()
    expect(b.all(), 'v1 is older than the file the person has now').toEqual([])
    // when only the space was missing, the file downloaded takes its place
    b.store.put = put
    await w.change('v3')
    b.store.put = (c) => (b.all().length ? full() : put(c))
    w.store.download()
    await tick()
    expect(b.all().map((c) => [text(c.bytes), c.downloadedAt])).toEqual([['v3', b.now]])
    w.close()
    const next = openWindow(b)
    await next.store.init()
    expect(next.state()).toEqual({ status: 'unsupported' })
  })

  it('browser storage that stops answering: a change says there is no copy, «Continuar» opens the bytes at hand, a delete fails', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const b = browserStorage()
      b.left('a')
      const w = openWindow(b)
      await w.store.init()
      const { id } = recover(w.state()).copies[0]
      Object.assign(b.store, { claim: never, put: never, remove: never })
      const discard = w.store.discardCopy(id)
      await vi.advanceTimersByTimeAsync(2_000)
      expect(await discard).toBe(false)
      expect(recover(w.state()).error).toBe('Não foi possível apagar. Tenta outra vez.')
      const resume = w.store.resume(id)
      await vi.advanceTimersByTimeAsync(2_000)
      await resume
      expect(w.state()).toMatchObject({ status: 'limited', name: 'a', dirty: 1 })
      void w.change('v1')
      await vi.advanceTimersByTimeAsync(5_000)
      expect(w.state()).toMatchObject({ dirty: 2, copy: 'failed' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('a retry never goes over a newer copy', async () => {
    const b = browserStorage()
    b.left('descarregado', { downloadedAt: b.now })
    const put = b.store.put
    const w = await openedFile(b)
    b.store.put = (c) => (text(c.bytes) === 'v1' ? full() : put(c))
    b.store.remove = async () => { await tick(20); return true }  // the retry of v1 takes its time
    void w.change('v1')
    await tick(5)
    b.store.put = put
    await w.change('v2')
    await tick(40)
    expect(b.all().map((c) => text(c.bytes))).toEqual(['descarregado', 'v2'])
    expect(w.state()).toMatchObject({ copy: 'kept' })
  })

  it('without browser storage, everything else works and the window says it has no copy', async () => {
    const w = openWindow(browserStorage(), { recovery: null, locks: null })
    await w.store.init()
    w.store.continueLimited()
    await w.store.openFile(file('v0'))
    await w.change('v1')
    expect(w.state()).toMatchObject({ status: 'limited', dirty: 1, copy: 'failed' })
  })

  it('browser storage that never answers does not hold the entry screen; L1 shows the copies when it does', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const b = browserStorage()
      b.left('p')
      const list = b.store.list
      b.store.list = never
      const w = openWindow(b)
      const init = w.store.init()
      await vi.advanceTimersByTimeAsync(2_000)
      await init
      expect(w.state()).toEqual({ status: 'unsupported' })
      b.store.list = list
      w.store.continueLimited()
      await vi.advanceTimersByTimeAsync(0)
      expect(w.state()).toMatchObject({ status: 'limited-pick', copies: [{ id: 'p' }] })
      w.store.showCopies()
      recover(w.state())

      // a link to the demo: leaving it asks again too
      b.store.list = never
      const demo = openWindow(b, { startDemo: true })
      await demo.store.init()
      const leave = demo.store.leaveDemo()
      await vi.advanceTimersByTimeAsync(2_000)
      await leave
      expect(demo.state()).toEqual({ status: 'limited-pick' })
      b.store.list = list
      demo.store.continueLimited()
      await vi.advanceTimersByTimeAsync(0)
      expect(demo.state()).toMatchObject({ copies: [{ id: 'p' }] })
    } finally {
      vi.useRealTimers()
    }
  })

  it('the engine cannot open the copy: it is still there to download, and for the next visit', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    await w.change('v1')
    w.close()
    const next = openWindow(b)
    await next.store.init()
    next.engine.boot = () => Promise.reject(new EngineError('file_old_format', 'antigo', { status: 400 }))
    await next.store.resume(recover(next.state()).copies[0].id)
    const s = recover(next.state())
    expect(s.refused).toEqual({ id: s.copies[0].id, code: 'file_old_format' })
    next.store.downloadCopy(s.copies[0].id)
    expect(await next.saved[0].blob.text()).toBe('v1')
    expect(recover(next.state()).copies[0].downloadedAt).toBe(b.now)
    // the screen stays: nobody knows yet whether the download arrived
    expect(b.all()).toHaveLength(1)
    expect(b.locks.held(), 'no window has it').toEqual([])
  })

  it('the engine stops while it opens the copy: nothing is wrong with the copy, and it can be tried again', async () => {
    const b = browserStorage()
    b.left('outro', { lastAt: 2 })
    b.left('a')
    const w = openWindow(b)
    await w.store.init()
    const boot = w.engine.boot
    w.engine.boot = () => Promise.reject(new EngineError('engine_crash', 'x'))
    await w.store.resume('a')
    const s = recover(w.state())
    expect(s.refused).toBeUndefined()
    expect(s.error).toBe('Não foi possível abrir. Tenta outra vez.')
    expect(s.copies.find((c) => c.id === s.shown)?.name, 'the same copy is on screen').toBe('a')
    w.engine.boot = boot
    await w.store.resume(s.shown!)
    expect(w.state()).toMatchObject({ status: 'limited', name: 'a', dirty: 1 })
  })

  it('a copy the browser could not delete is not said to be gone', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    await w.change('v1')
    w.close()
    const next = openWindow(b)
    await next.store.init()
    const { id } = recover(next.state()).copies[0]
    const remove = b.store.remove
    b.store.remove = () => Promise.reject(new DOMException('x', 'UnknownError'))
    await next.store.discardCopy(id)
    expect(recover(next.state()).error).toBe('Não foi possível apagar. Tenta outra vez.')
    b.store.remove = remove
    await next.store.discardCopy(id)
    expect(next.state()).toEqual({ status: 'limited-pick' })
    expect(b.all()).toEqual([])
  })
})

describe('recovery copy: more than one window', () => {
  it('an open window is not offered to another; both keep their own; both closed, the newest comes first', async () => {
    const b = browserStorage()
    const one = await openedFile(b, 'a0')
    await one.change('a1')
    const two = openWindow(b)
    await two.store.init()
    expect(two.state(), 'the first window is open').toEqual({ status: 'unsupported' })
    two.store.continueLimited()
    await two.store.openFile(file('b0', 'outro.xlsx'))
    await two.change('b1')
    expect(b.all().map((c) => text(c.bytes))).toEqual(['a1', 'b1'])
    one.close()
    two.close()
    const next = openWindow(b)
    await next.store.init()
    expect(recover(next.state()).copies.map((c) => c.name)).toEqual(['outro', 'livro'])
    // «Abrir outro ficheiro» deletes nothing, and opening one leaves them for the next visit
    void next.store.leaveRecover()
    next.engine.boot = () => Promise.reject(new EngineError('file_invalid', 'Não é um ficheiro de dados.', { status: 400 }))
    await next.store.openFile(file('x'))
    expect(next.state()).toMatchObject({ status: 'limited-pick', error: 'Não é um ficheiro de dados.', copies: [{ name: 'outro' }, { name: 'livro' }] })
    expect(b.all()).toHaveLength(2)
  })

  it('a reload: the lock the old page is still letting go does not hide the copy', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    await w.change('v1')
    const next = openWindow(b)
    setTimeout(() => w.close(), 50)
    await next.store.init()
    recover(next.state())
  })

  it('two windows go on with the same copy: one gets it, the other goes to the entry', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    await w.change('v1')
    w.close()
    const [x, y] = [openWindow(b), openWindow(b)]
    await Promise.all([x.store.init(), y.store.init()])
    const { id } = recover(x.state()).copies[0]
    await Promise.all([x.store.resume(id), y.store.resume(id)])
    expect([x.state().status, y.state().status].sort()).toEqual(['limited', 'limited-pick'])
    expect(b.all()).toHaveLength(1)
  })
})

describe('recovery copy: a window that comes back', () => {
  for (const [how, cached] of [["from the browser's page cache", true], ['from the background, without its lock', false]] as const) {
    it(`${how}: its next change is not offered to another window`, async () => {
      const b = browserStorage()
      const w = await openedFile(b)  // nothing to keep yet
      w.suspend()
      w.store.restoreCopy(cached)
      await tick()
      await w.change('v1')
      const other = openWindow(b)
      await other.store.init()
      expect(other.state()).toEqual({ status: 'unsupported' })
      // the same once everything was downloaded
      w.store.download()
      await tick()
      w.suspend()
      w.store.restoreCopy(cached)
      await tick()
      expect(b.all(), 'one copy, still marked').toMatchObject([{ downloadedAt: b.now }])
      await w.change('v2')
      const third = openWindow(b)
      await third.store.init()
      expect(third.state()).toEqual({ status: 'unsupported' })
      expect(b.all().map((c) => [text(c.bytes), c.downloadedAt])).toEqual([['v2', null]])
    })
  }

  it('with its lock still there, nothing changes', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    await w.change('v1')
    const { id } = b.all()[0]
    w.store.restoreCopy(false)
    await tick()
    expect(b.all().map((c) => c.id)).toEqual([id])
  })

  it('what another window does with the copy it found does not reach the one that came back', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    await w.change('v1')
    w.suspend()
    const [a, c, d] = [openWindow(b), openWindow(b), openWindow(b)]
    for (const x of [a, c, d]) await x.store.init()
    const { id } = recover(a.state()).copies[0]
    w.store.restoreCopy(true)
    await w.change('v2')

    a.store.downloadCopy(id)
    expect(await a.saved[0].blob.text()).toBe('v1')
    await tick()
    expect(b.all().map((x) => [text(x.bytes), x.downloadedAt]), 'v2 was never downloaded').toEqual([['v2', null]])
    await a.store.discardCopy(id)
    await c.store.discardCopy(id)
    expect(b.all().map((x) => text(x.bytes))).toEqual(['v2'])
    expect(c.state()).toEqual({ status: 'limited-pick' })
    await d.store.resume(id)
    expect(d.state()).toEqual({ status: 'limited-pick' })
    w.close()
    const next = openWindow(b)
    await next.store.init()
    expect(recover(next.state()).copies).toMatchObject([{ changes: 2 }])
  })

  it('another window went on with the copy: both keep their own', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    await w.change('v1')
    w.suspend()
    const other = openWindow(b)
    await other.store.init()
    await other.store.resume(recover(other.state()).copies[0].id)
    w.store.restoreCopy(true)
    await tick()
    await other.change('outro')
    expect(b.all().map((c) => text(c.bytes)).sort()).toEqual(['outro', 'v1'])
  })
})

describe('recovery copy: the other ways in', () => {
  it('a file picked while the engine was loading, then a copy instead: only the copy opens, and it stays one', async () => {
    const b = browserStorage()
    b.left('a')
    const w = openWindow(b)
    await w.store.init()
    const { id } = recover(w.state()).copies[0]
    void w.store.leaveRecover()
    // the engine answers in the order it was asked, once it is ready
    let ready = () => {}
    const loading = new Promise<void>((r) => { ready = r })
    const boot = w.engine.boot
    w.engine.boot = async (s) => { await loading; return boot(s) }
    const picked = w.store.openFile(file('x', 'outro.xlsx'))
    await tick()
    w.store.showCopies()
    const resumed = w.store.resume(id)
    await tick()
    ready()
    await Promise.all([picked, resumed])
    expect(w.state()).toMatchObject({ status: 'limited', name: 'a', dirty: 1 })
    await w.change('v2')
    expect(b.all().map((c) => text(c.bytes))).toEqual(['v2'])
  })

  it('a link to the demo opens the demo; leaving it offers the copy; a demo that cannot open says so there', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    await w.change('v1')
    w.close()
    const demo = openWindow(b, { startDemo: true })
    await demo.store.init()
    expect(demo.state()).toMatchObject({ status: 'limited', demo: true })
    await demo.store.leaveDemo()
    recover(demo.state())
    demo.close()
    const broken = openWindow(b, { startDemo: true })
    broken.engine.boot = () => Promise.reject(new EngineError('unknown', 'x'))
    await broken.store.init()
    expect(recover(broken.state()).error).toBe('Os dados de exemplo não estão disponíveis.')
    expect(b.all()).toHaveLength(1)
  })

  it('a browser that has folders by now still offers the copy, before its folder; then the folder screen', async () => {
    const b = browserStorage()
    const w = await openedFile(b)
    await w.change('v1')
    w.close()
    const next = openWindow(b, { pickDirectory: async () => { throw new Error('not asked') } })
    await next.store.init()
    recover(next.state())
    await next.store.leaveRecover()
    expect(next.state()).toEqual({ status: 'no-folder' })
  })
})

describe('idbRecoveryStore', () => {
  const copy = (id: string, over: Partial<RecoveryCopy> = {}) => ({ id, lastAt: 1, downloadedAt: null, bytes: bytes(id), ...over }) as RecoveryCopy
  const setup = () => { const db = fakeIdb(); return { db, store: idbRecoveryStore(db.idb) } }

  it('a copy counts only once its transaction is committed: aborted after the request succeeded is a failure', async () => {
    const { db, store } = setup()
    await store.put(copy('a'))
    expect([...db.rows.keys()]).toEqual(['a'])
    db.abort = new DOMException('full', 'QuotaExceededError')
    await expect(store.put(copy('b'))).rejects.toMatchObject({ name: 'QuotaExceededError' })
  })

  it('claim moves the copy: one record, under the new id; the second one to ask gets nothing', async () => {
    const { db, store } = setup()
    await store.put(copy('a'))
    const [x, y] = await Promise.all([store.claim('a', 'x'), store.claim('a', 'y')])
    expect([x?.id, y]).toEqual(['x', null])
    expect([...db.rows.keys()]).toEqual(['x'])
  })

  it('marks and deletes only the copy that was seen, never a newer one or one that is gone', async () => {
    const { db, store } = setup()
    await store.put(copy('a', { lastAt: 2 }))
    await store.markDownloaded({ id: 'a', lastAt: 1 }, 9)
    expect(db.rows.get('a')).toMatchObject({ downloadedAt: null })
    expect(await store.remove({ id: 'a', lastAt: 1 })).toBe(false)
    await store.markDownloaded({ id: 'a', lastAt: 2 }, 9)
    expect(db.rows.get('a')).toMatchObject({ downloadedAt: 9 })
    expect(await store.remove({ id: 'a', lastAt: 2 })).toBe(true)
    await store.markDownloaded({ id: 'a', lastAt: 2 }, 9)
    expect(db.rows.size).toBe(0)
    expect(await store.remove({ id: 'a', lastAt: 2 }), 'already gone').toBe(true)
    // its own, whatever is there
    await store.put(copy('b', { lastAt: 7 }))
    expect(await store.remove({ id: 'b' })).toBe(true)
  })

  it('opens again after the browser closed the connection, or did not answer', async () => {
    const { db, store } = setup()
    await store.put(copy('a'))
    db.disconnect()
    await store.put(copy('b'))
    expect(db.opened).toBe(2)
    db.disconnect(false)  // closed without saying it: found out by using it
    expect(await store.list()).toHaveLength(2)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      db.disconnect()
      db.hangs = true
      const put = expect(store.put(copy('c'))).rejects.toMatchObject({ name: 'TimeoutError' })
      await vi.advanceTimersByTimeAsync(2_000)
      await put
      db.hangs = false
      await store.put(copy('c'))
      expect([...db.rows.keys()]).toEqual(['a', 'b', 'c'])
    } finally {
      vi.useRealTimers()
    }
  })
})
