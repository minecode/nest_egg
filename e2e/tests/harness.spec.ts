/**
 * Self-tests of the harness: each guard must catch what it exists to catch (a guard that never fires
 * proves nothing), and the File System Access mock must behave like the real API where the app
 * depends on it. No app behaviour is asserted here.
 */
import { classify } from '../fixtures/guards'
import { expect, test } from '../fixtures/test'

const req = (url: string, method = 'GET', body: string | null = null) => ({
  url: () => url, method: () => method, postDataBuffer: () => (body == null ? null : Buffer.from(body)),
})

test.describe('network allow-list', () => {
  test('classify(): what is allowed in each mode', () => {
    const o = 'http://127.0.0.1:15180'
    expect(classify(req(`${o}/assets/index.js`), o, 'dev')).toBeNull()
    expect(classify(req(`${o}/api/w/x/meta`), o, 'dev')).toBeNull()
    expect(classify(req(`${o}/api/w/x/expenses`, 'POST', '{}'), o, 'prod')).toBeNull()
    expect(classify(req('data:image/png;base64,AA'), o, 'worker')).toBeNull()
    expect(classify(req('blob:http://127.0.0.1:15180/abc'), o, 'worker')).toBeNull()
    expect(classify(req('https://fonts.googleapis.com/css2'), o, 'dev')).toBe('third-party origin')
    expect(classify(req('http://localhost:15180/x.js'), o, 'dev')).toBe('third-party origin') // another origin, even if same host
    expect(classify(req(`${o}/api/w/x/meta`), o, 'worker')).toMatch(/worker mode/)
    expect(classify(req(`${o}/collect`, 'POST', 'a=1'), o, 'worker')).toMatch(/non-GET/)
  })

  test('a third-party request made by the page is caught (and never leaves the machine)', async ({ page, guards, context, injectCsp }) => {
    await context.route('https://example.invalid/**', (r) => r.abort())
    await page.goto('/')
    await page.evaluate(() => fetch('https://example.invalid/beacon?amount=1').catch(() => null))
    if (injectCsp) {
      // under the target CSP the request never starts: connect-src blocks it first (defence in depth)
      await expect.poll(() => page.evaluate(() => (window as any).__cspViolations.map((v: any) => `${v.directive} ${v.blocked}`)))
        .toContain('connect-src https://example.invalid/beacon')
      await page.evaluate(() => { (window as any).__cspViolations.length = 0 })
    } else {
      await expect.poll(() => guards.network.map((v) => v.url)).toContain('https://example.invalid/beacon')
      expect(guards.network.every((v) => !v.url.includes('amount'))).toBe(true) // query strings are redacted
    }
    expect(guards.network.every((v) => v.url.startsWith('https://example.invalid'))).toBe(true)
    guards.network.length = 0 // expected in this test only
  })
})

test.describe('CSP listener', () => {
  test('records a violation of the injected target policy', async ({ page, injectCsp }) => {
    test.skip(!injectCsp, 'the target CSP is injected only on the built app (prod/worker projects)')
    await page.goto('/')
    await page.evaluate(() => {
      const s = document.createElement('style')
      s.textContent = 'body{}'
      document.head.append(s)
    })
    await expect.poll(() => page.evaluate(() => (window as any).__cspViolations.map((v: any) => v.directive))).toContain('style-src-elem')
    await page.evaluate(() => { (window as any).__cspViolations.length = 0 })
  })
})

test.describe('File System Access mock', () => {
  test.beforeEach(async ({ page, folder }) => {
    void folder
    await page.goto('/')
  })

  test('the picker needs a user gesture, then returns the mocked folder', async ({ page, folder }) => {
    // page.evaluate always runs with a user gesture, so the "no gesture" call has to start from page
    // code: this is what an app that opens the picker on load would do
    await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
      (window as any).showDirectoryPicker().then(() => { (window as any).__atLoad = 'ok' }, (e: DOMException) => { (window as any).__atLoad = e.name })
    }))
    await page.reload()
    await expect.poll(() => page.evaluate(() => (window as any).__atLoad)).toBe('SecurityError')
    await page.mouse.click(5, 5) // transient user activation
    const name = await page.evaluate(async () => (await (window as any).showDirectoryPicker({ mode: 'readwrite' })).name)
    expect(name).toBe('Casa Teste')
    expect((await folder.calls()).map((c) => [c.op, c.activated])).toEqual([['showDirectoryPicker', false], ['showDirectoryPicker', true]])
  })

  test('cancel and deny reject with the browser\'s error names', async ({ page, folder }) => {
    for (const [pick, name] of [['cancel', 'AbortError'], ['deny', 'NotAllowedError'], ['blocked', 'SecurityError']] as const) {
      await folder.configure({ pick })
      await page.mouse.click(5, 5)
      expect(await page.evaluate(() => (window as any).showDirectoryPicker().then(() => 'ok', (e: DOMException) => e.name))).toBe(name)
    }
  })

  test('seeded data.xlsx is read back byte for byte; app-side writes are visible to the test', async ({ page, folder, syntheticXlsx }) => {
    await folder.writeFile('data.xlsx', syntheticXlsx)
    expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)
    await page.mouse.click(5, 5)
    await page.evaluate(async () => {
      const dir = await (window as any).showDirectoryPicker()
      const backups = await dir.getDirectoryHandle('backups', { create: true })
      const src = await (await dir.getFileHandle('data.xlsx')).getFile()
      const w = await (await backups.getFileHandle('data-20261216-101500-000000.xlsx', { create: true })).createWritable()
      await w.write(await src.arrayBuffer())
      await w.close()
    })
    expect((await folder.backups()).map((b) => b.path)).toEqual(['backups/data-20261216-101500-000000.xlsx'])
    expect((await folder.readFile('backups/data-20261216-101500-000000.xlsx')).equals(syntheticXlsx)).toBe(true)
  })

  test('a read that lands on the browser\'s own swap of the file looks again; a missing file still fails', async ({ page, folder, syntheticXlsx }) => {
    await folder.writeFile('data.xlsx', syntheticXlsx)
    // the next `n` looks at a file answer as Chrome does in the middle of a writable's close()
    const swapping = (method: 'getFileHandle' | 'getFile', n: number) => page.evaluate(([m, times]) => {
      const proto: any = m === 'getFile' ? FileSystemFileHandle.prototype : FileSystemDirectoryHandle.prototype
      const real = proto[m]
      let left = times
      proto[m] = function (...args: unknown[]) {
        if (left-- > 0) return Promise.reject(new DOMException('swapping', 'NotFoundError'))
        proto[m] = real
        return real.apply(this, args)
      }
    }, [method, n] as const)
    await swapping('getFileHandle', 2)
    expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)
    await swapping('getFile', 2)
    expect((await folder.list()).map((e) => [e.path, e.size])).toEqual([['data.xlsx', syntheticXlsx.length]])
    await expect(folder.readFile('missing.xlsx')).rejects.toThrow(/NotFoundError/)
  })

  test('permission: prompt → request without activation is refused → with a gesture, granted', async ({ page, folder }) => {
    // Chromium can mark the page as user-activated because of Playwright's own protocol traffic
    // (observed: activation turned true between DOMContentLoaded and an awaited call with no
    // evaluate of ours). So the "no activation" branch is checked by stubbing userActivation.
    await folder.configure({ permission: 'prompt' })
    const refused = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      const dir: any = await (await root.getDirectoryHandle('pdm-e2e', { create: true })).getDirectoryHandle('Casa Teste', { create: true })
      const q = await dir.queryPermission({ mode: 'readwrite' })
      Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: false, hasBeenActive: false } })
      const r = await dir.requestPermission({ mode: 'readwrite' }).then((s: string) => s, (e: DOMException) => e.name)
      delete (navigator as any).userActivation
      return { q, r }
    })
    expect(refused).toEqual({ q: 'prompt', r: 'SecurityError' })
    await page.mouse.click(5, 5)
    expect(await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      const dir = await (await root.getDirectoryHandle('pdm-e2e')).getDirectoryHandle('Casa Teste')
      return (dir as any).requestPermission({ mode: 'readwrite' })
    })).toBe('granted')
  })

  test('a failed write (disk full) leaves the original file intact', async ({ page, folder, syntheticXlsx }) => {
    await folder.writeFile('data.xlsx', syntheticXlsx)
    await folder.configure({ failWrites: 'QuotaExceededError' })
    const err = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      const dir = await (await root.getDirectoryHandle('pdm-e2e')).getDirectoryHandle('Casa Teste')
      const w = await (await dir.getFileHandle('data.xlsx')).createWritable()
      try {
        await w.write(new Uint8Array([1, 2, 3]))
        return 'no error'
      } catch (e) {
        await w.abort().catch(() => null)
        return (e as DOMException).name
      }
    })
    expect(err).toBe('QuotaExceededError')
    expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)
  })

  test('a writable that is never closed (tab closed mid-write) does not change the file', async ({ page, folder, syntheticXlsx }) => {
    await folder.writeFile('data.xlsx', syntheticXlsx)
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      const dir = await (await root.getDirectoryHandle('pdm-e2e')).getDirectoryHandle('Casa Teste')
      const w = await (await dir.getFileHandle('data.xlsx')).createWritable()
      await w.write(new Uint8Array([0x50, 0x4b, 0]))
      ;(window as any).__leak = w // no close(): the page goes away with the write pending
    })
    await page.reload()
    expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)
  })

  test('folder lost: later reads fail with NotFoundError', async ({ page, folder, syntheticXlsx }) => {
    await folder.writeFile('data.xlsx', syntheticXlsx)
    await page.mouse.click(5, 5)
    await page.evaluate(async () => { (window as any).__dir = await (window as any).showDirectoryPicker() })
    await folder.loseFolder()
    const name = await page.evaluate(() => (window as any).__dir.getFileHandle('data.xlsx').then(() => 'ok', (e: DOMException) => e.name))
    expect(name).toBe('NotFoundError')
  })

  test('the handle survives IndexedDB and a reload (config persists per tab)', async ({ page, folder }) => {
    await folder.configure({ permission: 'prompt' })
    await page.mouse.click(5, 5)
    await page.evaluate(async () => {
      const dir = await (window as any).showDirectoryPicker()
      const db: IDBDatabase = await new Promise((ok) => { const r = indexedDB.open('e2e', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onsuccess = () => ok(r.result) })
      await new Promise((ok) => { const t = db.transaction('h', 'readwrite'); t.objectStore('h').put(dir, 'folder'); t.oncomplete = ok })
      ;(window as any).__pdmFsa.configure({ permission: 'prompt' })
    })
    await page.reload()
    const after = await page.evaluate(async () => {
      const db: IDBDatabase = await new Promise((ok) => { const r = indexedDB.open('e2e', 1); r.onsuccess = () => ok(r.result) })
      const dir: any = await new Promise((ok) => { const g = db.transaction('h').objectStore('h').get('folder'); g.onsuccess = () => ok(g.result) })
      return { name: dir.name, perm: await dir.queryPermission({ mode: 'readwrite' }) }
    })
    expect(after).toEqual({ name: 'Casa Teste', perm: 'prompt' })
  })

  test.describe('limited mode (no File System Access)', () => {
    test.use({ fsaConfig: { support: 'absent' } })
    test('showDirectoryPicker is not available', async ({ page }) => {
      expect(await page.evaluate(() => 'showDirectoryPicker' in window)).toBe(false)
    })
  })
})
