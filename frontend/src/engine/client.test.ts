import { describe, expect, it } from 'vitest'
import { createEngineClient } from './client'
import type { EngineEvent, Unsaved } from './protocol'

/** Stand-in workers that only record what they are sent; `crash(i)` kills one, and the client starts the next.
 *  `say(i, e)`: an event from one of them; `answer(i)`: 200 to the last message it got. */
function workers() {
  const made: { posted: unknown[]; w: Worker; last: number }[] = []
  const create = () => {
    const w = {
      postMessage: (m: { id: number; control?: unknown }) => { self.posted.push(m.control); self.last = m.id }, terminate: () => {},
    } as unknown as Worker
    const self = { posted: [] as unknown[], w, last: 0 }
    made.push(self)
    return w
  }
  const send = (i: number, data: unknown) => made[i].w.onmessage!({ data } as MessageEvent)
  return {
    made, create, crash: (i: number) => made[i].w.onerror!({ preventDefault: () => {} } as ErrorEvent),
    say: (i: number, event: EngineEvent) => send(i, { event }),
    answer: (i: number) => send(i, { id: made[i].last, status: 200, body: { ws_id: 'pasta', name: 'Casa Teste' } }),
    refuse: (i: number) => send(i, { id: made[i].last, status: 500, body: { code: 'engine_crash', detail: 'x' } }),
  }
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

describe('EngineClient: a copy for a file that cannot be read (#322)', () => {
  it('an engine that dies meanwhile is not followed by one that opens the folder by itself, whatever was open before; once open, it is', async () => {
    const s = workers()
    const client = createEngineClient(s.create)
    const handle = { name: 'Casa Teste' } as FileSystemDirectoryHandle
    const target = { handle, name: 'Casa Teste', copy: 'data-1.xlsx', stamp: { size: 3, lastModified: 1 } }
    const before = client.boot({ kind: 'folder', handle, name: 'Casa Teste' })
    s.answer(0)
    await before
    const first = client.openCopy(target)
    expect(s.made[0].posted.at(-1)).toEqual({ op: 'open_copy', target })
    s.crash(0)
    await expect(first).rejects.toMatchObject({ code: 'engine_crash' })
    expect(s.made[1].posted).toEqual([])

    const second = client.openCopy(target)
    s.answer(1)
    expect(await second).toMatchObject({ ws_id: 'pasta' })
    s.crash(1)
    expect(s.made[2].posted).toEqual([{ op: 'boot', source: { kind: 'folder', handle, name: 'Casa Teste' } }])
  })
})

describe('EngineClient: a change that is not in the folder (QA-D15)', () => {
  const handle = { name: 'Casa Teste' } as FileSystemDirectoryHandle
  const folder = { kind: 'folder', handle, name: 'Casa Teste' } as const
  const kept = (n: number): Unsaved => ({ files: { 'data.xlsx': new ArrayBuffer(n) }, removed: [], stamp: { size: 1, lastModified: 1 } })

  async function open() {
    const s = workers()
    const client = createEngineClient(s.create)
    const booted = client.boot({ ...folder, seed: { name: 'livro.xlsx', bytes: new ArrayBuffer(1) } })
    s.answer(0)
    await booted
    return { ...s, client }
  }

  it('goes to the engine that takes the place of one that died, the newest one, until it is saved', async () => {
    const s = await open()
    const crashes: number[] = []
    s.client.onCrash(() => crashes.push(s.made.length))
    expect(s.client.unsavedFile()).toBeNull()
    s.say(0, { type: 'unsaved', kept: kept(3) })
    s.say(0, { type: 'unsaved', kept: kept(5) })
    expect(s.client.unsavedFile()?.byteLength).toBe(5)
    s.crash(0)
    // the file chosen for an empty folder is in it by now: it is not copied in again
    expect(s.made[1].posted).toEqual([{ op: 'boot', source: { ...folder, unsaved: kept(5) } }])
    expect(crashes, 'told once the next one is there').toEqual([2])
    s.crash(1)
    expect(s.made[2].posted, 'the next one may die too').toEqual(s.made[1].posted)
    s.say(2, { type: 'unsaved', kept: null })
    expect(s.client.unsavedFile()).toBeNull()
    s.crash(2)
    expect(s.made[3].posted).toEqual([{ op: 'boot', source: folder }])
  })

  it('stays when the engine stops for good, and goes when another folder is opened', async () => {
    const s = await open()
    s.say(0, { type: 'unsaved', kept: kept(5) })
    for (let i = 0; i < 4; i++) s.crash(i)
    expect(s.made).toHaveLength(4)
    expect(s.client.unsavedFile()?.byteLength).toBe(5)

    const other = await open()
    other.say(0, { type: 'unsaved', kept: kept(5) })
    const booted = other.client.boot({ ...folder, handle: { name: 'Outra' } as FileSystemDirectoryHandle, name: 'Outra' })
    other.say(0, { type: 'unsaved', kept: kept(7) })  // still about the folder before
    other.answer(0)
    await booted
    expect(other.client.unsavedFile()).toBeNull()
  })

  it('goes along when the same folder is opened again, until the engine has it in the folder', async () => {
    const s = await open()
    s.say(0, { type: 'unsaved', kept: kept(5) })
    s.crash(0)
    s.refuse(1)  // the new engine could not start with it (out of memory, say)
    const again = { op: 'boot', source: { ...folder, unsaved: kept(5) } }
    const failed = s.client.boot(folder)
    expect(s.made[1].posted.at(-1)).toEqual(again)
    s.refuse(1)
    await expect(failed).rejects.toMatchObject({ code: 'engine_crash' })
    expect(s.client.unsavedFile()?.byteLength, 'still here after another failure').toBe(5)

    const opened = s.client.boot(folder)
    s.crash(1)  // this one dies on the way: the next one gets it too
    await expect(opened).rejects.toMatchObject({ code: 'engine_crash' })
    expect(s.made[2].posted).toEqual([again])
    const third = s.client.boot(folder)
    s.answer(2)
    await third
    expect(s.client.unsavedFile()?.byteLength, 'open, but not in the folder yet').toBe(5)

    const last = s.client.boot(folder)
    s.say(2, { type: 'unsaved', kept: null })  // found in the folder while opening it
    s.answer(2)
    await last
    expect(s.client.unsavedFile()).toBeNull()
  })
})
