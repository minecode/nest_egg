/** Keeps the user's folder (File System Access) and the engine's in-memory copy (Emscripten FS) in step.
 *
 *  Only the app's own files are touched: data.xlsx, backups/*.xlsx, backups/redo/*.xlsx,
 *  backups/danificados/*.xlsx (files that do not open, #322) and, when a new file
 *  is created over the copies of a previous one, backups/anteriores/*.xlsx (P0-1). Names that
 *  start with '.' are the engine's temp files and never leave memory. Anything else in the folder is
 *  never read, written or deleted.
 *
 *  After each request the worker compares a snapshot of those files (path → size, mtime, inode) with the
 *  snapshot of what is on disk, and writes the difference: new and changed files first (backups before
 *  data.xlsx, so a crash half way never leaves a new data.xlsx without the backup of the old one), then
 *  the deletions (backup rotation). createWritable() writes to a temp file and swaps it in on close(),
 *  so each file on disk is either the old or the new version. */

import type { Unsaved } from './protocol'

export const DATA_FILE = 'data.xlsx'
const PREVIOUS_DIR = 'backups/anteriores'
/** backups/anteriores/ is only in memory while a new file is created (copyIn with `previous`): its files are
 *  never read or written otherwise. backups/danificados/ always is: the engine tells by it which copies do not open. */
const BACKUP_DIRS = ['backups', 'backups/redo', 'backups/danificados', PREVIOUS_DIR]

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

/** `left`, what the folder does not have, with its bytes: enough for another worker to go on from there. */
export function keepUnsaved(fs: MemFS, root: string, left: Changes, stamp: DiskStamp): Unsaved {
  const files = Object.fromEntries(left.write.map((rel) => [rel, fs.readFile(`${root}/${rel}`).slice().buffer as ArrayBuffer]))
  return { files, removed: left.remove, stamp }
}

/** Puts it back in memory, over what was read from the folder. False, with nothing changed, when that version is already
 *  in the folder, because the worker died after writing and before it could say so: as its data.xlsx, or as the copy of
 *  it that comes with the next change. `stamp`: of the data.xlsx that was read. */
export function restoreUnsaved(fs: MemFS, root: string, { files, removed, stamp: from }: Unsaved, stamp: DiskStamp): boolean {
  /** by content: a write that failed leaves an empty file under the copy's name (QA-D7) */
  const inFolder = (rel: string, as = rel) => {
    if (!exists(fs, `${root}/${as}`)) return false
    const disk = fs.readFile(`${root}/${as}`), mine = new Uint8Array(files[rel])
    return disk.length === mine.length && disk.every((b, i) => b === mine[i])
  }
  if (inFolder(DATA_FILE)) return false
  if (stamp?.size && !sameStamp(stamp, from) && exists(fs, `${root}/backups`)
    && fs.readdir(`${root}/backups`).some((name) => managed(name) && inFolder(DATA_FILE, `backups/${name}`))) return false
  for (const [rel, bytes] of Object.entries(files)) {
    if (inFolder(rel)) continue
    const path = `${root}/${rel}`
    fs.mkdirTree(path.slice(0, path.lastIndexOf('/')))
    fs.writeFile(path, new Uint8Array(bytes))
  }
  for (const rel of removed) if (exists(fs, `${root}/${rel}`)) fs.unlink(`${root}/${rel}`)
  return true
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

/** data.xlsx's size and date on disk; null when the folder has no data file. A folder that is gone itself
 *  (moved, deleted, disk unplugged) throws NotFoundError, which classify() reads as permission_lost: that is
 *  «Sem acesso à pasta», not a change made in another program (ligar-pasta.md §4.1, #109). */
export async function diskStamp(handle: FileSystemDirectoryHandle): Promise<DiskStamp> {
  try {
    const f = await (await handle.getFileHandle(DATA_FILE)).getFile()
    return { size: f.size, lastModified: f.lastModified }
  } catch (e) {
    if (!(e instanceof DOMException)) throw e
    if (e.name === 'TypeMismatchError') return null
    if (e.name !== 'NotFoundError') throw e
    await entries(handle) // the folder still there? if not, this throws
    return null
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

/** What the folder holds. How many backups it has is the engine's to say (worker.ts backupCount, #270).
 *  `empty`: data.xlsx is there with 0 bytes, which is what a creation cut short leaves (the browser creates the
 *  file before its content arrives; the window closed or the access went away in between). The worker decides
 *  whether it counts (worker.ts readFolder).
 *  `stamp` is of the data.xlsx that was read, taken from the same File as its content: a save made outside the app
 *  while the rest is copied is a different stamp (QA-D10). */
export type FolderContents = { hasData: boolean; otherFiles: boolean; stamp: DiskStamp; empty?: true }

/** Copies the app's files from the folder into memory under `root` (emptied first). `previous`: also the copies
 *  of a previous file (backups/anteriores/), so that the engine, when it sets this folder's copies aside, sees
 *  the names already taken and never writes over one of them (P0-1). */
export async function copyIn(handle: FileSystemDirectoryHandle, fs: MemFS, root: string, opts: { previous?: boolean } = {}): Promise<FolderContents> {
  clear(fs, root)
  fs.mkdirTree(root)
  let hasData = false, otherFiles = false, empty = false
  let stamp: DiskStamp = null
  for (const [name, h] of await entries(handle)) {
    if (name === DATA_FILE && h.kind === 'file') {
      const file = await (h as FileSystemFileHandle).getFile()
      const bytes = new Uint8Array(await file.arrayBuffer())
      fs.writeFile(`${root}/${DATA_FILE}`, bytes)
      hasData = true
      stamp = { size: file.size, lastModified: file.lastModified }
      empty = !bytes.length
    } else if (name === 'backups' && h.kind === 'directory') {
      await copyDir(h as FileSystemDirectoryHandle, fs, `${root}/backups`, !!opts.previous)
    } else if (!name.startsWith('.')) {
      otherFiles = true  // the user's own files: noted for ligar-pasta §3c, never read
    }
  }
  return { hasData, otherFiles, stamp, ...(empty ? { empty: true as const } : {}) }
}

function emptyUnlessDenied(e: unknown): Uint8Array {
  if (classify(e).reason === 'denied') throw e  // the whole folder lost its permission
  return new Uint8Array()
}

async function copyDir(dir: FileSystemDirectoryHandle, fs: MemFS, to: string, previous = false): Promise<void> {
  fs.mkdirTree(to)
  for (const [name, h] of await entries(dir)) {
    if (h.kind === 'file' && managed(name)) {
      const read = async () => new Uint8Array(await (await (h as FileSystemFileHandle).getFile()).arrayBuffer())
      // a damaged file that cannot even be read must not stop the folder from opening: empty here, its name stays taken
      fs.writeFile(`${to}/${name}`, to.endsWith('/danificados') ? await read().catch(emptyUnlessDenied) : await read())
    } else if (h.kind === 'directory' && to.endsWith('/backups') && (name === 'redo' || name === 'danificados' || (name === 'anteriores' && previous))) {
      await copyDir(h as FileSystemDirectoryHandle, fs, `${to}/${name}`)
    }
  }
}

/** Writes a file the engine has just created (P0-1) and what came with it, in the order that never leaves the
 *  folder without either the old copies or their new place: first the copies set aside in backups/anteriores/
 *  (written, not moved), then the removals (the copies' old names, a stale redo), and data.xlsx last. A failure
 *  stops there: before data.xlsx the folder still has no data file and the next try starts again.
 *  `beforePublish` runs before anything is written and again right before data.xlsx; it throws to stop. */
export async function writeNewFile(handle: FileSystemDirectoryHandle, fs: MemFS, root: string, changes: Changes,
  beforePublish?: () => Promise<void>): Promise<void> {
  await beforePublish?.()  // e.g. another window created data.xlsx meanwhile: touch nothing
  for (const rel of changes.write) if (rel !== DATA_FILE) await writeFresh(handle, fs, root, rel)
  await writeChanges(handle, fs, root, { write: [], remove: changes.remove })
  await beforePublish?.()
  if (changes.write.includes(DATA_FILE)) await writeFresh(handle, fs, root, DATA_FILE)
}

/** Writes a copy that the engine put back in the place of a data file that cannot be read (#322): the files kept in
 *  backups/danificados/ first, then data.xlsx. Nothing is deleted. A failure stops there, with data.xlsx and the copies
 *  as they were. `check` throws to stop: it runs before data.xlsx is touched (opening it to write would create one that
 *  is gone by now), and again with the content ready and the file not replaced yet. */
export async function writePutBack(handle: FileSystemDirectoryHandle, fs: MemFS, root: string, changes: Changes, check: () => Promise<void>): Promise<void> {
  for (const rel of changes.write) if (rel !== DATA_FILE) await writeFresh(handle, fs, root, rel)
  await check()
  await writeChanges(handle, fs, root, { write: [DATA_FILE], remove: [] }, { beforeCommit: check })
}

/** One write of writeNewFile, or of writePutBack. Opening a file to write creates it, empty, before a byte is written: if the write
 *  then fails (a full disk), a file that was not there before (or was empty) is removed again, so that a failed
 *  setup does not leave an empty data.xlsx or an empty copy. Only while it is still empty: another window may
 *  have written it meanwhile, and that one is never ours to remove. Best effort: with the access gone it stays,
 *  and the next start knows it for what it is (worker.ts readFolder). */
async function writeFresh(handle: FileSystemDirectoryHandle, fs: MemFS, root: string, rel: string): Promise<void> {
  const [dir, name] = await dirFor(handle, rel, true)
  try {
    await writeChanges(handle, fs, root, { write: [rel], remove: [] })
  } catch (e) {
    try {
      if (!(await (await dir.getFileHandle(name)).getFile()).size) await dir.removeEntry(name)
    } catch { /* best effort: the error to report is the write's */ }
    throw e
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
