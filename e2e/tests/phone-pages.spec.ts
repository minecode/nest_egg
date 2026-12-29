/**
 * Every page on a phone (#284, docs/design/telemovel/telemovel.md §6–§7, §9, §12), from 320 px, with touch:
 * - nothing scrolls sideways, runs past the window or is too small in the states below (fixtures/layout.ts); every
 *   page as it opens, at every size, is in responsive.spec.ts (#286);
 * - the tables read as lists or blocks: the category's name is there, the year's table shows a few months at a time;
 * - Contas lists the movements, adds one repeated over the months in one commit, and shows the totals one month at a time;
 * - «Importar extrato» is a block for each movement, with the action in view while the list scrolls.
 * Synthetic data only.
 */
import type { Page } from '@playwright/test'
import { layoutProblems, open, settled, TOUCH } from '../fixtures/layout'
import { API_URL } from '../fixtures/paths'
import { ACCOUNT_SAMPLE, STATEMENT_SAMPLE } from '../fixtures/statement'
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

test('a tap made while a page gives way to another is not lost (MOB-13, #341)', async ({ page, workspace }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 390, height: 760 })
  await open(page, workspace.id, 'dashboard')
  const nav = page.getByRole('navigation', { name: 'Páginas' })
  const next = (await nav.getByRole('link', { name: 'Receitas' }).boundingBox())!
  // the page transition, held as soon as it moves, so that the tap always lands in the middle of it
  await page.evaluate(() => {
    const moving = () => document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition'))
    Object.assign(window, { __held: new Promise<number>((resolve) => {
      const look = () => {
        const all = moving()
        if (!all.length) return requestAnimationFrame(look)
        all.forEach((a) => a.pause())
        resolve(all.length)
      }
      look()
    }), __release: () => moving().forEach((a) => a.finish()) })
  })
  await nav.getByRole('link', { name: 'Despesas' }).tap()
  expect(await page.evaluate(() => (window as any).__held), 'the page transition').toBeGreaterThan(0)
  await page.touchscreen.tap(next.x + next.width / 2, next.y + next.height / 2)
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#receitas')
  await page.evaluate(() => (window as any).__release())
  await expect(page.getByRole('heading', { level: 1, name: /Receitas/ })).toBeVisible()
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

/** The message of what was just saved, over the bottom of the page for some seconds: closed, it covers no button. */
async function closeToast(page: Page) {
  await page.locator('.ui-toast').getByRole('button', { name: 'Fechar' }).tap()
  await expect(page.locator('.ui-toast')).toHaveCount(0)
}

test('Contas: a movement repeated over the months is one save, shown in the list and in the totals', async ({ page, workspace }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await open(page, workspace.id, 'contas')
  const read = async () => (await page.request.get(`${API_URL}/api/w/${workspace.id}/accounts`)).json()
  const [before, copies] = [await read(), (await workspace.backups()).length]
  const [year, month] = (before.today as string).split('-').map(Number)
  await page.getByRole('button', { name: '+ Movimento' }).tap()
  const dialog = page.getByRole('dialog', { name: 'Novo movimento' })
  await dialog.getByRole('combobox', { name: 'Para', exact: true }).selectOption('Poupanças')
  await dialog.getByRole('combobox', { name: `Mês (${year})` }).selectOption('outubro')
  await dialog.getByLabel('Valor em euros').fill('321,5')
  await dialog.getByLabel('Nota (opcional)').fill('Plano novo')
  await dialog.getByLabel('Repetir nos meses seguintes').check()
  expect(await problems(page)).toEqual([])
  await dialog.getByRole('button', { name: 'Adicionar' }).tap()
  await expect(dialog).toBeHidden()
  await closeToast(page)

  await page.getByRole('combobox', { name: 'Mês', exact: true }).selectOption('novembro')
  const row = page.getByRole('region', { name: `Novembro de ${year}` }).getByRole('listitem').filter({ hasText: 'Plano novo' })
  await expect(row).toContainText(/Conta principal.*Poupanças.*321,50/)
  expect(await problems(page)).toEqual([])
  const after = await read()
  const at = (d: typeof before, m: number) => d.balances['Poupanças'].find((p: { year: number; month: number }) => p.year === year && p.month === m)
  for (const m of [10, 11, 12]) expect(at(after, m).entradas - at(before, m).entradas, `month ${m}`).toBeCloseTo(321.5)
  expect((await workspace.backups()).length, 'one «Adicionar», one save').toBe(copies + 1)

  // the totals: one month at a time, this month first, and the way back to its movements
  await expect(page.getByRole('group', { name: 'Mês dos totais' }).locator('[aria-live]')).toHaveText(new RegExp(String(year)))
  await page.getByRole('button', { name: /^Ver movimentos de / }).tap()
  await expect(page.getByRole('combobox', { name: 'Mês', exact: true })).toHaveValue(String(month))
  await expect(page.getByRole('heading', { name: `Movimentos de ${year}` })).toBeFocused()

  // changed, then deleted
  await page.getByRole('combobox', { name: 'Mês', exact: true }).selectOption('novembro')
  await row.getByRole('button', { name: /^Editar/ }).tap()
  const edit = page.getByRole('dialog', { name: 'Editar movimento' })
  await edit.getByLabel('Valor em euros').fill('20')
  await edit.getByRole('button', { name: 'Guardar' }).tap()
  await expect(row).toContainText('20,00')
  await closeToast(page)
  await row.getByRole('button', { name: /^Apagar/ }).tap()
  await page.getByRole('button', { name: 'Apagar movimento' }).tap()
  await expect(row).toHaveCount(0)
})

test('a negative amount without a minus key: the «±» of the field, with the keyboard still open (#328)', async ({ page, workspace }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  const total = async () => {
    const { today } = await (await page.request.get(`${API_URL}/api/w/${workspace.id}/meta`)).json()
    const { rows } = await (await page.request.get(`${API_URL}/api/w/${workspace.id}/expenses/${(today as string).slice(0, 4)}`)).json()
    return rows.find((r: { category: string }) => r.category === 'Supermercados').total as number
  }
  const before = await total()
  await open(page, workspace.id, 'despesas')
  await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).tap()
  const dialog = page.getByRole('dialog', { name: 'Adicionar', exact: true })
  await dialog.getByRole('combobox', { name: 'Categoria' }).selectOption({ label: 'Supermercados' })
  const amount = dialog.getByRole('textbox', { name: 'Valor (€)' })
  const sign = dialog.getByRole('button', { name: 'Trocar o sinal: Valor (€)' })
  // a refund, the sign first: the button puts the person in the field
  await sign.tap()
  await expect(amount).toBeFocused()
  await page.keyboard.type('20')
  await expect(amount).toHaveValue('-20')
  // and after the amount: the field never loses the focus, so the keyboard does not close
  await amount.evaluate((el) => el.addEventListener('blur', () => { el.dataset.left = 'yes' }))
  await sign.tap()
  await expect(amount).toHaveValue('20')
  await sign.tap()
  await expect(amount).toHaveValue('-20')
  await expect(amount).not.toHaveAttribute('data-left')
  await dialog.locator('.form-actions button[type=submit]').first().tap()
  await expect(dialog).toBeHidden()
  expect(await total() - before).toBeCloseTo(-20)

  // the formatted field (NumberField): the balance of the main account
  await open(page, workspace.id, 'definicoes/contas')
  await page.getByRole('button', { name: 'Editar o saldo inicial da conta principal' }).tap()
  const opening = page.getByRole('dialog', { name: 'Saldo inicial da conta principal' })
  const balance = opening.getByRole('textbox', { name: /^Saldo no início de / })
  const text = await balance.inputValue()
  await opening.getByRole('button', { name: /^Trocar o sinal: Saldo no início de / }).tap()
  await expect(balance).toHaveValue(`-${text}`)
  await opening.getByRole('button', { name: 'Guardar' }).tap()
  await expect(opening).toBeHidden()
  await expect(page.getByRole('main').getByText(new RegExp(`Saldo no início de .*-${text}`))).toBeVisible()
})

test.describe('with a mouse', () => {
  test.use({ hasTouch: false, isMobile: false })
  test('there is no «±»: the keyboard has a minus key, and the field has its whole width (#328)', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await open(page, workspace.id, 'despesas')
    await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Adicionar', exact: true })
    await expect(dialog.getByRole('button', { name: /^Trocar o sinal/ })).toHaveCount(0)
    const [amount, note] = [dialog.getByRole('textbox', { name: 'Valor (€)' }), dialog.getByRole('textbox', { name: /^Nota/ })]
    // offsetWidth: the dialog still grows while it opens, and two boxes measured one after the other would differ
    const width = (field: typeof amount) => field.evaluate((e) => (e as HTMLElement).offsetWidth)
    expect(await width(amount)).toBe(await width(note))
  })
})

test('Importar extrato at 320 px: the statement of another account, with what each choice does', async ({ page, workspace }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  const entry = { type: 'movimento', year: 2026, month: 11, amount: 92.6, source: { kind: 'account', name: 'Investimentos' }, target: { kind: 'outside', name: null }, note: '19/11 ordem', income: null, row: 5, editable: true, fixed_note: false }
  const already = { entry, text: 'Já há um movimento igual em «Investimentos», de 19/11, que foi para fora das contas.' }
  await page.route((url) => url.pathname.endsWith('/statement'), (r) => r.fulfill({ json: { ...ACCOUNT_SAMPLE, transactions: ACCOUNT_SAMPLE.transactions.map((t) => (t.id === 3 ? { ...t, already } : t)) } }))
  await open(page, workspace.id, 'extrato')
  await page.getByLabel('Conta do extrato').selectOption({ label: 'Poupanças' })
  await page.getByRole('radio', { name: 'Mensal' }).check()
  await page.getByLabel('Ano do extrato').selectOption('2026')
  await page.getByLabel('Mês do extrato').selectOption('11')
  expect(await problems(page), 'the form').toEqual([])
  await page.getByLabel('Extrato do banco (PDF)').setInputFiles({ name: 'extrato.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') })
  await page.getByRole('button', { name: 'Ler extrato' }).tap()
  const debits = page.getByRole('list', { name: 'Débitos' }), credits = page.getByRole('list', { name: 'Créditos' })
  await expect(credits.getByRole('listitem')).toHaveCount(3)
  await debits.getByRole('combobox', { name: 'Destino ou categoria de LOJA DE EXEMPLO PAGA PELA POUPANCA' }).selectOption({ label: 'Supermercados' })
  await expect(debits.getByText('Despesa paga por «Poupanças». O saldo da conta principal não muda.')).toBeVisible()
  await credits.getByRole('combobox', { name: 'Origem de JUROS DE EXEMPLO' }).selectOption({ label: 'Rendimento' })
  await credits.getByRole('listitem').first().evaluate((e) => e.scrollIntoView({ block: 'center' }))
  await expect(page.getByRole('button', { name: 'Adicionar 2 movimentos' })).toBeInViewport({ ratio: 1 })
  await expect(credits.getByRole('button', { name: 'É o mesmo movimento: TRANSFERENCIA DE EXEMPLO' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Selecionar todos os movimentos (4)' })).toBeVisible()
  expect(await problems(page), 'the list').toEqual([])
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/stmt-account-320.png`, fullPage: true, animations: 'disabled' })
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
    const debits = page.getByRole('list', { name: 'Débitos' }), credits = page.getByRole('list', { name: 'Créditos' })
    await expect(debits.getByRole('listitem')).toHaveCount(7)
    await expect(credits.getByRole('listitem')).toHaveCount(3)
    await page.getByText('Não registados (2)').tap()
    await page.getByText(/^Registadas, mas não aparecem neste extrato/).tap()
    expect(await problems(page)).toEqual([])
    // the first movement on screen, the rest of the list under the action
    await debits.getByRole('listitem').first().evaluate((e) => e.scrollIntoView({ block: 'center' }))
    const add = (await page.getByRole('button', { name: 'Adicionar 2 movimentos' }).boundingBox())!
    expect(add.y + add.height, 'above the bottom navigation').toBeLessThanOrEqual(760 - 64)
    expect(add.y).toBeGreaterThan(0)
    await debits.getByRole('combobox', { name: 'Categoria ou conta de PORTAGENS/AUTOESTRADA-DE-EXEMPLO-SEM-ESPACOS-123456' }).selectOption({ label: 'Viagens' })
    await expect(debits.getByRole('checkbox', { name: /^Incluir: PORTAGENS/ })).toBeChecked()
    await expect(page.getByRole('button', { name: 'Adicionar 3 movimentos' })).toBeVisible()
    await page.getByRole('checkbox', { name: 'Selecionar todos os movimentos (5)' }).tap()
    await expect(page.getByRole('button', { name: 'Adicionar 5 movimentos' })).toBeVisible()
    // money that came from an account, and one salary chosen twice: what is said about each still fits
    await credits.getByRole('combobox', { name: /vencimento de TRANSFERENCIA/ }).selectOption({ label: 'Poupanças' })
    await expect(credits.getByText('De «Poupanças» para a conta principal. Não conta como receita.')).toBeVisible()
    await credits.getByRole('combobox', { name: /vencimento de TRANSFERENCIA/ }).selectOption({ label: 'Vencimento de Ana' })
    await expect(page.getByText('Há mais do que um movimento para o mesmo vencimento. Deixa só um.')).toBeVisible()
    expect(await problems(page), 'the same salary twice').toEqual([])
    // a recorded movement: locked, then its fields
    await debits.getByRole('button', { name: 'Editar FARMACIA DE EXEMPLO' }).tap()
    await expect(debits.getByRole('combobox', { name: 'Categoria de FARMACIA DE EXEMPLO' })).toBeFocused()
    expect(await problems(page), 'editing').toEqual([])
    await debits.getByRole('button', { name: 'Editar TRANSFERENCIA PROGRAMADA DE EXEMPLO' }).tap()
    await expect(debits.getByRole('combobox', { name: 'Conta de TRANSFERENCIA PROGRAMADA DE EXEMPLO' })).toBeFocused()
    expect(await problems(page), 'editing a movement between accounts').toEqual([])
  })
}

test('Definições: each section keeps the width of its name, and the current one is in view (MOB-14, #359)', async ({ page, workspace }) => {
  for (const width of [320, 390, 600]) {
    await page.setViewportSize({ width, height: 760 })
    for (const [sub, name] of [['categorias', 'Categorias'], ['contas', 'Contas e poupança'], ['pessoas', 'Pessoas'], ['projecao', 'Projeção'], ['aparencia', 'Aparência']]) {
      await open(page, workspace.id, `definicoes/${sub}`)
      const list = page.getByRole('navigation', { name: 'Secções de Definições' })
      await expect(list.getByRole('link', { name })).toHaveAttribute('aria-current', 'page')
      // regression: the links shrank to the touch target and their names were drawn over each other
      expect(await layoutProblems(list, { target: TOUCH }), `${width} px, ${name}`).toEqual([])
      // the edge that fades because there is more on that side (24 px) is not «in view»
      await expect.poll(() => list.evaluate((el) => {
        const box = el.getBoundingClientRect(), cur = el.querySelector('[aria-current=page] .subnav-label')!.getBoundingClientRect()
        const more = el.dataset.more ?? ''
        return { start: cur.left >= box.left + (more.includes('start') ? 24 : 0) - 1, end: cur.right <= box.right - (more.includes('end') ? 24 : 0) + 1 }
      }), `${width} px, ${name}: the current section`).toEqual({ start: true, end: true })
    }
  }
})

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
