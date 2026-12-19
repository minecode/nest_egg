/**
 * The Disponível's limit (#216) in a real browser, on the current format (ADR-0007, #212): there is no automatic
 * transfer to turn off, the app never converts a workbook. Definições › Contas edits the limit (one backup, totals
 * unchanged, Desfazer); the overview warns above it, and not without one. Synthetic data only.
 */
import { API_URL } from '../fixtures/paths'
import { expect, test } from '../fixtures/test'

type Row = { year: number; month: number; total: number | null; savings: number | null }

test('the limit: editable at once, one backup, totals unchanged, Desfazer; the alert above it, none without it', async ({ page, request, workspace }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
  await page.setViewportSize({ width: 1280, height: 650 })
  const rule = async () => (await (await request.get(`${API_URL}/api/w/${workspace.id}/savings-rule`)).json()) as Record<string, unknown>
  const rows = async () => ((await (await request.get(`${API_URL}/api/w/${workspace.id}/timeline`)).json()) as { rows: Row[] }).rows
  const totals = (rs: Row[]) => rs.map((r) => [r.year, r.month, r.total, r.savings])
  const before = await rows()
  const backups = (await workspace.backups()).length
  expect(await rule()).toEqual({ configurable: true, limit: 6000 })

  await page.goto(`/?ws=${workspace.id}#definicoes/contas`)
  const card = page.getByRole('region', { name: 'Limite do Disponível' })
  const limit = card.getByRole('textbox', { name: 'Limite' })
  await expect(limit).toBeEnabled()
  // #212: no conversion of an old workbook in the app
  await expect(page.getByRole('button', { name: /passagem automática/ })).toHaveCount(0)
  await expect(page.getByText(/passa dinheiro para a poupança sozinho/)).toHaveCount(0)

  // below the Disponível: one write, no total moves
  await limit.fill('1')
  await card.getByRole('button', { name: 'Guardar limite' }).click()
  await expect(page.getByText('Limite do Disponível guardado.')).toBeVisible()
  expect((await workspace.backups()).length).toBe(backups + 1)
  expect((await rule()).limit).toBe(1)
  expect(totals(await rows())).toEqual(totals(before))

  // Desfazer brings the old limit back
  await page.locator('.ui-toast').getByRole('button', { name: 'Desfazer' }).click()
  await expect.poll(async () => (await rule()).limit).toBe(6000)
  await expect(limit).toHaveValue(/^6\s000,00$/)

  // again, then the overview warns
  await limit.fill('1')
  await card.getByRole('button', { name: 'Guardar limite' }).click()
  await expect(page.getByText('Limite do Disponível guardado.')).toBeVisible()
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
