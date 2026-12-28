/**
 * Every page on a phone (#284, docs/design/telemovel/telemovel.md §6–§7, §9, §12), from 320 px, with touch:
 * - nothing scrolls sideways, runs past the window or is too small in the states below (fixtures/layout.ts); every
 *   page as it opens, at every size, is in responsive.spec.ts (#286);
 * - the tables read as lists or blocks: the category's name is there, the year's table shows a few months at a time;
 * - Contas edits one month at a time and saves everything typed in one commit, in the year where it was typed;
 * - «Importar extrato» is a block for each movement, with the action in view while the list scrolls.
 * Synthetic data only.
 */
import type { Page } from '@playwright/test'
import { layoutProblems, open, settled, TOUCH } from '../fixtures/layout'
import { API_URL } from '../fixtures/paths'
import { STATEMENT_SAMPLE } from '../fixtures/statement'
import { expect, test } from '../fixtures/test'

test.use({ hasTouch: true, isMobile: true })

const problems = (page: Page) => layoutProblems(page.locator('main'), { target: TOUCH })

test('Despesas: the name of every category is there; the whole year shows 2 or 3 months and turns the page', async ({ page, workspace }) => {
  for (const [width, months] of [[320, 2], [390, 2], [600, 3]] as const) {
    await page.setViewportSize({ width, height: 760 })
    await open(page, workspace.id, 'despesas/tabela')
    // regression (audit of #281): at 390 px the names had no width left
    const names = await page.locator('main .dash-desp__name').evaluateAll((els) => els.map((e) => ({
      text: e.textContent!.trim(), width: Math.round(e.getBoundingClientRect().width), cut: e.scrollWidth > e.clientWidth + 1,
    })))
    expect(names.length, `${width} px: categories`).toBeGreaterThan(8)
    expect(names.filter((n) => !n.text || n.width < 30 || n.cut), `${width} px: names without room`).toEqual([])

    await page.getByRole('radio', { name: 'Ano inteiro' }).click()
    await settled(page)
    const heads = page.locator('main thead th')
    await expect(heads).toHaveCount(months + 2)  // the category, the months and the year
    const first = await heads.nth(1).textContent()
    expect(await problems(page), `${width} px: Ano inteiro`).toEqual([])
    await page.getByRole('button', { name: /meses anteriores|meses seguintes/i, disabled: false }).first().click()
    await expect(heads.nth(1)).not.toHaveText(first!)
  }
})

test('a chart: tapping it shows the values, tapping outside hides them; its table is blocks that fit', async ({ page, workspace }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await open(page, workspace.id, 'dashboard/patrimonio')
  const plot = page.locator('main .chart-frame__plot').first()
  const tip = page.locator('main .recharts-tooltip-wrapper').first()
  await plot.scrollIntoViewIfNeeded()
  const box = (await plot.boundingBox())!
  await page.touchscreen.tap(box.x + box.width * 0.6, box.y + box.height * 0.5)
  await expect(tip).toBeVisible()
  const t = (await tip.boundingBox())!
  expect(t.x, 'tooltip: left').toBeGreaterThanOrEqual(-1)
  expect(t.x + t.width, 'tooltip: right').toBeLessThanOrEqual(321)
  await page.getByRole('heading', { level: 1 }).tap()
  await expect(tip).toBeHidden()

  await page.getByRole('button', { name: 'Ver como tabela' }).first().tap()
  await expect(page.locator('main .chart-frame__table').first().locator('table, .data-blocks')).toBeVisible()
  expect(await problems(page)).toEqual([])
})

test('Contas: one month at a time; several months and years are saved together, each where it was typed', async ({ page, workspace }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  await open(page, workspace.id, 'contas')
  const before = await workspace.backups()
  const field = (name: string) => page.getByRole('textbox', { name })
  const year = await page.getByRole('heading', { name: /^Movimentos de/ }).textContent().then((t) => Number(t!.match(/\d{4}/)![0]))
  // it opens in the current month: from there to December, whatever today is
  const shown = page.getByRole('group', { name: 'Mês dos movimentos' }).locator('[aria-live]')
  for (let i = 0; i < 11 && !(await shown.textContent())!.startsWith('Dezembro'); i++) await page.getByRole('button', { name: 'Mês seguinte' }).tap()
  await field('Reforço em Poupanças, dezembro').fill('321')
  await page.getByRole('button', { name: 'Mês anterior' }).tap()
  await field('Rendimento em Poupanças, novembro').fill('4,5')
  await page.getByRole('button', { name: 'Trocar o sinal: Rendimento em Poupanças, novembro' }).tap()
  await expect(field('Rendimento em Poupanças, novembro')).toHaveValue('-4,5')

  // the header's year changes with something to save: nothing is lost, and nothing goes to the other year
  await page.getByRole('button', { name: /Ano anterior/ }).tap()
  await expect(page.getByRole('heading', { name: `Movimentos de ${year - 1}` })).toBeVisible()
  const bar = page.getByRole('group', { name: 'Alterações por guardar' })
  await expect(bar).toContainText('2 alterações por guardar')
  const b = (await bar.boundingBox())!
  const nav = (await page.locator('nav.bottomnav').boundingBox())!
  expect(b.y + b.height, 'the bar is above the bottom navigation').toBeLessThanOrEqual(nav.y + 1)
  await bar.getByRole('button', { name: 'Guardar' }).tap()
  await expect(page.getByText('2 alterações guardadas')).toBeVisible()
  await expect(bar).toHaveCount(0)

  const saved = await (await page.request.get(`${API_URL}/api/w/${workspace.id}/accounts`)).json()
  const at = (y: number, m: number) => saved.balances['Poupanças'].find((p: { year: number; month: number }) => p.year === y && p.month === m)
  expect(at(year, 12).reforco).toBe(321)
  expect(at(year, 11).rendimento).toBe(-4.5)
  expect(at(year - 1, 12).reforco).not.toBe(321)
  expect((await workspace.backups()).length, 'one «Guardar», one save').toBe(before.length + 1)
})

for (const width of [320, 390]) {
  test(`Importar extrato at ${width} px: a block for each movement, the action in view`, async ({ page, workspace }) => {
    await page.setViewportSize({ width, height: 760 })
    await page.route((url) => url.pathname.endsWith('/statement'), (r) => r.fulfill({ json: STATEMENT_SAMPLE }))
    await open(page, workspace.id, 'extrato')
    await page.getByRole('radio', { name: 'Mensal' }).check()
    await page.getByLabel('Ano do extrato').selectOption('2026')
    await page.getByLabel('Mês do extrato').selectOption('11')
    await page.getByLabel('Extrato do banco (PDF)').setInputFiles({ name: 'extrato.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') })
    await page.getByRole('button', { name: 'Ler extrato' }).tap()
    const list = page.getByRole('list', { name: 'Movimentos do extrato' })
    await expect(list.getByRole('listitem')).toHaveCount(3)
    await page.getByText('Não registados (2)').tap()
    const show = page.getByRole('combobox', { name: 'Mostrar' })
    for (const view of ['registada', 'diferencas', 'receitas', 'todas', 'em_falta']) {
      await show.selectOption(view)
      expect(await problems(page), view).toEqual([])
    }
    // the first movement on screen, the rest of the list under the action
    await list.getByRole('listitem').first().evaluate((e) => e.scrollIntoView({ block: 'center' }))
    const add = (await page.getByRole('button', { name: /^Adicionar 1 despesa/ }).boundingBox())!
    expect(add.y + add.height, 'above the bottom navigation').toBeLessThanOrEqual(760 - 64)
    expect(add.y).toBeGreaterThan(0)
    await list.getByRole('combobox', { name: 'Categoria' }).nth(1).selectOption({ label: 'Viagens' })
    await expect(list.getByRole('checkbox', { name: /^Incluir: PORTAGENS/ })).toBeChecked()
    await expect(page.getByRole('button', { name: /^Adicionar 2 despesas/ })).toBeVisible()
  })
}

test('Definições: «Renomear» is there without a mouse, and the forms fit with a label on each field', async ({ page, workspace }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await open(page, workspace.id, 'definicoes/categorias')
  await expect(page.getByRole('button', { name: 'Renomear' }).first()).toHaveCSS('opacity', '1')
  await page.getByRole('button', { name: 'Renomear' }).nth(1).tap()
  await expect(page.getByRole('textbox', { name: 'Novo nome' })).toBeFocused()
  expect(await problems(page)).toEqual([])
  await open(page, workspace.id, 'definicoes/contas')
  await page.getByRole('button', { name: 'Editar' }).last().tap()
  for (const name of ['Nome da conta', 'Tipo', 'Saldo inicial', 'Nota']) await expect(page.locator('.inline-edit .field-label', { hasText: name })).toBeVisible()
  expect(await problems(page)).toEqual([])
})
