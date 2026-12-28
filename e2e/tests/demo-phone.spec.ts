/**
 * One whole flow on a phone, in the demo, with taps only (#286, telemovel.md §12): add an expense, see it, undo it.
 * The target architecture, as in worker-mode.spec.ts: the built app, the engine in the browser, no server, the
 * example data that ships with the build. Runs only in the `worker` project.
 */
import { expect, test } from '../fixtures/test'

const BOOT_MS = 90_000 // Pyodide downloads and starts once per page

test.describe.configure({ timeout: 180_000 })
test.use({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true })

test('the demo on a phone: add an expense and undo it, with taps only', async ({ page }) => {
  await page.goto('/?demo#dashboard')
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible({ timeout: BOOT_MS })
  // the first page arrives with a transition, and while the browser takes its snapshots (tens of ms) no tap reaches any
  // page: a person is not that fast, this test is. Taps during the animation itself: phone-pages.spec.ts (#341)
  await expect.poll(() => page.evaluate(() => document.documentElement.matches(':active-view-transition'))).toBe(false)
  await page.getByRole('navigation', { name: 'Páginas' }).getByRole('link', { name: 'Despesas' }).tap()
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()

  // the category's row in the month on screen: its name says the amount
  await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).tap()
  const dialog = page.getByRole('dialog', { name: 'Adicionar' })
  const category = dialog.getByRole('combobox', { name: /^Categoria/ })
  await expect(category).toBeEnabled()
  const name = await category.locator('option:checked').textContent().then((t) => t!.trim())
  const row = page.locator(`main .dash-desp__row[aria-label^="${name}, "]`)
  const before = await row.getAttribute('aria-label')
  await dialog.getByRole('textbox', { name: /^Valor/ }).tap()
  await dialog.getByRole('textbox', { name: /^Valor/ }).fill('12,34')
  await dialog.locator('.form-actions button[type=submit]').first().tap()
  await expect(dialog).toBeHidden()

  const toast = page.getByRole('status').filter({ hasText: 'Despesa de' })
  await expect(toast).toContainText('12,34')
  await expect(toast).toContainText(name)
  await expect(row).not.toHaveAttribute('aria-label', before!)
  await toast.getByRole('button', { name: 'Desfazer' }).tap()
  await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()
  await expect(row).toHaveAttribute('aria-label', before!)
})
