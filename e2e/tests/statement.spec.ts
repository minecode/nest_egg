/**
 * «Importar extrato», the review in one list (#327): a long description is readable and stays in its column, and
 * movements are added all at once, with no category, then categorised from «Por completar». A movement can also be money
 * moved to or from an account, or a salary (#335). The statement can be of any account (#344).
 * The statement read is a sample (fixtures/statement.ts); everything saved goes through the real engine.
 */
import type { Page } from '@playwright/test'
import { API_URL } from '../fixtures/paths'
import { ACCOUNT_SAMPLE, STATEMENT_SAMPLE } from '../fixtures/statement'
import { expect, test } from '../fixtures/test'

const LONG = 'Compra Exemplo 03.11.2026 10:15 LOJA DE EXEMPLO COM UM NOME MESMO MUITO COMPRIDO E O TEXTO TODO DO BANCO REFERENCIAEXEMPLOSEMESPACOS0123456789012345678901234567890123456789'
const sample = { ...STATEMENT_SAMPLE, transactions: STATEMENT_SAMPLE.transactions.map((t) => (t.id === 2 ? { ...t, description: LONG } : t)) }

async function review(page: Page, ws: string, answer: object = sample, account?: string) {
  await page.route((url) => url.pathname.endsWith('/statement'), (r) => r.fulfill({ json: answer }))
  await page.goto(`/?ws=${ws}#extrato`)
  if (account) await page.getByLabel('Conta do extrato').selectOption({ label: account })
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
      await expect(page.getByRole('button', { name: 'Adicionar 2 movimentos' })).toBeInViewport({ ratio: 1 })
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
  await page.getByRole('checkbox', { name: 'Selecionar todos os movimentos (5)' }).check()
  await page.getByRole('combobox', { name: /^Categoria ou conta de COMPRA 1234/ }).selectOption({ label: 'Sem categoria' })
  await page.getByRole('combobox', { name: /^Mês de Compra Exemplo/ }).selectOption({ label: 'out' })
  await page.getByRole('button', { name: 'Adicionar 5 movimentos' }).click()
  await expect(page.getByText(/^3 despesas e 1 receita do extrato adicionadas\. 1 vencimento ficou como recebido\. 4 ficaram sem categoria: estão em «Por completar» de 2026\./)).toBeVisible()
  expect(await amounts('Sem categoria')).toEqual([45.3, 1260])
  expect((await workspace.backups()).length, 'expenses, income, salary and the new category: one save').toBe(before.length + 1)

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

test('money moved to an account and a detected salary: one save, in Contas and Receitas, then edited from the statement', async ({ page, workspace }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.clock.setFixedTime(new Date('2026-12-03T10:00:00'))
  type Entry = { row: number; amount: number; note: string | null; source: { kind: string; name: string | null } | null; target: { kind: string; name: string | null } }
  const entries = async () => (await (await page.request.get(`${API_URL}/api/w/${workspace.id}/accounts`)).json()).entries as Entry[]
  const income = async () => JSON.stringify(await (await page.request.get(`${API_URL}/api/w/${workspace.id}/income/2026`)).json())
  const had = (await entries()).length, before = await workspace.backups()
  await review(page, workspace.id)

  await page.getByRole('combobox', { name: /^Categoria ou conta de Compra Exemplo/ }).selectOption({ label: 'Poupanças' })
  await expect(page.getByText('Da conta principal para «Poupanças». Não conta como despesa.')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Adicionar ORDENADO DE EXEMPLO' })).toBeChecked()  // detected: nothing to choose
  await expect(page.getByText(/^O vencimento de Ana em nov 2026 passa de .* e fica como recebido\./)).toBeVisible()
  await page.getByRole('checkbox', { name: /^Adicionar COMPRA 1234/ }).uncheck()
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/stmt-dest.png`, fullPage: true, animations: 'disabled' })

  // the next reading finds it in Contas
  await page.route((url) => url.pathname.endsWith('/statement'), async (r) => {
    const entry = (await entries()).find((e) => e.amount === 4.1)
    await r.fulfill({ json: { ...sample, transactions: sample.transactions.map((t) => (t.id === 2
      ? { ...t, hint: undefined, status: 'registada', confidence: 'alta', match: { year: 2026, month: 11, kind: 'conta', amount: 4.1, note: entry!.note, entry } } : t)) } })
  })
  await page.getByRole('button', { name: 'Adicionar 2 movimentos' }).click()
  await expect(page.getByText(/^1 movimento entre contas do extrato adicionado\. 1 vencimento ficou como recebido\./)).toBeVisible()
  expect((await workspace.backups()).length, 'one save').toBe(before.length + 1)
  expect(await income()).toContain('2612.4')
  const now = await entries()
  expect(now).toHaveLength(had + 1)
  expect(now.find((e) => e.amount === 4.1)).toMatchObject({ source: { kind: 'main' }, target: { kind: 'account', name: 'Poupanças' }, note: expect.stringMatching(/^04\/11 Compra Exemplo/) })

  const row = page.getByRole('table', { name: 'Débitos' }).getByRole('row').filter({ hasText: LONG })
  await expect(row).toContainText('Poupanças · nov 2026')
  await row.getByRole('button', { name: /^Editar/ }).click()
  await row.getByRole('combobox', { name: /^Conta de/ }).selectOption({ label: 'Investimentos' })
  await row.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('Movimento atualizado.')).toBeVisible()
  expect((await entries()).find((e) => e.amount === 4.1)!.target.name).toBe('Investimentos')
  await page.goto(`/?ws=${workspace.id}#contas`)
  await expect(page.getByRole('row').filter({ hasText: '4,10' }).filter({ hasText: 'Investimentos' }).first()).toBeVisible()
})

test('the statement of another account: each movement moves the right balances, in one save', async ({ page, workspace, axeCheck }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.clock.setFixedTime(new Date('2026-12-03T10:00:00'))
  type Point = { year: number; month: number; saldo: number }
  const nov = (points: Point[]) => points.find((p) => p.year === 2026 && p.month === 11)!.saldo
  const balances = async () => {
    const acc = await (await page.request.get(`${API_URL}/api/w/${workspace.id}/accounts`)).json() as { main: Point[]; balances: Record<string, Point[]> }
    return { main: nov(acc.main), savings: nov(acc.balances['Poupanças']), invested: nov(acc.balances['Investimentos']) }
  }
  const was = await balances(), before = await workspace.backups()
  let asked = ''
  page.on('request', (r) => { if (r.url().endsWith('/statement')) asked = r.postData() ?? '' })
  await review(page, workspace.id, ACCOUNT_SAMPLE, 'Poupanças')
  expect(asked).toContain('name="account"')
  await expect(page.getByRole('heading', { name: 'Extrato de novembro de 2026 · Poupanças' })).toBeVisible()
  await expect(page.getByLabel('Conta do extrato')).toBeDisabled()

  await page.getByRole('combobox', { name: 'Destino ou categoria de LOJA DE EXEMPLO PAGA PELA POUPANCA' }).selectOption({ label: 'Supermercados' })
  await page.getByRole('combobox', { name: 'Destino ou categoria de ORDEM DE EXEMPLO' }).selectOption({ label: 'Investimentos' })
  await page.getByRole('combobox', { name: 'Origem de TRANSFERENCIA DE EXEMPLO' }).selectOption({ label: 'Conta principal' })
  await page.getByRole('combobox', { name: 'Origem de JUROS DE EXEMPLO' }).selectOption({ label: 'Rendimento' })
  await page.getByRole('checkbox', { name: 'Selecionar todos os movimentos (5)' }).check()
  await expect(page.getByText('1 despesa, 3 movimentos e 1 rendimento')).toBeVisible()
  await axeCheck(page, 'the statement of another account')
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/stmt-account.png`, fullPage: true, animations: 'disabled' })
  await page.getByRole('button', { name: 'Adicionar 5 movimentos' }).click()
  await expect(page.getByText('1 despesa, 3 movimentos e 1 rendimento do extrato de «Poupanças» adicionados.')).toBeVisible()
  expect((await workspace.backups()).length, 'one save').toBe(before.length + 1)

  const now = await balances(), moved = (k: keyof typeof was) => Math.round((now[k] - was[k]) * 100) / 100
  expect(moved('savings')).toBe(83.4)  // −35,20 − 61,70 + 84,30 + 92,60 + 3,40
  expect(moved('invested')).toBe(61.7)
  expect(moved('main')).toBe(-92.6)  // the purchase was paid by the other account
  await page.goto(`/?ws=${workspace.id}#contas`)
  await expect(page.getByRole('row').filter({ hasText: '84,30' }).filter({ hasText: 'Fora das contas' }).first()).toBeVisible()
})
