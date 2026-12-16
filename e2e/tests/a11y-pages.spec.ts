/**
 * Smoke over the main pages: each renders, the axe check finds no serious/critical violation, and
 * the auto guards (allow-list, CSP in the prod project, page errors) stay clean while navigating.
 */
import { expect, test } from '../fixtures/test'

const PAGES: [hash: string, heading: RegExp][] = [
  ['#dashboard', /Visão geral/],
  ['#despesas', /Despesas/],
  ['#receitas', /Receitas/],
  ['#contas', /Contas/],
  ['#objetivos', /Objetivos/],
  ['#definicoes', /Definições/],
]

for (const [hash, heading] of PAGES) {
  test(`page ${hash} renders and passes the axe smoke check`, async ({ page, workspace, axeCheck }) => {
    await page.goto(`/?ws=${workspace.id}${hash}`)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expect(page.locator('[role=alert]')).toHaveCount(0)
    await axeCheck(page, hash.slice(1))
  })
}

test('add-expense dialog passes the axe smoke check', async ({ page, workspace, axeCheck }) => {
  await page.goto(`/?ws=${workspace.id}#despesas`)
  await page.getByRole('main').getByRole('button', { name: 'Despesa', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Adicionar' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await axeCheck(page, 'dialog-adicionar')
})
