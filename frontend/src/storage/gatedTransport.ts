/** The transport the pages use in worker mode: the engine's WorkerTransport, plus the folder rules.
 *  - Writes are refused (with the state's EngineError) while the folder cannot be written: another tab
 *    has it, access was lost, the file changed outside the app… The engine never sees them.
 *  - Storage errors in answers (external_change, permission_lost, write_failed) move the folder state.
 *  - Every request is timed with performance.measure('pdm:…') (path only: no values). */
import { isMonitored, type EngineRequest, type EngineResult, type MonitoredTransport, type RequestOptions, type Transport } from '../transport'
import { writeBlock, type FolderStore } from './folderStore'

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export class GatedTransport implements MonitoredTransport {
  private readonly inner: Transport
  private readonly folder: Pick<FolderStore, 'getState' | 'onRequestError'>

  constructor(inner: Transport, folder: Pick<FolderStore, 'getState' | 'onRequestError'>) {
    this.inner = inner
    this.folder = folder
  }

  getStatus: MonitoredTransport['getStatus'] = () => (isMonitored(this.inner) ? this.inner.getStatus() : { crashes: 0, state: 'ready' })
  subscribe: MonitoredTransport['subscribe'] = (fn) => (isMonitored(this.inner) ? this.inner.subscribe(fn) : () => {})

  async request(req: EngineRequest, opts?: RequestOptions): Promise<EngineResult> {
    if (MUTATING.has(req.method)) {
      const blocked = writeBlock(this.folder.getState())
      if (blocked) throw blocked
    }
    const start = performance.now()
    try {
      return await this.inner.request(req, opts)
    } catch (e) {
      this.folder.onRequestError(e)
      throw e
    } finally {
      try { performance.measure(`pdm:${req.method} ${req.path}`, { start }) } catch { /* no User Timing (tests) */ }
    }
  }
}
