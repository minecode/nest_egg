/**
 * E1 (#159, regression for QA-D2): a save that fails inside the transaction leaves no backup, so Desfazer still
 * undoes the last real action, and the rotation of 20 backups deletes nothing on a failure.
 *
 * The failure is real, on disk: the workspace folder loses its write permission, so the engine's save (a temp file
 * next to data.xlsx, then os.replace) fails, while backups/ stays writable and the backup copy succeeds. That is
 * exactly the order that left an orphan backup before storage.backup_then.
 *
 * dev and prod projects (a server-side workspace, fixtures/test.ts). The worker-mode variant needs write failures
 * inside the worker (TEST_PLAN.md §5 item 3).
 */
import { chmod, copyFile, mkdir, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expenseAmount } from '../fixtures/engine'
import { expect, test, type Workspace } from '../fixtures/test'

const YEAR = 2026 // in the synthetic workbook (years 2025–2027)
const MONTH = 3

async function addExpense(page: Page, amount: string, note: string): Promise<string> {
  await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Adicionar' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Ano', exact: true }).selectOption(String(YEAR))
  await dialog.getByRole('combobox', { name: 'Mês', exact: true }).selectOption(String(MONTH))
  const category = dialog.getByRole('combobox', { name: /^Categoria/ })
  await expect(category).toBeEnabled()
  const chosen = await category.inputValue()
  await dialog.getByRole('textbox', { name: /^Valor/ }).fill(amount)
  await dialog.getByRole('textbox', { name: /^Nota/ }).fill(note)
  await dialog.getByRole('textbox', { name: /^Nota/ }).press('Enter')
  return chosen
}

/** The workspace folder without write permission (backups/ keeps its own) while `run` runs. */
async function readOnlyFolder<T>(ws: Workspace, run: () => Promise<T>): Promise<T> {
  await chmod(ws.dir, 0o555)
  try {
    return await run()
  } finally {
    await chmod(ws.dir, 0o755)
  }
}

/** An add whose save fails on disk: the dialog stays open with the error. */
async function failedAdd(page: Page, ws: Workspace) {
  await readOnlyFolder(ws, async () => {
    await addExpense(page, '99', 'E2E falhada')
    const dialog = page.getByRole('dialog', { name: 'Adicionar' })
    await expect(dialog.locator('.ui-form-error')).toBeVisible()
    await expect(dialog).toBeVisible()
  })
}

const leftovers = async (dir: string) => (await readdir(dir)).filter((n) => n !== 'data.xlsx' && n !== 'backups' && !n.startsWith('.'))

test('a failed save leaves no backup and the file as it was; Desfazer then undoes the last real action', async ({ page, workspace, request }) => {
  await page.goto(`/?ws=${workspace.id}#despesas`)
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
  const n0 = (await workspace.backups()).length

  // a real action: one backup
  const category = await addExpense(page, '7', 'E2E real')
  await expect(page.getByRole('status').filter({ hasText: 'Despesa de' })).toBeVisible()
  const amount = await expenseAmount(request, workspace.id, YEAR, MONTH, category)
  const afterReal = await workspace.backups()
  expect(afterReal).toHaveLength(n0 + 1)
  const file = await readFile(join(workspace.dir, 'data.xlsx'))
  const before = await leftovers(workspace.dir)

  // the save fails: no new backup, the file byte for byte, no temp file left, and the user is told
  await failedAdd(page, workspace)
  expect(await workspace.backups(), 'a failed save keeps no backup').toEqual(afterReal)
  expect((await readFile(join(workspace.dir, 'data.xlsx'))).equals(file), 'data.xlsx unchanged').toBe(true)
  expect(await leftovers(workspace.dir), 'no temp file left').toEqual(before)
  expect(await expenseAmount(request, workspace.id, YEAR, MONTH, category)).toBeCloseTo(amount, 2)

  // Desfazer undoes the real action (before QA-D2's fix it restored the orphan backup: nothing changed)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Adicionar' })).toBeHidden()
  await page.getByRole('button', { name: 'Desfazer', exact: true }).first().click()
  await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()
  expect(await expenseAmount(request, workspace.id, YEAR, MONTH, category)).toBeCloseTo(amount - 7, 2)
  expect(await workspace.backups()).toHaveLength(n0)
  expect(await workspace.redo()).toHaveLength(1)
})

test('with 20 backups, a failed save rotates nothing; the next real save rotates exactly the oldest', async ({ page, workspace }) => {
  await page.goto(`/?ws=${workspace.id}#despesas`)
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
  // older backups by name (the engine's pattern), up to the 20 it keeps
  const folder = join(workspace.dir, 'backups')
  await mkdir(folder, { recursive: true })
  const have = (await workspace.backups()).length
  for (let i = 0; i < 20 - have; i++) {
    await copyFile(join(workspace.dir, 'data.xlsx'), join(folder, `data-20200101-000000-${String(i).padStart(6, '0')}.xlsx`))
  }
  const full = await workspace.backups()
  expect(full).toHaveLength(20)

  await failedAdd(page, workspace)
  expect(await workspace.backups(), 'nothing rotated, nothing added').toEqual(full)

  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Adicionar' })).toBeHidden()
  await addExpense(page, '3', 'E2E depois')
  await expect(page.getByRole('status').filter({ hasText: /Despesa de 3,00/ })).toBeVisible()
  const after = await workspace.backups()
  expect(after).toHaveLength(20)
  expect(after.slice(0, -1), 'the oldest went, the rest stayed').toEqual(full.slice(1))
})
