/**
 * Every page on a phone (#284, docs/design/telemovel/telemovel.md §6–§7, §9, §12), from 320 px, with touch:
 * - nothing scrolls sideways or runs past the window (only the list of sections slides), no text under 12 px,
 *   targets of 44 px (a link inside a sentence is exempt), charts with a height;
 * - the tables read as lists or blocks: the category's name is there, the year's table shows a few months at a time;
 * - Contas edits one month at a time and saves everything typed in one commit, in the year where it was typed;
 * - «Importar extrato» is a block for each movement, with the action in view while the list scrolls.
 * Synthetic data only.
 */
import type { Page } from '@playwright/test'
import { API_URL } from '../fixtures/paths'
import { STATEMENT_SAMPLE } from '../fixtures/statement'
import { expect, test } from '../fixtures/test'

const WIDTHS = [320, 360, 390, 600] as const
const ROUTES = ['dashboard/geral', 'dashboard/ano', 'dashboard/patrimonio', 'dashboard/ano/comparar', 'despesas/tabela', 'despesas/analise',
  'despesas/analise/categorias', 'receitas/resumo', 'receitas/vencimentos', 'receitas/outras', 'contas', 'planear/objetivos', 'planear/simular',
  'planear/autonomia', 'definicoes/categorias', 'definicoes/contas', 'definicoes/pessoas', 'definicoes/projecao', 'definicoes/aparencia', 'extrato']

test.use({ hasTouch: true, isMobile: true })

async function open(page: Page, ws: string, route: string) {
  await page.goto(`/?ws=${ws}#${route}`)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await settled(page)
}

/** The data is there: nothing busy, no «A carregar…», no list of options still to come. */
async function settled(page: Page) {
  await expect(page.locator('main :is([aria-busy="true"], .chart-frame__placeholder, select:not(:has(option)))')).toHaveCount(0)
  await expect(page.locator('main').getByText('A carregar…')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
}

/** What does not fit, or is too small to read or to touch, in the page as it is now. */
const problems = (page: Page) => page.evaluate(() => {
  const out: string[] = []
  const vw = document.documentElement.clientWidth
  const label = (e: Element) => `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 2).join('.')} «${(e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)}»`
  const clipped = (e: Element) => !!e.closest('.sr-only, [hidden]') || [e, e.parentElement].some((x) => x && getComputedStyle(x).clipPath.includes('inset(50%)'))
  const shown = (e: Element) => {
    const r = e.getBoundingClientRect()
    return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden' && !clipped(e)
  }
  if (document.scrollingElement!.scrollWidth > vw) out.push(`the page scrolls sideways: ${document.scrollingElement!.scrollWidth} > ${vw}`)
  for (const e of document.querySelectorAll('main *')) {
    if (!shown(e)) continue
    const r = e.getBoundingClientRect(), s = getComputedStyle(e)
    const sections = !!e.closest('.subnav')
    if (!sections && (r.left < -1 || r.right > vw + 1)) out.push(`past the window (${Math.round(r.left)}–${Math.round(r.right)}): ${label(e)}`)
    if (!sections && ['auto', 'scroll'].includes(s.overflowX) && e.scrollWidth > e.clientWidth + 1) out.push(`scrolls sideways: ${label(e)}`)
    if (parseFloat(s.fontSize) < 12 && [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) out.push(`text ${s.fontSize}: ${label(e)}`)
  }
  for (const e of document.querySelectorAll('main :is(button, a[href], select, summary, input:not([type=hidden]))')) {
    if (!shown(e)) continue
    if (e.matches('.dash-link, .notice > .link') && getComputedStyle(e.parentElement!).display !== 'flex') continue  // inside a sentence
    // the label of a checkbox, a radio or a colour is part of its target
    const target = e.matches('[type=checkbox], [type=radio], [type=color]') ? e.closest('label') ?? e : e
    const r = target.getBoundingClientRect()
    if (r.width < 43.5 || r.height < 43.5) out.push(`target ${Math.round(r.width)}×${Math.round(r.height)}: ${label(e)}`)
  }
  for (const e of document.querySelectorAll('main .chart-frame__plot:not([hidden])')) {
    if (e.getBoundingClientRect().height < 120) out.push(`chart ${Math.round(e.getBoundingClientRect().height)} px high`)
  }
  return [...new Set(out)].slice(0, 12)
})

for (const width of WIDTHS) {
  test(`every page fits at ${width} px`, async ({ page, workspace }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width, height: 760 })
    const found: string[] = []
    for (const route of ROUTES) {
      await open(page, workspace.id, route)
      found.push(...(await problems(page)).map((p) => `#${route}: ${p}`))
    }
    expect(found).toEqual([])
  })
}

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
    await page.getByRole('button', { name: /meses anteriores|meses seguintes/i }).first().click()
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
