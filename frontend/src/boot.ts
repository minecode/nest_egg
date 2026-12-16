/** The first thing the entry does (main.tsx): choose the transport, and in worker mode start the
 *  engine. Kept out of main.tsx so it can be tested. */
import { createEngineClient, type EngineClient } from './engine/client'
import { FetchTransport, setTransport, UnsetTransport } from './transport'

export function startEngine(opts: { worker: boolean; createWorker: () => Worker }): EngineClient | null {
  if (!opts.worker) {
    // FastAPI dev server (the harness): the only place FetchTransport is ever installed
    setTransport(new FetchTransport())
    return null
  }
  // Worker mode: fail closed until the folder layer installs GatedTransport over the engine
  // (appBoot.ts). Nothing can reach the dev server, or an engine with no folder behind it.
  setTransport(new UnsetTransport())
  return createEngineClient(opts.createWorker)  // Pyodide starts loading now
}
