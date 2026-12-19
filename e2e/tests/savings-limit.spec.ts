/**
 * The Disponível's limit (#216) in a real browser: an old workbook still moves money to savings on its own (the
 * synthetic workbook does); Definições › Contas asks before turning it off, keeps the past totals, writes one backup
 * and offers Desfazer; afterwards the limit is editable and the overview warns above it. Synthetic data only.
 */
import { API_URL } from '../fixtures/paths'
import { expect, test } from '../fixtures/test'

type Row = { year: number; month: number; total: number | null; savings: number | null }

test('turn off the automatic transfer: asks first, past totals kept, one backup, Desfazer; then the limit and the alert', async ({ page, request, workspace }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
  await page.setViewportSize({ width: 1280, height: 650 })
  const rule = async () => (await (await request.get(`${API_URL}/api/w/${workspace.id}/savings-rule`)).json()) as { legacy: boolean; limit: number | null; from: { year: number; month: number } }
  const rows = async () => ((await (await request.get(`${API_URL}/api/w/${workspace.id}/timeline`)).json()) as { rows: Row[] }).rows
  const { from } = await rule()
  const past = (rs: Row[]) => rs.filter((r) => r.year * 12 + r.month < from.year * 12 + from.month).map((r) => [r.year, r.month, r.total, r.savings])
  const before = await rows()
  const backups = (await workspace.backups()).length

  await page.goto(`/?ws=${workspace.id}#definicoes/contas`)
  const card = page.getByRole('region', { name: 'Limite do Disponível' })
  const limit = card.getByRole('textbox', { name: 'Limite' })
  await expect(limit).toBeDisabled()
  await expect(card.getByText(/^O teu ficheiro ainda passa dinheiro para a poupança sozinho/)).toBeVisible()

  // «Cancelar» writes nothing
  const off = card.getByRole('button', { name: 'Desligar passagem automática' })
  await off.click()
  let confirm = page.getByRole('alertdialog', { name: 'Desligar a passagem automática?' })
  await expect(confirm).toContainText(/ficam na poupança\./)
  await expect(confirm).toContainText('Podes desfazer logo a seguir.')
  await confirm.getByRole('button', { name: 'Cancelar' }).click()
  await expect(off).toBeFocused()
  expect((await workspace.backups()).length).toBe(backups)

  // confirm: one write, the past as it was
  await off.click()
  confirm = page.getByRole('alertdialog', { name: 'Desligar a passagem automática?' })
  await confirm.getByRole('button', { name: 'Desligar passagem automática' }).click()
  await expect(page.getByText('Passagem automática desligada.')).toBeVisible()
  await expect(off).toHaveCount(0)
  expect((await workspace.backups()).length).toBe(backups + 1)
  expect((await rule()).legacy).toBe(false)
  expect(past(await rows())).toEqual(past(before))

  // Desfazer brings the old rule back, exactly
  await page.locator('.ui-toast').getByRole('button', { name: 'Desfazer' }).click()
  await expect(off).toBeVisible()
  expect((await rule()).legacy).toBe(true)
  expect(await rows()).toEqual(before)

  // again, then the limit: below the Disponível the overview warns
  await off.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Desligar passagem automática' }).click()
  await expect(limit).toBeEnabled()
  await limit.fill('1')
  await card.getByRole('button', { name: 'Guardar limite' }).click()
  await expect(page.getByText('Limite do Disponível guardado.')).toBeVisible()
  expect((await rule()).limit).toBe(1)
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  const disp = page.getByRole('region', { name: 'Disponível agora' })
  // 1280×650 is the compact density: the alert's short form
  await expect(disp.locator('.dash-limit span:visible')).toHaveText(/^Tens [\d\s]+,\d\d\s€ acima do limite\. Podes passar para a poupança\.$/)

  // no limit, no alert
  await page.goto(`/?ws=${workspace.id}#definicoes/contas`)
  await limit.fill('')
  await card.getByRole('button', { name: 'Guardar limite' }).click()
  await expect(page.getByText('Limite do Disponível retirado.')).toBeVisible()
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  await expect(disp.getByText(/desde o início do mês$/)).toBeVisible()
  await expect(disp.locator('.dash-limit')).toHaveCount(0)
})
