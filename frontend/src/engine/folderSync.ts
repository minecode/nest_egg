/** Keeps the user's folder (File System Access) and the engine's in-memory copy (Emscripten FS) in step.
 *
 *  Only the app's own files are touched: data.xlsx, backups/*.xlsx and backups/redo/*.xlsx. Names that
 *  start with '.' are the engine's temp files and never leave memory. Anything else in the folder is
 *  never read, written or deleted.
 *
 *  After each request the worker compares a snapshot of those files (path → size, mtime, inode) with the
 *  snapshot of what is on disk, and writes the difference: new and changed files first (backups before
 *  data.xlsx, so a crash half way never leaves a new data.xlsx without the backup of the old one), then
 *  the deletions (backup rotation). createWritable() writes to a temp file and swaps it in on close(),
 *  so each file on disk is either the old or the new version. */

export const DATA_FILE = 'data.xlsx'
const BACKUP_DIRS = ['backups', 'backups/redo']

/** The subset of Emscripten's FS the sync uses (pyodide.FS). */
export type MemFS = {
  readdir(path: string): string[]
  stat(path: string): { size: number; mtime: Date | number; ino: number; mode: number }
  isDir(mode: number): boolean
  readFile(path: string): Uint8Array
  writeFile(path: string, data: Uint8Array): void
  mkdirTree(path: string): void
  unlink(path: string): void
}

export type Snapshot = Map<string, string>
export type Changes = { write: string[]; remove: string[] }
/** data.xlsx on disk when we last read or wrote it: an outside change shows up as a different stamp. */
export type DiskStamp = { size: number; lastModified: number } | null

const managed = (name: string) => !name.startsWith('.') && name.toLowerCase().endsWith('.xlsx')

function exists(fs: MemFS, path: string): boolean {
  try { fs.stat(path); return true } catch { return false }
}

/** FNV-1a over the bytes: data.xlsx is the one file the engine may rewrite in place, and a rewrite in
 *  the same millisecond with the same size would otherwise look unchanged. (Backups get new names.) */
function contentHash(data: Uint8Array): number {
  let h = 0x811c9dc5
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data[i], 0x01000193)
  return h >>> 0
}

/** The app's files in memory under `root`. */
export function snapshot(fs: MemFS, root: string): Snapshot {
  const snap: Snapshot = new Map()
  const add = (rel: string) => {
    const st = fs.stat(`${root}/${rel}`)
    if (fs.isDir(st.mode)) return
    const hash = rel === DATA_FILE ? `:${contentHash(fs.readFile(`${root}/${rel}`))}` : ''
    snap.set(rel, `${st.size}:${+st.mtime}:${st.ino}${hash}`)
  }
  if (exists(fs, `${root}/${DATA_FILE}`)) add(DATA_FILE)
  for (const dir of BACKUP_DIRS) {
    if (!exists(fs, `${root}/${dir}`)) continue
    for (const name of fs.readdir(`${root}/${dir}`)) if (managed(name)) add(`${dir}/${name}`)
  }
  return snap
}

/** What to write and delete so that disk (`before`) matches memory (`after`). data.xlsx is written last. */
export function diff(before: Snapshot, after: Snapshot): Changes {
  const write = [...after].filter(([p, k]) => before.get(p) !== k).map(([p]) => p)
  write.sort((a, b) => (a === DATA_FILE ? 1 : 0) - (b === DATA_FILE ? 1 : 0) || a.localeCompare(b))
  const remove = [...before.keys()].filter((p) => !after.has(p)).sort()
  return { write, remove }
}

async function dirFor(root: FileSystemDirectoryHandle, rel: string, create: boolean): Promise<[FileSystemDirectoryHandle, string]> {
  const parts = rel.split('/')
  const name = parts.pop()!
  let dir = root
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create })
  return [dir, name]
}

/** Writes `changes` from memory to the folder. Throws the first DOMException (nothing after it is attempted).
 *  `beforeCommit` runs with the content ready and the file on disk not replaced yet: throwing there leaves it as it is.
 *  `onWritten` runs as soon as each file is on disk, so the caller knows what landed even if a later step fails. */
export async function writeChanges(handle: FileSystemDirectoryHandle, fs: MemFS, root: string, changes: Changes,
  hooks: { beforeCommit?: (rel: string) => Promise<void>; onWritten?: (rel: string) => Promise<void> } = {}): Promise<void> {
  for (const rel of changes.write) {
    const [dir, name] = await dirFor(handle, rel, true)
    const file = await dir.getFileHandle(name, { create: true })
    const w = await file.createWritable()
    try {
      // A copy: the FS buffer can move when Python grows memory while the write is pending.
      await w.write(fs.readFile(`${root}/${rel}`).slice())
      await hooks.beforeCommit?.(rel)
      await w.close()
    } catch (e) {
      await w.abort().catch(() => {})
      throw e
    }
    await hooks.onWritten?.(rel)
  }
  for (const rel of changes.remove) {
    try {
      const [dir, name] = await dirFor(handle, rel, false)
      await dir.removeEntry(name)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e  // already gone is fine
    }
  }
}

export async function diskStamp(handle: FileSystemDirectoryHandle): Promise<DiskStamp> {
  try {
    const f = await (await handle.getFileHandle(DATA_FILE)).getFile()
    return { size: f.size, lastModified: f.lastModified }
  } catch (e) {
    if (e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return null
    throw e
  }
}

export const sameStamp = (a: DiskStamp, b: DiskStamp) => a === b || (!!a && !!b && a.size === b.size && a.lastModified === b.lastModified)

/** Would writing data.xlsx now replace a version this app has not read? A missing file, or an empty one (what a
 *  failed first write leaves), has nothing to lose. */
export async function changedOutside(handle: FileSystemDirectoryHandle, known: DiskStamp): Promise<boolean> {
  const disk = await diskStamp(handle)
  return !!disk && disk.size > 0 && !sameStamp(disk, known)
}

async function entries(dir: FileSystemDirectoryHandle): Promise<[string, FileSystemHandle][]> {
  const out: [string, FileSystemHandle][] = []
  for await (const entry of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) out.push(entry)
  return out
}

/** What the folder holds. How many backups it has is the engine's to say (worker.ts backupCount, #270). */
export type FolderContents = { hasData: boolean; otherFiles: boolean }

/** Copies the app's files from the folder into memory under `root` (emptied first). */
export async function copyIn(handle: FileSystemDirectoryHandle, fs: MemFS, root: string): Promise<FolderContents> {
  clear(fs, root)
  fs.mkdirTree(root)
  let hasData = false, otherFiles = false
  for (const [name, h] of await entries(handle)) {
    if (name === DATA_FILE && h.kind === 'file') {
      fs.writeFile(`${root}/${DATA_FILE}`, new Uint8Array(await (await (h as FileSystemFileHandle).getFile()).arrayBuffer()))
      hasData = true
    } else if (name === 'backups' && h.kind === 'directory') {
      await copyDir(h as FileSystemDirectoryHandle, fs, `${root}/backups`)
    } else if (!name.startsWith('.')) {
      otherFiles = true  // the user's own files: noted for ligar-pasta §3c, never read
    }
  }
  return { hasData, otherFiles }
}

async function copyDir(dir: FileSystemDirectoryHandle, fs: MemFS, to: string): Promise<void> {
  fs.mkdirTree(to)
  for (const [name, h] of await entries(dir)) {
    if (h.kind === 'file' && managed(name)) {
      fs.writeFile(`${to}/${name}`, new Uint8Array(await (await (h as FileSystemFileHandle).getFile()).arrayBuffer()))
    } else if (name === 'redo' && h.kind === 'directory' && to.endsWith('/backups')) {
      await copyDir(h as FileSystemDirectoryHandle, fs, `${to}/redo`)
    }
  }
}

function clear(fs: MemFS, path: string) {
  if (!exists(fs, path)) return
  for (const name of fs.readdir(path)) {
    if (name === '.' || name === '..') continue
    const p = `${path}/${name}`
    if (fs.isDir(fs.stat(p).mode)) {
      clear(fs, p)
      ;(fs as MemFS & { rmdir?(p: string): void }).rmdir?.(p)
    } else fs.unlink(p)
  }
}

/** mensagens.md §3 code for a failed folder operation. */
export function classify(e: unknown): { code: 'permission_lost' | 'write_failed'; reason: string } {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return { code: 'permission_lost', reason: 'denied' }
  if (name === 'NotFoundError') return { code: 'permission_lost', reason: 'not_found' }  // folder moved or deleted
  if (name === 'QuotaExceededError') return { code: 'write_failed', reason: 'disk_full' }
  if (name === 'NoModificationAllowedError' || name === 'InvalidStateError') return { code: 'write_failed', reason: 'busy' }
  return { code: 'write_failed', reason: 'io' }
}
