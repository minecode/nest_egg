/**
 * Smoke over the main pages: each renders, the axe check finds no serious/critical violation, and
 * the auto guards (allow-list, CSP in the prod project, page errors) stay clean while navigating.
 * Pages run in both themes (forced through the per-device preference); axe contrast differs per theme.
 */
import { API_URL } from '../fixtures/paths'
import { expect, test } from '../fixtures/test'

const PAGES: [hash: string, heading: RegExp][] = [
  ['#dashboard', /Visão geral/],
  ['#despesas', /Despesas/],
  ['#despesas/analise', /Despesas/],
  ['#despesas/analise/categorias', /Todas as categorias/],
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
    const label = (theme === 'light' ? hash.slice(1) : `${hash.slice(1)}-dark`).replaceAll('/', '-')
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

/** Planear › Autonomia with an emergency fund (#182): the card with its bar and the «fundo» tag on a source, and its
 *  dialog, in both themes. */
for (const theme of ['light', 'dark'] as const) {
  test(`#planear/autonomia with an emergency fund (${theme}), and its dialog, pass the axe smoke check`, async ({ page, request, workspace, axeCheck }) => {
    const res = await request.put(`${API_URL}/api/w/${workspace.id}/emergency-fund`, { data: { target: { kind: 'months', value: 6 }, source: { kind: 'savings' } } })
    expect(res.ok(), `set the emergency fund: HTTP ${res.status()}`).toBeTruthy()
    await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
    await page.goto(`/?ws=${workspace.id}#planear/autonomia`)
    const card = page.getByRole('region', { name: 'Fundo de emergência' })
    await expect(card.getByRole('button', { name: 'Editar fundo' })).toBeVisible()
    await expect(page.locator('.dash-autonomia__tag')).toHaveText('fundo')
    await page.waitForLoadState('networkidle')
    await expect(page.locator('[role=alert]')).toHaveCount(0)
    await axeCheck(page, `planear-autonomia-fundo${theme === 'dark' ? '-dark' : ''}`)
    await card.getByRole('button', { name: 'Editar fundo' }).click()
    await expect(page.getByRole('dialog', { name: 'Editar fundo de emergência' })).toBeVisible()
    await axeCheck(page, `dialog-fundo-emergencia${theme === 'dark' ? '-dark' : ''}`)
  })
}
