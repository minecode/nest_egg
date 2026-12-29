/** The page's side of the engine worker: one WorkerTransport, what it serves, and the worker's events.
 *  Worker mode is chosen with `?engine=worker` in the URL or VITE_ENGINE=worker at build time
 *  (default: the FastAPI dev server through FetchTransport). */
import { EngineError, WorkerTransport, type EngineResult, type RequestOptions } from '../transport'
import { DATA_FILE } from './folderSync'
import type { BootResult, BootSource, ControlMessage, CopyTarget, CreateResult, CreateTarget, EngineEvent, OpenCopyResult, SetupBody } from './protocol'

export function isWorkerMode(search = typeof location === 'undefined' ? '' : location.search): boolean {
  const q = new URLSearchParams(search).get('engine')
  if (q) return q === 'worker'
  return import.meta.env.VITE_ENGINE === 'worker'
}

type TrustedTypesLike = { createPolicy(name: string, rules: { createScriptURL(u: string): string }): { createScriptURL(u: string): unknown } }
let workerPolicy: { createScriptURL(u: string): unknown } | null | undefined
/** The only Trusted Types policy the app creates: the CSP in vercel.json must name it (`trusted-types`). */
export const ENGINE_WORKER_POLICY = 'engine-worker'

/** The engine worker's URL, as a TrustedScriptURL where Trusted Types are enforced (CSP
 *  `require-trusted-types-for 'script'; trusted-types engine-worker`). Same-origin only. */
export function engineWorkerURL(url: URL): string | URL {
  if (workerPolicy === undefined) {
    const tt = (globalThis as { trustedTypes?: TrustedTypesLike }).trustedTypes
    workerPolicy = tt?.createPolicy(ENGINE_WORKER_POLICY, {
      createScriptURL: (u) => {
        const parsed = new URL(u, location.href)
        if (parsed.origin !== location.origin) throw new TypeError('engine worker must be same-origin')
        return parsed.href
      },
    }) ?? null
  }
  return workerPolicy ? (workerPolicy.createScriptURL(url.href) as string) : url
}

export type EngineLoad = { state: 'loading'; done: number; total: number } | { state: 'ready'; ms: number } | { state: 'failed' }

/** What the engine client offers the folder layer (and tests can fake). */
export interface EngineClient {
  readonly transport: WorkerTransport
  getLoad(): EngineLoad
  subscribeLoad(fn: () => void): () => void
  onEvent(fn: (e: EngineEvent) => void): () => void
  boot(source: BootSource, opts?: RequestOptions): Promise<BootResult>
  /** Create data.xlsx from the setup's answers and serve it (P0-1). In memory, `bytes` is the new file. */
  create(target: CreateTarget, answers: SetupBody): Promise<CreateResult & { bytes?: ArrayBuffer }>
  /** Put a copy in the place of a data file that cannot be read, and serve the folder (#322). */
  openCopy(target: CopyTarget): Promise<OpenCopyResult>
  control(c: ControlMessage): Promise<EngineResult>
  /** Whether this window has the folder's lock: without it the engine writes nothing to the folder (QA-D12). */
  setLock(held: boolean): void
  /** The engine died: what was waiting for it has failed. Another one is starting, with the same folder and the change
   *  that was not saved, unless it died too often (then every answer is engine_crash). */
  onCrash(fn: () => void): () => void
  /** data.xlsx with the changes that a failed save left out of the folder, or null. The page's copy: it needs no engine. */
  unsavedFile(): ArrayBuffer | null
}

export function createEngineClient(createWorker: () => Worker): EngineClient {
  let source: BootSource | null = null
  let held = true
  let load: EngineLoad = { state: 'loading', done: 0, total: 1 }
  const loadListeners = new Set<() => void>()
  const transport = new WorkerTransport(createWorker, {
    // a restarted worker serves the same folder (or the latest bytes of an opened file) before anything else
    initMessage: () => (source ? { op: 'boot', source } : undefined),
  })
  transport.onEvent((raw) => {
    const e = raw as EngineEvent
    if (e.type === 'loading') load = { state: 'loading', done: e.done, total: e.total }
    else if (e.type === 'ready') load = { state: 'ready', ms: e.ms }
    else if (e.type === 'load_failed') load = { state: 'failed' }
    else if (e.type === 'changed' && source?.kind === 'file') source = { ...source, bytes: e.bytes.slice(0) }
    else if (e.type === 'unsaved' && source?.kind === 'folder') source = { ...source, unsaved: e.kept ?? undefined }
    else return
    loadListeners.forEach((l) => l())
  })
  /** what the page still has of the folder that is open (the worker may have said, while booting, that it is in it) */
  const left = () => (source?.kind === 'folder' && source.unsaved ? { unsaved: source.unsaved } : {})
  // a failure here means that the worker crashed: the one that takes its place is told below
  const tellLock = () => { transport.control({ op: 'lock', held }).catch(() => {}) }
  transport.subscribe(() => { if (!held) tellLock() })
  try {
    transport.start()  // Pyodide starts loading now, while React renders the first screen
  } catch {
    load = { state: 'failed' }  // e.g. the browser refused the worker: the entry screen says so
  }

  return {
    transport,
    getLoad: () => load,
    subscribeLoad: (fn) => { loadListeners.add(fn); return () => { loadListeners.delete(fn) } },
    onEvent: (fn) => transport.onEvent((e) => fn(e as EngineEvent)),
    async boot(next, opts) {
      // The folder that is open, opened again (the engine that took a dead one's place could not start with it): the
      // change that is not in it goes along, also if this fails too (QA-D15). A folder that the person chooses comes
      // with another handle, also when it is the same one.
      const same = next.kind === 'folder' && source?.kind === 'folder' && source.handle === next.handle && source.unsaved ? source : null
      source = same  // a worker restarted while this boot is pending must not serve the previous folder
      const r = await transport.control({ op: 'boot', source: same ? { ...next, unsaved: same.unsaved } : next }, opts)
      // file bytes are transferred to the worker on restart only; keep our own copy. A chosen file is in the folder by
      // now: copying it in again would be refused
      source = next.kind === 'file' ? { ...next, bytes: next.bytes.slice(0) }
        : next.kind === 'folder' ? { kind: 'folder', handle: next.handle, name: next.name, ...left() } : next
      if (!r.body) throw new EngineError('unknown', 'Resposta vazia do motor')
      return r.body as BootResult
    },
    async create(target, answers) {
      source = null
      const r = await transport.control({ op: 'create', target, answers })
      if (!r.body) throw new EngineError('unknown', 'Resposta vazia do motor')
      const made = r.body as CreateResult
      if (target.kind === 'memory') {
        if (!r.file) throw new EngineError('unknown', 'Resposta vazia do motor')
        const bytes = await r.file.blob.arrayBuffer()
        // a restarted worker opens the new file like an opened one (its later changes come with 'changed')
        source = { kind: 'file', name: r.file.name, bytes: bytes.slice(0) }
        return { ...made, bytes }
      }
      source = { kind: 'folder', handle: target.handle, name: target.name }
      return made
    },
    async openCopy(target) {
      source = null  // a worker restarted meanwhile must not try the damaged file by itself
      const r = await transport.control({ op: 'open_copy', target })
      if (!r.body) throw new EngineError('unknown', 'Resposta vazia do motor')
      source = { kind: 'folder', handle: target.handle, name: target.name }
      return r.body as OpenCopyResult
    },
    control: (c) => transport.control(c),
    setLock(next) {
      if (next === held) return
      held = next
      tellLock()
    },
    onCrash: (fn) => transport.subscribe(fn),
    unsavedFile: () => (source?.kind === 'folder' && source.unsaved?.files[DATA_FILE]) || null,
  }
}
