/** FE-2: the folder state machine (docs/design/ligar-pasta/ligar-pasta.md §1–§5, §7).
 *
 *  Owns: which folder (handle in IndexedDB), browser permission, the Web Lock that lets only one tab
 *  write a folder, and the storage state the indicator shows. The engine worker owns the files
 *  (copy in, write back after each request); this store tells it what to serve and reacts to its events
 *  and to storage errors in the answers (external_change, permission_lost, write_failed).
 *  Plain TypeScript (no React) so every state can be reached in unit tests. */
import { EngineError, isEngineError, type EngineFile } from '../transport'
import type { EngineClient } from '../engine/client'
import type { CopyOffer, EngineEvent, FolderEmptyBody, SetupBody } from '../engine/protocol'
import type { HandleStore, SavedFolder } from './handles'
import { hasUnsaved, onlyInWindow } from './indicator'
import { RecoveryCopies, type CopyInfo, type RecoveryStore } from './recovery'

export type SaveState =
  | { state: 'idle' }
  | { state: 'saving' }
  | { state: 'saved'; at: number }
  | { state: 'failed'; reason: string }

/** Shown where the demo was asked for when it cannot open (missing, refused by the engine). */
export const DEMO_UNAVAILABLE = 'Os dados de exemplo não estão disponíveis.'
export const COPY_NOT_DELETED = 'Não foi possível apagar. Tenta outra vez.'
export const COPY_NOT_OPENED = 'Não foi possível abrir. Tenta outra vez.'
/** What the engine says about the file itself: trying again changes nothing (a crash is not one of them). */
const BAD_FILE = ['file_invalid', 'file_damaged', 'file_old_format', 'file_newer_format']

/** Why «Abrir a cópia mais recente» did not open it. `changed`: the folder is not what the screen said any more. */
export type CopyProblem = 'changed' | 'locked' | 'busy' | 'disk_full' | 'failed'

export type FolderState =
  | { status: 'checking' }
  /** No File System Access (Safari, Firefox) or ?storage=limited: limited mode explanation (L0) */
  | { status: 'unsupported' }
  /** limited mode, choosing a file (L1); `copies`: what is still kept in this browser (#294) */
  | { status: 'limited-pick'; error?: string; copies?: CopyInfo[] }
  /** a window that is gone left changes not downloaded (#294): go on with them, download or delete them.
   *  `refused`: that copy is not a file the engine can open (the EngineError code); `shown`: the one on screen first */
  | { status: 'recover'; copies: CopyInfo[]; error?: string; shown?: string; refused?: { id: string; code: string } }
  | { status: 'no-folder'; problem?: 'denied' | 'demo' }
  | { status: 'needs-permission'; name: string; problem?: 'demo' }
  /** `unsaved` (also in 'unreadable'): a change that is not in the folder is still in this window (QA-D15) */
  | { status: 'opening'; name: string; unsaved?: boolean }
  /** the folder has no data.xlsx (§3a empty, §3c other files); `backups`: copies of a previous file in it */
  | { status: 'empty'; name: string; otherFiles: boolean; backups: number; error?: string }
  /** data.xlsx is not a workbook we can read (§3d); `format`: it is one, of another format (ADR-0007). `offer`: the
   *  copies in the folder, and the one that can take its place (#322); `problem`: why that did not work */
  | { status: 'unreadable'; name: string; format?: 'old' | 'newer'; unsaved?: boolean; offer?: CopyOffer; problem?: CopyProblem }
  | { status: 'ready'; name: string; ws: string; save: SaveState; backups: number }
  /** `unsaved`: a change made here is still only in memory (not when the access was lost with everything saved) */
  | { status: 'lost'; name: string; ws: string; unsaved?: boolean }
  /** `unsaved`: a change made here is still only in memory, and «Usar aqui» saves it (QA-D12) */
  | { status: 'locked-elsewhere'; name: string; ws: string; unsaved?: boolean }
  /** `unsaved`: a change made here is still only in memory («Usar a versão do ficheiro» keeps it as a backup).
   *  `failed`: that backup could not be written (the reason, as in SaveState): the folder stays as it was */
  | { status: 'external-change'; name: string; ws: string; unsaved?: boolean; failed?: string }
  /** subscription ended or a newer file (§4.6): no engine signal yet, kept for the indicator */
  | { status: 'read-only'; name: string; ws: string; reason: 'subscription' | 'newer-file' }
  /** `fresh`: created here by the setup (P0-1) and never downloaded: it exists only in this browser.
   *  `copy`: whether what is not downloaded is also kept in the browser's storage (#294) */
  | { status: 'limited'; name: string; ws: string; demo: boolean; dirty: number; firstDirtyAt: number | null; leaving: boolean; fresh?: boolean; copy?: 'kept' | 'failed' }

/** Limited mode with something only this window has: changes, or a new file never downloaded. */
export const notDownloaded = (s: FolderState) => s.status === 'limited' && !s.demo && (s.dirty > 0 || !!s.fresh)

/** States in which the app shows data (the pages render under the indicator). */
export const hasData = (s: FolderState): s is Extract<FolderState, { ws: string }> => 'ws' in s

/** Why writes are refused right now (mensagens.md §3 code), or null when they are allowed. */
export function writeBlock(s: FolderState): EngineError | null {
  switch (s.status) {
    case 'ready': case 'limited': return null
    case 'lost': return new EngineError('permission_lost', `Sem acesso à pasta «${s.name}». As alterações que ainda não foram guardadas continuam aqui.`, { status: 403 })
    case 'locked-elsewhere': return new EngineError('locked_elsewhere', 'Esta pasta está aberta noutra janela. Só uma janela pode guardar de cada vez.', { status: 423 })
    case 'external-change': return new EngineError('external_change', 'O ficheiro foi alterado noutro programa. Para não perderes nada, vamos usar a versão do ficheiro.', { status: 409 })
    case 'read-only': return new EngineError('read_only', 'Só leitura.', { status: 403 })
    default: return new EngineError('precondition', 'Ainda não há uma pasta aberta.', { status: 409 })
  }
}

/** `done`: the browser has let the lock go (after release(), or because another window took it) */
type Lock = { release(): void; done: Promise<unknown> }
/** navigator.locks, or null where there is none (then a second tab is not detected). */
export type Locks = Pick<LockManager, 'request' | 'query'> | null

type PermissionHandle = FileSystemDirectoryHandle & {
  queryPermission?(d: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission?(d: { mode: 'readwrite' }): Promise<PermissionState>
}

export type FolderDeps = {
  engine: EngineClient
  handles: HandleStore
  /** where limited mode keeps its recovery copy (#294), or null when the browser has no storage */
  recovery: RecoveryStore | null
  locks: Locks
  /** showDirectoryPicker, or null when the browser has none (limited mode) */
  pickDirectory: (() => Promise<FileSystemDirectoryHandle>) | null
  forceLimited?: boolean
  /** the address asked for the demo (?demo, the site's «Experimentar com dados de exemplo»): open it first */
  startDemo?: boolean
  /** the data on screen came from another version of the file: drop every cached query */
  onDataReplaced?: () => void
  /** a folder was opened by the person (not on a reload): "Pasta «X» pronta…"; `copyAt`: with a copy in the place of the
   *  file that could not be read (#322), the local time that copy was made */
  onOpened?: (name: string, copyAt?: string) => void
  saveFile?: (f: EngineFile) => void
  now?: () => number
  newId?: () => string
}

/** The one window that may write to the folder */
const LOCK_PREFIX = 'pe-de-meia:pasta:'
/** Shared by every window that has the folder, writing or not, until it leaves it or closes (#320). The writer's
 *  lock is not enough to know it: a window that only reads would be left with the id of a folder nobody knows. */
const OPEN_PREFIX = 'pe-de-meia:aberta:'
/** Held for a moment while a window changes, or reads, which folders are known (inTurn) */
const CHOOSE_LOCK = 'pe-de-meia:escolher-pasta'

/** The engine's backup count in a control answer (sync, reload); 0 when it has none. */
const backupsIn = (body: unknown) => Number((body as { backups?: unknown } | null)?.backups ?? 0) || 0

/** The engine has no folder open any more: it could not read the file, for «Usar a versão do ficheiro» or after a
 *  restart (QA-D13). */
const noFolderOpen = (e: EngineError) => !!e.params?.closed

const copyProblem = (e: unknown): CopyProblem => {
  if (!isEngineError(e)) return 'failed'
  if (e.code === 'file_invalid' || e.code === 'conflict') return 'changed'  // still not readable, but not as it was
  if (e.code === 'locked_elsewhere') return 'locked'
  const reason = e.code === 'write_failed' ? e.params?.reason : null
  return reason === 'busy' || reason === 'disk_full' ? reason : 'failed'
}

export class FolderStore {
  private state: FolderState = { status: 'checking' }
  private readonly listeners = new Set<() => void>()
  private saved: SavedFolder | null = null
  private lock: Lock | null = null
  private openLock: Lock | null = null
  private limitedFile: { name: string; bytes: ArrayBuffer } | null = null
  private readonly d: Required<Pick<FolderDeps, 'now' | 'newId'>> & FolderDeps
  private readonly copies: RecoveryCopies
  /** the first look for copies left behind */
  private looked: Promise<void> = Promise.resolve()
  /** the last file the person asked to open: an answer to an earlier one changes nothing */
  private asked = 0

  constructor(deps: FolderDeps) {
    this.d = { now: Date.now, newId: () => crypto.randomUUID(), ...deps }
    this.copies = new RecoveryCopies({ store: deps.recovery, locks: deps.locks, now: this.d.now, newId: this.d.newId, onWritten: (kept) => this.onCopyWritten(kept) })
    deps.engine.onEvent((e) => this.onEngineEvent(e))
    deps.engine.onCrash(() => void this.onEngineCrash())
  }

  /** No folder can be used here: everything happens on an opened file. */
  get limitedOnly(): boolean { return !this.d.pickDirectory || !!this.d.forceLimited }

  /** set by the UI: "Pasta «X» pronta…" toast after the person opened a folder */
  setOpenedListener(fn: FolderDeps['onOpened']): void { this.d.onOpened = fn }

  getState = (): FolderState => this.state
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }

  private set(next: FolderState) {
    this.state = next
    this.listeners.forEach((l) => l())
  }

  // ------------------------------------------------------------ entry
  async init(): Promise<void> {
    this.looked = this.copies.find()
    if (!this.d.startDemo) {
      // before anything else, with a folder too: changes that exist only in a copy would otherwise stay out of
      // reach in a browser that had no folder mode when they were made
      await this.looked
      if (this.offerCopies()) return
    }
    return this.entry(!!this.d.startDemo)
  }

  /** The first screen when there is nothing to recover. `demo`: the address asked for the demo. */
  private async entry(demo: boolean): Promise<void> {
    if (this.limitedOnly) return this.enter({ status: 'unsupported' }, demo)
    const saved = await this.inTurn(async () => {
      await this.leave()  // this can be the second time here, after the demo or the changes left behind
      this.saved = await this.d.handles.get().catch(() => null)
      if (this.saved) await this.markOpen(this.saved.id)
      await this.keep(this.saved)
      return this.saved
    })
    if (!saved) return this.enter({ status: 'no-folder' }, demo)
    // a link to the demo does not open the saved folder: leaving the demo asks for it with one click
    if (demo) return this.enter({ status: 'needs-permission', name: saved.name }, demo)
    const perm = await (saved.handle as PermissionHandle).queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt' as const)
    if (perm === 'granted') return this.open(false)
    this.set({ status: 'needs-permission', name: saved.name })
  }

  /** The entry screen, or the demo first when the address asked for it. The splash stays up while the demo
   *  boots; if it cannot open, the entry screen says so (never silent, #253). */
  private async enter(entry: Extract<FolderState, { status: 'unsupported' | 'no-folder' | 'needs-permission' }>, demo: boolean): Promise<void> {
    if (!demo) return this.set(entry)
    if (await this.bootDemo()) return
    await this.looked
    if (this.offerCopies(DEMO_UNAVAILABLE)) return
    if (entry.status === 'unsupported') return this.toPick(DEMO_UNAVAILABLE)
    this.set({ ...entry, problem: 'demo' })
  }

  /** L1, with what is still kept in this browser. */
  private pick(error?: string): Extract<FolderState, { status: 'limited-pick' }> {
    const copies = this.copies.all()
    return { status: 'limited-pick', ...(error ? { error } : {}), ...(copies.length ? { copies } : {}) }
  }
  private toPick(error?: string): void {
    this.set(this.pick(error))
    // the browser's storage did not answer in time before: L1 shows what there is as soon as it does
    if (!this.copies.searched) void this.copies.find().then(() => { if (this.state.status === 'limited-pick') this.set(this.pick(this.state.error)) })
  }

  /** [Escolher pasta] / [Usar outra pasta] (a user gesture: the picker needs one). */
  async choose(): Promise<void> {
    if (this.creating) return  // the file goes to the folder on screen: it does not change under it (P0-1)
    let handle: FileSystemDirectoryHandle
    try {
      handle = await this.d.pickDirectory!()
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return  // cancelled: not an error (§2)
      return this.set({ status: 'no-folder', problem: 'denied' })
    }
    if (await this.remember(handle)) await this.open(true)
  }

  /** Makes `handle` this window's folder and saves it for the next visit. A folder already known keeps its id, which
   *  is the key of its lock: with two ids, two windows could write to it (#302). In turn, so two windows that choose
   *  the same folder at once end up with one id. False when a file started being created here meanwhile. */
  private remember(handle: FileSystemDirectoryHandle): Promise<boolean> {
    return this.inTurn(async () => {
      const id = await this.knownId(handle)
      if (this.creating) return false
      const left = this.leave()
      const saved = this.saved = { id: id ?? this.d.newId(), handle, name: handle.name }
      await left
      await this.markOpen(saved.id)
      await this.keep(saved)
      await this.d.handles.put(saved).catch(() => {})  // without IndexedDB the next visit asks again
      return true
    })
  }

  /** The id of this folder when it is the saved one (another window may have saved it since this one opened), the
   *  one this window has, or one that another window still has open (#320). The saved one first: it is what every
   *  window uses after a reload. */
  private async knownId(handle: FileSystemDirectoryHandle): Promise<string | null> {
    for (const known of [await this.d.handles.get().catch(() => null), this.saved, ...await this.d.handles.others().catch(() => [])]) {
      if (known && await known.handle.isSameEntry(handle).catch(() => false)) return known.id
    }
    return null
  }

  /** Before the saved folder changes to `next` (null: none): keeps the known folders that some window still has open
   *  and drops the rest, so no handle outlives its use. In turn (inTurn). */
  private async keep(next: SavedFolder | null): Promise<void> {
    const { handles, locks } = this.d
    const others = await handles.others().catch(() => [])
    const known = [await handles.get().catch(() => null), ...others].filter((f) => f != null && f.id !== next?.id) as SavedFolder[]
    if (!known.length && !others.length) return
    // nobody to share a folder with when there are no locks; an error says nothing about it, so all stay for now
    const held = locks ? await locks.query().then((q) => new Set(q.held?.map((l) => l.name)), () => null) : new Set<string>()
    const kept = known.filter((f, i) => known.findIndex((k) => k.id === f.id) === i
      && (!held || held.has(OPEN_PREFIX + f.id) || held.has(LOCK_PREFIX + f.id)))
    if (kept.length !== others.length || kept.some((f, i) => f.id !== others[i].id)) await handles.putOthers(kept).catch(() => {})
  }

  /** One window at a time. If the browser refuses the lock, it runs anyway: `fn` never fails, only the lock can. */
  private inTurn<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.d.locks) return fn()
    return this.d.locks.request(CHOOSE_LOCK, fn).catch(fn) as Promise<T>
  }

  /** [Abrir pasta] (P4) / [Dar acesso outra vez] (lost): asks the browser for access, then opens or resyncs. */
  async grant(): Promise<void> {
    if (!this.saved) return
    const perm = await (this.saved.handle as PermissionHandle).requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied' as const) ?? 'granted'
    if (perm !== 'granted') {
      if (this.state.status === 'needs-permission') this.set({ status: 'no-folder', problem: 'denied' })
      return
    }
    if (this.state.status === 'lost') return this.retrySave()
    // the answer to a second click, after the first one was acted on: opening again would read the file over a
    // change that is still only in memory
    if (hasData(this.state) || this.state.status === 'opening') return
    return this.open(false)
  }

  /** §3a/§3c: copy a chosen .xlsx into the empty folder as data.xlsx, then open. */
  async seed(file: File): Promise<void> {
    if (!this.saved || this.state.status !== 'empty') return
    const prev = this.state
    try {
      await this.boot({ name: file.name, bytes: await file.arrayBuffer() }, true)
    } catch (e) {
      this.set({ ...prev, error: isEngineError(e) ? e.message : 'Não foi possível abrir este ficheiro.' })
    }
  }

  private async open(byUser: boolean): Promise<void> {
    const saved = this.saved!
    this.set({ status: 'opening', name: saved.name, ...this.stillHere() })
    try {
      await this.boot(undefined, byUser)
    } catch (e) {
      this.notOpened(saved.name, e)
    }
  }

  /** The folder could not be opened: the screen for what is wrong. */
  private notOpened(name: string, e: unknown, copy: Pick<Extract<FolderState, { status: 'unreadable' }>, 'offer' | 'problem'> = {}): void {
    const code = isEngineError(e) ? e.code : 'unknown'
    if (code === 'permission_lost') return this.set({ status: 'needs-permission', name })
    if (code === 'file_old_format' || code === 'file_newer_format') {
      return this.set({ status: 'unreadable', name, format: code === 'file_old_format' ? 'old' : 'newer' })
    }
    const left = this.stillHere()
    // a copy in the place of the file would lose a change that is only in this window (QA-D15): not offered then
    const now = code === 'file_invalid' && isEngineError(e) ? e.params as CopyOffer | undefined : copy.offer
    const offer = !left.unsaved && now?.stamp && now.copies > 0 ? now : undefined
    this.set({ status: 'unreadable', name, ...left, ...(offer ? { offer } : {}), ...(copy.problem ? { problem: copy.problem } : {}) })
  }

  /** [Abrir a cópia mais recente] (§3d, #322): the newest copy that opens takes the place of the file that cannot be
   *  read, which stays in the folder (backups/danificados/). Only in the window with the folder's lock. */
  async openCopy(): Promise<void> {
    const s = this.state, saved = this.saved
    if (s.status !== 'unreadable' || !s.offer?.copy || !s.offer.stamp || !saved) return
    const { copy, stamp } = s.offer
    // this is the click that the browser wants before it asks; granted already, it does not ask
    const perm = await (saved.handle as PermissionHandle).requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied' as const) ?? 'granted'
    if (this.state !== s) return  // a second click: the first one is at it
    if (perm !== 'granted') return this.set({ status: 'needs-permission', name: saved.name })
    this.set({ status: 'opening', name: saved.name })
    if (!(await this.acquireLock(false))) return this.set({ ...s, problem: 'locked' })
    let r
    try {
      r = await this.d.engine.openCopy({ handle: saved.handle, name: saved.name, copy: copy.name, stamp })
    } catch (e) {
      this.releaseLock()
      if (isEngineError(e) && e.code === 'folder_empty') return this.isEmpty(saved.name, e)
      return this.notOpened(saved.name, e, { offer: s.offer, problem: copyProblem(e) })
    }
    this.d.onDataReplaced?.()
    if (this.opened(r.name, r.ws_id, r.backups)) this.d.onOpened?.(r.name, r.copy_opened ? copy.at : undefined)
  }

  private isEmpty(name: string, e: EngineError): void {
    const p = e.params as FolderEmptyBody['params'] | undefined
    this.set({ status: 'empty', name, otherFiles: !!p?.other_files, backups: Number(p?.backups) || 0 })
  }

  /** `unsaved`, when the page has a change that a failed save left out of the folder. */
  private stillHere(): { unsaved?: true } { return this.d.engine.unsavedFile() ? { unsaved: true } : {} }

  private async boot(seed: { name: string; bytes: ArrayBuffer } | undefined, byUser: boolean): Promise<void> {
    const saved = this.saved!
    const mine = await this.acquireLock(false)
    // a data file is on its way there from another window: never written over
    if (seed && !mine) throw new EngineError('conflict', 'Esta pasta já tem um ficheiro de dados.', { status: 409 })
    let result
    try {
      result = await this.d.engine.boot({ kind: 'folder', handle: saved.handle, name: saved.name, ...(seed ? { seed } : {}) })
    } catch (e) {
      if (isEngineError(e) && e.code === 'folder_empty') {
        this.releaseLock()
        return this.isEmpty(saved.name, e)
      }
      this.releaseLock()
      throw e
    }
    this.d.onDataReplaced?.()
    const left = this.stillHere()  // the engine has it again: it still has to be saved
    if (!this.opened(result.name, result.ws_id, result.backups, left)) return
    if (byUser) this.d.onOpened?.(result.name)
    if (left.unsaved) await this.saveLeft()
  }

  /** The folder is open and everything is in it, except what is `left` to save. Only the window with the lock may
   *  write, and another one may have taken it while the engine was working (QA-D12): false then. */
  private opened(name: string, ws: string, backups = 0, left: { unsaved?: true } = {}): boolean {
    const mine = !this.d.locks || !!this.lock
    this.set(mine ? { status: 'ready', name, ws, save: left.unsaved ? { state: 'saving' } : { state: 'saved', at: this.d.now() }, backups }
      : { status: 'locked-elsewhere', name, ws, ...left })
    return mine
  }

  // ------------------------------------------------------------ a new file (P0-1, the setup)
  /** «Criar ficheiro de dados»: the engine creates data.xlsx from the answers, in the empty folder (§3a) or, in
   *  limited mode (L1), in memory. Then the file is open (no toast: the setup's last screen says where it is).
   *  On failure the state does not move and the EngineError is thrown for the setup to show. Returns how many
   *  copies of a previous file were set aside (backups/anteriores/). */
  create(answers: SetupBody): Promise<{ previousBackups: number }> {
    // one at a time: a second click gets the first one's answer (never a second creation over the new file)
    this.creating ??= this.createFile(answers).finally(() => { this.creating = null })
    return this.creating
  }
  private creating: Promise<{ previousBackups: number }> | null = null

  private async createFile(answers: SetupBody): Promise<{ previousBackups: number }> {
    const s = this.state
    if (s.status === 'empty' && this.saved) {
      const saved = this.saved
      // the lock is held only where the folder is open with a data file: another window has one now
      const had = !!this.lock  // by this window, opening something here: not this call's to release
      if (!(await this.acquireLock(false))) throw new EngineError('conflict', 'Esta pasta já tem um ficheiro de dados.', { status: 409 })
      let r
      try {
        r = await this.d.engine.create({ kind: 'folder', handle: saved.handle, name: saved.name }, answers)
      } catch (e) {
        if (!had) this.releaseLock()
        throw e
      }
      this.d.onDataReplaced?.()
      this.opened(r.name, r.ws_id, r.backups)
      // after a try that stopped once the copies were already aside, the engine finds none: say what the folder had
      return { previousBackups: Math.max(r.previous_backups ?? 0, s.backups) }
    }
    if (s.status === 'limited-pick' || s.status === 'unsupported') {
      const r = await this.d.engine.create({ kind: 'memory', name: answers.household }, answers)
      this.limitedFile = { name: 'data.xlsx', bytes: r.bytes ?? new ArrayBuffer(0) }
      this.copies.start()
      this.d.onDataReplaced?.()
      // the reminders to download (§5.4) count from the creation
      const at = this.d.now()
      this.set({ status: 'limited', name: r.name, ws: r.ws_id, demo: false, dirty: 0, firstDirtyAt: at, leaving: false, fresh: true })
      this.keepCopy(at)
      return { previousBackups: 0 }
    }
    throw new EngineError('precondition', 'Ainda não há uma pasta aberta.', { status: 409 })
  }

  /** «Abrir o ficheiro desta pasta» (the setup found a data file created meanwhile): open it like any folder. */
  reopen(): Promise<void> {
    return this.saved ? this.open(true) : Promise.resolve()
  }

  /** «Dar acesso outra vez» in the setup (the folder is still empty): asks the browser again. True when given. */
  async regrant(): Promise<boolean> {
    if (!this.saved) return false
    const perm = await (this.saved.handle as PermissionHandle).requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied' as const) ?? 'granted'
    return perm === 'granted'
  }

  // ------------------------------------------------------------ one writer per folder (Web Locks)
  /** true when this tab holds the folder's lock. steal: take it from the other tab ("Usar aqui"). */
  private acquireLock(steal: boolean): Promise<boolean> {
    if (!this.d.locks || !this.saved) return Promise.resolve(true)
    if (this.lock) return Promise.resolve(true)
    const key = LOCK_PREFIX + this.saved.id
    return new Promise<boolean>((resolve) => {
      let releaseFn = () => {}
      const held = new Promise<void>((r) => { releaseFn = r })
      const lock: Lock = { release: () => releaseFn(), done: held }
      lock.done = this.d.locks!.request(key, steal ? { steal: true } : { ifAvailable: true }, (l) => {
        this.d.engine.setLock(!!l)
        if (!l) { resolve(false); return undefined }
        this.lock = lock
        resolve(true)
        return held
      }).catch(() => {
        // stolen by another tab ("Usar aqui" there): this tab may only read from now on
        if (this.lock !== lock) return
        this.lock = null
        this.d.engine.setLock(false)
        const s = this.state
        if (hasData(s) && s.status !== 'limited') this.set({ status: 'locked-elsewhere', name: s.name, ws: s.ws, unsaved: onlyInWindow(s) })
      })
    })
  }

  private releaseLock(): Promise<unknown> | undefined {
    const l = this.lock
    this.lock = null
    l?.release()
    return l?.done
  }

  /** Says that this window has the folder. Never waits for another window (it is shared). */
  private markOpen(id: string): Promise<void> {
    if (!this.d.locks) return Promise.resolve()
    return new Promise((resolve) => {
      let release = () => {}
      const held = new Promise<void>((r) => { release = r })
      const done = this.d.locks!.request(OPEN_PREFIX + id, { mode: 'shared' }, () => { resolve(); return held }).catch(() => resolve())
      this.openLock = { release, done }
    })
  }

  /** This window has the folder no more: resolves when the browser has let both locks go. */
  private leave(): Promise<unknown> {
    const o = this.openLock
    this.openLock = null
    o?.release()
    return Promise.all([this.releaseLock(), o?.done])
  }

  /** [Usar aqui]: take the folder from the other tab and read the files again (it may have written). With a change
   *  that is only in this window, reading would drop it, so it is saved instead; if the other tab did write, the
   *  answer is «Alterado fora da app», which keeps both versions (QA-D12). */
  async useHere(): Promise<void> {
    if (this.state.status !== 'locked-elsewhere' || !this.saved) return
    await this.acquireLock(true)
    // A change sent just before the folder was taken may still be in the engine: this waits its turn behind it, and the
    // engine's events, which come first, say whether it was saved. The answer itself does not matter here.
    await this.d.engine.control({ op: 'check' }).catch(() => {})
    const s: FolderState = this.state
    // a second click (the first one is at it), or the folder was taken again meanwhile
    if (s.status !== 'locked-elsewhere' || (this.d.locks && !this.lock)) return
    if (!s.unsaved) return this.open(false)
    this.set({ status: 'ready', name: s.name, ws: s.ws, save: { state: 'saving' }, backups: 0 })
    await this.saveLeft()
  }

  // ------------------------------------------------------------ problems
  /** [Usar a versão do ficheiro] (external change): the app's version goes to backups/, the file on disk is served. */
  useFileVersion(): Promise<void> {
    this.reloading ??= this.reload().finally(() => { this.reloading = null })  // two clicks are one
    return this.reloading
  }
  private reloading: Promise<void> | null = null

  private async reload(): Promise<void> {
    const s = this.state
    if (s.status !== 'external-change') return
    const folder = this.saved
    if (s.failed) this.set({ ...s, failed: undefined })  // trying again: if it fails too, it is said again
    try {
      const r = await this.d.engine.control({ op: 'reload' })
      if (this.saved !== folder) return  // forgotten, or another one chosen, meanwhile
      this.d.onDataReplaced?.()
      this.opened(s.name, s.ws, backupsIn(r.body))
    } catch (e) {
      if (this.saved !== folder || (this.state.status === 'locked-elsewhere' && !(isEngineError(e) && noFolderOpen(e)))) return
      // the copy of the app's version could not be written: nothing was read over it, and it is only here now
      if (isEngineError(e) && e.code === 'write_failed' && !noFolderOpen(e)) {
        return this.set({ status: 'external-change', name: s.name, ws: s.ws, unsaved: true, failed: String(e.params?.reason ?? 'io') })
      }
      this.onRequestError(e)
    }
  }

  /** [Tentar outra vez] after a failed save; also after access was given back. */
  async retrySave(): Promise<void> {
    const s = this.state
    if (!hasData(s) || s.status === 'limited' || s.status === 'locked-elsewhere') return
    const folder = this.saved
    try {
      const r = await this.d.engine.control({ op: 'sync' })
      if (this.saved !== folder) return  // forgotten, or another one chosen, meanwhile
      this.opened(s.name, s.ws, backupsIn(r.body))
    } catch (e) {
      if (this.saved === folder) this.onRequestError(e)
    }
  }

  /** Back on the tab: still allowed? file changed in Excel? (ligar-pasta §4.3: "ao voltar ao separador") */
  async recheck(): Promise<void> {
    const s = this.state
    if (s.status !== 'ready' || !this.saved) return
    const perm = await (this.saved.handle as PermissionHandle).queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt' as const)
    if (this.state.status === 'locked-elsewhere') return  // another window took the folder meanwhile
    // (a save may have ended while the browser was being asked: the state now, not `s`)
    if (perm && perm !== 'granted') return this.set({ status: 'lost', name: s.name, ws: s.ws, unsaved: onlyInWindow(this.state) })
    try {
      const r = await this.d.engine.control({ op: 'check' })
      if ((r.body as { changed?: boolean })?.changed && this.state === s) this.set({ status: 'external-change', name: s.name, ws: s.ws, unsaved: hasUnsaved(s) })
    } catch (e) {
      this.onRequestError(e)
    }
  }

  /** Storage errors in any answer move the state (the request itself fails as usual). */
  onRequestError(e: unknown): void {
    if (!isEngineError(e)) return
    const s = this.state
    if (!hasData(s) || s.status === 'limited') return
    // Opening the folder reads the file once more and, if it still cannot, shows the screen for what is wrong. Only
    // the first of several answers does it: from then on the state is 'opening', with no data
    if (noFolderOpen(e)) { if (this.saved) void this.open(false) }
    // a late answer: the folder is another window's now, and the worker's events say whether a change is only here
    else if (s.status === 'locked-elsewhere') return
    else if (e.code === 'external_change') this.set({ status: 'external-change', name: s.name, ws: s.ws, unsaved: onlyInWindow(s) })
    else if (e.code === 'permission_lost') this.set({ status: 'lost', name: s.name, ws: s.ws, unsaved: onlyInWindow(s) })
    // access is back but the disk is full, say: not «Sem acesso» any more
    else if (e.code === 'write_failed' && (s.status === 'ready' || s.status === 'lost')) {
      this.set({ status: 'ready', name: s.name, ws: s.ws, save: { state: 'failed', reason: String(e.params?.reason ?? 'io') },
        backups: Number(e.params?.backups ?? (s.status === 'ready' ? s.backups : 0)) || 0 })
    }
  }

  private onEngineEvent(e: EngineEvent) {
    const s = this.state
    if (s.status === 'ready') {
      if (e.type === 'saving') this.set({ ...s, save: { state: 'saving' } })
      else if (e.type === 'saved') this.set({ ...s, save: { state: 'saved', at: e.at }, backups: e.backups })
      else if (e.type === 'save_failed' && e.code === 'write_failed') this.set({ ...s, save: { state: 'failed', reason: e.reason ?? 'io' }, backups: e.backups ?? s.backups })
      else if (e.type === 'save_failed' && e.code === 'external_change') this.set({ status: 'external-change', name: s.name, ws: s.ws, unsaved: true })
      else if (e.type === 'save_failed' && e.code === 'permission_lost') this.set({ status: 'lost', name: s.name, ws: s.ws, unsaved: true })
    } else if (s.status === 'lost' || s.status === 'external-change' || s.status === 'locked-elsewhere') {
      // a save that was under way, or that a read repeated, or a new engine that found it in the folder: whether a
      // change is still only here
      if (e.type === 'saved' || (e.type === 'unsaved' && !e.kept)) this.set(s.status === 'external-change' ? { ...s, unsaved: false, failed: undefined } : { ...s, unsaved: false })
      else if (e.type === 'save_failed') this.set({ ...s, unsaved: true })
    } else if (s.status === 'limited' && e.type === 'changed' && !s.demo) {
      if (this.limitedFile) this.limitedFile = { ...this.limitedFile, bytes: e.bytes }
      this.set({ ...s, dirty: s.dirty + 1, firstDirtyAt: s.firstDirtyAt ?? e.at })
      this.keepCopy(e.at)
    }
  }

  /** The engine died (§4.4, QA-D15). A change that a save had already left out of the folder is still here (the next
   *  engine has it); one that had no answer yet is not, and its error says to make it again if it is missing. */
  private async onEngineCrash(): Promise<void> {
    const s = this.state
    if (s.status === 'lost' || s.status === 'external-change' || s.status === 'locked-elsewhere') {
      if (s.unsaved && !this.d.engine.unsavedFile()) this.set({ ...s, unsaved: false })
      return
    }
    // the save under way ended with that engine: the next one says how things are
    if (s.status === 'ready' && onlyInWindow(s)) await this.saveLeft()
  }

  /** Saves what is only in this window, and never leaves «A guardar…» on screen without an engine to do it. */
  private async saveLeft(): Promise<void> {
    await this.retrySave()
    const now: FolderState = this.state
    if (now.status !== 'ready' || now.save.state !== 'saving') return
    // no answer: there is no engine any more
    this.set({ ...now, save: this.d.engine.unsavedFile() ? { state: 'failed', reason: 'io' } : { state: 'idle' } })
  }

  /** [Descarregar ficheiro] when the engine cannot give it: the changes not saved, from the page's own copy. */
  downloadUnsaved(): void {
    const s = this.state
    const bytes = this.d.engine.unsavedFile()
    if (bytes && 'name' in s) this.save(`${s.name}.xlsx`, bytes)  // the engine's own name for it
  }

  /** [Esquecer esta pasta] (§4.8): only the handle goes; the files stay on the computer. While another window has the
   *  folder open its handle stays, for that window's lock, and goes when a window next chooses or opens one (keep). */
  async forget(): Promise<void> {
    await this.inTurn(async () => {
      const left = this.leave()
      this.saved = null
      await left
      await this.keep(null)
      await this.d.handles.clear().catch(() => {})
    })
    this.d.onDataReplaced?.()
    this.set({ status: 'no-folder' })
  }

  // ------------------------------------------------------------ limited mode (§5) and demo
  continueLimited(): void { this.toPick() }

  async openFile(file: File): Promise<void> {
    const asked = ++this.asked
    const bytes = await file.arrayBuffer()
    if (asked !== this.asked) return
    try {
      const r = await this.d.engine.boot({ kind: 'file', name: file.name, bytes: bytes.slice(0) })
      if (asked !== this.asked) return  // the engine was slow, and the person went on with another file
      this.limitedFile = { name: file.name, bytes }
      this.copies.start(bytes)
      this.d.onDataReplaced?.()
      this.set({ status: 'limited', name: r.name, ws: r.ws_id, demo: false, dirty: 0, firstDirtyAt: null, leaving: false })
    } catch (e) {
      if (asked === this.asked) this.set(this.pick(isEngineError(e) ? e.message : 'Não foi possível abrir este ficheiro.'))
    }
  }

  async openDemo(): Promise<void> {
    const back = this.state
    if (await this.bootDemo()) return
    // never silent (#253): every screen that offers the demo says it could not open
    if (back.status === 'unsupported' || back.status === 'limited-pick') this.set(this.pick(DEMO_UNAVAILABLE))
    else if (back.status === 'no-folder') this.set({ status: 'no-folder', problem: 'demo' })
    else this.set(back)
  }

  /** Boots the demo and shows it; false when it cannot open (missing, refused by the engine). */
  private async bootDemo(): Promise<boolean> {
    try {
      const r = await this.d.engine.boot({ kind: 'demo' })
      this.limitedFile = null
      this.d.onDataReplaced?.()
      this.set({ status: 'limited', name: r.name, ws: r.ws_id, demo: true, dirty: 0, firstDirtyAt: null, leaving: false })
      return true
    } catch {
      return false
    }
  }

  /** "Começar com os meus dados" from the demo. */
  async leaveDemo(): Promise<void> {
    await this.looked  // a link to the demo does not wait for it
    if (this.offerCopies()) return
    if (this.limitedOnly) return this.toPick()
    return this.saved ? this.set({ status: 'needs-permission', name: this.saved.name }) : this.set({ status: 'no-folder' })
  }

  /** [Descarregar ficheiro]: the latest bytes, under the name it was opened with. */
  download(): void {
    const s = this.state
    if (s.status !== 'limited' || !this.limitedFile) return
    this.save(this.limitedFile.name, this.limitedFile.bytes)
    // the browser never says whether the file was saved, and the person may have cancelled: the copy only gets a mark
    if (notDownloaded(s)) this.keepCopy(this.d.now(), true)
    this.set({ ...s, dirty: 0, firstDirtyAt: null, leaving: false, fresh: false })
  }

  private save(name: string, bytes: ArrayBuffer): void {
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    this.d.saveFile?.({ name, type, blob: new Blob([bytes], { type }) })
  }

  /** beforeunload with changes not downloaded: the indicator turns to error (§5.4). */
  markLeaving(): void {
    const s = this.state
    if (notDownloaded(s) && s.status === 'limited' && !s.leaving) this.set({ ...s, leaving: true })
  }

  // ------------------------------------------------------------ the recovery copy (#294, ADR-0011 §3)
  /** Keeps what is open and not downloaded in this browser. Not waited for: a change never fails because of it. */
  private keepCopy(at: number, downloaded = false): void {
    const s = this.state
    if (s.status !== 'limited' || s.demo || !this.limitedFile) return
    this.copies.save({
      name: s.name, fileName: this.limitedFile.name, bytes: this.limitedFile.bytes,
      changes: s.dirty, fresh: !!s.fresh, firstAt: s.firstDirtyAt ?? at, lastAt: at, downloadedAt: downloaded ? at : null,
    })
  }

  private onCopyWritten(kept: boolean): void {
    const s = this.state
    const copy = kept ? 'kept' : 'failed'
    if (s.status === 'limited' && !s.demo && s.copy !== copy) this.set({ ...s, copy })
  }

  /** The page goes to the background or away (iOS says nothing else): a copy that failed is tried again. */
  flushCopy(): void { this.copies.retry() }
  /** The page is back, from the background or from the browser's page cache (`cached`). */
  restoreCopy(cached: boolean): void { void this.copies.restore(cached) }

  /** The screen of the changes left behind, when there are any. */
  private offerCopies(error?: string): boolean {
    const copies = this.copies.pending()
    if (copies.length) this.set({ status: 'recover', copies, ...(error ? { error } : {}) })
    return copies.length > 0
  }
  /** L1's [Ver]. */
  showCopies(): void { this.offerCopies() }

  /** [Continuar com estas alterações]: the copy opens as the file it was, with its changes still to download. */
  async resume(id: string): Promise<void> {
    const s = this.state
    const chosen = s.status === 'recover' && s.copies.find((c) => c.id === id)
    if (!chosen) return
    this.asked++
    this.set({ status: 'opening', name: chosen.name })
    const copy = await this.copies.take(id)
    if (!copy) return this.lookAgain()  // another window went on with it meanwhile
    try {
      const r = await this.d.engine.boot({ kind: 'file', name: copy.fileName, bytes: copy.bytes.slice(0) })
      this.limitedFile = { name: copy.fileName, bytes: copy.bytes }
      this.copies.opened(copy)
      this.d.onDataReplaced?.()
      const done = copy.downloadedAt != null
      this.set({
        status: 'limited', name: copy.name, ws: r.ws_id, demo: false, leaving: false, copy: 'kept',
        dirty: done ? 0 : copy.changes, firstDirtyAt: done ? null : copy.firstAt, fresh: !done && copy.fresh,
      })
    } catch (e) {
      this.copies.letGo()
      const code = isEngineError(e) ? e.code : 'unknown'
      this.set({
        status: 'recover', copies: s.copies.map((c) => (c.id === id ? { ...c, id: copy.id } : c)), shown: copy.id,
        ...(BAD_FILE.includes(code) ? { refused: { id: copy.id, code } } : { error: COPY_NOT_OPENED }),
      })
    }
  }

  /** What is on screen is not what is kept any more. */
  private async lookAgain(): Promise<void> {
    await this.copies.find()
    if (!this.offerCopies()) await this.leaveRecover()
  }

  /** [Descarregar ficheiro] of a copy: from memory, so it works without the engine and inside the person's gesture. */
  downloadCopy(id: string): void {
    const s = this.state
    const copy = this.copies.get(id)
    if (!copy || (s.status !== 'recover' && s.status !== 'limited-pick')) return
    this.save(copy.fileName, copy.bytes)
    this.copies.markDownloaded(id)
    const copies = s.copies?.map((c) => (c.id === id ? { ...c, downloadedAt: this.d.now() } : c))
    if (copies) this.set({ ...s, error: undefined, copies })
  }

  /** Deletes a copy for good (the screen asks first when it was never downloaded). Never a newer one than the one on
   *  screen. True when it is gone. */
  async discardCopy(id: string): Promise<boolean> {
    const done = await this.copies.remove(id)
    const s = this.state
    if (s.status === 'recover') {
      const copies = s.copies.filter((c) => c.id !== id)
      if (done === 'failed') this.set({ ...s, error: COPY_NOT_DELETED })
      else if (done === 'newer') await this.lookAgain()
      else if (copies.length) this.set({ status: 'recover', copies })
      else await this.leaveRecover()
    } else if (s.status === 'limited-pick') {
      this.set(this.pick(done === 'failed' ? COPY_NOT_DELETED : undefined))
    }
    return done === 'gone'
  }

  /** [Abrir outro ficheiro]: nothing is deleted. Straight to L1 (limited mode was explained when these changes were
   *  made), or to the folder's own entry. */
  leaveRecover(): Promise<void> | void {
    return this.limitedOnly ? this.toPick() : this.entry(false)
  }
}
