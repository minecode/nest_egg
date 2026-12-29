/** In-memory stand-ins for Emscripten's FS (the engine's memory) and a File System Access folder. */
import type { MemFS } from '../engine/folderSync'

type Node = { dir: true; children: Map<string, Node> } | { dir: false; data: Uint8Array; mtime: number; ino: number }

let ino = 0
export function fakeMemFS(): MemFS & { files(): Record<string, string>; overwriteInPlace(path: string, data: Uint8Array): void } {
  const root: Node = { dir: true, children: new Map() }
  let clock = 1000
  const walk = (path: string, create = false): Node | undefined => {
    let n: Node = root
    for (const part of path.split('/').filter(Boolean)) {
      if (!n.dir) return undefined
      let next = n.children.get(part)
      if (!next && create) { next = { dir: true, children: new Map() }; n.children.set(part, next) }
      if (!next) return undefined
      n = next
    }
    return n
  }
  const parent = (path: string) => [walk(path.slice(0, path.lastIndexOf('/')) || '/'), path.slice(path.lastIndexOf('/') + 1)] as const
  const enoent = () => Object.assign(new Error('ENOENT'), { errno: 44 })
  return {
    readdir: (p) => { const n = walk(p); if (!n?.dir) throw enoent(); return ['.', '..', ...n.children.keys()] },
    stat: (p) => { const n = walk(p); if (!n) throw enoent(); return n.dir ? { size: 0, mtime: 0, ino: 0, mode: 1 } : { size: n.data.length, mtime: n.mtime, ino: n.ino, mode: 0 } },
    isDir: (mode) => mode === 1,
    readFile: (p) => { const n = walk(p); if (!n || n.dir) throw enoent(); return n.data },
    writeFile: (p, data) => { const [dir, name] = parent(p); if (!dir?.dir) throw enoent(); dir.children.set(name, { dir: false, data: new Uint8Array(data), mtime: ++clock, ino: ++ino }) },
    mkdirTree: (p) => { walk(p, true) },
    unlink: (p) => { const [dir, name] = parent(p); if (!dir?.dir) throw enoent(); dir.children.delete(name) },
    /** new bytes, same node: same inode and mtime (a coarse clock) */
    overwriteInPlace(p: string, data: Uint8Array) { const n = walk(p); if (!n || n.dir) throw enoent(); n.data = new Uint8Array(data) },
    files() {
      const out: Record<string, string> = {}
      const rec = (n: Node, prefix: string) => { if (n.dir) n.children.forEach((c, k) => rec(c, `${prefix}/${k}`)); else out[prefix] = new TextDecoder().decode(n.data) }
      rec(root, '')
      return out
    },
  }
}

export type FakeDir = FileSystemDirectoryHandle & {
  files(): Record<string, string>
  log: string[]
  failNext?: DOMException
  /** fail the write of this path (e.g. 'backups/data-3.xlsx') */
  failWrite?: { path: string; error: DOMException; /** what another window wrote there meanwhile */ written?: string }
  /** fail every read of this path */
  failRead?: { path: string; error: DOMException }
  /** like the real API: getFileHandle(name, { create: true }) creates the file, empty, right away */
  createOnOpen?: boolean
}

/** A folder on "disk": records every write and delete, can fail the next operation. */
export function fakeDirectory(name: string, initial: Record<string, string> = {}): FakeDir {
  const log: string[] = []
  const make = (dirName: string, prefix: string, store: Map<string, Uint8Array | Map<string, unknown>>): FakeDir => {
    const self = {
      kind: 'directory' as const, name: dirName, log,
      check() { const e = root.failNext; if (e) { root.failNext = undefined; throw e } },
      async getDirectoryHandle(n: string, o?: { create?: boolean }) {
        self.check()
        let sub = store.get(n)
        if (!sub && o?.create) { sub = new Map(); store.set(n, sub) }
        if (!(sub instanceof Map)) throw new DOMException('no', 'NotFoundError')
        return make(n, `${prefix}${n}/`, sub as never)
      },
      async getFileHandle(n: string, o?: { create?: boolean }) {
        self.check()
        if (!store.has(n) && !o?.create) throw new DOMException('no', 'NotFoundError')
        if (store.get(n) instanceof Map) throw new DOMException('dir', 'TypeMismatchError')
        if (!store.has(n) && root.createOnOpen) store.set(n, new Uint8Array())
        return {
          kind: 'file', name: n,
          async getFile() { if (root.failRead?.path === `${prefix}${n}`) throw root.failRead.error; const d = (store.get(n) as Uint8Array) ?? new Uint8Array(); return new File([d.slice()], n, { lastModified: d.length * 7 }) },
          async createWritable() {
            self.check()
            let pending: Uint8Array | null = null
            return {
              async write(d: Uint8Array) { pending = new Uint8Array(d) },
              async close() {
                const f = root.failWrite
                if (f && f.path === `${prefix}${n}`) { root.failWrite = undefined; if (f.written != null) store.set(n, new TextEncoder().encode(f.written)); throw f.error }
                store.set(n, pending ?? new Uint8Array()); log.push(`write ${prefix}${n}`)
              },
              async abort() {},
            }
          },
        }
      },
      async removeEntry(n: string) {
        self.check()
        if (!store.has(n)) throw new DOMException('no', 'NotFoundError')
        store.delete(n); log.push(`remove ${prefix}${n}`)
      },
      async *entries() {
        for (const [n, v] of store) yield [n, v instanceof Map ? await self.getDirectoryHandle(n) : await self.getFileHandle(n)] as const
      },
      async isSameEntry(o: unknown) { return o === root },
      files() {
        const out: Record<string, string> = {}
        const rec = (m: Map<string, unknown>, p: string) => m.forEach((v, k) => { if (v instanceof Map) rec(v as never, `${p}${k}/`); else out[`${p}${k}`] = new TextDecoder().decode(v as Uint8Array) })
        rec(store as never, '')
        return out
      },
    }
    return self as unknown as FakeDir
  }
  const top = new Map<string, Uint8Array | Map<string, unknown>>()
  for (const [path, text] of Object.entries(initial)) {
    const parts = path.split('/')
    let m = top
    for (const p of parts.slice(0, -1)) { if (!m.has(p)) m.set(p, new Map()); m = m.get(p) as never }
    m.set(parts.at(-1)!, new TextEncoder().encode(text))
  }
  const root = make(name, '', top)
  return root
}
