import { describe, expect, it } from 'vitest'
import { createEngineClient } from './client'

/** Stand-in workers that only record what they are sent; `crash(i)` kills one, and the client starts the next. */
function workers() {
  const made: { posted: unknown[]; w: Worker }[] = []
  const create = () => {
    const posted: unknown[] = []
    const w = { postMessage: (m: { control?: unknown }) => { posted.push(m.control) }, terminate: () => {} } as unknown as Worker
    made.push({ posted, w })
    return w
  }
  return { made, create, crash: (i: number) => made[i].w.onerror!({ preventDefault: () => {} } as ErrorEvent) }
}

describe('EngineClient: the folder\'s lock (QA-D12)', () => {
  it('tells the engine when it changes, and tells again a worker that takes the place of one that crashed', () => {
    const s = workers()
    const client = createEngineClient(s.create)
    client.setLock(true)  // as every engine starts: nothing to say
    expect(s.made[0].posted).toEqual([])
    client.setLock(false)
    client.setLock(false)
    expect(s.made[0].posted).toEqual([{ op: 'lock', held: false }])
    s.crash(0)
    expect(s.made[1].posted, 'the new worker may not write either').toEqual([{ op: 'lock', held: false }])
    client.setLock(true)
    s.crash(1)
    expect(s.made[2].posted).toEqual([])
  })
})
