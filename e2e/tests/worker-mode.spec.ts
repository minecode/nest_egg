/**
 * The target architecture in a real browser (#140, TEST_PLAN.md §5 items 1–2): the built app in worker mode
 * (VITE_ENGINE=worker), the Pyodide engine in a Web Worker, NO server, and the synthetic data.xlsx in the mocked
 * folder (fixtures/fsa-mock.ts, a real OPFS directory).
 *
 * The guards of fixtures/test.ts check every test at teardown: only same-origin static GETs (no /api, no POST, no
 * beacon, no websocket), no CSP violation under the target policy (injected on every response, the worker scripts
 * included) and no uncaught page error.
 *
 * Runs only in the `worker` project (playwright.config.ts).
 */
import type { Locator, Page, Worker } from '@playwright/test'
import { expect, test } from '../fixtures/test'
import type { MockFolder } from '../fixtures/fsa-mock'

const YEAR = 2026 // in the synthetic workbook (years 2025–2027)
const BOOT_MS = 90_000 // Pyodide downloads and starts once per page

test.describe.configure({ timeout: 180_000 })

async function openFolder(page: Page, folder: MockFolder, xlsx: Buffer, hash: string) {
  await page.goto(`/${hash}`)
  await folder.writeFile('data.xlsx', xlsx)
  // the picker needs a user gesture, like the real one
  await page.getByRole('button', { name: 'Escolher pasta' }).click({ timeout: BOOT_MS })
}

/** Add an expense of 12,34 € in March through the dialog; returns the category used. */
async function addExpense(page: Page): Promise<string> {
  await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).click()
  const dialog: Locator = page.getByRole('dialog', { name: 'Adicionar' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Ano', exact: true }).selectOption(String(YEAR))
  await dialog.getByRole('combobox', { name: 'Mês', exact: true }).selectOption('3')
  const category = dialog.getByRole('combobox', { name: /^Categoria/ })
  await expect(category).toBeEnabled()
  const chosen = await category.inputValue()
  expect(chosen).not.toBe('')
  await dialog.getByRole('textbox', { name: /^Valor/ }).fill('12,34')
  await dialog.getByRole('textbox', { name: /^Nota/ }).fill('E2E worker')
  await dialog.getByRole('textbox', { name: /^Nota/ }).press('Enter')
  await expect(dialog).toBeHidden()
  return chosen
}

const xlsxIn = async (folder: MockFolder, dir: string) =>
  (await folder.list(dir)).filter((e) => e.kind === 'file' && e.path.endsWith('.xlsx')).map((e) => e.path).sort()

test('boot: the folder opens and the dashboard renders, with no server', async ({ page, folder, syntheticXlsx, guards }) => {
  await openFolder(page, folder, syntheticXlsx, '#dashboard')
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible({ timeout: BOOT_MS })
  await expect(page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })).toHaveAttribute('data-state', 'ready')
  // the engine came from the app's own static files, not from a server
  expect(guards.requests.some((r) => /^GET .*\/engine\/.*\.zip$/.test(r)), 'the engine bundle was fetched').toBe(true)
  expect(guards.requests.filter((r) => r.includes('/api/'))).toEqual([])
  // opening the folder writes nothing: no backup, the file as it was
  expect(await xlsxIn(folder, 'backups')).toEqual([])
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)
})

test('add, then Desfazer: one save and one backup per action, the undone state in backups/redo/', async ({ page, folder, syntheticXlsx }) => {
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })

  const used = await addExpense(page)
  const toast = page.getByRole('status').filter({ hasText: 'Despesa de' })
  await expect(toast).toContainText('12,34')
  await expect(toast).toContainText(used)
  // the folder: the new data.xlsx and exactly one backup, the file as it was before the action
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)
  const [backup] = await xlsxIn(folder, 'backups')
  expect((await folder.readFile(backup)).equals(syntheticXlsx), 'the backup is the file before the action').toBe(true)
  const added = await folder.readFile('data.xlsx')
  expect(added.equals(syntheticXlsx), 'data.xlsx changed').toBe(false)
  expect(await xlsxIn(folder, 'backups/redo')).toEqual([])

  await toast.getByRole('button', { name: 'Desfazer' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()
  // the backup is restored (and consumed), and the undone state goes to backups/redo/
  await expect.poll(() => xlsxIn(folder, 'backups')).toEqual([])
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(syntheticXlsx), { message: 'data.xlsx is back' }).toBe(true)
  const redo = await xlsxIn(folder, 'backups/redo')
  expect(redo).toHaveLength(1)
  expect((await folder.readFile(redo[0])).equals(added), 'backups/redo/ holds the undone state').toBe(true)
})

test('the demo: built with the app, it opens from the folder entry screen (#253)', async ({ page }) => {
  await page.goto('/#dashboard')
  // enabled once the engine is ready; the demo comes from the build (backend/pyodide/make_demo.mjs), not from data/
  await page.getByRole('button', { name: 'Experimentar com dados de exemplo' }).click({ timeout: BOOT_MS })
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible({ timeout: BOOT_MS })
  await expect(page.getByText('Estás a ver dados de exemplo.').first()).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a link to the demo (?demo, from the site) opens it directly and leaves the address clean', async ({ page }) => {
  await page.goto('/?demo#dashboard')
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible({ timeout: BOOT_MS })
  await expect(page.getByText('Estás a ver dados de exemplo.').first()).toBeVisible()
  expect(new URL(page.url()).search).toBe('')
  // leaving the demo goes to the folder entry screen, not back into the demo
  await page.getByRole('button', { name: 'Começar com os meus dados' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Onde queres guardar os teus dados?' })).toBeVisible()
})

/** The browser clock, fixed, in the page and in the engine's Web Worker: Playwright's clock does not reach workers,
 *  and the engine (Python in Pyodide) takes "today" and the backup names from the worker's `Date`. Returns a setter. */
async function fixedClock(page: Page, at: Date) {
  let ms = at.getTime()
  const patch = (w: Worker) => w.evaluate((t) => {
    const g = self as unknown as { Date: DateConstructor; __pdmRealDate?: DateConstructor; __pdmNow: number }
    g.__pdmNow = t
    if (g.__pdmRealDate) return
    const Real = (g.__pdmRealDate = g.Date)
    class Fixed extends Real {
      constructor(...a: unknown[]) {
        if (a.length) super(...(a as [number])); else super(g.__pdmNow)
      }
      static now() { return g.__pdmNow }
    }
    g.Date = Fixed as unknown as DateConstructor
  }, ms)
  const workers: Worker[] = []
  page.on('worker', (w) => { workers.push(w); void patch(w) })
  await page.clock.setFixedTime(at)
  return async (next: Date) => {
    ms = next.getTime()
    await page.clock.setFixedTime(next)
    await Promise.all(workers.map(patch))
  }
}

test('the turn of the year with the browser clock: backups keep their order and Desfazer undoes the newest (#162)', async ({ page, folder, syntheticXlsx }) => {
  const setClock = await fixedClock(page, new Date('2026-12-31T23:59:50'))
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  await addExpense(page)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)
  const afterFirst = await folder.readFile('data.xlsx')

  await setClock(new Date('2027-01-01T00:00:10'))
  await addExpense(page)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(2)
  const names = (await xlsxIn(folder, 'backups')).map((p) => p.split('/').at(-1)!)
  expect(names[0]).toMatch(/^data-20261231-235950-\d{6}\.xlsx$/)
  expect(names[1]).toMatch(/^data-20270101-000010-\d{6}\.xlsx$/)

  // Desfazer undoes the action after midnight first: the file as it was after the one before midnight
  await page.getByRole('button', { name: 'Desfazer', exact: true }).first().click()
  await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(afterFirst), { message: 'data.xlsx after the first action' }).toBe(true)
  expect((await xlsxIn(folder, 'backups')).map((p) => p.split('/').at(-1))).toEqual([names[0]])
})
