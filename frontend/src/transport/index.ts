import { FetchTransport } from './fetch'
import type { Transport } from './types'
import type { EngineStatus } from './worker'

export { EngineError, ENGINE_ERROR_CODES, isEngineError, type EngineErrorCode } from './errors'
export { FetchTransport } from './fetch'
export type { EngineFile, EngineRequest, EngineResult, Method, Progress, RequestOptions, Transport } from './types'
export { ENGINE_CRASH_TEXT, WorkerTransport, type EngineStatus } from './worker'

/** A transport that reports engine health (WorkerTransport). */
export type MonitoredTransport = Transport & { getStatus(): EngineStatus; subscribe(listener: () => void): () => void }

export const isMonitored = (t: Transport): t is MonitoredTransport =>
  typeof (t as Partial<MonitoredTransport>).getStatus === 'function' && typeof (t as Partial<MonitoredTransport>).subscribe === 'function'

// The FastAPI dev server today. Phase 2 calls setTransport(new WorkerTransport(...)) at startup
// (main.tsx), before the first render.
let current: Transport = new FetchTransport()

export const getTransport = (): Transport => current

export function setTransport(t: Transport): void {
  current = t
}
