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
import { MockFolder } from '../fixtures/fsa-mock'
import { E2E_DIR, REPO_DIR } from '../fixtures/paths'
import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const YEAR = 2026 // in the synthetic workbook (years 2025–2027)
const BOOT_MS = 90_000 // Pyodide downloads and starts once per page
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

test.describe.configure({ timeout: 180_000 })

async function openFolder(page: Page, folder: MockFolder, xlsx: Buffer, hash: string) {
  await page.goto(`/${hash}`)
  await folder.writeFile('data.xlsx', xlsx)
  // the picker needs a user gesture, like the real one
  await page.getByRole('button', { name: 'Escolher pasta' }).click({ timeout: BOOT_MS })
}

/** Add an expense of 12,34 € (by default in March of YEAR) through the dialog; returns the category used. */
async function addExpense(page: Page, year = YEAR, month = 3): Promise<string> {
  await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).click()
  const dialog: Locator = page.getByRole('dialog', { name: 'Adicionar' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Ano', exact: true }).selectOption(String(year))
  await dialog.getByRole('combobox', { name: 'Mês', exact: true }).selectOption(String(month))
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

test('hand-named files in backups/ are not copies: no count, Desfazer disabled, never touched (#270)', async ({ page, folder, syntheticXlsx }) => {
  await page.goto('/#despesas')
  const foreign = ['backups/data-copia.xlsx', 'backups/notas.xlsx', 'backups/redo/data-antes.xlsx']
  for (const p of foreign) await folder.writeFile(p, syntheticXlsx)
  await folder.writeFile('data.xlsx', syntheticXlsx)
  await page.getByRole('button', { name: 'Escolher pasta' }).click({ timeout: BOOT_MS })
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })

  const undo = page.locator('[data-slot="undo"]')
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const copies = page.getByText(/cópias? de segurança na pasta/)
  await expect(undo).toHaveAttribute('aria-disabled', 'true')
  await pill.click()
  await expect(copies).toHaveCount(0)
  await page.keyboard.press('Escape')

  await addExpense(page)
  await expect(undo).not.toHaveAttribute('aria-disabled', 'true')
  await pill.click()
  await expect(copies).toHaveText('1 cópia de segurança na pasta')
  await page.keyboard.press('Escape')

  await undo.click()
  await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()
  await expect(undo).toHaveAttribute('aria-disabled', 'true')
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(syntheticXlsx), { message: 'data.xlsx is back' }).toBe(true)
  for (const p of foreign) expect((await folder.readFile(p)).equals(syntheticXlsx), `${p} untouched`).toBe(true)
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

test('a new year: the first expense in it creates it, with one backup, and Desfazer takes it back (P0-2, #49)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  await fixedClock(page, new Date('2028-01-05T10:00:00')) // the synthetic workbook ends in 2027
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  // 2028 is not in the file yet, and the app shows it like any other year, with nothing to prepare
  await expect(page.getByRole('group', { name: 'Ano' }).getByText('2028')).toBeVisible()
  await expect(page.getByText(/separadores/)).toHaveCount(0)
  const before = await folder.readFile('data.xlsx')

  const category = await addExpense(page, 2028, 1)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)
  const saved = testInfo.outputPath('saved.xlsx')
  await writeFile(saved, await folder.readFile('data.xlsx'))
  expect(expenseTotal(saved, 1, category, 2028)).toBeCloseTo(12.34, 2)

  await page.getByRole('button', { name: 'Desfazer', exact: true }).first().click()
  await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(before), { message: 'data.xlsx as before' }).toBe(true)
})

/** The engine's total for one category in one month of a workbook on disk (scripts/expense_total.py). */
function expenseTotal(xlsx: string, month: number, category: string, year = YEAR): number {
  const backend = join(REPO_DIR, 'backend')
  const out = execFileSync(join(backend, '.venv', 'bin', 'python'),
    [join(E2E_DIR, 'scripts', 'expense_total.py'), xlsx, String(year), String(month), category], { cwd: backend })
  return Number(out.toString().trim())
}

test('limited mode (no folder access, as in Firefox and Safari): open a file, change it, a reminder at 3 min, the browser asks before leaving, the download has the change (#141)', async ({ page, syntheticXlsx, browserName }, testInfo) => {
  // Chromium has the File System Access API, so it is forced off there; Firefox and WebKit have none
  // (projects worker-firefox and worker-webkit) and must find that out by themselves
  await page.clock.install() // the page's timers only (the reminder); time still flows, the engine is not touched
  await page.goto(browserName === 'chromium' ? '/?storage=limited#despesas' : '/#despesas')
  await expect(page.getByRole('heading', { level: 1, name: 'Modo limitado' })).toBeVisible({ timeout: BOOT_MS })
  await page.getByRole('button', { name: 'Continuar em modo limitado' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Abrir o ficheiro de dados' })).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Abrir ficheiro de dados' }).click({ timeout: BOOT_MS })
  await (await chooser).setFiles({ name: 'data.xlsx', mimeType: XLSX_TYPE, buffer: syntheticXlsx })

  const pill = page.getByRole('banner').getByRole('button', { name: /: Modo limitado · / })
  await expect(pill).toHaveAccessibleName(/: Modo limitado · tudo descarregado$/, { timeout: BOOT_MS })
  const category = await addExpense(page)
  await expect(pill).toHaveAccessibleName(/: Modo limitado · 1 alteração por descarregar$/)

  // the reminder, 3 minutes after the first change not downloaded
  const reminder = page.getByRole('status').filter({ hasText: 'Tens 1 alteração por descarregar.' })
  await page.clock.fastForward('02:50')
  await expect(reminder).toHaveCount(0)
  await page.clock.fastForward('00:15')
  await expect(reminder).toBeVisible()

  // leaving with a change not downloaded: the browser asks; staying turns the indicator to error
  const asked = new Promise<string>((resolve) => page.once('dialog', (d) => { resolve(d.type()); void d.dismiss() }))
  await page.close({ runBeforeUnload: true })
  expect(await asked).toBe('beforeunload')
  await expect(pill).toHaveAttribute('data-tone', 'error')

  await pill.click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descarregar ficheiro' }).first().click()
  const file = await download
  expect(file.suggestedFilename()).toBe('data.xlsx')
  const saved = testInfo.outputPath('data.xlsx')
  await file.saveAs(saved)
  await expect(pill).toHaveAccessibleName(/: Modo limitado · tudo descarregado$/)
  await expect(reminder).toHaveCount(0)

  // the downloaded file is a workbook the engine reads, with the change; the original is as it was
  const original = testInfo.outputPath('original.xlsx')
  await writeFile(original, syntheticXlsx)
  expect(expenseTotal(saved, 3, category)).toBeCloseTo(expenseTotal(original, 3, category) + 12.34, 2)

  // with everything downloaded, leaving asks nothing (a navigation: WebKit never closes a page through
  // page.close({ runBeforeUnload: true }), even with no question pending)
  let askedAgain = false
  page.on('dialog', (d) => { askedAgain = true; void d.dismiss() })
  await page.goto('about:blank')
  expect(askedAgain).toBe(false)
})

test('two windows on one folder: the second reads but cannot save, «Usar aqui» moves the lock, no double write (#76)', async ({ page, context, folder, syntheticXlsx }, testInfo) => {
  // two pages of one browser context share OPFS, IndexedDB (the saved folder) and Web Locks, like two Chrome windows
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pillA = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  await expect(pillA).toHaveAttribute('data-state', 'ready')
  const category = await addExpense(page) // A writes: backup 1
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)
  const afterA = await folder.readFile('data.xlsx')

  // B opens the saved folder by itself (permission granted), without the lock
  const pageB = await context.newPage()
  const folderB = await MockFolder.install(pageB)
  await pageB.goto('/#despesas')
  await expect(pageB.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pillB = pageB.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  await expect(pillB).toHaveAttribute('data-state', 'locked-elsewhere')
  const noticeB = pageB.getByText('Esta pasta está aberta noutra janela. Só uma pode guardar de cada vez.')
  await expect(noticeB).toBeVisible()
  await expect(pillA).toHaveAttribute('data-state', 'ready') // opening B took nothing from A

  // B tries to save: refused before the engine, nothing written
  await tryExpense(pageB)
  await expect(pageB.getByText(/Esta pasta está aberta noutra janela\. Só uma janela pode guardar/).first()).toBeVisible()
  await pageB.keyboard.press('Escape')
  expect(await xlsxIn(folderB, 'backups')).toHaveLength(1)
  expect((await folderB.readFile('data.xlsx')).equals(afterA), 'B wrote nothing').toBe(true)

  // «Usar aqui» in B: B takes the lock and reads the files again; A turns read-only at once
  await pageB.getByRole('button', { name: 'Usar aqui' }).first().click()
  await expect(pillB).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })
  await expect(noticeB).toHaveCount(0)
  await expect(pillA).toHaveAttribute('data-state', 'locked-elsewhere')
  await expect(page.getByRole('button', { name: 'Usar aqui' }).first()).toBeVisible()

  await addExpense(pageB) // B writes on top of A's change: backup 2 is A's file
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(2)
  const afterB = await folder.readFile('data.xlsx')
  const backups = await xlsxIn(folder, 'backups')
  expect((await folder.readFile(backups[1])).equals(afterA), 'B saved over the file A left, not an older copy').toBe(true)

  // A, with its stale copy in memory, is refused too
  await tryExpense(page)
  await expect(page.getByText(/Esta pasta está aberta noutra janela\. Só uma janela pode guardar/).first()).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await xlsxIn(folder, 'backups')).toHaveLength(2)
  expect((await folder.readFile('data.xlsx')).equals(afterB), 'A wrote nothing').toBe(true)

  // «Usar aqui» back in A: A reads B's change from the folder, and its next save keeps both changes
  await page.getByRole('button', { name: 'Usar aqui' }).first().click()
  await expect(pillA).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })
  await expect(pillB).toHaveAttribute('data-state', 'locked-elsewhere')
  await addExpense(page)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(3)
  const original = testInfo.outputPath('original.xlsx')
  const final = testInfo.outputPath('final.xlsx')
  await writeFile(original, syntheticXlsx)
  await writeFile(final, await folder.readFile('data.xlsx'))
  expect(expenseTotal(final, 3, category)).toBeCloseTo(expenseTotal(original, 3, category) + 3 * 12.34, 2)

  // closing B (it holds no lock) changes nothing in A, and A's Desfazer undoes its own last save only
  await pageB.close()
  await page.locator('[data-slot="undo"]').click()
  await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(afterB), { message: 'back to B\'s save' }).toBe(true)
})

test('a change made outside the app: writes are refused, «Usar a versão do ficheiro» keeps the app\'s version as a copy and serves the file (#109)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const category = await addExpense(page) // the app's version: the synthetic workbook + 12,34 €
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)
  const appVersion = await folder.readFile('data.xlsx')

  // another program saves the file: here, the version from before the app's change (TEST_PLAN R3)
  await folder.writeFile('data.xlsx', syntheticXlsx)

  // the next save is refused before the engine writes anything
  await tryExpense(page)
  await expect(page.getByText('O ficheiro foi alterado noutro programa. Para não perderes nada, vamos usar a versão do ficheiro.').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  await expect(pill).toHaveAccessibleName(/: Alterado fora da app$/)
  expect(await xlsxIn(folder, 'backups')).toHaveLength(1)
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx), 'the file from outside is untouched').toBe(true)

  // «Usar a versão do ficheiro»: the app's version becomes the newest copy, data.xlsx is never written
  await pill.click()
  await page.getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })
  const backups = await xlsxIn(folder, 'backups')
  expect(backups).toHaveLength(2)
  expect((await folder.readFile(backups[1])).equals(appVersion), 'the app\'s version is kept as the newest copy').toBe(true)
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx), 'the file from outside is served as it is').toBe(true)

  // the next save starts from the file on disk, not from the app's old grids: one 12,34 € on the original
  await addExpense(page)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(3)
  const original = testInfo.outputPath('original.xlsx')
  const saved = testInfo.outputPath('saved.xlsx')
  await writeFile(original, syntheticXlsx)
  await writeFile(saved, await folder.readFile('data.xlsx'))
  expect(expenseTotal(saved, 3, category)).toBeCloseTo(expenseTotal(original, 3, category) + 12.34, 2)

  // nothing is lost: Desfazer goes back to the file from outside, then to the app's version
  const undo = page.locator('[data-slot="undo"]')
  await undo.click()
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(syntheticXlsx), { message: 'back to the file from outside' }).toBe(true)
  await undo.click()
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(appVersion), { message: 'back to the app\'s version' }).toBe(true)
  await expect(pill).toHaveAttribute('data-state', 'ready')
})

test('a change made outside the app is noticed on coming back to the tab, before any save (#109)', async ({ page, folder, syntheticXlsx }) => {
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  await addExpense(page)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)

  const backToTab = () => page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  // coming back with the file unchanged: nothing happens
  await backToTab()
  await page.waitForTimeout(500) // the check is asynchronous: give a wrong answer time to show
  await expect(pill).toHaveAttribute('data-state', 'ready')

  // the file was saved in another program while the tab was hidden
  await folder.writeFile('data.xlsx', syntheticXlsx)
  await backToTab()
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  expect(await xlsxIn(folder, 'backups')).toHaveLength(1)
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)
})

test('the next visit asks before opening the folder: nothing is read or written until «Abrir pasta» (#109)', async ({ page, folder, syntheticXlsx }) => {
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  await addExpense(page)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)
  const saved = await folder.readFile('data.xlsx')

  await folder.configure({ permission: 'prompt' }) // what Chrome answers for a saved folder on a new visit
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Continuar com «Casa Teste»?' })).toBeVisible({ timeout: BOOT_MS })
  expect((await folder.calls()).filter((c) => c.op === 'requestPermission'), 'no permission asked without a click').toEqual([])
  expect((await folder.readFile('data.xlsx')).equals(saved)).toBe(true)

  await page.getByRole('button', { name: 'Abrir pasta' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  await expect(pill).toHaveAttribute('data-state', 'ready')
  const asked = (await folder.calls()).filter((c) => c.op === 'requestPermission')
  expect(asked).toEqual([{ op: 'requestPermission', detail: 'readwrite', activated: true }])
  // opening wrote nothing, and the copy from the last visit is still there for Desfazer
  expect((await folder.readFile('data.xlsx')).equals(saved)).toBe(true)
  expect(await xlsxIn(folder, 'backups')).toHaveLength(1)
  await expect(page.locator('[data-slot="undo"]')).not.toHaveAttribute('aria-disabled', 'true')
})

test('a denied permission on the next visit: back to the folder choice, with the reason, and the file untouched (#109)', async ({ page, folder, syntheticXlsx }) => {
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  await folder.configure({ permission: 'prompt', requestResult: 'denied' })
  await page.reload()
  await page.getByRole('button', { name: 'Abrir pasta' }).click({ timeout: BOOT_MS })
  await expect(page.getByRole('heading', { level: 1, name: 'Onde queres guardar os teus dados?' })).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: 'Sem acesso à pasta, não conseguimos guardar os teus dados.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tentar outra vez' })).toBeVisible()
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)
  expect(await xlsxIn(folder, 'backups')).toEqual([])
})

test('access taken away while the tab was hidden: «Sem acesso à pasta», writes refused, «Dar acesso outra vez» saves again (#109)', async ({ page, folder, syntheticXlsx }) => {
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  await addExpense(page)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)
  const saved = await folder.readFile('data.xlsx')

  await folder.configure({ permission: 'prompt', requestResult: 'granted' })
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(pill).toHaveAttribute('data-state', 'lost')
  await expect(pill).toHaveAccessibleName(/: Sem acesso à pasta$/)
  await tryExpense(page)
  await expect(page.getByText('Sem acesso à pasta «Casa Teste». As alterações que ainda não foram guardadas continuam aqui.').first()).toBeVisible()
  await page.keyboard.press('Escape')
  expect((await folder.readFile('data.xlsx')).equals(saved)).toBe(true)

  await pill.click()
  await page.getByRole('button', { name: 'Dar acesso outra vez' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready')
  await addExpense(page)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(2)
})

test('the folder is deleted mid-session: «Sem acesso à pasta», and «Descarregar ficheiro» gives the data in the app (#109)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const category = await addExpense(page)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)

  await folder.loseFolder()
  await tryExpense(page)
  await expect(page.getByText('Sem acesso à pasta «Casa Teste». As alterações que ainda não foram guardadas continuam aqui.').first()).toBeVisible()
  await expect(pill).toHaveAttribute('data-state', 'lost') // not «Alterado fora da app»: there is no file to use
  await expect(pill).toHaveAccessibleName(/: Sem acesso à pasta$/)
  await page.keyboard.press('Escape')

  await pill.click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descarregar ficheiro' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.xlsx$/)
  const got = testInfo.outputPath('downloaded.xlsx')
  const original = testInfo.outputPath('original.xlsx')
  await file.saveAs(got)
  await writeFile(original, syntheticXlsx)
  // the saved expense; the one refused when the folder was gone never reached the engine
  expect(expenseTotal(got, 3, category)).toBeCloseTo(expenseTotal(original, 3, category) + 12.34, 2)
})

/** Fill the expense dialog and submit, without expecting it to close (the save may be refused). */
async function tryExpense(page: Page) {
  await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Adicionar' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Ano', exact: true }).selectOption(String(YEAR))
  await dialog.getByRole('combobox', { name: 'Mês', exact: true }).selectOption('3')
  await expect(dialog.getByRole('combobox', { name: /^Categoria/ })).toBeEnabled()
  await dialog.getByRole('textbox', { name: /^Valor/ }).fill('12,34')
  await dialog.getByRole('textbox', { name: /^Nota/ }).press('Enter')
}
