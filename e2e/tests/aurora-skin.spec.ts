/**
 * Redesign M1 (re-skin through aliases): what only a real browser can check.
 * - The app text is set in the self-hosted Plus Jakarta Sans, the face actually loads, and digits are
 *   tabular (money columns line up).
 * - The MVP names resolve to the Aurora tokens in both themes (aliases.css over light-dark()).
 * - Regression: the colour picker's default comes from a `var(--series-n)` alias; reading the custom
 *   property returns unresolved light-dark() text and the picker fell back to grey #888888.
 */
import { expect, test } from '../fixtures/test'

// tokens-proposta.md §1.1 and §1.5
const AURORA = {
  light: { bg: 'rgb(244, 245, 251)', text: 'rgb(21, 21, 43)', series1: '#5135d6' },
  dark: { bg: 'rgb(13, 14, 25)', text: 'rgb(237, 237, 248)', series1: '#9784fa' },
}

test('the app text uses Plus Jakarta Sans, loaded, with tabular digits', async ({ page, workspace }) => {
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible()
  const font = await page.evaluate(async () => {
    await document.fonts.ready
    const probe = (text: string) => {
      const s = document.createElement('span')
      s.textContent = text
      document.querySelector('main')!.append(s)
      const w = s.getBoundingClientRect().width
      s.remove()
      return w
    }
    return {
      family: getComputedStyle(document.querySelector('main')!).fontFamily,
      loaded: document.fonts.check('16px "Plus Jakarta Sans"') && [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Plus Jakarta Sans' && f.status === 'loaded'),
      ones: probe('1111111111'),
      eights: probe('8888888888'),
    }
  })
  expect(font.family).toMatch(/^"?Plus Jakarta Sans"?,/)
  expect(font.loaded).toBe(true)
  expect(font.ones).toBeCloseTo(font.eights, 1)
})

for (const theme of ['light', 'dark'] as const) {
  test(`old token names resolve to Aurora in the ${theme} theme, and the colour picker shows the series colour`, async ({ page, workspace }) => {
    await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
    await page.goto(`/?ws=${workspace.id}#definicoes/aparencia`)
    await expect(page.getByRole('heading', { name: 'Cores' })).toBeVisible()
    const body = await page.evaluate(() => {
      const cs = getComputedStyle(document.documentElement)
      return { bg: cs.backgroundColor, text: cs.color }
    })
    expect(body).toEqual({ bg: AURORA[theme].bg, text: AURORA[theme].text })
    // the first person takes series slot 1 (no colour saved in a fresh workspace)
    const picker = page.getByRole('main').locator('ul.color-chips input[type=color]').first()
    await expect(picker).toHaveValue(AURORA[theme].series1)
  })
}
