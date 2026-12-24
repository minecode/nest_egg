/**
 * The app's shell on a phone (#282, docs/design/telemovel/telemovel.md §2–§3, ADR-0011): at 320, 360 and 390 px
 * with touch, on every page, the top bar, the page header and the bottom navigation
 * - stay inside the window (only the sections slide, inside their own list);
 * - never overlap: the h1 is never covered by the action or Desfazer;
 * - have touch targets of at least 44 × 44 px;
 * - leave the focus visible: Tab never puts it under the top bar or the bottom bar (WCAG 2.4.11).
 * The pages' own content (tables, charts, cards) is #284: not checked here. Synthetic data only.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '../fixtures/test'

const WIDTHS = [320, 360, 390] as const
const ROUTES = ['dashboard', 'dashboard/ano', 'dashboard/patrimonio', 'despesas', 'despesas/analise', 'receitas',
  'receitas/vencimentos', 'contas', 'planear/objetivos', 'planear/autonomia', 'definicoes/categorias', 'extrato']
const SHELL = '.topbar, main > .page-head, .bottomnav'

test.use({ hasTouch: true })

async function open(page: Page, ws: string, route: string) {
  await page.goto(`/?ws=${ws}#${route}`)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
}

test.describe('phones (#282): top bar, bottom navigation and page header', () => {
  test('inside the window, no overlap, 44 px targets', async ({ page, workspace }) => {
    test.setTimeout(240_000)
    const problems: string[] = []
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: 760 })
      for (const route of ROUTES) {
        await open(page, workspace.id, route)
        expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'touch emulated').toBe(true)
        const found = await page.evaluate((shell) => {
          const out: string[] = []
          const label = (el: Element) => `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join('.')} «${(el.textContent ?? '').trim().slice(0, 20)}»`
          const hidden = (el: Element) => !!el.closest('[popover], .sr-only') || getComputedStyle(el).clipPath.startsWith('inset(50%')
            || [...ancestors(el)].some((a) => getComputedStyle(a).clipPath.startsWith('inset(50%'))
          function* ancestors(el: Element) { for (let a = el.parentElement; a; a = a.parentElement) yield a }
          const rects: Record<string, DOMRect> = {}
          for (const root of document.querySelectorAll(shell)) {
            for (const el of [root, ...root.querySelectorAll('*')]) {
              const r = el.getBoundingClientRect()
              if (r.width < 2 || r.height < 2 || hidden(el) || el.closest('.subnav')) continue
              if (r.left < -1 || r.right > innerWidth + 1) out.push(`outside the window (${Math.round(r.left)}–${Math.round(r.right)}): ${label(el)}`)
              if (el.matches('a[href], button, select') && (r.width < 43.5 || r.height < 43.5)) out.push(`target ${Math.round(r.width)}×${Math.round(r.height)}: ${label(el)}`)
            }
          }
          for (const s of ['main h1', '.page-head__right', '.page-back', '.bottomnav', '.topbar']) {
            const e = document.querySelector(s)
            if (e) rects[s] = e.getBoundingClientRect()
          }
          const overlap = (a?: DOMRect, b?: DOMRect) => !!a && !!b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
          if (overlap(rects['main h1'], rects['.page-head__right'])) out.push('the h1 overlaps the action / Desfazer')
          if (overlap(rects['main h1'], rects['.page-back'])) out.push('the h1 overlaps the back link')
          const nav = rects['.bottomnav']
          if (!nav) out.push('no bottom navigation')
          else if (Math.round(nav.bottom) !== innerHeight || Math.round(nav.width) !== innerWidth) out.push('the bottom navigation is not at the bottom, full width')
          // the sections slide inside their list: never wider than the header
          const sub = document.querySelector('main > .page-head .subnav')
          if (sub && sub.getBoundingClientRect().right > innerWidth + 1) out.push('the sections run past the window')
          return out
        }, SHELL)
        problems.push(...found.map((f) => `${w}px #${route}: ${f}`))
      }
    }
    expect(problems).toEqual([])
  })

  test('the five pages at the bottom, the current one marked; no pages in the top bar', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 390, height: 760 })
    await open(page, workspace.id, 'receitas')
    const navs = page.getByRole('navigation', { name: 'Páginas' })
    await expect(navs).toHaveCount(1)
    await expect(navs).toHaveClass(/bottomnav/)
    await expect(navs.getByRole('link')).toHaveText(['Visão geral', 'Despesas', 'Receitas', 'Contas', 'Planear'])
    await expect(navs.getByRole('link', { name: 'Receitas' })).toHaveAttribute('aria-current', 'page')
    await navs.getByRole('link', { name: 'Contas' }).tap()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Contas/)
    await expect(navs.getByRole('link', { name: 'Contas' })).toHaveAttribute('aria-current', 'page')
    // the page's animation ends first: Chrome aborts one that is just starting when the window changes size, and that is
    // an uncaught error (seen here on a page that draws fast; nothing of the app runs at that moment)
    await page.evaluate(() => (document as Document & { activeViewTransition?: { finished: Promise<void> } | null }).activeViewTransition?.finished)
    // 768 px is the tablet: the pages go back to the top bar
    await page.setViewportSize({ width: 768, height: 1024 })
    await expect(page.locator('.topbar').getByRole('navigation', { name: 'Páginas' })).toBeVisible()
    await expect(page.locator('.bottomnav')).toHaveCount(0)
  })

  test('the folder popover has the freshness and «Ler o ficheiro outra vez» (D3); it fits the window', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 360, height: 760 })
    await open(page, workspace.id, 'despesas')
    await expect(page.locator('main [data-slot=refresh]')).toHaveCount(0)
    await page.locator('.topbar .storage-pill').tap()
    const pop = page.locator('.storage-popover:popover-open')
    await expect(pop.getByText(/ficheiro lido/)).toBeVisible()
    await expect(pop.getByRole('button', { name: 'Ler o ficheiro outra vez' })).toBeVisible()
    const box = (await pop.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(360)
  })

  test('Tab never leaves the focus under the top bar or the bottom bar (WCAG 2.4.11)', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 390, height: 640 })
    await open(page, workspace.id, 'definicoes/categorias')
    const hidden: string[] = []
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab')
      const h = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null
        if (!el || el === document.body || el.closest('.topbar, .bottomnav')) return null
        // entirely hidden: whatever shows at its centre (or at the middle of its visible part) is one of the bars
        const r = el.getBoundingClientRect()
        const y = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1)
        const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1)
        const at = document.elementFromPoint(x, y)
        const offscreen = r.bottom <= 0 || r.top >= innerHeight
        return offscreen || (at && !el.contains(at) && at.closest('.topbar, .bottomnav'))
          ? `${el.tagName.toLowerCase()} «${(el.textContent ?? '').trim().slice(0, 20)}»` : null
      })
      if (h) hidden.push(h)
    }
    expect(hidden).toEqual([])
  })
})
