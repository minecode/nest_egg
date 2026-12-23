/**
 * The extended `test` every spec imports. Per test it gives:
 *  - guards (auto): network allow-list, CSP listener (+ the target CSP header on the built app),
 *    uncaught page errors. A violation fails the test at teardown.
 *  - workspace (dev/prod): a fresh workspace built from the synthetic workbook, and its backups/ on disk.
 *  - folder: the mocked File System Access folder (fsa-mock.ts), installed before the app loads.
 *  - axeCheck: an axe-core smoke check (serious + critical violations).
 */
import AxeBuilder from '@axe-core/playwright'
import { test as base, expect, type Page } from '@playwright/test'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { cspViolations, Guards, installCspListener, TARGET_CSP, type Mode } from './guards'
import { MockFolder, type FsaConfig } from './fsa-mock'
import { KNOWN_A11Y } from './known-issues'
import { RUN_DIR, API_URL, WORKER_RUN_DIR } from './paths'

export type Workspace = {
  id: string
  dir: string
  /** names of the files in backups/ (not backups/redo/), sorted */
  backups(): Promise<string[]>
  redo(): Promise<string[]>
}

type Fixtures = {
  guards: Guards
  workspace: Workspace
  fsaConfig: Partial<FsaConfig>
  folder: MockFolder
  syntheticXlsx: Buffer
  axeCheck: (page: Page, label: string) => Promise<void>
}

type Options = { mode: Mode; injectCsp: boolean }

const xlsxIn = async (dir: string) => {
  try {
    return (await readdir(dir)).filter((n) => n.endsWith('.xlsx') && !n.startsWith('.')).sort()
  } catch {
    return []
  }
}

export const test = base.extend<Fixtures & Options>({
  mode: ['dev', { option: true }],
  injectCsp: [false, { option: true }],
  fsaConfig: [{}, { option: true }],

  guards: [
    async ({ context, baseURL, mode, injectCsp }, use) => {
      const origin = new URL(baseURL!).origin
      const guards = new Guards(origin, mode)
      guards.attach(context)
      await context.addInitScript(installCspListener)
      if (injectCsp) {
        // the built app: serve the target CSP on every same-origin non-API response (documents and
        // worker scripts take their policy from their own response headers)
        await context.route(
          (url) => url.origin === origin && !url.pathname.startsWith('/api/'),
          async (route) => {
            const response = await route.fetch()
            await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': TARGET_CSP } })
          },
        )
      }
      await use(guards)
      // The app keeps fetching its chunks (idle prefetch) after a short test ends: a CSP handler still
      // waiting on route.fetch() when the page closes would throw «Fetch response has been disposed».
      // Unroute first, ignoring the errors of handlers caught mid-flight by the teardown.
      if (injectCsp) await context.unrouteAll({ behavior: 'ignoreErrors' })
      const csp: unknown[] = []
      for (const p of context.pages()) if (!p.isClosed()) csp.push(...(await cspViolations(p).catch(() => [])))
      expect.soft(guards.network, 'requests outside the allow-list').toEqual([])
      expect.soft(csp, 'CSP violations').toEqual([])
      expect.soft(guards.pageErrors, 'uncaught page errors').toEqual([])
    },
    { auto: true },
  ],

  syntheticXlsx: async ({ mode }, use) => {
    await use(await readFile(join(mode === 'worker' ? WORKER_RUN_DIR : RUN_DIR, 'fixture.xlsx')))
  },

  workspace: async ({ request, syntheticXlsx, mode }, use, testInfo) => {
    test.skip(mode === 'worker', 'worker mode has no server-side workspaces')
    const name = `E2E ${testInfo.testId.slice(0, 8)}-${testInfo.retry}`
    const res = await request.post(`${API_URL}/api/workspaces`, {
      multipart: { name, file: { name: 'fixture.xlsx', mimeType: 'application/octet-stream', buffer: syntheticXlsx } },
    })
    expect(res.ok(), `create workspace: HTTP ${res.status()}`).toBeTruthy()
    const { id } = (await res.json()) as { id: string }
    const dir = join(RUN_DIR, 'ws', id)
    await use({
      id,
      dir,
      backups: () => xlsxIn(join(dir, 'backups')),
      redo: () => xlsxIn(join(dir, 'backups', 'redo')),
    })
    await request.delete(`${API_URL}/api/workspaces/${id}`)
  },

  folder: async ({ page, fsaConfig }, use) => {
    await use(await MockFolder.install(page, fsaConfig))
  },

  axeCheck: async ({}, use, testInfo) => {
    await use(async (page, label) => {
      // check the settled page: a dialog or a page still fading in has blended (lighter) colours that
      // say nothing about the real contrast. Finite animations only (spinners and skeletons loop), and
      // never longer than ANIMATIONS_MS: an animation that does not end is a finding of its own.
      const ANIMATIONS_MS = 3000
      const settled = await page.evaluate((ms) => Promise.race([
        Promise.all(document.getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity))
          .map((a) => a.finished.catch(() => undefined))).then(() => true),
        new Promise<false>((ok) => setTimeout(() => ok(false), ms)),
      ]), ANIMATIONS_MS)
      expect(settled, `axe on ${label}: finite animations still running after ${ANIMATIONS_MS} ms`).toBe(true)
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      await testInfo.attach(`axe-${label}.json`, {
        body: JSON.stringify(results.violations.map((v) => ({
          id: v.id, impact: v.impact, help: v.help,
          nodes: v.nodes.map((n) => ({ target: n.target.join(' '), summary: (n.failureSummary ?? '').slice(0, 300) })),
        })), null, 2),
        contentType: 'application/json',
      })
      const found = serious.flatMap((v) => v.nodes.map((n) => ({
        rule: v.id, impact: v.impact, target: n.target.join(' '),
        summary: (n.failureSummary ?? '').replace(/\s+/g, ' ').replace('Fix any of the following: ', '').slice(0, 140),
      })))
      const known = (f: (typeof found)[number]) => KNOWN_A11Y.find((k) => k.rule === f.rule && k.target.test(f.target) && k.pages.test(label))
      for (const f of found.filter(known)) testInfo.annotations.push({ type: `known a11y defect ${known(f)!.id}`, description: `${f.rule} ${f.target} [${f.summary}]` })
      const fresh = found.filter((f) => !known(f)).map((f) => `${f.rule} (${f.impact}): ${f.target} [${f.summary}]`)
      expect.soft(fresh, `new axe serious/critical violations on ${label}`).toEqual([])
      const fixed = KNOWN_A11Y.filter((k) => k.pages.test(label) && !found.some((f) => f.rule === k.rule && k.target.test(f.target)))
      expect.soft(fixed.map((k) => k.id), `known a11y defects no longer seen on ${label}: remove them from fixtures/known-issues.ts`).toEqual([])
    })
  },
})

export { expect }
