/**
 * Visual review material (not a regression test). Writes PNGs of the main pages in the light and dark
 * themes, for the designer to compare before/after a re-skin (redesign M1, fundacao-frontend.md §6.3).
 *
 * Skipped unless PDM_SHOTS_DIR is set, so CI never runs it and no baseline is committed (baselines
 * are generated only in CI/Linux; macOS renders text differently):
 *   cd e2e && PDM_SHOTS_DIR=/tmp/shots/after npx playwright test visual-shots --project=dev
 * Synthetic workbook only (the e2e harness seeds it; in worker mode the demo data), reduced motion,
 * animations disabled.
 */
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '../fixtures/test'

const OUT = process.env.PDM_SHOTS_DIR

// the top-bar pages and sections (#173)
const PAGES: [hash: string, heading: RegExp][] = [
  ['dashboard', /Visão geral/],
  ['despesas', /Despesas/],
  ['extrato', /Importar extrato/],
  ['receitas', /Receitas/],
  ['contas', /Contas/],
  ['planear', /Planear/],
  ['planear/simular', /Planear/],
  ['definicoes', /Definições/],
]
const WIDTHS = [768, 1024, 1280] as const
const file = (hash: string) => hash.replace('/', '-')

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
        const base = join(OUT!, `${file(hash)}-${theme}`)
        await page.screenshot({ path: `${base}-1280x800.png`, animations: 'disabled' })
        await page.screenshot({ path: `${base}-full.png`, fullPage: true, animations: 'disabled' })
      }
    })
  }

  // #173 review (F4): Despesas, and the statement page reached from Despesas («Voltar a Despesas») and
  // opened directly («Voltar à Visão geral»), at 768 and 1280 px
  for (const theme of ['light', 'dark'] as const) {
    test(`statement page from Despesas and direct, ${theme} theme, 768/1280 px`, async ({ page, workspace }) => {
      test.setTimeout(120_000)
      await mkdir(OUT!, { recursive: true })
      await page.addInitScript((t) => {
        localStorage.setItem('financial-tool:theme', t)
        localStorage.setItem('financial-tool:motion', 'reduced')
      }, theme)
      const settle = async () => {
        await page.waitForLoadState('networkidle')
        await page.evaluate(() => document.fonts.ready)
        await page.mouse.move(0, 799)
      }
      for (const w of [768, 1280] as const) {
        await page.setViewportSize({ width: w, height: 800 })
        await page.goto(`/?ws=${workspace.id}#despesas`)
        await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
        await settle()
        await page.screenshot({ path: join(OUT!, `review-despesas-${theme}-${w}.png`), animations: 'disabled' })
        await page.getByRole('banner').getByRole('link', { name: 'Importar extrato' }).first().click()
        await expect(page.getByRole('link', { name: 'Voltar a Despesas' })).toBeVisible()
        await settle()
        await page.screenshot({ path: join(OUT!, `review-extrato-from-despesas-${theme}-${w}.png`), animations: 'disabled' })
        // a real load (the address is already this one, so goto alone would only touch the hash)
        await page.goto(`/?ws=${workspace.id}#extrato`)
        await page.reload()
        await expect(page.getByRole('link', { name: 'Voltar à Visão geral' })).toBeVisible()
        await settle()
        await page.screenshot({ path: join(OUT!, `review-extrato-direct-${theme}-${w}.png`), animations: 'disabled' })
      }
    })
  }

  // #173: the top bar at each width, at the top of the page and after scrolling (the bar stays), in
  // worker mode with the demo data (fictitious household)
  for (const theme of ['light', 'dark'] as const) {
    test(`top bar, worker mode + demo, ${theme} theme, ${WIDTHS.join('/')} px, top and scrolled`, async ({ page }) => {
      test.setTimeout(300_000)
      await mkdir(OUT!, { recursive: true })
      await page.addInitScript((t) => {
        localStorage.setItem('financial-tool:theme', t)
        localStorage.setItem('financial-tool:motion', 'reduced')
      }, theme)
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto('/?engine=worker#dashboard')
      await page.getByRole('button', { name: 'Experimentar com dados de exemplo' }).click({ timeout: 60_000 })
      await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible({ timeout: 60_000 })
      for (const w of WIDTHS) {
        await page.setViewportSize({ width: w, height: 800 })
        for (const [hash, heading] of PAGES) {
          // in-app navigation (a reload would leave the demo, which lives in memory)
          await page.evaluate((h) => { location.hash = `#${h}` }, hash)
          await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
          await page.waitForTimeout(300)
          await page.evaluate(() => document.fonts.ready)
          await page.mouse.move(w / 2, 790)
          await page.evaluate(() => window.scrollTo(0, 0))
          const base = join(OUT!, `worker-${file(hash)}-${theme}-${w}`)
          await page.screenshot({ path: `${base}-top.png`, animations: 'disabled' })
          await page.evaluate(() => window.scrollTo(0, 600))
          await page.waitForTimeout(100)
          await page.screenshot({ path: `${base}-scrolled.png`, animations: 'disabled' })
        }
      }
    })
  }
})
