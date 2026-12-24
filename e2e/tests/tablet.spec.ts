/**
 * Narrow desktop and tablet windows, 768–1100 px (#285): below the no-scroll matrix (painel.md §2, «best effort»
 * from 1024, cards stacked below), the app still reads in full.
 * - no text under 12 px;
 * - no target under 24 px (WCAG 2.5.8), except links inside a sentence (the exception for inline targets) and
 *   checkboxes, whose label is the target;
 * - the names in the cards (ring and runway legends, the month's movers, the income rows, the categories, the
 *   sources of the autonomy) are never cut, not even with «…».
 * Synthetic data only.
 */
import { expect, test } from '../fixtures/test'

const SIZES = [[768, 1024], [1024, 768], [1100, 700]] as const
const ROUTES = ['dashboard', 'dashboard/ano', 'dashboard/ano/comparar', 'despesas', 'despesas/analise', 'receitas',
  'contas', 'planear/objetivos', 'planear/autonomia', 'definicoes/categorias', 'definicoes/contas', 'definicoes/aparencia']
const NAMES = '.dash-ring__name, .dash-runway__name, .dash-movers__name, .dash-row__name, .dash-desp__name, .dash-autonomia__label'

test.describe('768–1100 px (#285): text, targets and names', () => {
  test('no text under 12 px, no target under 24 px, no name cut', async ({ page, workspace }) => {
    test.setTimeout(240_000)
    const problems: string[] = []
    for (const [w, h] of SIZES) {
      await page.setViewportSize({ width: w, height: h })
      for (const route of ROUTES) {
        await page.goto(`/?ws=${workspace.id}#${route}`)
        await page.reload()
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0)
        await page.evaluate(() => document.fonts.ready)
        const found = await page.evaluate((names) => {
          const out: string[] = []
          const label = (el: Element) => `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join('.')} «${(el.textContent ?? '').trim().slice(0, 24)}»`
          const shown = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden' }
          for (const el of document.querySelectorAll('main *, header *')) {
            if (!shown(el)) continue
            const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
            if (own && parseFloat(getComputedStyle(el).fontSize) < 12) out.push(`text ${getComputedStyle(el).fontSize}: ${label(el)}`)
            const target = el.matches('button, a[href], select, input:not([type=checkbox]):not([type=radio]):not([type=hidden])')
            const inline = el.closest('p, li') && el.matches('.dash-link') && !el.matches('.dash-movers__name')
            if (target && !inline) {
              const r = el.getBoundingClientRect()
              if (r.width < 24 || r.height < 24) out.push(`target ${Math.round(r.width)}×${Math.round(r.height)}: ${label(el)}`)
            }
          }
          for (const el of document.querySelectorAll<HTMLElement>(names)) {
            if (shown(el) && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) out.push(`name cut: ${label(el)}`)
          }
          return out
        }, NAMES)
        problems.push(...found.map((p) => `${w}×${h} #${route}: ${p}`))
      }
    }
    expect([...new Set(problems)]).toEqual([])
  })
})
