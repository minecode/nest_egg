/**
 * Smoke over the main pages: each renders, the axe check finds no serious/critical violation, and
 * the auto guards (allow-list, CSP in the prod project, page errors) stay clean while navigating.
 * Pages run in both themes (forced through the per-device preference); axe contrast differs per theme.
 */
import { expect, test } from '../fixtures/test'

const PAGES: [hash: string, heading: RegExp][] = [
  ['#dashboard', /Visão geral/],
  ['#despesas', /Despesas/],
  ['#receitas', /Receitas/],
  ['#contas', /Contas/],
  ['#planear', /Planear/],
  ['#extrato', /Importar extrato/],
  ['#planear/simular', /Planear/],
  ['#planear/autonomia', /Planear/],
  ['#definicoes', /Definições/],
]

for (const theme of ['light', 'dark'] as const) {
  for (const [hash, heading] of PAGES) {
    const label = (theme === 'light' ? hash.slice(1) : `${hash.slice(1)}-dark`).replace('/', '-')
    test(`page ${hash} (${theme}) renders and passes the axe smoke check`, async ({ page, workspace, axeCheck }) => {
      await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
      await page.goto(`/?ws=${workspace.id}${hash}`)
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await page.waitForLoadState('networkidle')
      await expect(page.locator('[role=alert]')).toHaveCount(0)
      await axeCheck(page, label)
    })
  }
}

test('add-expense dialog passes the axe smoke check', async ({ page, workspace, axeCheck }) => {
  await page.goto(`/?ws=${workspace.id}#despesas`)
  await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Adicionar' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await axeCheck(page, 'dialog-adicionar')
})
