import { afterEach, describe, expect, it } from 'vitest'
import { api } from '../api'
import { apiCalls } from '../test/apiCalls'
import { FakeTransport } from '../test/fakeTransport'
import { FetchTransport, setTransport, WorkerTransport, type EngineRequest, type Transport } from './index'
import type { WorkerRequestMessage } from './worker'

/** A request in one comparable shape, whatever transport carried it. */
type Wire = {
  method: string; path: string; query?: Record<string, string>; body?: unknown
  files?: Record<string, { name: string; type: string; size: number }>; fields?: Record<string, string>
}

const fileInfo = (f: { name: string; type: string }, size: number) => ({ name: f.name, type: f.type, size })

const fromEngineRequest = (r: EngineRequest): Wire => ({
  method: r.method, path: r.path,
  ...(r.query && { query: r.query }),
  ...(r.body !== undefined && { body: r.body }),
  ...(r.files && { files: Object.fromEntries(Object.entries(r.files).map(([k, f]) => [k, fileInfo(f, f.size)])) }),
  ...(r.fields && { fields: r.fields }),
})

function fromFetch(url: string, init: RequestInit): Wire {
  const u = new URL(url, 'http://localhost')
  const query = u.search ? Object.fromEntries(u.searchParams) : undefined
  const w: Wire = { method: init.method!, path: u.pathname, ...(query && { query }) }
  if (init.body instanceof FormData) {
    const files: Wire['files'] = {}
    const fields: Record<string, string> = {}
    for (const [k, v] of init.body.entries()) {
      if (typeof v === 'string') fields[k] = v
      else files[k] = fileInfo(v, v.size)
    }
    if (Object.keys(files).length) w.files = files
    if (Object.keys(fields).length) w.fields = fields
    expect(new Headers(init.headers).get('Content-Type')).toBeNull()  // the browser adds the multipart boundary
  } else if (typeof init.body === 'string') {
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json')
    w.body = JSON.parse(init.body)
  } else {
    expect(init.body).toBeUndefined()
  }
  return w
}

const fromWorker = (m: WorkerRequestMessage): Wire => ({
  method: m.method, path: m.path,
  ...(m.query && { query: m.query }),
  ...(m.body !== undefined && { body: m.body }),
  ...(m.files && { files: Object.fromEntries(Object.entries(m.files).map(([k, f]) => [k, fileInfo(f, f.bytes.byteLength)])) }),
  ...(m.fields && { fields: m.fields }),
})

const invented = { name: 'exemplo.xlsx', type: 'application/octet-stream' }

/** Runs every api call through a transport and returns what went on the wire. */
async function record(transport: Transport, wire: () => Wire[]): Promise<Wire[]> {
  setTransport(transport)
  for (const [, call] of apiCalls(api)) await call()
  return wire()
}

function fake() {
  const t = new FakeTransport((req) => req.expect === 'file'
    ? { status: 200, file: { ...invented, blob: new Blob(['x']) } }
    : { status: 200, body: {} })
  return { t, wire: () => t.requests.map(fromEngineRequest) }
}

function http() {
  const calls: Wire[] = []
  const t = new FetchTransport(async (input, init) => {
    calls.push(fromFetch(String(input), init!))
    return {
      ok: true, status: 200, statusText: 'OK', headers: new Headers({ 'Content-Disposition': 'attachment; filename="exemplo.xlsx"' }),
      json: async () => ({}), blob: async () => new Blob(['x']),
    } as unknown as Response
  })
  return { t, wire: () => calls }
}

function worker() {
  const calls: Wire[] = []
  const transfers: number[] = []
  const t = new WorkerTransport(() => {
    const w = {
      onmessage: null as ((e: MessageEvent) => void) | null, onerror: null, onmessageerror: null, terminate() {},
      postMessage(m: WorkerRequestMessage, transfer: Transferable[]) {
        calls.push(fromWorker(m))
        transfers.push(transfer.length)
        const reply = m.path.endsWith('/file') && m.method === 'GET'
          ? { id: m.id, status: 200, file: { ...invented, bytes: new ArrayBuffer(1) } }
          : { id: m.id, status: 200, body: {} }
        queueMicrotask(() => w.onmessage?.({ data: reply } as MessageEvent))
      },
    }
    return w as unknown as Worker
  })
  return { t, wire: () => calls, transfers }
}

afterEach(() => setTransport(new FetchTransport()))

describe('api.ts ↔ transport parity', () => {
  it('covers every api.ts function', () => {
    const covered = new Set(apiCalls(api).map(([name]) => name))
    expect(Object.keys(api).filter((k) => !covered.has(k as keyof typeof api))).toEqual([])
  })

  it('builds the same requests as before FE-1 (paths, methods, bodies, uploads)', async () => {
    const { t, wire } = fake()
    const lines = (await record(t, wire)).map((w) =>
      [w.method, w.path, w.query && `?${new URLSearchParams(w.query)}`, w.body !== undefined && JSON.stringify(w.body),
        w.files && `files=${JSON.stringify(w.files)}`, w.fields && `fields=${JSON.stringify(w.fields)}`].filter(Boolean).join(' '))
    expect(lines).toMatchSnapshot()
  })

  it('FakeTransport, FetchTransport and WorkerTransport carry identical requests', async () => {
    const a = fake(), b = http(), c = worker()
    const viaFake = await record(a.t, a.wire)
    const viaHttp = await record(b.t, b.wire)
    const viaWorker = await record(c.t, c.wire)
    expect(viaFake).toHaveLength(apiCalls(api).length)
    expect(viaHttp).toEqual(viaFake)
    expect(viaWorker).toEqual(viaFake)
    // uploads transfer their bytes to the worker instead of copying them
    expect(c.transfers.filter(Boolean)).toEqual([1, 1, 1, 1])
  })
})
