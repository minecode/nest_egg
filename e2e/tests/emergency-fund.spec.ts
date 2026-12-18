/**
 * The emergency fund in a real browser (#182): define it, edit it and remove it from Planear › Autonomia, and check the
 * engine's invariant on disk: each action is one save, one backup and one Desfazer. Synthetic data only.
 */
import { API_URL } from '../fixtures/paths'
import { expect, test } from '../fixtures/test'

test('define → edit → remove: one backup each, the toasts, Desfazer brings the fund back', async ({ page, request, workspace }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
  await page.setViewportSize({ width: 1280, height: 650 })
  const fundOf = async () => (await (await request.get(`${API_URL}/api/w/${workspace.id}/emergency-fund`)).json()) as { fund: unknown; missing: boolean }
  await page.goto(`/?ws=${workspace.id}#planear/autonomia`)
  const card = page.getByRole('region', { name: 'Fundo de emergência' })
  const before = (await workspace.backups()).length

  // define, with the keyboard: months by default, then the source
  await card.getByRole('button', { name: 'Definir fundo de emergência' }).click()
  let dialog = page.getByRole('dialog', { name: 'Definir fundo de emergência' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('radio', { name: 'Meses de despesa' })).toBeFocused()
  const months = dialog.getByRole('textbox', { name: 'Meses de despesa' })
  await months.fill('4')
  await dialog.getByRole('combobox', { name: 'Onde está o fundo' }).selectOption('available')
  await expect(dialog.getByText(/^Hoje: /)).toBeVisible()
  await months.focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Fundo de emergência guardado.')).toBeVisible()
  await expect(card.getByRole('button', { name: 'Editar fundo' })).toBeFocused()
  await expect(card.getByText('no Disponível', { exact: false })).toBeVisible()
  expect((await workspace.backups()).length).toBe(before + 1)
  expect((await fundOf()).fund).toEqual({ target: { kind: 'months', value: 4 }, source: { kind: 'available' } })

  // edit: an amount in all the savings
  await card.getByRole('button', { name: 'Editar fundo' }).click()
  dialog = page.getByRole('dialog', { name: 'Editar fundo de emergência' })
  await dialog.getByRole('radio', { name: 'Valor' }).click()
  await dialog.getByRole('textbox', { name: 'Valor da meta' }).fill('2500')
  await expect(dialog.getByText(/^Dá para .+ por mês \(despesa prevista\)\.$/)).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Onde está o fundo' }).selectOption('savings')
  await dialog.getByRole('button', { name: 'Guardar fundo' }).click()
  await expect(dialog).toBeHidden()
  await expect(card.getByText('em todas as poupanças')).toBeVisible()
  await expect(page.locator('.dash-autonomia__tag')).toHaveCount(1)
  expect((await workspace.backups()).length).toBe(before + 2)
  expect((await fundOf()).fund).toEqual({ target: { kind: 'amount', value: 2500 }, source: { kind: 'savings' } })

  // remove: asks first, then one write
  await card.getByRole('button', { name: 'Editar fundo' }).click()
  dialog = page.getByRole('dialog', { name: 'Editar fundo de emergência' })
  await dialog.getByRole('button', { name: 'Remover fundo' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Remover o fundo de emergência?' })
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: 'Remover fundo' }).click()
  await expect(page.getByText('Fundo de emergência removido.')).toBeVisible()
  await expect(card.getByRole('button', { name: 'Definir fundo de emergência' })).toBeFocused()
  expect((await workspace.backups()).length).toBe(before + 3)
  expect((await fundOf()).fund).toBeNull()

  // Desfazer on the toast: the fund as it was before the removal
  await page.locator('.ui-toast').getByRole('button', { name: 'Desfazer' }).click()
  await expect(card.getByRole('button', { name: 'Editar fundo' })).toBeVisible()
  expect((await fundOf()).fund).toEqual({ target: { kind: 'amount', value: 2500 }, source: { kind: 'savings' } })
})
