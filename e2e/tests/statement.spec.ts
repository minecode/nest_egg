/**
 * «Importar extrato», the review in one list (#327): a long description is readable and stays in its column, and
 * movements are added all at once, with no category, then categorised from «Por completar».
 * The statement read is a sample (fixtures/statement.ts); everything saved goes through the real engine.
 */
import type { Page } from '@playwright/test'
import { API_URL } from '../fixtures/paths'
import { STATEMENT_SAMPLE } from '../fixtures/statement'
import { expect, test } from '../fixtures/test'

const LONG = 'Compra Exemplo 03.11.2026 10:15 LOJA DE EXEMPLO COM UM NOME MESMO MUITO COMPRIDO E O TEXTO TODO DO BANCO REFERENCIAEXEMPLOSEMESPACOS0123456789012345678901234567890123456789'
const sample = { ...STATEMENT_SAMPLE, transactions: STATEMENT_SAMPLE.transactions.map((t) => (t.id === 2 ? { ...t, description: LONG } : t)) }

async function review(page: Page, ws: string) {
  await page.route((url) => url.pathname.endsWith('/statement'), (r) => r.fulfill({ json: sample }))
  await page.goto(`/?ws=${ws}#extrato`)
  await page.getByRole('radio', { name: 'Mensal' }).check()
  await page.getByLabel('Ano do extrato').selectOption('2026')
  await page.getByLabel('Mês do extrato').selectOption('11')
  await page.getByLabel('Extrato do banco (PDF)').setInputFiles({ name: 'extrato.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') })
  await page.getByRole('button', { name: 'Ler extrato' }).click()
  await expect(page.getByRole('heading', { name: 'Débitos' })).toBeVisible()
}

for (const theme of ['light', 'dark'] as const) {
  test(`the review (${theme}): long descriptions in their column, the action in view, no axe violation`, async ({ page, workspace, axeCheck }) => {
    await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
    await review(page, workspace.id)
    for (const width of [768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      const table = page.getByRole('table', { name: 'Débitos' })
      const cells = table.getByRole('row').filter({ hasText: LONG }).getByRole('cell')
      const [text, value, record] = await Promise.all([2, 3, 4].map(async (i) => (await cells.nth(i).boundingBox())!))
      const drawn = await cells.nth(2).evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right })
      expect(drawn, `${width}: the text ends before the value`).toBeLessThanOrEqual(value.x + 1)
      expect(text.width, `${width}: wide enough to read`).toBeGreaterThan(150)
      expect(value.x + value.width).toBeLessThanOrEqual(record.x + 1)
      const select = (await cells.nth(4).getByRole('combobox', { name: /^Categoria/ }).boundingBox())!
      expect(select.width, `${width}: the category can be read`).toBeGreaterThan(130)
      expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - document.documentElement.clientWidth), `${width}: sideways`).toBe(0)
      const wraps = await page.locator('.stmt-group .table-wrap').evaluateAll((es) => es.map((e) => e.scrollWidth - e.clientWidth))
      expect(Math.max(...wraps), `${width}: the table fits`).toBeLessThanOrEqual(0)
      await table.getByRole('row').nth(1).scrollIntoViewIfNeeded()
      await expect(page.getByRole('button', { name: /^Adicionar 1 movimento/ })).toBeInViewport({ ratio: 1 })
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/stmt-${theme}-${width}.png`, fullPage: true, animations: 'disabled' })
    }
    await page.getByRole('button', { name: 'Editar FARMACIA DE EXEMPLO' }).click()
    await axeCheck(page, `extrato-revisao${theme === 'dark' ? '-dark' : ''}`)
  })
}

test('select all, add with no category in one save, then categorise from «Por completar»', async ({ page, workspace }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.clock.setFixedTime(new Date('2026-12-03T10:00:00'))
  const detail = async () => (await (await page.request.get(`${API_URL}/api/w/${workspace.id}/expenses/2026`)).json()).rows as { section: string; category: string; months: Record<string, { items: { amount: number }[] | null }> }[]
  const amounts = async (category: string) => ((await detail()).find((r) => r.category === category)?.months['11']?.items ?? []).map((i) => i.amount)
  const before = await workspace.backups()
  await review(page, workspace.id)
  await page.getByRole('checkbox', { name: 'Selecionar todos os movimentos (4)' }).check()
  await page.getByRole('combobox', { name: /^Categoria de COMPRA 1234/ }).selectOption({ label: 'Sem categoria' })
  await page.getByRole('combobox', { name: /^Mês de Compra Exemplo/ }).selectOption({ label: 'out' })
  await page.getByRole('button', { name: 'Adicionar 4 movimentos' }).click()
  await expect(page.getByText(/^3 despesas e 1 receita do extrato adicionadas\. 4 ficaram sem categoria: estão em «Por completar» de 2026\./)).toBeVisible()
  expect(await amounts('Sem categoria')).toEqual([45.3, 1260])
  expect((await workspace.backups()).length, 'expenses, income and the new category: one save').toBe(before.length + 1)

  // each entry opens its own month, also the second one chosen in the same year
  for (const [entry, month] of [[/COMPRA 1234/, 'Novembro'], [/Compra Exemplo/, 'Outubro']] as const) {
    await page.getByRole('banner').getByRole('button', { name: /^Por completar/ }).click()
    await page.getByRole('dialog', { name: 'Por completar' }).getByRole('button', { name: entry }).click()
    const panel = page.getByRole('dialog', { name: `Sem categoria · ${month} de 2026` })
    await expect(panel).toBeVisible()
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/stmt-panel-${month}.png`, animations: 'disabled' })
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
  }
})
