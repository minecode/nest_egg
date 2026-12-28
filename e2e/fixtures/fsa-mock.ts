/**
 * A controllable File System Access API for Playwright (Chromium).
 *
 * `window.showDirectoryPicker()` returns a REAL FileSystemDirectoryHandle from the origin-private
 * file system (OPFS), under `pdm-e2e/<folderName>`. Reads, `createWritable()`, `removeEntry()`,
 * handle cloning into IndexedDB and `isSameEntry()` are therefore Chrome's own implementation (a
 * writable is committed atomically on `close()`, as on a real disk). Only what a test must control is
 * replaced:
 *   - what the picker does (grant / cancel / deny / blocked system folder), and that it demands a
 *     user gesture like the real one;
 *   - queryPermission / requestPermission results (prompt, denied, granted), on every handle;
 *   - write failures (QuotaExceededError, generic I/O) to simulate a full or disconnected disk;
 *   - "folder lost" (the directory is deleted under the app) and "external change" (another program
 *     rewrites data.xlsx) through the helpers below.
 *
 * Config survives reloads (sessionStorage), so "reload → needs permission" flows can be scripted.
 * Every call is logged in `window.__pdmFsa.calls` for assertions.
 *
 * Limitation: patches live in the page's main thread. If the app passes the handle to a Worker and
 * does I/O there, the permission/failure overrides don't apply in that Worker (OPFS still works).
 */
import type { Page } from '@playwright/test'

export type PickBehaviour = 'grant' | 'cancel' | 'deny' | 'blocked'
export type PermissionState = 'granted' | 'prompt' | 'denied'
export type FsaConfig = {
  /** 'absent' removes showDirectoryPicker (Safari/Firefox limited mode, simulated in Chromium) */
  support: 'full' | 'absent'
  folderName: string
  pick: PickBehaviour
  /** what queryPermission() answers */
  permission: PermissionState
  /** what requestPermission() answers (it also updates `permission`) */
  requestResult: PermissionState
  /** make writes fail: null = no failure */
  failWrites: null | 'QuotaExceededError' | 'InvalidStateError' | 'NotReadableError'
  /** refuse showDirectoryPicker/requestPermission without transient user activation, like Chrome */
  requireGesture: boolean
}

export const DEFAULT_FSA: FsaConfig = {
  support: 'full',
  folderName: 'Casa Teste',
  pick: 'grant',
  permission: 'granted',
  requestResult: 'granted',
  failWrites: null,
  requireGesture: true,
}

export type FsaEntry = { path: string; kind: 'file' | 'directory'; size?: number; lastModified?: number }

/** Runs in the page before any app script. Must be self-contained (it is serialised). */
function installFsaMock(initial: FsaConfig) {
  const KEY = '__pdmFsaConfig'
  const saved = sessionStorage.getItem(KEY)
  const config: FsaConfig = saved ? { ...initial, ...JSON.parse(saved) } : { ...initial }
  const calls: { op: string; detail?: unknown; activated?: boolean }[] = []
  const persist = () => sessionStorage.setItem(KEY, JSON.stringify(config))

  const domErr = (name: string, msg: string) => new DOMException(msg, name)
  const activated = () => (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? false

  async function opfsFolder(create: boolean): Promise<FileSystemDirectoryHandle> {
    const root = await navigator.storage.getDirectory()
    const base = await root.getDirectoryHandle('pdm-e2e', { create: true })
    return base.getDirectoryHandle(config.folderName, { create })
  }

  async function resolve(path: string, opts: { create?: boolean; dir?: boolean } = {}) {
    const parts = path.split('/').filter(Boolean)
    let dir = await opfsFolder(true)
    for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i], { create: !!opts.create })
    const last = parts.at(-1)
    if (!last) return { dir, handle: dir as FileSystemHandle }
    const handle = opts.dir
      ? await dir.getDirectoryHandle(last, { create: !!opts.create })
      : await dir.getFileHandle(last, { create: !!opts.create })
    return { dir, handle: handle as FileSystemHandle, name: last }
  }

  const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const bytesToB64 = (bytes: Uint8Array) => {
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(s)
  }

  // ---- permissions on every handle (OPFS handles answer 'granted' natively)
  const H = (window as unknown as { FileSystemHandle?: { prototype: Record<string, unknown> } }).FileSystemHandle
  if (H) {
    H.prototype.queryPermission = async function (desc?: { mode?: string }) {
      calls.push({ op: 'queryPermission', detail: desc?.mode ?? 'read' })
      return config.permission
    }
    H.prototype.requestPermission = async function (desc?: { mode?: string }) {
      const act = activated()
      calls.push({ op: 'requestPermission', detail: desc?.mode ?? 'read', activated: act })
      if (config.requireGesture && !act) throw domErr('SecurityError', 'User activation is required to request permissions.')
      config.permission = config.requestResult
      persist()
      return config.permission
    }
  }

  // ---- write failures
  const W = (window as unknown as { FileSystemWritableFileStream?: { prototype: Record<string, (...a: unknown[]) => Promise<unknown>> } }).FileSystemWritableFileStream
  if (W) {
    for (const m of ['write', 'close', 'truncate', 'seek'] as const) {
      const orig = W.prototype[m]
      W.prototype[m] = async function (this: unknown, ...args: unknown[]) {
        if (config.failWrites) {
          calls.push({ op: `writable.${m}:failed`, detail: config.failWrites })
          throw domErr(config.failWrites, `Simulated ${config.failWrites}`)
        }
        return orig.apply(this, args)
      }
    }
  }

  // ---- the picker
  if (config.support === 'absent') {
    delete (window as unknown as Record<string, unknown>).showDirectoryPicker
    delete (window as unknown as Record<string, unknown>).showOpenFilePicker
    delete (window as unknown as Record<string, unknown>).showSaveFilePicker
  } else {
    ;(window as unknown as Record<string, unknown>).showDirectoryPicker = async (opts?: { id?: string; mode?: string }) => {
      const act = activated()
      calls.push({ op: 'showDirectoryPicker', detail: opts ?? null, activated: act })
      if (config.requireGesture && !act) throw domErr('SecurityError', 'Must be handling a user gesture to show a file picker.')
      if (config.pick === 'cancel') throw domErr('AbortError', 'The user aborted a request.')
      if (config.pick === 'blocked') throw domErr('SecurityError', 'The chosen folder contains system files.')
      if (config.pick === 'deny') {
        config.permission = 'denied'
        persist()
        throw domErr('NotAllowedError', 'The request is not allowed by the user agent or the platform in the current context.')
      }
      config.permission = 'granted'
      persist()
      return opfsFolder(true)
    }
  }

  /** Chrome swaps the file on `close()`: for a moment a reader finds no file under that name (NotFoundError), or the File
   *  it already has is gone (NotReadableError). A test that reads right after a change can land there, so it looks
   *  again; a file that is really missing still fails, a little later. */
  async function pastSwap<T>(read: () => Promise<T>): Promise<T> {
    for (let tries = 1; ; tries++) {
      try {
        return await read()
      } catch (e) {
        if (tries === 5 || !(e instanceof DOMException && ['NotReadableError', 'NotFoundError'].includes(e.name))) throw e
        await new Promise((r) => setTimeout(r, 50))
      }
    }
  }

  // ---- test helpers (called through page.evaluate)
  const api = {
    config,
    calls,
    configure(patch: Partial<FsaConfig>) {
      Object.assign(config, patch)
      persist()
    },
    async writeFile(path: string, b64: string) {
      const { handle } = await resolve(path, { create: true })
      const w = await (handle as FileSystemFileHandle).createWritable()
      await w.write(b64ToBytes(b64))
      await w.close()
    },
    readFile(path: string): Promise<string> {
      return pastSwap(async () => {
        const { handle } = await resolve(path)
        return bytesToB64(new Uint8Array(await (await (handle as FileSystemFileHandle).getFile()).arrayBuffer()))
      })
    },
    async exists(path: string): Promise<boolean> {
      try {
        await resolve(path)
        return true
      } catch {
        try {
          await resolve(path, { dir: true })
          return true
        } catch {
          return false
        }
      }
    },
    async list(path = ''): Promise<FsaEntry[]> {
      let dir: FileSystemDirectoryHandle
      try {
        dir = path ? ((await resolve(path, { dir: true })).handle as FileSystemDirectoryHandle) : await opfsFolder(false)
      } catch {
        return []
      }
      const out: FsaEntry[] = []
      for await (const [name, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        const p = path ? `${path}/${name}` : name
        if (h.kind === 'file') {
          const f = await pastSwap(() => (h as FileSystemFileHandle).getFile())
          out.push({ path: p, kind: 'file', size: f.size, lastModified: f.lastModified })
        } else out.push({ path: p, kind: 'directory' })
      }
      return out.sort((a, b) => a.path.localeCompare(b.path))
    },
    async remove(path: string) {
      const parts = path.split('/').filter(Boolean)
      const last = parts.pop()!
      const { handle } = parts.length ? await resolve(parts.join('/'), { dir: true }) : { handle: await opfsFolder(true) }
      await (handle as FileSystemDirectoryHandle).removeEntry(last, { recursive: true })
    },
    /** The folder disappears (moved, deleted, drive unplugged). */
    async loseFolder() {
      const root = await navigator.storage.getDirectory()
      const base = await root.getDirectoryHandle('pdm-e2e', { create: true })
      await base.removeEntry(config.folderName, { recursive: true })
    },
  }
  ;(window as unknown as { __pdmFsa: typeof api }).__pdmFsa = api
}

/** Test-side handle on the mocked folder of one page. */
export class MockFolder {
  constructor(private readonly page: Page) {}

  static async install(page: Page, config: Partial<FsaConfig> = {}) {
    await page.addInitScript(installFsaMock, { ...DEFAULT_FSA, ...config })
    return new MockFolder(page)
  }

  configure(patch: Partial<FsaConfig>) {
    return this.page.evaluate((p) => (window as any).__pdmFsa.configure(p), patch)
  }

  /** Seed a file (e.g. a synthetic data.xlsx) into the mocked folder. Call after page.goto(). */
  writeFile(path: string, bytes: Buffer) {
    return this.page.evaluate(([p, b]) => (window as any).__pdmFsa.writeFile(p, b), [path, bytes.toString('base64')] as const)
  }

  async readFile(path: string): Promise<Buffer> {
    return Buffer.from(await this.page.evaluate((p) => (window as any).__pdmFsa.readFile(p), path), 'base64')
  }

  exists(path: string): Promise<boolean> {
    return this.page.evaluate((p) => (window as any).__pdmFsa.exists(p), path)
  }

  list(path = ''): Promise<FsaEntry[]> {
    return this.page.evaluate((p) => (window as any).__pdmFsa.list(p), path)
  }

  /** Backups currently in backups/ (not backups/redo/). */
  async backups(): Promise<FsaEntry[]> {
    return (await this.list('backups')).filter((e) => e.kind === 'file' && e.path.endsWith('.xlsx'))
  }

  remove(path: string) {
    return this.page.evaluate((p) => (window as any).__pdmFsa.remove(p), path)
  }

  loseFolder() {
    return this.page.evaluate(() => (window as any).__pdmFsa.loseFolder())
  }

  calls(): Promise<{ op: string; detail?: unknown; activated?: boolean }[]> {
    return this.page.evaluate(() => (window as any).__pdmFsa.calls)
  }
}
