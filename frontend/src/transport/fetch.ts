import { EngineError, toEngineError } from './errors'
import type { EngineFile, EngineRequest, EngineResult, RequestOptions, Transport } from './types'

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

/** File name from Content-Disposition (RFC 6266: filename* wins over filename). */
export function fileNameFrom(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(disposition)
  if (star) {
    try { return decodeURIComponent(star[1].trim()) } catch { /* malformed: try the plain one */ }
  }
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/.exec(disposition)
  return (plain?.[1] ?? plain?.[2])?.trim() || fallback
}

/** HTTP to the FastAPI dev server: the behaviour api.ts had before FE-1 (JSON in and out, multipart
 *  form data for uploads, statusText when the server sends no detail). */
export class FetchTransport implements Transport {
  // late-bound so tests can stub globalThis.fetch after construction
  private readonly fetchImpl: typeof fetch
  constructor(fetchImpl?: typeof fetch) {
    this.fetchImpl = fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  }

  async request(req: EngineRequest, { signal }: RequestOptions = {}): Promise<EngineResult> {
    const url = req.query && Object.keys(req.query).length ? `${req.path}?${new URLSearchParams(req.query)}` : req.path
    let body: BodyInit | undefined
    let headers: HeadersInit | undefined
    if (req.files || req.fields) {
      const fd = new FormData()
      for (const [k, v] of Object.entries(req.fields ?? {})) fd.append(k, v)
      for (const [k, f] of Object.entries(req.files ?? {})) fd.append(k, f)
      body = fd  // the browser sets the multipart Content-Type with its boundary
    } else if (req.body !== undefined) {
      headers = { 'Content-Type': 'application/json' }
      body = JSON.stringify(req.body)
    }

    let res: Response
    try {
      res = await this.fetchImpl(url, { method: req.method, headers, body, signal })
    } catch (e) {
      if (isAbort(e) || signal?.aborted) throw signal?.reason ?? e
      // server unreachable: same message as before (e.g. "Failed to fetch"); mensagens.md maps it to engine_crash
      throw new EngineError('engine_crash', e instanceof Error ? e.message : String(e), { cause: e })
    }
    if (!res.ok) {
      const json = await res.json().catch(() => null)
      throw toEngineError(res.status, json, res.statusText)
    }
    if (req.expect === 'file') {
      const blob = await res.blob()
      const file: EngineFile = {
        name: fileNameFrom(res.headers.get('Content-Disposition'), req.path.split('/').pop() || 'ficheiro'),
        type: blob.type || res.headers.get('Content-Type') || 'application/octet-stream',
        blob,
      }
      return { status: res.status, file }
    }
    return { status: res.status, body: await res.json() }
  }
}
