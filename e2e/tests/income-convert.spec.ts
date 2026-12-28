import { layoutProblems, settled, TOUCH } from '../fixtures/layout'
import { API_URL } from '../fixtures/paths'
import { expect, test } from '../fixtures/test'

/** An income already recorded that becomes a movement between accounts or a salary (#348), on the synthetic workbook. */
type Entry = { amount: number; note: string | null; source: { kind: string; name: string | null } | null; target: { kind: string } }
type Slip = { month: number; person: string; liquido: number; recebido: boolean }

for (const width of [1280, 320]) test.describe(`${width} px`, () => {
  test.use(width < 768 ? { hasTouch: true, isMobile: true } : {})

  test(`Outras receitas: an income becomes a movement, one Desfazer, then a salary`, async ({ page, workspace, axeCheck }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.clock.setFixedTime(new Date('2026-12-03T10:00:00'))
    const get = async (path: string) => (await page.request.get(`${API_URL}/api/w/${workspace.id}/${path}`)).json()
    const movement = async () => ((await get('accounts')).entries as Entry[]).find((e) => e.note === 'Mesa')
    const slip = async () => ((await get('income/2026')).payslips as Slip[]).find((p) => p.month === 5 && p.person === 'Ana')!
    const saves = (await workspace.backups()).length, was = await slip()
    await page.goto(`/?ws=${workspace.id}#receitas/outras`)

    const open = async () => {
      await page.getByRole('button', { name: /^Mesa, / }).click()
      return page.getByRole('dialog', { name: 'Mesa' })
    }
    let panel = await open()
    const kind = panel.getByLabel('O que é')
    await kind.selectOption({ label: 'Poupanças' })
    await expect(panel.getByRole('status')).toHaveText('De «Poupanças» para a conta principal. Não conta como receita.')
    await settled(page)
    await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))  // it slides in
    if (width < 768) expect(await layoutProblems(panel, { target: TOUCH })).toEqual([])
    await axeCheck(page, `an income that is a movement, ${width} px`)
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/income-move-${width}.png`, animations: 'disabled' })
    await panel.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('A receita passou a ser um movimento com «Poupanças».')).toBeVisible()
    await expect(page.getByRole('button', { name: /^Mesa, / })).toHaveCount(0)
    expect(await movement()).toMatchObject({ amount: 135, source: { kind: 'account', name: 'Poupanças' }, target: { kind: 'main' } })
    expect((await workspace.backups()).length, 'one save').toBe(saves + 1)

    await page.getByRole('button', { name: /^Desfazer/ }).first().click()
    await expect(page.getByRole('button', { name: /^Mesa, / })).toBeVisible()
    expect(await movement()).toBeUndefined()

    panel = await open()
    await panel.getByLabel('O que é').selectOption({ label: 'Vencimento de Ana' })
    await expect(panel.getByRole('status')).toHaveText(/^O vencimento de Ana em mai 2026 passa de .* para 135,00\s€/)
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/income-salary-${width}.png`, animations: 'disabled' })
    await panel.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('A receita passou a ser o vencimento de Ana em mai 2026.')).toBeVisible()
    expect(was.liquido).not.toBe(135)
    expect(await slip()).toMatchObject({ liquido: 135, recebido: true })
  })
})
