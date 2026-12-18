/**
 * The no-scroll guarantee of the main pages (painel.md §2, §3 and §12, decisions 2 and 8; #197).
 *
 * Visão geral › Geral, on the viewport matrix of §2 in both themes, with the synthetic workbook plus a
 * long list of goals (so the goals card has to paginate):
 * - the document does not scroll: `scrollHeight ≤ innerHeight`, and never sideways;
 * - nothing is cut inside the grid: no card, card body or list holds more than it shows (the lists
 *   paginate by the measured height instead);
 * - the three P1 numbers of the top row are on screen;
 * - axe (serious and critical) at the smallest and the home-screen sizes.
 * Then the side panel (non-modal, decision 36): the page still does not scroll, the Disponível stays visible
 * and usable, nothing focusable hides under the panel (WCAG 2.4.11), Esc gives the focus back; and the
 * detail page «Evolução do património», which may scroll, with «‹ Visão geral».
 * Synthetic data only.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '../fixtures/test'
import { API_URL } from '../fixtures/paths'

const SIZES = [[1280, 650], [1366, 657], [1536, 730], [1440, 790], [1920, 960], [2560, 1300]] as const
const AXE_AT = new Set(['1280×650', '1920×960'])

/** A dozen goals, invented: some late, some on time, one without… enough to need more than one page. */
const GOALS = Array.from({ length: 12 }, (_, i) => ({
  name: `Objetivo de teste ${i + 1}`, value: 5000 * (i + 1) + 1000, when: `${2027 + (i % 4)}-${String((i % 12) + 1).padStart(2, '0')}`,
  metric: (['total', 'poupanca', 'disponivel', 'investimento'] as const)[i % 4],
}))

async function settle(page: Page) {
  await expect(page.locator('.page-head [data-slot=fresh]')).toBeVisible()
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.getAnimations().every((a) =>
    a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity))
}

/** Scroll of the document and anything cut inside the grid (with a 1 px slack for fractional rows). */
async function overflow(page: Page) {
  return page.evaluate(() => {
    const doc = document.scrollingElement!
    const cut = [...document.querySelectorAll<HTMLElement>('.dash-card, .dash-card__body, .dash-list__rows, .dash-card__head')]
      .filter((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
      .map((el) => `${el.closest('.dash-card')?.querySelector('h2')?.textContent} ${el.className}: ${el.scrollWidth}×${el.scrollHeight} in ${el.clientWidth}×${el.clientHeight}`)
    return { height: doc.scrollHeight, inner: innerHeight, width: doc.scrollWidth, innerW: innerWidth, cut }
  })
}

test.describe('Visão geral › Geral: no scroll on the viewport matrix (painel.md §2)', () => {
  test.beforeEach(async ({ page, request, workspace }) => {
    await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
    for (const g of GOALS) {
      const res = await request.post(`${API_URL}/api/w/${workspace.id}/goals`, { data: g })
      expect(res.ok(), `add goal: HTTP ${res.status()}`).toBeTruthy()
    }
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: fits every window of the matrix without scroll, nothing cut, the P1 numbers on screen`, async ({ page, workspace, axeCheck }) => {
      test.setTimeout(120_000)
      await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
      for (const [w, h] of SIZES) {
        const label = `${w}×${h}`
        await page.setViewportSize({ width: w, height: h })
        await page.goto(`/?ws=${workspace.id}#dashboard`)
        await page.reload() // a fresh page at each size (the same address would keep the goals on page 2)
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
        await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible()
        await settle(page)
        const o = await overflow(page)
        expect(o.height, `${label}: the page scrolls vertically`).toBeLessThanOrEqual(o.inner)
        expect(o.width, `${label}: the page scrolls sideways`).toBeLessThanOrEqual(o.innerW)
        expect(o.cut, `${label}: content cut inside the grid`).toEqual([])
        for (const name of ['Disponível agora', 'Património', /até agora$/]) {
          const num = page.getByRole('region', { name }).locator('.dash-num').first()
          await expect(num, `${label}: ${name}`).toBeInViewport({ ratio: 1 })
        }
        // the goals do not fit at once: the card paginates (never a fixed number of rows)
        const goals = page.getByRole('region', { name: 'Objetivos' })
        await expect(goals.locator('.dash-pager__range')).toHaveText(/^Linhas 1–\d+ de 12$/)
        await goals.getByRole('button', { name: 'Página seguinte' }).click()
        await expect(goals.locator('.dash-pager__range')).toHaveText(/^Linhas \d+–\d+ de 12$/)
        expect((await overflow(page)).cut, `${label}: second page of goals`).toEqual([])
        if (AXE_AT.has(label)) await axeCheck(page, `dashboard-geral-${theme}-${label}`)
      }
    })
  }

  test('the side panel: no scroll, the Disponível stays visible and usable, nothing focusable under it, Esc gives the focus back', async ({ page, workspace }) => {
    for (const [w, h] of [[1280, 650], [1920, 960]] as const) {
      await page.setViewportSize({ width: w, height: h })
      await page.goto(`/?ws=${workspace.id}#dashboard`)
      await settle(page)
      const open = page.getByRole('button', { name: 'Ver categorias e últimas despesas' })
      await open.click()
      const panel = page.getByRole('complementary', { name: /até agora$/ })
      await expect(panel).toBeVisible()
      await expect(panel.getByRole('button', { name: 'Fechar' })).toBeFocused()
      await expect(open).toHaveAttribute('aria-expanded', 'true')
      const o = await overflow(page)
      expect(o.height).toBeLessThanOrEqual(o.inner)
      expect(o.cut).toEqual([])
      // not modal; the Disponível is not covered, and nothing of it is inert while the panel is open
      expect(await page.evaluate(() => document.querySelectorAll('dialog[open]').length)).toBe(0)
      const disp = page.getByRole('region', { name: 'Disponível agora' })
      await expect(disp.locator('.dash-num')).toBeInViewport({ ratio: 1 })
      expect(await disp.locator('[inert]').count(), 'the Disponível never inert').toBe(0)
      await expect(disp).not.toHaveAttribute('inert')
      // WCAG 2.4.11: nothing focusable is hidden (half or more of it) under the panel unless it is inert
      const hidden = await page.evaluate(() => {
        const p = document.querySelector('.ui-side-panel')!.getBoundingClientRect()
        return [...document.querySelectorAll<HTMLElement>('main a[href], main button, main select, main input, main [tabindex="0"]')]
          .filter((el) => !el.closest('.ui-side-panel, [inert]'))
          .filter((el) => {
            const r = el.getBoundingClientRect()
            const w = Math.max(0, Math.min(r.right, p.right) - Math.max(r.left, p.left))
            const h = Math.max(0, Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top))
            return r.width > 1 && r.height > 1 && w * h >= (r.width * r.height) / 2
          })
          .map((el) => el.getAttribute('aria-label') ?? el.textContent?.trim())
      })
      expect(hidden, `${w}×${h}: focusable elements under the panel`).toEqual([])
      // inert per control, not per card: a visible control of a partly covered card still answers and
      // swaps the panel («abrir outro bloco», one at a time)
      const goal = page.getByRole('region', { name: 'Objetivos' }).locator('.dash-goal').first()
      await expect(goal).not.toHaveAttribute('inert')
      await goal.click()
      await expect(panel).toBeHidden()
      await expect(page.getByRole('complementary')).toHaveCount(1)
      await expect(goal).toHaveAttribute('aria-expanded', 'true')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('complementary')).toHaveCount(0)
      await expect(goal).toBeFocused()
      // Esc on the first panel gives the focus back to its opener (even when it sat under the panel)
      await open.click()
      await expect(panel).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
      await expect(open).toBeFocused()
      // the page's own panel, then the top bar's «Por completar»: one at a time
      await disp.getByRole('button', { name: 'Ver últimos meses' }).click()
      await expect(page.getByRole('complementary', { name: 'Disponível agora' })).toBeVisible()
      await page.locator('.topbar-rec-count').click()
      await expect(page.getByRole('complementary', { name: 'Por completar' })).toBeVisible()
      await expect(page.getByRole('complementary')).toHaveCount(1)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('complementary')).toHaveCount(0)
      expect(await page.locator('.dash [inert]').count(), 'nothing stays inert once the panel is closed').toBe(0)
    }
  })

  test('«Ver evolução» opens the detail page, which may scroll; «‹ Visão geral» comes back', async ({ page, workspace, axeCheck }) => {
    await page.setViewportSize({ width: 1280, height: 650 })
    await page.goto(`/?ws=${workspace.id}#dashboard`)
    await settle(page)
    await page.getByRole('region', { name: 'Património' }).getByRole('link', { name: 'Ver evolução' }).click()
    await expect(page).toHaveURL(/#dashboard\/patrimonio$/)
    const h1 = page.getByRole('heading', { level: 1, name: 'Evolução do património' })
    await expect(h1).toBeVisible()
    await settle(page)
    await expect(h1).toBeFocused()
    await expect(page.getByRole('figure', { name: 'Evolução do património' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Cada ano' })).toBeAttached()
    await axeCheck(page, 'dashboard-patrimonio')
    await expect(page.locator('.page-back')).toHaveText('‹ Visão geral')
    await expect(page.locator('.page-back')).toHaveAccessibleName('Voltar à Visão geral')
    await page.locator('.page-back').click()
    await expect(page).toHaveURL(/#dashboard$/)
    await expect(page.getByRole('region', { name: 'Disponível agora' })).toBeVisible()
  })
})
