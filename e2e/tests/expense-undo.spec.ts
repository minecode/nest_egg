/**
 * Core write path in a real browser: add an expense with the keyboard, undo it, and check the
 * engine's invariant "one user action = one save = one backup = one Desfazer" on disk.
 */
import { expenseAmount } from '../fixtures/engine'
import { expect, test } from '../fixtures/test'

const YEAR = 2026 // in the synthetic workbook (years 2025–2027); never the real clock's year
const MONTH = 3 // março

async function openAddExpense(page: import('@playwright/test').Page, ws: string) {
  await page.goto(`/?ws=${ws}#despesas`)
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
  const add = page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true })
  await expect(add).toBeEnabled()
  await add.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Adicionar' })
  await expect(dialog).toBeVisible()
  return dialog
}

/** Fill the dialog with the keyboard only: typeahead on the selects, typing, Enter to submit. */
async function addExpenseByKeyboard(page: import('@playwright/test').Page, dialog: import('@playwright/test').Locator, amount: string, note: string) {
  await dialog.getByRole('combobox', { name: 'Ano', exact: true }).focus()
  await page.keyboard.type(String(YEAR))
  await dialog.getByRole('combobox', { name: 'Mês', exact: true }).focus()
  await page.keyboard.type('mar')
  await expect(dialog.getByRole('combobox', { name: 'Mês', exact: true })).toHaveValue(String(MONTH))
  const category = dialog.getByRole('combobox', { name: /^Categoria/ })
  await expect(category).toBeEnabled()
  const chosen = await category.inputValue()
  expect(chosen).not.toBe('')
  await category.focus()
  await page.keyboard.press('Tab') // → Valor (€)
  await page.keyboard.type(amount)
  await page.keyboard.press('Tab') // → Nota
  await page.keyboard.type(note)
  await page.keyboard.press('Enter') // submit the form
  await expect(dialog).toBeHidden()
  return chosen
}

test.describe('add expense and undo', () => {
  test('keyboard add writes once, makes one backup; undo restores the value', async ({ page, workspace, request }) => {
    const backupsBefore = await workspace.backups()
    const dialog = await openAddExpense(page, workspace.id)
    await expect(dialog.getByRole('textbox', { name: /^Valor/ })).toBeFocused() // autofocus

    const category = await dialog.getByRole('combobox', { name: /^Categoria/ }).inputValue().catch(() => '')
    const amountBefore = category ? await expenseAmount(request, workspace.id, YEAR, MONTH, category) : null
    const used = await addExpenseByKeyboard(page, dialog, '12,34', 'E2E teclado')
    const before = amountBefore ?? 0
    const toast = page.getByRole('status').filter({ hasText: 'Despesa de' })
    await expect(toast).toContainText('12,34')
    await expect(toast).toContainText(used)

    // engine: the value is in the workbook, one new backup, nothing to redo
    expect(await expenseAmount(request, workspace.id, YEAR, MONTH, used)).toBeCloseTo(before + 12.34, 2)
    const backupsAfterAdd = await workspace.backups()
    expect(backupsAfterAdd.length, 'one action = one backup').toBe(backupsBefore.length + 1)
    expect(await workspace.redo()).toEqual([])

    // undo from the toast, by keyboard
    const undo = toast.getByRole('button', { name: 'Desfazer' })
    await undo.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()

    expect(await expenseAmount(request, workspace.id, YEAR, MONTH, used)).toBeCloseTo(before, 2)
    // undo restores (and consumes) the newest backup; the undone state goes to redo/
    expect(await workspace.backups()).toEqual(backupsBefore)
    expect((await workspace.redo()).length).toBe(1)
  })

  test('two actions make exactly two backups, in order', async ({ page, workspace, request }) => {
    const n0 = (await workspace.backups()).length
    let dialog = await openAddExpense(page, workspace.id)
    const cat = await addExpenseByKeyboard(page, dialog, '1', 'E2E um')
    await expect(page.getByRole('status').filter({ hasText: 'Despesa de' })).toBeVisible()
    const after1 = await workspace.backups()
    expect(after1.length).toBe(n0 + 1)

    await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).focus()
    await page.keyboard.press('Enter')
    dialog = page.getByRole('dialog', { name: 'Adicionar' })
    await addExpenseByKeyboard(page, dialog, '2', 'E2E dois')
    await expect(page.getByRole('status').filter({ hasText: /Despesa de 2,00/ })).toBeVisible()
    const after2 = await workspace.backups()
    expect(after2.length).toBe(n0 + 2)
    expect(after2.slice(0, -1)).toEqual(after1) // the older backup is kept, the new one sorts last
    expect(await expenseAmount(request, workspace.id, YEAR, MONTH, cat)).toBeGreaterThan(0)
  })
})
