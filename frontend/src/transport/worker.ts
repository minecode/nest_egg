import { EngineError, toEngineError } from './errors'
import type { EngineRequest, EngineResult, Method, Progress, RequestOptions, Transport } from './types'

// ---- wire contract with the engine worker (both directions; ArrayBuffers are transferred) ----
export type WireFile = { name: string; type: string; bytes: ArrayBuffer }
export type WorkerRequestMessage = {
  id: number; method: Method; path: string
  query?: Record<string, string>; body?: unknown; files?: Record<string, WireFile>; fields?: Record<string, string>
}
export type WorkerResponseMessage = { id: number; status: number; body?: unknown; file?: WireFile }
export type WorkerProgressMessage = { id: number; progress: Progress }
/** Not an API request: tells the worker what to serve (boot) or asks about storage (src/engine/protocol.ts).
 *  Answered with a WorkerResponseMessage like a request. */
export type WorkerControlMessage = { id: number; control: { op: string; [k: string]: unknown } }
/** Pushed by the worker without being asked (engine loading, saving to the folder…); no id. */
export type WorkerEventMessage = { event: { type: string; [k: string]: unknown } }
export type WorkerMessage = WorkerResponseMessage | WorkerProgressMessage | WorkerEventMessage

/** Health of the engine worker, for the crash banner. */
export type EngineStatus = {
  /** crashes since the page loaded */
  crashes: number
  /** 'failed': crashed too often in a short time; no more automatic restarts until the page reloads */
  state: 'ready' | 'failed'
}

/** mensagens.md §3, engine_crash */
export const ENGINE_CRASH_TEXT = 'A app teve um problema e foi reiniciada. O que já estava guardado está seguro. Se a última alteração não aparecer, volta a fazê-la.'

type Pending = {
  resolve: (r: EngineResult) => void
  reject: (e: unknown) => void
  onProgress?: (p: Progress) => void
  done: () => void
}

export type WorkerTransportOptions = {
  /** automatic restarts allowed within `windowMs` before giving up (default 3 in 60 s) */
  maxRestarts?: number
  windowMs?: number
  now?: () => number
  /** Sent first to every worker this transport starts, restarts included (e.g. "boot this folder"),
   *  so a restarted engine serves the same data before it answers anything else. */
  initMessage?: () => WorkerControlMessage['control'] | undefined
}

/** Requests to the engine running in a Web Worker (Pyodide), with the same paths and JSON as HTTP.
 *  If the worker dies, pending requests fail with `engine_crash`, the worker is restarted and
 *  subscribers (the banner) are told. */
export class WorkerTransport implements Transport {
  private worker: Worker | null = null
  private seq = 0
  private readonly pending = new Map<number, Pending>()
  private readonly listeners = new Set<() => void>()
  private crashTimes: number[] = []
  private status: EngineStatus = { crashes: 0, state: 'ready' }
  private readonly createWorker: () => Worker
  private readonly maxRestarts: number
  private readonly windowMs: number
  private readonly now: () => number
  private readonly initMessage?: () => WorkerControlMessage['control'] | undefined
  private readonly eventListeners = new Set<(e: WorkerEventMessage['event']) => void>()

  constructor(createWorker: () => Worker, opts: WorkerTransportOptions = {}) {
    this.createWorker = createWorker
    this.maxRestarts = opts.maxRestarts ?? 3
    this.windowMs = opts.windowMs ?? 60_000
    this.now = opts.now ?? Date.now
    this.initMessage = opts.initMessage
  }

  /** Events the worker pushes (src/engine/protocol.ts EngineEvent). */
  onEvent = (listener: (e: WorkerEventMessage['event']) => void): (() => void) => {
    this.eventListeners.add(listener)
    return () => { this.eventListeners.delete(listener) }
  }

  /** A control message (boot, sync…): answered like a request; non-2xx rejects with EngineError. */
  control(control: WorkerControlMessage['control'], { signal, onProgress }: RequestOptions = {}): Promise<EngineResult> {
    signal?.throwIfAborted()
    if (this.status.state === 'failed') return Promise.reject(new EngineError('engine_crash', ENGINE_CRASH_TEXT))
    return this.post((id) => ({ id, control }), [], signal, onProgress)
  }

  getStatus = (): EngineStatus => this.status

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Starts the worker now (e.g. before the first render, to overlap Pyodide's load with React's). */
  start(): void {
    this.ensure()
  }

  terminate(): void {
    this.worker?.terminate()
    this.worker = null
    this.failAll(new EngineError('engine_crash', ENGINE_CRASH_TEXT))
  }

  async request(req: EngineRequest, { signal, onProgress }: RequestOptions = {}): Promise<EngineResult> {
    signal?.throwIfAborted()
    if (this.status.state === 'failed') throw new EngineError('engine_crash', ENGINE_CRASH_TEXT)
    const files = req.files
      ? Object.fromEntries(await Promise.all(Object.entries(req.files).map(async ([k, f]) =>
        [k, { name: f.name, type: f.type, bytes: await f.arrayBuffer() } satisfies WireFile] as const)))
      : undefined
    signal?.throwIfAborted()

    return this.post((id) => {
      const msg: WorkerRequestMessage = { id, method: req.method, path: req.path }
      if (req.query) msg.query = req.query
      if (req.body !== undefined) msg.body = req.body
      if (files) msg.files = files
      if (req.fields) msg.fields = req.fields
      return msg
    }, files ? Object.values(files).map((f) => f.bytes) : [], signal, onProgress)
  }

  private post(build: (id: number) => WorkerRequestMessage | WorkerControlMessage, transfer: Transferable[],
    signal: AbortSignal | undefined, onProgress: ((p: Progress) => void) | undefined): Promise<EngineResult> {
    const id = ++this.seq
    const msg = build(id)
    return new Promise<EngineResult>((resolve, reject) => {
      const onAbort = () => {
        // the engine finishes the operation; its answer is ignored (no cancel message in the contract)
        this.pending.delete(id)
        reject(signal!.reason)
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      this.pending.set(id, { resolve, reject, onProgress, done: () => signal?.removeEventListener('abort', onAbort) })
      try {
        this.ensure().postMessage(msg, transfer)
      } catch (e) {
        this.settle(id)?.reject(e instanceof EngineError ? e : new EngineError('engine_crash', ENGINE_CRASH_TEXT, { cause: e }))
      }
    })
  }

  private ensure(): Worker {
    if (this.worker) return this.worker
    if (this.status.state === 'failed') throw new EngineError('engine_crash', ENGINE_CRASH_TEXT)
    const w = this.createWorker()
    w.onmessage = (e: MessageEvent<WorkerMessage>) => this.onMessage(w, e.data)
    w.onerror = (e: ErrorEvent) => { e.preventDefault(); this.crash(w) }
    w.onmessageerror = () => this.crash(w)
    this.worker = w
    const init = this.initMessage?.()
    // The worker handles messages in order, so the init message is served before anything posted after it.
    // Its answer has no waiter: a failure shows up in the answers to the requests that follow.
    if (init) w.postMessage({ id: ++this.seq, control: init } satisfies WorkerControlMessage)
    return w
  }

  private settle(id: number): Pending | undefined {
    const p = this.pending.get(id)
    if (!p) return undefined
    this.pending.delete(id)
    p.done()
    return p
  }

  private onMessage(from: Worker, data: WorkerMessage) {
    if (from !== this.worker || !data) return
    if ('event' in data) {
      this.eventListeners.forEach((l) => l(data.event))
      return
    }
    if (typeof data.id !== 'number') return
    if ('progress' in data) {
      this.pending.get(data.id)?.onProgress?.(data.progress)
      return
    }
    const p = this.settle(data.id)
    if (!p) return  // aborted, or not ours
    if (data.status >= 200 && data.status < 300) {
      const f = data.file
      p.resolve({ status: data.status, body: data.body, file: f && { name: f.name, type: f.type, blob: new Blob([f.bytes], { type: f.type }) } })
    } else {
      p.reject(toEngineError(data.status, data.body ?? null))
    }
  }

  private failAll(error: EngineError) {
    for (const id of [...this.pending.keys()]) this.settle(id)?.reject(error)
  }

  private crash(w: Worker) {
    if (w !== this.worker) return
    w.terminate()
    this.worker = null
    this.failAll(new EngineError('engine_crash', ENGINE_CRASH_TEXT))
    const t = this.now()
    this.crashTimes = [...this.crashTimes.filter((x) => t - x < this.windowMs), t]
    const failed = this.crashTimes.length > this.maxRestarts
    this.status = { crashes: this.status.crashes + 1, state: failed ? 'failed' : 'ready' }
    if (!failed) {
      try { this.ensure() } catch { this.status = { ...this.status, state: 'failed' } }
    }
    this.listeners.forEach((l) => l())
  }
}
