import { EngineError } from './errors'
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

/** Fail-closed placeholder until the entry chooses a transport (boot.ts): nothing reaches any engine
 *  by accident, and above all not the FastAPI dev server when the app runs on the worker engine. */
export class UnsetTransport implements Transport {
  request(): Promise<never> {
    return Promise.reject(new EngineError('unknown', 'A app ainda não está pronta. Recarrega a página.'))
  }
}

// Chosen once at startup by boot.ts (startEngine): FetchTransport for the FastAPI dev server, a
// not-ready transport and then GatedTransport over the worker engine (appBoot.ts) in worker mode.
let current: Transport = new UnsetTransport()

export const getTransport = (): Transport => current

export function setTransport(t: Transport): void {
  current = t
}
