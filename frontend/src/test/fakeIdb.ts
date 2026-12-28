type Row = { id: string; bytes?: ArrayBuffer }

/** Just enough of IndexedDB for storage/recovery.ts, in memory: one store with the key `id`. Rows go in and out by
 *  value, transactions run one after the other in the order they were made, and nothing is there before the commit. */
export function fakeIdb() {
  const clone = <T extends Row | undefined>(r: T): T => (r && { ...r, ...(r.bytes ? { bytes: r.bytes.slice(0) } : {}) })
  let queue: Promise<unknown> = Promise.resolve()
  let connections: { closed: boolean; onclose: (() => void) | null }[] = []

  const connection = () => {
    const conn = {
      closed: false, onclose: null as (() => void) | null, onversionchange: null,
      close: () => { conn.closed = true },
      transaction: () => {
        if (conn.closed) throw new DOMException('The database connection is closing.', 'InvalidStateError')
        const tx = { error: null as DOMException | null, oncomplete: null as (() => void) | null, onabort: null as (() => void) | null, objectStore: () => store }
        const asked: (() => void)[] = []
        let rows = new Map<string, Row>()
        const ask = (answer: () => unknown) => {
          const req = { result: undefined as unknown, onsuccess: null as (() => void) | null }
          asked.push(() => { req.result = answer(); req.onsuccess?.() })
          return req
        }
        const store = {
          getAll: () => ask(() => [...rows.values()].map(clone)),
          get: (id: string) => ask(() => clone(rows.get(id))),
          put: (r: Row) => { const row = clone(r); return ask(() => rows.set(row.id, row)) },
          delete: (id: string) => ask(() => { rows.delete(id) }),
        }
        queue = queue.then(async () => {
          rows = new Map(fake.rows)
          for (let next = asked.shift(); next; next = asked.shift()) { await null; next() }
          await null
          if (fake.abort) { tx.error = fake.abort; tx.onabort?.() }
          else { fake.rows = rows; tx.oncomplete?.() }
        })
        return tx
      },
    }
    connections.push(conn)
    return conn
  }

  const fake = {
    rows: new Map<string, Row>(),
    /** every transaction ends like this, after its requests succeeded */
    abort: null as DOMException | null,
    /** open() never answers */
    hangs: false,
    opened: 0,
    /** the browser closes the connections (iOS, in the background); it does not always say so */
    disconnect(says = true) {
      const were = connections
      connections = []
      for (const c of were) { c.closed = true; if (says) c.onclose?.() }
    },
    idb: {
      open: () => {
        const req = { result: undefined as unknown, onsuccess: null as (() => void) | null, onerror: null, onupgradeneeded: null }
        if (!fake.hangs) queueMicrotask(() => { fake.opened++; req.result = connection(); req.onsuccess?.() })
        return req
      },
    } as unknown as IDBFactory,
  }
  return fake
}
