/**
 * Visual review material (not a regression test). Writes PNGs of the main pages in the light and dark
 * themes, for the designer to compare before/after a re-skin (redesign M1, fundacao-frontend.md §6.3).
 *
 * Skipped unless PDM_SHOTS_DIR is set, so CI never runs it and no baseline is committed (baselines
 * are generated only in CI/Linux; macOS renders text differently):
 *   cd e2e && PDM_SHOTS_DIR=/tmp/shots/after npx playwright test visual-shots --project=dev
 * Synthetic workbook only (the e2e harness seeds it), reduced motion, animations disabled.
 */
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '../fixtures/test'

const OUT = process.env.PDM_SHOTS_DIR

const PAGES: [hash: string, heading: RegExp][] = [
  ['dashboard', /Visão geral/],
  ['despesas', /Despesas/],
  ['receitas', /Receitas/],
  ['contas', /Contas/],
  ['objetivos', /Objetivos/],
  ['definicoes', /Definições/],
  ['extrato', /Importar extrato/],
]

test.describe('visual review shots', () => {
  test.skip(!OUT, 'set PDM_SHOTS_DIR to write review screenshots')
  test.skip(({ mode }) => mode !== 'dev', 'dev project only')

  for (const theme of ['light', 'dark'] as const) {
    test(`pages in the ${theme} theme`, async ({ page, workspace }) => {
      test.setTimeout(120_000)
      await mkdir(OUT!, { recursive: true })
      await page.addInitScript((t) => {
        localStorage.setItem('financial-tool:theme', t)
        localStorage.setItem('financial-tool:motion', 'reduced')
      }, theme)
      for (const [hash, heading] of PAGES) {
        await page.goto(`/?ws=${workspace.id}#${hash}`)
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
        await page.waitForLoadState('networkidle')
        await page.evaluate(() => document.fonts.ready)
        await page.mouse.move(0, 0)
        const base = join(OUT!, `${hash}-${theme}`)
        await page.screenshot({ path: `${base}-1280x800.png`, animations: 'disabled' })
        await page.screenshot({ path: `${base}-full.png`, fullPage: true, animations: 'disabled' })
      }
    })
  }
})
