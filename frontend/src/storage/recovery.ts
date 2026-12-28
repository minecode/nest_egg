/** The recovery copy of limited mode (#294, ADR-0011 §3): the file of a window that has changes not downloaded
 *  yet, kept in this browser so that a window closed or discarded does not lose them. The only place that
 *  writes it. It never leaves the device, never replaces the downloaded file (the browser may delete it) and
 *  never logs what it holds. The demo is never kept.
 *
 *  - One record per opened file, under an id of its own, so two windows never write over each other. A Web Lock
 *    per id says whether its window is still there: only copies of windows that are gone are offered. A window that
 *    lost its lock (restore) goes on under a new id: what another window found under the old one is not its any more.
 *  - A download only marks the copy: the browser does not say whether the file was saved, and on an iPhone the
 *    person may cancel. It goes away when they delete it, when the downloaded file is opened, or after a week. */
import type { Locks } from './folderStore'

export type CopyInfo = {
  id: string
  /** what the app showed (the household for a new file, else the file's name without .xlsx) */
  name: string
  fileName: string
  /** changes not downloaded */
  changes: number
  /** a new file from the setup, never downloaded */
  fresh: boolean
  firstAt: number
  lastAt: number
  /** when a download of these bytes was asked for, or null */
  downloadedAt: number | null
}
export type RecoveryCopy = CopyInfo & { bytes: ArrayBuffer }
/** A copy as it was read: another window may have changed it since. Without `lastAt`, whatever is there now. */
export type Seen = { id: string; lastAt?: number }

export interface RecoveryStore {
  list(): Promise<RecoveryCopy[]>
  /** Resolves only once the copy is on disk. */
  put(c: RecoveryCopy): Promise<void>
  /** Moves a copy to another id, at once: of two windows only one gets it, the other gets null. */
  claim(from: string, to: string): Promise<RecoveryCopy | null>
  /** Nothing when the copy seen is not there any more: what was downloaded is not what is there now. */
  markDownloaded(seen: Seen, at: number): Promise<void>
  /** True when it is gone (now, or already); false when there is a newer one in its place, which stays. */
  remove(seen: Seen): Promise<boolean>
}

// ---------------------------------------------------------------- IndexedDB
// A database of its own: raising the version of the one in handles.ts would make a tab still running the previous
// version of the app fail to open it, and the saved folder would look forgotten.
const DB = 'pe-de-meia-recuperacao'
const STORE = 'copies'

const within = <T>(p: Promise<T>, ms: number): Promise<T> => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new DOMException('timeout', 'TimeoutError')), ms)
  p.then(resolve, reject).finally(() => clearTimeout(t))
})
const isTimeout = (e: unknown) => e instanceof DOMException && e.name === 'TimeoutError'
/** Opening the database: longer than this, the next call opens it again. */
const OPEN_MS = 1_500

const usable = (c: Partial<RecoveryCopy> | undefined): c is RecoveryCopy =>
  !!c && typeof c.id === 'string' && (c.bytes?.byteLength ?? 0) > 0

const same = (c: RecoveryCopy, seen: Seen) => seen.lastAt === undefined || c.lastAt === seen.lastAt

export function idbRecoveryStore(idb: IDBFactory): RecoveryStore {
  let db: Promise<IDBDatabase> | null = null

  const open = () => {
    db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = idb.open(DB, 1)
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }) }
      req.onsuccess = () => {
        // closed by the browser (iOS does it to a page in the background) or by a newer version of the app
        req.result.onclose = () => { db = null }
        req.result.onversionchange = () => { req.result.close(); db = null }
        resolve(req.result)
      }
      req.onerror = () => reject(req.error)
    })
    return db
  }

  /** One transaction. Done means committed (`complete`): a request's own success comes before the write is on
   *  disk, and the transaction can still be aborted then (no space). */
  const transact = async <T>(mode: IDBTransactionMode, work: (s: IDBObjectStore, result: (v: T) => void) => void): Promise<T> => {
    try {
      const conn = await within(open(), OPEN_MS)
      return await new Promise<T>((resolve, reject) => {
        const tx = conn.transaction(STORE, mode, { durability: 'strict' })
        let value: T
        tx.oncomplete = () => resolve(value)
        tx.onabort = () => reject(tx.error ?? new DOMException('aborted', 'AbortError'))
        work(tx.objectStore(STORE), (v) => { value = v })
      })
    } catch (e) {
      db = null  // the connection may be what is broken: the next call opens another one
      throw e
    }
  }
  /** Once more on a new connection. Not for `put`: a late retry could go over a newer copy (see write()). */
  const twice = <T>(...args: Parameters<typeof transact<T>>) => transact<T>(...args).catch(() => transact<T>(...args))

  return {
    list: () => twice<RecoveryCopy[]>('readwrite', (s, result) => {
      const req = s.getAll()
      req.onsuccess = () => {
        const all = req.result as Partial<RecoveryCopy>[]
        result(all.filter(usable))
        for (const c of all) if (!usable(c) && c.id) s.delete(c.id)
      }
    }),
    put: (c) => transact<void>('readwrite', (s) => { s.put(c) }),
    claim: (from, to) => twice<RecoveryCopy | null>('readwrite', (s, result) => {
      result(null)
      const req = s.get(from)
      req.onsuccess = () => {
        if (!usable(req.result)) return
        const mine = { ...req.result, id: to }
        s.put(mine)
        s.delete(from)
        result(mine)
      }
    }),
    markDownloaded: (seen, at) => twice<void>('readwrite', (s) => {
      const req = s.get(seen.id)
      req.onsuccess = () => { if (usable(req.result) && same(req.result, seen)) s.put({ ...req.result, downloadedAt: at }) }
    }),
    remove: (seen) => twice<boolean>('readwrite', (s, result) => {
      result(true)
      const req = s.get(seen.id)
      req.onsuccess = () => {
        if (!req.result) return
        if (same(req.result, seen)) s.delete(seen.id)
        else result(false)
      }
    }),
  }
}

// ---------------------------------------------------------------- this window's copy, and the ones left behind
const LOCK_PREFIX = 'pe-de-meia:recuperacao:'
/** A copy whose download was asked for stays this long. */
export const KEEP_DOWNLOADED_MS = 7 * 24 * 60 * 60_000
/** No screen waits longer than this for the browser's storage. */
const ANSWER_MS = 2_000
/** A copy that takes longer than this to write counts as not made: the person is told to download. */
const WRITE_MS = 5_000
/** How long a window just closed or reloaded may take to let its lock go. */
const LOCK_MS = 500

const sameBytes = (a: ArrayBuffer, b: ArrayBuffer) => {
  if (a.byteLength !== b.byteLength) return false
  const x = new Uint8Array(a), y = new Uint8Array(b)
  return x.every((v, i) => v === y[i])
}

const info = ({ id, name, fileName, changes, fresh, firstAt, lastAt, downloadedAt }: RecoveryCopy): CopyInfo =>
  ({ id, name, fileName, changes, fresh, firstAt, lastAt, downloadedAt })

export type RecoveryDeps = {
  store: RecoveryStore | null
  locks: Locks
  now: () => number
  newId: () => string
  /** the last copy is on disk (true), or could not be kept (false) */
  onWritten: (kept: boolean) => void
}

export class RecoveryCopies {
  private readonly d: RecoveryDeps
  /** the copies of windows that are gone, newest first, bytes included: downloading needs no wait */
  private found: RecoveryCopy[] = []
  /** once a file is open here: of those, the ones already downloaded, which may make room (the oldest first) */
  private spare: Seen[] = []
  /** the browser answered: false when its storage was too slow or is not available */
  searched = false
  private id: string | null = null
  private held: Promise<void> = Promise.resolve()
  private release: () => void = () => {}
  private last: RecoveryCopy | null = null
  private lastFailed = false
  private seq = 0

  constructor(deps: RecoveryDeps) { this.d = deps }

  // ------------------------------------------------------------ left behind by another window
  /** Looks for copies of windows that are gone. Never rejects, and never takes long. */
  async find(): Promise<void> {
    this.found = []
    this.searched = false
    if (!this.d.store) return
    try {
      const all = await within(this.d.store.list(), ANSWER_MS)
      const old = (c: RecoveryCopy) => c.downloadedAt != null && this.d.now() - c.downloadedAt > KEEP_DOWNLOADED_MS
      for (const c of all.filter(old)) void this.delete(c)
      const mine = all.filter((c) => !old(c) && c.id !== this.id)
      const gone = await Promise.all(mine.map((c) => this.windowGone(c.id)))
      this.found = mine.filter((_, i) => gone[i]).sort((a, b) => b.lastAt - a.lastAt)
      this.searched = true
    } catch { /* they stay where they are, for the next search */ }
  }

  /** Waits a moment for the lock: after a reload the old page may still be letting it go. */
  private windowGone(id: string): Promise<boolean> {
    if (!this.d.locks) return Promise.resolve(true)
    return this.d.locks.request(LOCK_PREFIX + id, { signal: AbortSignal.timeout(LOCK_MS) }, () => true).catch(() => false)
  }

  all(): CopyInfo[] { return this.found.map(info) }
  pending(): CopyInfo[] { return this.all().filter((c) => c.downloadedAt == null) }
  get(id: string): RecoveryCopy | null { return this.found.find((c) => c.id === id) ?? null }

  /** This window goes on with a copy: it moves to this window's id. Null when another window took it first. */
  async take(id: string): Promise<RecoveryCopy | null> {
    const known = this.get(id)
    if (!known || !this.d.store) return null
    this.begin()
    const { store } = this.d, to = this.id!
    // the browser's storage fails now, or does not answer, but the bytes are here: better open them than not
    const copy = await within(this.held.then(() => store.claim(id, to)), ANSWER_MS).catch(() => ({ ...known, id: to }))
    this.found = copy ? this.found.map((c) => (c.id === id ? copy : c)) : this.found.filter((c) => c.id !== id)
    if (!copy) this.letGo()
    return copy
  }

  /** The copy taken is open here: it is this window's from now on. */
  opened(copy: RecoveryCopy): void {
    this.found = this.found.filter((c) => c.id !== copy.id)
    this.last = copy
    this.settle()
  }

  /** The copy taken could not be opened: it stays, for any window. */
  letGo(): void {
    this.release()
    this.release = () => {}
    this.id = null
    this.last = null
  }

  markDownloaded(id: string): void {
    const seen = this.get(id)
    if (!seen) return
    const at = this.d.now()
    this.found = this.found.map((c) => (c.id === id ? { ...c, downloadedAt: at } : c))
    void this.d.store?.markDownloaded({ id, lastAt: seen.lastAt }, at).catch(() => {})  // offered again next time: nothing is lost
  }

  /** `newer`: its window came back meanwhile, or another one went on with it, so it is not the copy on screen.
   *  `failed`: the browser could not delete it, and the person must not be told that it is gone. */
  async remove(id: string): Promise<'gone' | 'newer' | 'failed'> {
    const seen = this.get(id)
    const gone = seen ? await this.delete(seen) : true
    if (gone == null) return 'failed'
    this.found = this.found.filter((c) => c.id !== id)
    return gone ? 'gone' : 'newer'
  }

  /** What the store says, or null when it failed or did not answer. */
  private delete({ id, lastAt }: Seen): Promise<boolean | null> {
    return this.d.store ? within(this.d.store.remove({ id, lastAt }), ANSWER_MS).catch(() => null) : Promise.resolve(null)
  }

  // ------------------------------------------------------------ this window's
  /** A file was opened (`bytes`) or created here: its copy, when there is something to keep, has a new id. A copy of
   *  the very file just opened has nothing left to protect: the person has it. */
  start(bytes?: ArrayBuffer): void {
    this.begin()
    for (const c of bytes ? this.found.filter((f) => sameBytes(f.bytes, bytes)) : []) void this.remove(c.id)
    this.settle()
  }

  /** From here on what was found is not on screen: only the ids are needed, not files of a few MB each. */
  private settle(): void {
    this.spare = this.found.filter((c) => c.downloadedAt != null).sort((a, b) => a.downloadedAt! - b.downloadedAt!).map(({ id, lastAt }) => ({ id, lastAt }))
    this.found = []
    this.searched = false
  }

  private begin(): void {
    this.letGo()
    this.id = this.d.newId()
    this.held = this.hold(this.id)
  }

  private hold(id: string): Promise<void> {
    if (!this.d.locks) return Promise.resolve()
    return new Promise((granted) => {
      this.d.locks!.request(LOCK_PREFIX + id, {}, () => {
        granted()
        return new Promise<void>((r) => { this.release = r })
      }).catch(() => granted())  // no lock: the copy may be offered while this window is open, never lost
    })
  }

  /** Keeps the file as it is now. Never waited for and never throws: a change does not fail because of its copy. */
  save(c: Omit<RecoveryCopy, 'id'>): void {
    if (!this.id) this.begin()
    this.last = { ...c, id: this.id! }
    void this.write(this.last)
  }

  /** The page is going away or to the background: a copy that failed is tried once more. */
  retry(): void {
    if (this.last && this.lastFailed) void this.write(this.last)
  }

  /** The page is back. From the browser's page cache (`cached`) its lock is gone, and Safari may let it go in the
   *  background too: meanwhile another window may have found the copy, gone on with it or deleted it. So this window
   *  goes on under a new id, takes its copy there if it still is where it was, and writes what is not downloaded. */
  async restore(cached: boolean): Promise<void> {
    const from = this.id
    if (!from || (!cached && await this.hasLock(from)) || this.id !== from) return
    const { last } = this
    this.begin()
    const { store } = this.d, to = this.id!
    if (store) void within(this.held.then(() => store.claim(from, to)), ANSWER_MS).catch(() => {})
    if (!last) return
    this.last = { ...last, id: to }
    if (last.downloadedAt == null) void this.write(this.last)
  }

  /** (asked for and not granted yet counts: it is this window's, no other asks for long) */
  private async hasLock(id: string): Promise<boolean> {
    if (!this.d.locks) return true
    try {
      const { held = [], pending = [] } = await this.d.locks.query()
      return [...held, ...pending].some((l) => l.name === LOCK_PREFIX + id)
    } catch {
      return true
    }
  }

  private async write(c: RecoveryCopy): Promise<void> {
    const seq = ++this.seq
    // transactions run in the order they are created, so writes need no queue. Only another try could come late: it
    // is made only while nothing newer was asked for
    const newest = () => seq === this.seq
    let r = await this.put(c)
    if (r === 'failed' && newest()) r = await this.put(c)  // the browser may only have closed the connection
    if (c.downloadedAt == null) {
      // no space, as far as one can tell (browsers do not all say it): the copies already downloaded go one by one,
      // the oldest first; never one to download
      while (r === 'failed' && newest() && this.spare.length) {
        if (await this.delete(this.spare.shift()!) && newest()) r = await this.put(c)
      }
    } else if (r !== 'kept' && newest()) {
      // the copy from before is older than the file just downloaded: offered as changes to recover, it would take the
      // person back. Better none; and without it there may be room for this one
      if (await this.delete({ id: c.id }) && r === 'failed' && newest()) r = await this.put(c)
    }
    if (!newest()) return
    this.lastFailed = r !== 'kept'
    this.d.onWritten(r === 'kept')
  }

  /** `late`: no answer. It may still be written, but nobody can count on it. */
  private async put(c: RecoveryCopy): Promise<'kept' | 'failed' | 'late'> {
    const { store } = this.d
    if (!store || !c.bytes.byteLength) return 'failed'
    try {
      await within(this.held.then(() => store.put(c)), WRITE_MS)
      return 'kept'
    } catch (e) {
      return isTimeout(e) ? 'late' : 'failed'
    }
  }
}
