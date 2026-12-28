import type { Locks } from '../storage/folderStore'

type LockOptions = { ifAvailable?: boolean; steal?: boolean; mode?: 'exclusive' | 'shared'; signal?: AbortSignal }
type LockCallback = (l: unknown) => unknown
export type WindowLocks = NonNullable<Locks> & { /** the window is closed: the browser lets go of what it held */ close(): void }

const tick = () => new Promise((r) => setTimeout(r, 0))

/** Web Locks shared by "tabs" in one test: without options, a request waits for its turn (until its signal).
 *  `window()`: the same locks seen by one more window, which can be closed. `slow`: a lock let go is free only a
 *  moment later. */
export function fakeLocks(slow = false): WindowLocks & { window(): WindowLocks; held(): string[] } {
  type Held = { name: string; mode: 'exclusive' | 'shared'; owner: object; reject: (e: unknown) => void }
  let held: Held[] = []
  let waiting: { name: string; mode: Held['mode']; run: () => void }[] = []
  const free = (name: string, mode: Held['mode']) => held.every((h) => h.name !== name || (mode === 'shared' && h.mode === 'shared'))
  const next = () => {
    for (const w of [...waiting]) if (free(w.name, w.mode)) { waiting = waiting.filter((x) => x !== w); w.run() }
  }
  const window = (): WindowLocks => {
    const owner = {}
    return {
      request: ((name: string, ...rest: [LockCallback] | [LockOptions, LockCallback]) => {
        const [opts, cb] = rest.length === 1 ? [{} as LockOptions, rest[0]] : rest
        const mode = opts.mode ?? 'exclusive'
        if (opts.steal) {
          held.filter((h) => h.name === name).forEach((h) => h.reject(new DOMException('stolen', 'AbortError')))
          held = held.filter((h) => h.name !== name)
        }
        if (opts.ifAvailable && !free(name, mode)) return Promise.resolve(cb(null))
        return new Promise<unknown>((resolve, reject) => {
          const run = () => {
            const mine: Held = { name, mode, owner, reject }
            held.push(mine)
            void Promise.resolve(cb({ name, mode })).then(async (v) => {
              if (slow) await tick()
              held = held.filter((h) => h !== mine)
              resolve(v)
              next()
            })
          }
          if (free(name, mode)) return run()
          const me = { name, mode, run }
          waiting.push(me)
          opts.signal?.addEventListener('abort', () => {
            waiting = waiting.filter((w) => w !== me)
            reject(opts.signal!.reason)
          })
        })
      }) as never,
      query: async () => ({ held: held.map(({ name, mode }) => ({ name, mode, clientId: 'x' })), pending: [] }),
      close: () => { held = held.filter((h) => h.owner !== owner); next() },
    }
  }
  return { ...window(), window, held: () => held.map((h) => h.name) }
}
