import { afterEach, describe, expect, it, vi } from 'vitest'
import { startEngine } from './boot'
import { FetchTransport, getTransport, setTransport, UnsetTransport } from './transport'

describe('startEngine: the transport chosen before anything else (P1-A)', () => {
  afterEach(() => setTransport(new UnsetTransport()))

  it('worker mode: never the FastAPI transport; fail-closed until the folder layer is up', async () => {
    setTransport(new FetchTransport())  // whatever was there before
    const createWorker = vi.fn(() => { throw new Error('no workers in jsdom') })
    const engine = startEngine({ worker: true, createWorker })
    expect(engine).not.toBeNull()
    expect(createWorker).toHaveBeenCalled()  // the engine starts loading at once
    expect(engine!.getLoad()).toEqual({ state: 'failed' })
    const t = getTransport()
    expect(t).not.toBeInstanceOf(FetchTransport)
    expect(t).toBeInstanceOf(UnsetTransport)
    await expect(t.request({ method: 'GET', path: '/api/workspaces' })).rejects.toMatchObject({ name: 'EngineError', code: 'unknown' })
  })

  it('dev server mode: FetchTransport, set explicitly, and no engine', () => {
    const engine = startEngine({ worker: false, createWorker: () => { throw new Error('unused') } })
    expect(engine).toBeNull()
    expect(getTransport()).toBeInstanceOf(FetchTransport)
  })

  it('before startEngine runs, nothing is a FetchTransport (the module default fails closed)', async () => {
    vi.resetModules()
    const fresh = await import('./transport')
    expect(fresh.getTransport()).toBeInstanceOf(fresh.UnsetTransport)
  })
})
