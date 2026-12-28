/** The page's side of the engine worker: one WorkerTransport, what it serves, and the worker's events.
 *  Worker mode is chosen with `?engine=worker` in the URL or VITE_ENGINE=worker at build time
 *  (default: the FastAPI dev server through FetchTransport). */
import { EngineError, WorkerTransport, type EngineResult, type RequestOptions } from '../transport'
import type { BootResult, BootSource, ControlMessage, CreateResult, CreateTarget, EngineEvent, SetupBody } from './protocol'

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
  control(c: ControlMessage): Promise<EngineResult>
  /** Whether this window has the folder's lock: without it the engine writes nothing to the folder (QA-D12). */
  setLock(held: boolean): void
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
    else return
    loadListeners.forEach((l) => l())
  })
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
      source = null  // a worker restarted while this boot is pending must not serve the previous folder
      const r = await transport.control({ op: 'boot', source: next }, opts)
      // file bytes are transferred to the worker on restart only; keep our own copy
      source = next.kind === 'file' ? { ...next, bytes: next.bytes.slice(0) } : next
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
    control: (c) => transport.control(c),
    setLock(next) {
      if (next === held) return
      held = next
      tellLock()
    },
  }
}
