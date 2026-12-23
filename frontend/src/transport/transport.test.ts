import { describe, expect, it } from 'vitest'
import { EngineError, toEngineError } from './errors'
import { FetchTransport } from './fetch'
import { ENGINE_CRASH_TEXT, WorkerTransport, type WorkerRequestMessage } from './worker'

describe('toEngineError keeps the text users see today', () => {
  it.each([
    [400, { detail: 'A linha mudou entretanto. Recarrega.' }, 'conflict'],
    [400, { detail: 'Não há alterações para desfazer' }, 'nothing_to_undo'],
    [400, { detail: 'Categoria inventada não encontrada' }, 'not_found'],
    [400, { detail: 'Valor inválido' }, 'validation'],
    [404, { detail: 'Not Found' }, 'not_found'],
    [500, { detail: 'Falhou' }, 'unknown'],
  ])('%i %j → %s', (status, body, code) => {
    const e = toEngineError(status, body)
    expect(e).toBeInstanceOf(EngineError)
    expect(e.code).toBe(code)
    expect(e.message).toBe(body.detail)
    expect(e.status).toBe(status)
  })

  it('joins 422 validation lists and points at the field', () => {
    const e = toEngineError(422, { detail: [{ loc: ['body', 'amount'], msg: 'campo obrigatório', type: 'missing' }] })
    expect([e.code, e.message, e.field]).toEqual(['validation', 'campo obrigatório', 'amount'])
  })

  it('falls back to the status text when the body is not JSON', () => {
    expect(toEngineError(502, null, 'Bad Gateway').message).toBe('Bad Gateway')
  })
})

describe('FetchTransport', () => {
  it('turns a network failure into engine_crash with the same message', async () => {
    const t = new FetchTransport(async () => { throw new TypeError('Failed to fetch') })
    await expect(t.request({ method: 'GET', path: '/api/x' })).rejects.toMatchObject({ code: 'engine_crash', message: 'Failed to fetch' })
  })

  it('reads the download name from Content-Disposition, filename* first', async () => {
    const t = new FetchTransport(async () => ({
      ok: true, status: 200, statusText: 'OK', blob: async () => new Blob(['x']),
      headers: new Headers({ 'Content-Disposition': `attachment; filename="a.xlsx"; filename*=UTF-8''or%C3%A7amento.xlsx` }),
    }) as unknown as Response)
    const r = await t.request({ method: 'GET', path: '/api/workspaces/w1/file', expect: 'file' })
    expect(r.file?.name).toBe('orçamento.xlsx')
  })

  it('rejects with the abort reason', async () => {
    const ac = new AbortController()
    const t = new FetchTransport((_u, init) => new Promise((_, rej) => init!.signal!.addEventListener('abort', () => rej(init!.signal!.reason))))
    const p = t.request({ method: 'GET', path: '/api/x' }, { signal: ac.signal })
    ac.abort(new DOMException('parado', 'AbortError'))
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
  })
})

/** A stand-in Worker: records messages; the test decides when to answer or crash. */
function stubWorkers() {
  const made: { posted: WorkerRequestMessage[]; w: Worker & { onmessage: ((e: MessageEvent) => void) | null; onerror: ((e: ErrorEvent) => void) | null }; terminated: boolean }[] = []
  const create = () => {
    const rec = { posted: [] as WorkerRequestMessage[], terminated: false, w: null as never }
    rec.w = { onmessage: null, onerror: null, onmessageerror: null,
      postMessage: (m: WorkerRequestMessage) => rec.posted.push(m), terminate: () => { rec.terminated = true } } as never
    made.push(rec)
    return rec.w
  }
  const reply = (i: number, data: unknown) => made[i].w.onmessage?.({ data } as MessageEvent)
  const crash = (i: number) => made[i].w.onerror?.({ preventDefault() {} } as ErrorEvent)
  return { made, create, reply, crash }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('WorkerTransport', () => {
  it('answers, maps error statuses and reports progress', async () => {
    const s = stubWorkers()
    const t = new WorkerTransport(s.create)
    const progress: number[] = []
    const ok = t.request({ method: 'GET', path: '/api/a' }, { onProgress: (p) => progress.push(p.done) })
    const bad = t.request({ method: 'POST', path: '/api/b', body: {} })
    await tick()
    const [a, b] = s.made[0].posted
    s.reply(0, { id: a.id, progress: { done: 1, total: 2, label: 'a ler' } })
    s.reply(0, { id: a.id, status: 200, body: { v: 1 } })
    s.reply(0, { id: b.id, status: 400, body: { detail: 'Valor inválido' } })
    await expect(ok).resolves.toEqual({ status: 200, body: { v: 1 } })
    await expect(bad).rejects.toMatchObject({ code: 'validation', message: 'Valor inválido' })
    expect(progress).toEqual([1])
  })

  it('on a crash fails pending requests, restarts the worker and tells subscribers', async () => {
    const s = stubWorkers()
    const t = new WorkerTransport(s.create)
    let told = 0
    t.subscribe(() => told++)
    const p = t.request({ method: 'GET', path: '/api/a' })
    await tick()
    s.crash(0)
    await expect(p).rejects.toMatchObject({ code: 'engine_crash', message: ENGINE_CRASH_TEXT })
    expect(s.made[0].terminated).toBe(true)
    expect(s.made).toHaveLength(2)
    expect(t.getStatus()).toEqual({ crashes: 1, state: 'ready' })
    expect(told).toBe(1)
    s.reply(0, { id: 1, status: 200, body: {} }) // a late message from the dead worker is ignored
    const q = t.request({ method: 'GET', path: '/api/a' })
    await tick()
    s.reply(1, { id: s.made[1].posted[0].id, status: 200, body: {} })
    await expect(q).resolves.toMatchObject({ status: 200 })
  })

  it('stops restarting after too many crashes in a short time', async () => {
    const s = stubWorkers()
    const t = new WorkerTransport(s.create, { maxRestarts: 2, windowMs: 60_000, now: () => 0 })
    t.start()
    for (let i = 0; i < 3; i++) s.crash(i)
    expect(t.getStatus().state).toBe('failed')
    await expect(t.request({ method: 'GET', path: '/api/a' })).rejects.toMatchObject({ code: 'engine_crash' })
  })

  it('sends control messages, forwards events and boots every restarted worker first', async () => {
    const s = stubWorkers()
    let boot: { op: string } | undefined
    const t = new WorkerTransport(s.create, { initMessage: () => boot })
    const events: unknown[] = []
    t.onEvent((e) => events.push(e))
    t.start()
    expect(s.made[0].posted).toEqual([])  // nothing to serve yet
    const c = t.control({ op: 'sync' })
    await tick()
    const msg = s.made[0].posted[0] as unknown as { id: number; control: unknown }
    expect(msg.control).toEqual({ op: 'sync' })
    s.reply(0, { event: { type: 'saved', at: 1, backups: 1 } })
    s.reply(0, { id: msg.id, status: 200, body: { ok: true } })
    await expect(c).resolves.toEqual({ status: 200, body: { ok: true } })
    expect(events).toEqual([{ type: 'saved', at: 1, backups: 1 }])

    boot = { op: 'boot' }
    s.crash(0)
    expect((s.made[1].posted[0] as unknown as { control: unknown }).control).toEqual({ op: 'boot' })
  })

  it('rejects a failed control answer with its engine code', async () => {
    const s = stubWorkers()
    const t = new WorkerTransport(s.create)
    const c = t.control({ op: 'boot' })
    await tick()
    s.reply(0, { id: s.made[0].posted[0].id, status: 409, body: { detail: 'A pasta não tem um ficheiro de dados', code: 'folder_empty', params: { other_files: true } } })
    await expect(c).rejects.toMatchObject({ code: 'folder_empty', params: { other_files: true } })
  })
})

describe('toEngineError with the engine code', () => {
  it('prefers the top-level code over the status guess', () => {
    expect(toEngineError(400, { detail: 'Sem acesso', code: 'permission_lost' }).code).toBe('permission_lost')
    expect(toEngineError(409, { detail: 'x', code: 'external_change' })).toMatchObject({ code: 'external_change', message: 'x', status: 409 })
    expect(toEngineError(400, { detail: 'Valor inválido', code: 'not_a_code' }).code).toBe('validation')
  })
})
