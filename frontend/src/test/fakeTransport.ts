import type { EngineRequest, EngineResult, RequestOptions, Transport } from '../transport'

type Handler = (req: EngineRequest, opts: RequestOptions) => EngineResult | Promise<EngineResult>

/** Records every request; answers with `handler` (default: 200 with an empty JSON object). */
export class FakeTransport implements Transport {
  readonly requests: EngineRequest[] = []
  handler: Handler

  constructor(handler: Handler = () => ({ status: 200, body: {} })) {
    this.handler = handler
  }

  async request(req: EngineRequest, opts: RequestOptions = {}): Promise<EngineResult> {
    this.requests.push(req)
    return this.handler(req, opts)
  }
}
