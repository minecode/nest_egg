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
import { readFile, writeFile } from 'node:fs/promises'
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

/** Every loading state the page goes through, from the first HTML on: the screen, its text and how far its bar is. */
async function recordStart(page: Page) {
  await page.addInitScript(() => {
    const seen: { screen: string; text: string; value: number | null; at: string }[] = []
    Object.assign(window, { __start: seen })
    const look = () => {
      const main = document.querySelector('#root main'), bar = main?.querySelector('progress')
      if (!main || !document.styleSheets.length) return  // nothing is painted before the stylesheet
      const box = bar?.getBoundingClientRect()
      const now = {
        screen: main.classList.contains('splash') ? 'splash' : main.classList.contains('entry') ? `card: ${main.querySelector('h1')?.textContent}` : 'app',
        text: bar ? main.querySelector('[role="status"]')?.textContent ?? '' : '', value: bar?.hasAttribute('value') ? bar.value : null,
        at: box ? `${Math.round(box.x)},${Math.round(box.y)}` : '',
      }
      if (JSON.stringify(now) !== JSON.stringify(seen.at(-1))) seen.push(now)
    }
    // every change, and every frame: the static splash is painted without a change after the stylesheet
    const frame = () => { look(); requestAnimationFrame(frame) }
    requestAnimationFrame(frame)
    new MutationObserver(look).observe(document, { childList: true, subtree: true, attributes: true, characterData: true })
  })
  return () => page.evaluate(() => (window as unknown as { __start: { screen: string; text: string; value: number | null; at: string }[] }).__start)
}

test('one loading screen from the first paint to the app: no card while the folder opens, and the bar never goes back (#351)', async ({ page, folder, guards, syntheticXlsx }) => {
  const start = await recordStart(page)
  await openFolder(page, folder, syntheticXlsx, '#dashboard')
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible({ timeout: BOOT_MS })
  // the folder just chosen on its card opens behind the same screen
  const chosen = (await start()).map((x) => x.screen)
  expect(chosen.filter((x, i) => x !== chosen[i - 1])).toEqual(['splash', 'card: Onde queres guardar os teus dados?', 'splash', 'app'])

  // the next visit: the browser still allows the folder. The entry waits a little, so index.html's own splash is seen
  await page.route(/\/assets\/index-[^/]*\.js$/, async (route) => { await new Promise((r) => setTimeout(r, 300)); await route.continue() })
  const before = guards.requests.length
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible({ timeout: BOOT_MS })
  // no card was shown, but the one that gives the file back is already here if the network goes (QA-D15)
  await expect.poll(() => guards.requests.slice(before).some((r) => /\/assets\/EntryScreens-[^/]*\.js$/.test(r))).toBe(true)
  const seen = await start(), loading = seen.filter((x) => x.screen !== 'app')
  expect([...new Set(loading.map((x) => x.screen))], JSON.stringify(seen)).toEqual(['splash'])
  expect(seen.at(-1)!.screen).toBe('app')
  expect(loading[0].value, 'the splash of index.html, before any JS').toBeNull()
  const values = loading.map((x) => x.value ?? 0)
  expect(values, 'the bar only moves forward').toEqual([...values].sort((a, b) => a - b))
  expect(loading.every((x) => /^A preparar a app…( \d+%)?$/.test(x.text)), JSON.stringify(loading.map((x) => x.text))).toBe(true)
  expect(new Set(loading.map((x) => x.at)).size, `the bar stays in its place: ${JSON.stringify(loading)}`).toBe(1)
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

test('an empty folder: the file chosen is copied into it and saving works from there (#303)', async ({ page, folder, syntheticXlsx }) => {
  await page.goto('/#despesas')
  await page.getByRole('button', { name: 'Escolher pasta' }).click({ timeout: BOOT_MS })
  await expect(page.getByRole('heading', { level: 1, name: 'Pasta pronta para começar' })).toBeVisible({ timeout: BOOT_MS })
  await page.getByLabel('Abrir ficheiro de dados').setInputFiles({ name: 'livro.xlsx', mimeType: XLSX_TYPE, buffer: syntheticXlsx })
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)
  // the app's own copy is not an outside change: the first save goes through, with its backup
  await addExpense(page)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(false)
  await expect(page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })).toHaveAttribute('data-state', 'ready')
})

test('an empty folder: a data file that arrives while the chosen one is copied in is kept (#303)', async ({ page, folder, syntheticXlsx }) => {
  await page.goto('/#despesas')
  await page.getByRole('button', { name: 'Escolher pasta' }).click({ timeout: BOOT_MS })
  await expect(page.getByRole('heading', { level: 1, name: 'Pasta pronta para começar' })).toBeVisible({ timeout: BOOT_MS })
  // a sync service brings data.xlsx right after the app has listed the folder (still empty)
  const synced = Buffer.from('data.xlsx from another computer')
  await Promise.all(page.workers().map((w) => w.evaluate((bytes) => {
    const DH = (self as unknown as { FileSystemDirectoryHandle: { prototype: { entries(): AsyncIterable<unknown> } } }).FileSystemDirectoryHandle.prototype
    const entries = DH.entries
    DH.entries = async function* (this: FileSystemDirectoryHandle) {
      DH.entries = entries
      yield* entries.call(this)
      const file = await (await this.getFileHandle('data.xlsx', { create: true })).createWritable()
      await file.write(new Uint8Array(bytes))
      await file.close()
    }
  }, [...synced])))
  await page.getByLabel('Abrir ficheiro de dados').setInputFiles({ name: 'livro.xlsx', mimeType: XLSX_TYPE, buffer: syntheticXlsx })
  await expect(page.getByRole('alert')).toHaveText('Esta pasta já tem um ficheiro de dados.', { timeout: 20_000 })
  expect((await folder.readFile('data.xlsx')).equals(synced), 'the file that arrived is still there').toBe(true)
  // choosing the folder again reads what it has now
  await page.getByRole('button', { name: 'Escolher outra pasta' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Não conseguimos ler o ficheiro de dados/ })).toBeVisible({ timeout: BOOT_MS })
})

/** Inside the engine worker: the next time the app reads data.xlsx, another program saves `bytes` over it as soon as
 *  the app has the content, with the opening of the folder still under way. */
async function saveOutsideOnNextRead(page: Page, bytes: Buffer) {
  await Promise.all(page.workers().map((w) => w.evaluate((outside) => {
    const FH = (self as unknown as { FileSystemFileHandle: { prototype: FileSystemFileHandle } }).FileSystemFileHandle.prototype
    const getFile = FH.getFile
    FH.getFile = async function (this: FileSystemFileHandle) {
      const file = await getFile.call(this)
      if (this.name !== 'data.xlsx') return file
      const read = file.arrayBuffer.bind(file)
      file.arrayBuffer = async () => {
        FH.getFile = getFile
        const content = await read()
        const excel = await this.createWritable()
        await excel.write(new Uint8Array(outside))
        await excel.close()
        return content
      }
      return file
    }
  }, [...bytes])))
}

test('a change made outside the app while the folder is being opened is never overwritten (QA-D10, #303)', async ({ page, folder, syntheticXlsx }) => {
  page.setDefaultTimeout(20_000) // a missing control fails in seconds (the boot waits have their own limit)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const popover = page.locator('.storage-popover')
  const disk = () => folder.readFile('data.xlsx')
  // what «Excel» will save: another valid version of the file (an expense added here, then undone)
  await addExpense(page)
  await expect.poll(async () => (await disk()).equals(syntheticXlsx)).toBe(false)
  const outside = await disk()
  await page.locator('[data-slot="undo"]').click()
  await expect.poll(async () => (await disk()).equals(syntheticXlsx)).toBe(true)

  /** The app holds an older version than the one on disk: its next save is refused and the file stays as it is. */
  const refused = async (onDisk: Buffer, by: string) => {
    expect((await disk()).equals(onDisk), `${by}: saved outside the app during the opening`).toBe(true)
    await tryExpense(page)
    await expect(pill, `${by}: the outside change is noticed`).toHaveAttribute('data-state', 'external-change')
    expect((await disk()).equals(onDisk), `${by}: the outside version is still there`).toBe(true)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Adicionar' })).toBeHidden()
  }

  await pill.click()
  await popover.getByRole('button', { name: 'Esquecer esta pasta' }).click()
  await saveOutsideOnNextRead(page, outside)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })
  await refused(outside, 'choosing the folder')

  // «Usar a versão do ficheiro» opens the folder again: the same can happen there
  await saveOutsideOnNextRead(page, syntheticXlsx)
  await pill.click()
  await popover.getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })
  await refused(syntheticXlsx, '«Usar a versão do ficheiro»')

  // with nothing saved outside meanwhile, the file is taken and saving works again
  await pill.click()
  await popover.getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })
  await addExpense(page)
  await expect.poll(async () => (await disk()).equals(syntheticXlsx)).toBe(false)
  await expect(pill).toHaveAttribute('data-state', 'ready')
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

test('left open across midnight on 31 December: the app moves to the new year by itself, and so does a new expense (#120)', async ({ page, folder, syntheticXlsx }) => {
  const setClock = await fixedClock(page, new Date('2026-12-31T23:59:55'))
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const year = page.getByRole('group', { name: 'Ano' })
  await expect(year.getByText('2026')).toBeVisible()

  // nobody touches the window: no focus, no click, no reload
  await setClock(new Date('2027-01-01T00:00:05'))
  await expect(year.getByText('2027')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Adicionar' })
  await expect(dialog.getByRole('combobox', { name: 'Ano', exact: true })).toHaveValue('2027')
  await expect(dialog.getByRole('combobox', { name: 'Mês', exact: true })).toHaveValue('1')
})

test('in January, an expense of «dezembro» goes to the December that just went by, and the form says so (#120)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  await fixedClock(page, new Date('2027-01-02T10:00:00'))
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const old = testInfo.outputPath('before.xlsx')
  await writeFile(old, await folder.readFile('data.xlsx'))

  await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Adicionar' })
  await dialog.getByRole('combobox', { name: 'Mês', exact: true }).selectOption('12')
  await expect(dialog.getByRole('combobox', { name: 'Ano', exact: true })).toHaveValue('2026')
  await expect(dialog.getByText('Fica em dezembro de 2026. Se queres dezembro de 2027, muda o ano.')).toBeVisible()
  const category = await dialog.getByRole('combobox', { name: /^Categoria/ }).inputValue()
  await dialog.getByRole('textbox', { name: /^Valor/ }).fill('12,34')
  await dialog.getByRole('textbox', { name: /^Valor/ }).press('Enter')
  await expect(dialog).toBeHidden()
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)

  const saved = testInfo.outputPath('saved.xlsx')
  await writeFile(saved, await folder.readFile('data.xlsx'))
  expect(expenseTotal(saved, 12, category, 2026) - expenseTotal(old, 12, category, 2026)).toBeCloseTo(12.34, 2)
  expect(expenseTotal(saved, 12, category, 2027)).toBeCloseTo(expenseTotal(old, 12, category, 2027), 2)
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

test('the window closed in the middle of a save: the file is the old or the new version, it opens, and the copies match it (#164)', async ({ page, context, folder, syntheticXlsx }, testInfo) => {
  test.setTimeout(600_000)
  // close at several points of the save (TEST_PLAN §5.4): right away, after a few delays, and as soon as the
  // indicator says «a guardar» (the worker is writing to the folder). Each round is checked from a new window.
  const points: (number | 'saving')[] = [0, 'saving', 30, 120, 250]
  const total = async (bytes: Buffer, name: string) => {
    const f = testInfo.outputPath(name)
    await writeFile(f, bytes)
    return expenseTotal(f, 3, category)
  }
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  let p: Page = page
  let f: MockFolder = folder
  let category = ''
  const findings: string[] = []
  for (const [i, at] of points.entries()) {
    await expect(p.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
    await expect(p.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })).toHaveAttribute('data-state', 'ready')
    const before = await f.readFile('data.xlsx')
    const backupsBefore = await xlsxIn(f, 'backups')

    // fill the dialog, submit, and close the window at the chosen point
    await p.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).click()
    const dialog = p.getByRole('dialog', { name: 'Adicionar' })
    await dialog.getByRole('combobox', { name: 'Ano', exact: true }).selectOption(String(YEAR))
    await dialog.getByRole('combobox', { name: 'Mês', exact: true }).selectOption('3')
    const cat = dialog.getByRole('combobox', { name: /^Categoria/ })
    await expect(cat).toBeEnabled()
    category ||= await cat.inputValue()
    expect(await cat.inputValue()).toBe(category)
    await dialog.getByRole('textbox', { name: /^Valor/ }).fill('12,34')
    await dialog.getByRole('textbox', { name: /^Nota/ }).press('Enter')
    if (at === 'saving') await p.locator('[data-save="saving"]').waitFor({ state: 'attached', timeout: 10_000 }).catch(() => {})
    else if (at > 0) await p.waitForTimeout(at)
    await p.close() // no beforeunload: like a crash or the window closed

    // a new window opens the saved folder by itself (permission granted)
    p = await context.newPage()
    f = await MockFolder.install(p)
    await p.goto('/#despesas')
    await expect(p.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
    await expect(p.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })).toHaveAttribute('data-state', 'ready')

    const after = await f.readFile('data.xlsx')
    const backupsAfter = await xlsxIn(f, 'backups')
    const added = (await total(after, `after-${i}.xlsx`)) - (await total(before, `before-${i}.xlsx`))
    const saved = !after.equals(before)
    expect(saved ? [12.34] : [0], `round ${i} (${at}): the old or the new version`).toContainEqual(Math.round(added * 100) / 100)
    const root = (await f.list('')).map((e) => e.path)
    expect(root, 'data.xlsx is there').toContain('data.xlsx')
    expect(root.filter((x) => x !== 'data.xlsx' && x !== 'backups'), 'nothing else in the folder').toEqual([])
    expect((await f.list('backups')).filter((e) => e.kind === 'file' && !e.path.endsWith('.xlsx')), 'no temp files in backups/').toEqual([])
    const fresh = backupsAfter.filter((b) => !backupsBefore.includes(b))
    if (saved) {
      expect(fresh, `round ${i} (${at}): one copy for the save`).toHaveLength(1)
      expect((await f.readFile(fresh[0])).equals(before), 'the copy is the file before the save').toBe(true)
    } else {
      expect(fresh.length, `round ${i} (${at}): at most one copy`).toBeLessThanOrEqual(1)
      if (fresh.length) {
        const left = await f.readFile(fresh[0])
        // closed before the copy's close(): Chrome leaves the file empty (QA-D7), and the engine ignores it
        if (left.length === 0) findings.push(`round ${i} (${at}): an empty copy was left behind`)
        else {
          expect(left.equals(before), 'a copy left by an unfinished save is the file as it is').toBe(true)
          findings.push(`round ${i} (${at}): a copy identical to data.xlsx was left behind`)
        }
      }
    }
    findings.push(`round ${i} (${at}): ${saved ? 'saved' : 'not saved'}`)
  }
  testInfo.annotations.push({ type: 'rounds', description: findings.join('; ') })
  console.log(findings.join('\n'))
})

/** Inside the engine worker: hold the next writable for a file that matches, at `write()` (nothing written yet)
 *  or at `close()` (written, not committed), as if the window closed right then. Returns how many are held. */
async function holdWrites(page: Page, match: 'data.xlsx' | 'backup', stage: 'write' | 'close') {
  const patch = (w: Worker) => w.evaluate(([m, st]) => {
    const g = self as unknown as { __pdmHold?: string[]; __pdmHeld?: number; __pdmHoldPatched?: boolean }
    g.__pdmHold = [m, st]
    g.__pdmHeld = 0
    if (g.__pdmHoldPatched) return
    g.__pdmHoldPatched = true
    const FH = (self as unknown as { FileSystemFileHandle: { prototype: Record<string, unknown> } }).FileSystemFileHandle.prototype
    const WS = (self as unknown as { FileSystemWritableFileStream: { prototype: Record<string, unknown> } }).FileSystemWritableFileStream.prototype
    const create = FH.createWritable as (this: FileSystemFileHandle, o?: unknown) => Promise<Record<string, unknown>>
    FH.createWritable = async function (this: FileSystemFileHandle, o?: unknown) {
      const w = await create.call(this, o)
      w.__pdmName = this.name
      return w
    }
    const hit = (n: string, at: string) => {
      const [want, wantAt] = g.__pdmHold ?? []
      if (at !== wantAt) return false
      return want === 'data.xlsx' ? n === 'data.xlsx' : /^data-\d{8}-\d{6}-\d{6}\.xlsx$/.test(n)
    }
    for (const at of ['write', 'close'] as const) {
      const orig = WS[at] as (this: unknown, ...a: unknown[]) => Promise<void>
      WS[at] = function (this: { __pdmName?: string }, ...a: unknown[]) {
        if (hit(this.__pdmName ?? '', at)) { g.__pdmHeld = (g.__pdmHeld ?? 0) + 1; return new Promise<void>(() => {}) }
        return orig.apply(this, a)
      }
    }
  }, [match, stage] as const)
  await Promise.all(page.workers().map(patch))
  return () => Promise.all(page.workers().map((w) => w.evaluate(() => (self as unknown as { __pdmHeld?: number }).__pdmHeld ?? 0))).then((n) => n.reduce((a, b) => a + b, 0))
}

test('the window closed while a copy or data.xlsx is being written: always a whole version, and Desfazer undoes a real save (#164)', async ({ page, context, folder, syntheticXlsx }, testInfo) => {
  test.setTimeout(400_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const category = await addExpense(page) // a real save, so Desfazer always has something to undo
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)
  const total = async (bytes: Buffer, name: string) => {
    const file = testInfo.outputPath(name)
    await writeFile(file, bytes)
    return expenseTotal(file, 3, category)
  }
  const reopen = async () => {
    const np = await context.newPage()
    const nf = await MockFolder.install(np)
    await np.goto('/#despesas')
    await expect(np.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
    // the engine opened it: a whole, valid workbook
    await expect(np.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })).toHaveAttribute('data-state', 'ready')
    return { p: np, f: nf }
  }
  let p: Page = page
  let f: MockFolder = folder
  const seen: string[] = []
  const cases = [['backup', 'write'], ['backup', 'close'], ['data.xlsx', 'write'], ['data.xlsx', 'close']] as const
  for (const [match, stage] of cases) {
    const label = `${match} held at ${stage}()`
    const before = await f.readFile('data.xlsx')
    const copiesBefore = await xlsxIn(f, 'backups')
    const held = await holdWrites(p, match, stage)
    await tryExpense(p)
    await expect.poll(held, { message: `${label}: the write is held` }).toBe(1)
    await p.close() // no beforeunload: like the window closed or the browser stopped
    ;({ p, f } = await reopen())

    const after = await f.readFile('data.xlsx')
    const added = Math.round(((await total(after, 'after.xlsx')) - (await total(before, 'before.xlsx'))) * 100) / 100
    expect([0, 12.34], `${label}: data.xlsx is the old or the new version`).toContain(added)
    expect(added === 0, `${label}: unchanged bytes when nothing was added`).toBe(after.equals(before))
    // a new copy is the file before the save, or an empty file (created, never committed) that is not a copy
    const fresh = (await f.backups()).filter((b) => !copiesBefore.includes(b.path))
    expect(fresh.length, `${label}: at most one new file in backups/`).toBeLessThanOrEqual(1)
    for (const c of fresh) {
      if (c.size === 0) continue
      expect((await f.readFile(c.path)).equals(before), `${label}: a new copy is the file before the save`).toBe(true)
    }
    // the app counts only real copies (QA-D7): an empty file is not one
    const real = (await f.backups()).filter((b) => (b.size ?? 0) > 0).length
    const pill = p.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
    await pill.click()
    await expect(p.getByText(/cópias? de segurança na pasta/)).toHaveText(`${real} ${real === 1 ? 'cópia' : 'cópias'} de segurança na pasta`)
    await p.keyboard.press('Escape')
    seen.push(`${label}: ${added ? 'saved' : 'not saved'}, ${fresh.map((c) => (c.size ? 'a copy' : 'an empty file')).join('') || 'no new file'}`)
  }
  testInfo.annotations.push({ type: 'cases', description: seen.join('; ') })
  console.log(seen.join('\n'))

  // Desfazer, after all that, undoes a real save: the file changes (never an «undo» to an identical copy, never
  // stuck on an empty one)
  const current = await f.readFile('data.xlsx')
  await p.locator('[data-slot="undo"]').click()
  await expect(p.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()
  await expect.poll(async () => !(await f.readFile('data.xlsx')).equals(current), { message: 'Desfazer changed the file' }).toBe(true)
})

/** Make the engine worker's writes fail with a DOMException `name` (null: stop failing), for every file or only for
 *  data.xlsx; or, with 'removals', the deletion of files, which comes after data.xlsx is written. The mock folder's own `failWrites` only reaches the page, not the worker that writes the folder.
 *  Returns how many writes were refused so far. */
async function failWrites(page: Page, match: 'all' | 'data.xlsx' | 'removals', name: string | null) {
  await Promise.all(page.workers().map((w) => w.evaluate(([m, n]) => {
    const g = self as unknown as { __pdmFail?: [string, string] | null; __pdmRefused?: number; __pdmFailPatched?: boolean }
    g.__pdmFail = n ? [m, n] : null
    if (g.__pdmFailPatched) return
    g.__pdmFailPatched = true
    const FH = (self as unknown as { FileSystemFileHandle: { prototype: Record<string, unknown> } }).FileSystemFileHandle.prototype
    const WS = (self as unknown as { FileSystemWritableFileStream: { prototype: Record<string, unknown> } }).FileSystemWritableFileStream.prototype
    const create = FH.createWritable as (this: FileSystemFileHandle, o?: unknown) => Promise<Record<string, unknown>>
    FH.createWritable = async function (this: FileSystemFileHandle, o?: unknown) {
      const w = await create.call(this, o)
      w.__pdmFailName = this.name
      return w
    }
    const write = WS.write as (this: unknown, ...a: unknown[]) => Promise<void>
    WS.write = function (this: { __pdmFailName?: string }, ...a: unknown[]) {
      const f = g.__pdmFail
      if (f && (f[0] === 'all' || this.__pdmFailName === f[0])) {
        g.__pdmRefused = (g.__pdmRefused ?? 0) + 1
        return Promise.reject(new DOMException(`Simulated ${f[1]}`, f[1]))
      }
      return write.apply(this, a)
    }
    const DH = (self as unknown as { FileSystemDirectoryHandle: { prototype: Record<string, unknown> } }).FileSystemDirectoryHandle.prototype
    const remove = DH.removeEntry as (this: unknown, ...a: unknown[]) => Promise<void>
    DH.removeEntry = function (this: unknown, ...a: unknown[]) {
      const f = g.__pdmFail
      if (f?.[0] === 'removals') {
        g.__pdmRefused = (g.__pdmRefused ?? 0) + 1
        return Promise.reject(new DOMException(`Simulated ${f[1]}`, f[1]))
      }
      return remove.apply(this, a)
    }
  }, [match, name] as const)))
  return () => Promise.all(page.workers().map((w) => w.evaluate(() => (self as unknown as { __pdmRefused?: number }).__pdmRefused ?? 0))).then((n) => n.reduce((a, b) => a + b, 0))
}

test('a save that fails: «Erro ao guardar», the file on disk unchanged, the change kept, «Tentar outra vez» saves it once the failure is gone (#164)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  test.setTimeout(240_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  await expect(pill).toHaveAttribute('data-state', 'ready')
  const popover = page.locator('.storage-popover')
  // every action closes the popover, with an animation: wait for it before opening it again
  const openPopover = async () => {
    await expect(popover).toBeHidden()
    await pill.click()
    await expect(popover).toBeVisible()
  }
  const realCopies = async () => (await folder.backups()).filter((b) => (b.size ?? 0) > 0).map((b) => b.path).sort()
  const total = async (bytes: Buffer, name: string, category: string) => {
    const file = testInfo.outputPath(name)
    await writeFile(file, bytes)
    return expenseTotal(file, 3, category)
  }

  const cases = [
    { match: 'all', error: 'QuotaExceededError', detail: 'O disco está cheio.' },
    // the copy is written, data.xlsx is not: as when the file is open in Excel on Windows
    { match: 'data.xlsx', error: 'NoModificationAllowedError', detail: 'Fecha o ficheiro no Excel e tenta outra vez.' },
  ] as const
  for (const [i, c] of cases.entries()) {
    const label = `${c.match} fails with ${c.error}`
    const before = await folder.readFile('data.xlsx')
    const copiesBefore = await realCopies()
    const refused = await failWrites(page, c.match, c.error)
    const chosen = await tryExpense(page)

    // state 6: the indicator says so, and a toast that stays; the expense is in the app, so the dialog closes (a form
    // still open would add it again, QA-D11), but nothing says it is saved
    await expect(pill, label).toHaveAttribute('data-save', 'failed')
    await expect(pill).toHaveAccessibleName(/Erro ao guardar/)
    await expect(page.getByRole('dialog', { name: 'Adicionar' }), `${label}: no form to submit again`).toBeHidden()
    const toast = page.locator('.ui-toast').filter({ hasText: `Não foi possível guardar. ${c.detail} As tuas alterações continuam aqui.` })
    await expect(toast, `${label}: the toast says it`).toHaveCount(1)
    await expect(page.getByRole('status').filter({ hasText: 'Despesa de' })).toHaveCount(0)
    // the change is made, so it can be undone, even the first one ever (no copy in the folder yet)
    await expect(page.locator('[data-slot="undo"]'), `${label}: Desfazer is enabled`).not.toHaveAttribute('aria-disabled', 'true')

    // the folder: data.xlsx as it was; no new copy (or, if only data.xlsx failed, the file before the save)
    expect((await folder.readFile('data.xlsx')).equals(before), `${label}: data.xlsx unchanged`).toBe(true)
    const fresh = (await realCopies()).filter((x) => !copiesBefore.includes(x))
    if (c.match === 'all') expect(fresh, `${label}: no copy`).toEqual([])
    else {
      expect(fresh, `${label}: at most the copy`).toHaveLength(1)
      expect((await folder.readFile(fresh[0])).equals(before), `${label}: the copy is the file before the save`).toBe(true)
    }
    expect((await folder.list('')).map((e) => e.path).filter((x) => x !== 'data.xlsx' && x !== 'backups'), 'nothing else in the folder').toEqual([])

    // the change is kept in memory: «Descarregar ficheiro» has it
    await openPopover()
    await expect(popover.getByText('Não foi possível guardar.')).toBeVisible()
    await expect(popover.getByText(c.detail)).toBeVisible()
    const download = page.waitForEvent('download')
    await popover.getByRole('button', { name: 'Descarregar ficheiro' }).click()
    const kept = await readFile(await (await download).path())
    expect(Math.round(((await total(kept, `kept-${i}.xlsx`, chosen)) - (await total(before, `before-${i}.xlsx`, chosen))) * 100) / 100, `${label}: the download has the change`).toBe(12.34)

    // «Tentar outra vez» while the failure lasts: still an error, still nothing on disk
    await openPopover()
    const refusedBefore = await refused()
    await popover.getByRole('button', { name: 'Tentar outra vez' }).click()
    await expect.poll(refused, { message: `${label}: the retry tried to write` }).toBeGreaterThan(refusedBefore)
    await expect(pill).toHaveAttribute('data-save', 'failed')
    expect((await folder.readFile('data.xlsx')).equals(before), `${label}: still unchanged after a failed retry`).toBe(true)

    // the failure is gone: «Tentar outra vez» saves the change kept in memory, with one copy
    await failWrites(page, c.match, null)
    await openPopover()
    await popover.getByRole('button', { name: 'Tentar outra vez' }).click()
    await expect(pill, `${label}: saved after the retry`).toHaveAttribute('data-save', 'saved')
    await expect(toast, `${label}: nothing on screen still says it is not saved`).toHaveCount(0)
    await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(kept), { message: `${label}: data.xlsx is what was kept` }).toBe(true)
    const added = (await realCopies()).filter((x) => !copiesBefore.includes(x))
    expect(added, `${label}: one copy for the save`).toHaveLength(1)
    expect((await folder.readFile(added[0])).equals(before), `${label}: the copy is the file before the save`).toBe(true)
    await openPopover()
    const n = copiesBefore.length + 1
    await expect(popover.getByText(/cópias? de segurança na pasta/)).toHaveText(`${n} ${n === 1 ? 'cópia' : 'cópias'} de segurança na pasta`)
    await page.keyboard.press('Escape')

    // and Desfazer undoes that one save
    await page.locator('[data-slot="undo"]').click()
    await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()
    await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(before), { message: `${label}: Desfazer brings the file back` }).toBe(true)
    await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeHidden({ timeout: 15_000 })
  }
})

test('an action whose save failed is never made twice: the page shows it as made, and the toast saves it (QA-D11, #304)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  page.setDefaultTimeout(20_000) // a missing control fails in seconds (the boot waits have their own limit)
  await openFolder(page, folder, syntheticXlsx, '#planear/objetivos')
  const add = page.getByRole('button', { name: 'Adicionar objetivo', exact: true })
  await expect(add).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const toast = page.locator('.ui-toast')
  const goals = page.locator('.goals .goal-top b')
  const existing = await goals.allTextContents()
  for (const name of ['Carro', 'Obras', 'Viagem']) {
    await add.click()
    await page.getByRole('textbox', { name: 'Nome' }).fill(name)
    await page.getByRole('textbox', { name: 'Valor objetivo (€)' }).fill('1000')
    await page.getByRole('button', { name: 'Guardar objetivo' }).click()
    await expect(goals.filter({ hasText: name })).toHaveCount(1)
  }
  const goalsNow = async () => (await goals.allTextContents()).filter((g) => !existing.includes(g)).sort()

  // goals are deleted by their row in the file, which has to hold the goal on screen (#75): the list must be up to date
  const refused = await failWrites(page, 'all', 'QuotaExceededError')
  await page.locator('.goal').filter({ hasText: 'Carro' }).getByRole('button', { name: 'Apagar' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Apagar objetivo' }).click()
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await expect.poll(goalsNow, { message: 'the list has the change, although it is not saved' }).toEqual(['Obras', 'Viagem'])
  // reads repeat the save in silence: one toast, and the indicator does not go back and forth
  await expect(toast.filter({ hasText: 'Não foi possível guardar.' })).toHaveCount(1)
  // wait for those reads: one still under way would save by itself before the click below
  let last = -1
  await expect.poll(async () => { const was = last; last = await refused(); return last === was }, { intervals: [700] }).toBe(true)
  await failWrites(page, 'all', null)
  await toast.getByRole('button', { name: 'Tentar outra vez' }).click()
  await expect(pill).toHaveAttribute('data-save', 'saved')
  await expect(toast.filter({ hasText: 'Não foi possível guardar.' })).toHaveCount(0)

  // access lost while saving: the expense is in the app, and giving access back saves it, once
  await page.goto('/#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
  const before = await folder.readFile('data.xlsx')
  await failWrites(page, 'all', 'NotAllowedError')
  const category = await tryExpense(page)
  await expect(pill).toHaveAttribute('data-state', 'lost')
  await expect(page.getByRole('dialog', { name: 'Adicionar' }), 'no form to submit again').toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: 'Despesa de' })).toHaveCount(0)
  await failWrites(page, 'all', null)
  await toast.filter({ hasText: 'Sem acesso à pasta «Casa Teste».' }).getByRole('button', { name: 'Dar acesso outra vez' }).click()
  await expect(pill).toHaveAttribute('data-save', 'saved')
  const total = async (bytes: Buffer, name: string) => {
    const file = testInfo.outputPath(name)
    await writeFile(file, bytes)
    return expenseTotal(file, 3, category)
  }
  const after = await folder.readFile('data.xlsx')
  expect(Math.round(((await total(after, 'after.xlsx')) - (await total(before, 'before.xlsx'))) * 100) / 100, 'added once').toBe(12.34)

  // what is in the folder, read again from the start
  await page.goto('/#planear/objetivos')
  await page.reload()
  await expect(add).toBeVisible({ timeout: BOOT_MS })
  await expect.poll(goalsNow, { message: 'only the goal that was deleted is gone' }).toEqual(['Obras', 'Viagem'])
})

test('a change made outside the app after a failed save is never overwritten: not by «Tentar outra vez», not by a read that repeats the save; both versions are kept (QA-D9, #164)', async ({ page, folder, syntheticXlsx }) => {
  page.setDefaultTimeout(20_000) // a missing control fails in seconds (the boot waits have their own limit)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const popover = page.locator('.storage-popover')
  const disk = () => folder.readFile('data.xlsx')
  // what «Excel» will save: another valid version of the file (an expense added here, then undone)
  await addExpense(page)
  await expect.poll(async () => (await disk()).equals(syntheticXlsx)).toBe(false)
  const outside = await disk()
  await page.locator('[data-slot="undo"]').click()
  await expect.poll(async () => (await disk()).equals(syntheticXlsx)).toBe(true)

  for (const by of ['«Tentar outra vez»', 'a read'] as const) {
    await failWrites(page, 'data.xlsx', 'NoModificationAllowedError') // open in Excel
    await tryExpense(page)
    await expect(pill, by).toHaveAttribute('data-save', 'failed')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Adicionar' })).toBeHidden()
    await pill.click()
    const download = page.waitForEvent('download')
    await popover.getByRole('button', { name: 'Descarregar ficheiro' }).click()
    const mine = await readFile(await (await download).path())
    await expect(popover).toBeHidden()

    // saved in Excel, then closed: writing works again, but the file is not the one the app knows
    await pill.click()
    await folder.writeFile('data.xlsx', outside)
    await failWrites(page, 'data.xlsx', null)
    if (by === 'a read') {
      await page.keyboard.press('Escape')
      await page.goto('/#receitas')
    } else await popover.getByRole('button', { name: 'Tentar outra vez' }).click()
    await expect(pill, `${by}: the outside change is noticed`).toHaveAttribute('data-state', 'external-change')
    expect((await disk()).equals(outside), `${by}: the outside version is still there`).toBe(true)
    // the page shows the change made here (QA-D11): the toast says where it goes and how to get it back
    await expect(page.locator('.ui-toast').filter({ hasText: 'a tua versão vai para uma cópia de segurança' })).toHaveCount(1)

    // leaving the folder now would lose the change made here: it asks first
    await expect(popover).toBeHidden()
    await pill.click()
    await popover.getByRole('button', { name: 'Esquecer esta pasta' }).click()
    const ask = page.getByRole('alertdialog', { name: 'Esquecer esta pasta sem guardar?' })
    await ask.getByRole('button', { name: 'Cancelar' }).click()
    await expect(ask).toBeHidden()

    // «Usar a versão do ficheiro»: the outside version stays and the app's own is the newest copy, one Desfazer away
    await pill.click()
    await popover.getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
    await expect(pill).toHaveAttribute('data-state', 'ready')
    expect((await disk()).equals(outside), `${by}: the file on disk is the outside version`).toBe(true)
    const newest = (await xlsxIn(folder, 'backups')).at(-1)!
    expect((await folder.readFile(newest)).equals(mine), `${by}: the change made here is the newest copy`).toBe(true)
    await page.locator('[data-slot="undo"]').click()
    await expect.poll(async () => (await disk()).equals(mine), { message: `${by}: Desfazer brings it back` }).toBe(true)
  }
})

test('a change made outside the app while a save is under way is not overwritten either (QA-D9, #164)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const category = await addExpense(page)
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(false)
  const before = await folder.readFile('data.xlsx')

  // «Excel» saves after the checks made before the copies: at the moment the worker opens data.xlsx to write it
  await Promise.all(page.workers().map((w) => w.evaluate((bytes) => {
    const FH = (self as unknown as { FileSystemFileHandle: { prototype: Record<string, unknown> } }).FileSystemFileHandle.prototype
    const create = FH.createWritable as (this: FileSystemFileHandle, o?: unknown) => Promise<FileSystemWritableFileStream>
    let done = false
    FH.createWritable = async function (this: FileSystemFileHandle, o?: unknown) {
      if (this.name === 'data.xlsx' && !done) {
        done = true
        const excel = await create.call(this)
        await excel.write(new Uint8Array(bytes))
        await excel.close()
      }
      return create.call(this, o)
    }
  }, [...syntheticXlsx])))
  await tryExpense(page)
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx), 'the outside version is still there').toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Adicionar' })).toBeHidden()

  await pill.click()
  await page.locator('.storage-popover').getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready')
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx), 'the file on disk is the outside version').toBe(true)
  // the expense refused above is in the newest copy
  const total = async (bytes: Buffer, name: string) => {
    const file = testInfo.outputPath(name)
    await writeFile(file, bytes)
    return expenseTotal(file, 3, category)
  }
  const kept = await folder.readFile((await xlsxIn(folder, 'backups')).at(-1)!)
  expect(Math.round(((await total(kept, 'kept.xlsx')) - (await total(before, 'before.xlsx'))) * 100) / 100).toBe(12.34)
})

test('data.xlsx saved but a copy not deleted: the retry finishes the job and is not taken for an outside change (QA-D9, #164)', async ({ page, folder, syntheticXlsx }) => {
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  await addExpense(page)
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)
  // Desfazer writes data.xlsx, then deletes the copy it used: only the deletion fails
  const refused = await failWrites(page, 'removals', 'NoModificationAllowedError')
  await page.locator('[data-slot="undo"]').click()
  await expect(pill).toHaveAttribute('data-save', 'failed')
  expect(await refused()).toBeGreaterThan(0)
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx), 'data.xlsx was written').toBe(true)
  // the page has read everything again: a read still under way would repeat the save by itself, before the click below
  await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()

  // reads repeat only what is missing: data.xlsx is in place and is not written again each time (#304)
  const written = async () => (await folder.list('')).find((e) => e.path === 'data.xlsx')!.lastModified
  const at = await written()
  const refusedBefore = await refused()
  await page.goto('/#receitas')
  await expect.poll(refused, { message: 'a read repeated the save' }).toBeGreaterThan(refusedBefore)
  await expect(page.getByRole('heading', { level: 1, name: /Receitas/ })).toBeVisible()
  expect(await written(), 'data.xlsx was not written again').toBe(at)
  /** no read under way still repeating the save */
  const settled = async () => {
    let last = -1
    await expect.poll(async () => { const was = last; last = await refused(); return last === was }, { intervals: [700] }).toBe(true)
  }
  await settled()

  await failWrites(page, 'removals', null)
  await pill.click()
  await page.locator('.storage-popover').getByRole('button', { name: 'Tentar outra vez' }).click()
  await expect(pill).toHaveAttribute('data-save', 'saved')
  await expect(pill).toHaveAttribute('data-state', 'ready')
  expect(await xlsxIn(folder, 'backups')).toEqual([])
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)

  // and the next change goes through: the app knows the file on disk as its own
  await page.goto('/#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
  await addExpense(page)
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(false)
  await expect(pill).toHaveAttribute('data-state', 'ready')

  // the same failure, and this time the file is saved outside the app before the retry: only the deletion is
  // missing, but the folder is not «Guardado» with a version the app has not read, and the copy stays (#304)
  const outside = await folder.readFile('data.xlsx')
  await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(1)
  await failWrites(page, 'removals', 'NoModificationAllowedError')
  await page.locator('[data-slot="undo"]').click()
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await settled()
  await folder.writeFile('data.xlsx', outside)
  await failWrites(page, 'removals', null)
  await page.goto('/#receitas')
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  expect((await folder.readFile('data.xlsx')).equals(outside), 'the outside version is still there').toBe(true)
  expect(await xlsxIn(folder, 'backups'), 'the copy was not deleted').toHaveLength(1)
})

/** Make the engine worker's reads of data.xlsx fail with a DOMException `name` (null: stop failing). */
async function failReads(page: Page, name: string | null) {
  await Promise.all(page.workers().map((w) => w.evaluate((n) => {
    const g = self as unknown as { __pdmFailRead?: string | null; __pdmReadPatched?: boolean }
    g.__pdmFailRead = n
    if (g.__pdmReadPatched) return
    g.__pdmReadPatched = true
    const read = Blob.prototype.arrayBuffer
    File.prototype.arrayBuffer = function (this: File) {
      return g.__pdmFailRead && this.name === 'data.xlsx'
        ? Promise.reject(new DOMException(`Simulated ${g.__pdmFailRead}`, g.__pdmFailRead)) : read.call(this)
    }
  }, name)))
}

test('«Usar a versão do ficheiro» when the file cannot be read: the screen says so, the app\'s version is kept, and trying again opens the file (QA-D13, #306)', async ({ page, folder, syntheticXlsx }) => {
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const useFile = async () => {
    await pill.click()
    await page.locator('.storage-popover').getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  }
  const appOpen = () => expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: 20_000 })
  const unreadable = page.getByRole('heading', { level: 1, name: 'Não conseguimos ler o ficheiro de dados desta pasta' })
  const disk = () => folder.readFile('data.xlsx')
  await addExpense(page)
  await expect.poll(async () => (await disk()).equals(syntheticXlsx)).toBe(false)
  const mine = await disk()

  // damaged by the other program; repaired there, and opened with «Tentar outra vez»
  const damaged = Buffer.from('not a workbook')
  await folder.writeFile('data.xlsx', damaged)
  await tryExpense(page) // refused: the change is noticed
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  await page.keyboard.press('Escape')
  await useFile()
  await expect(unreadable).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Escolher outra pasta' })).toBeVisible()
  expect((await disk()).equals(damaged), 'the file is not touched').toBe(true)
  const newest = (await xlsxIn(folder, 'backups')).at(-1)!
  expect((await folder.readFile(newest)).equals(mine), 'the app\'s version is the newest copy').toBe(true)
  await page.getByRole('button', { name: 'Tentar outra vez' }).click() // still damaged
  await expect(unreadable).toBeVisible({ timeout: 20_000 })
  await folder.writeFile('data.xlsx', syntheticXlsx)
  await page.getByRole('button', { name: 'Tentar outra vez' }).click()
  await appOpen()
  await expect(pill).toHaveAttribute('data-state', 'ready')
  expect((await disk()).equals(syntheticXlsx)).toBe(true)
  await page.locator('[data-slot="undo"]').click()
  await expect.poll(async () => (await disk()).equals(mine), { message: 'Desfazer brings the app\'s version back' }).toBe(true)

  // the access is refused in that moment: the folder is asked for again, and opens
  await folder.writeFile('data.xlsx', syntheticXlsx)
  await tryExpense(page)
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  await page.keyboard.press('Escape')
  await failReads(page, 'NotAllowedError')
  await useFile()
  await expect(page.getByRole('heading', { level: 1, name: 'Continuar com «Casa Teste»?' })).toBeVisible({ timeout: 20_000 })
  await failReads(page, null)
  await page.getByRole('button', { name: 'Abrir pasta' }).click()
  await appOpen()
  await expect(pill).toHaveAttribute('data-state', 'ready')
  await addExpense(page) // saving works from there
  await expect.poll(async () => (await disk()).equals(syntheticXlsx)).toBe(false)
  await expect(pill).toHaveAttribute('data-save', 'saved')
})

test('«Usar a versão do ficheiro» with a full disk: nothing is read over the app\'s version, it says why, and later keeps one copy of it (QA-D13, #306)', async ({ page, folder, syntheticXlsx }) => {
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const popover = page.locator('.storage-popover')
  await addExpense(page)
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(false)
  const mine = await folder.readFile('data.xlsx')
  await folder.writeFile('data.xlsx', syntheticXlsx)
  await tryExpense(page)
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  await page.keyboard.press('Escape')

  await failWrites(page, 'all', 'QuotaExceededError')
  await pill.click()
  await popover.getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(page.locator('.ui-toast').filter({ hasText: 'Não foi possível guardar. O disco está cheio.' })).toHaveCount(1)
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)
  await failWrites(page, 'all', null)
  await expect(popover).toBeHidden()
  await pill.click()
  await popover.getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready')
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)
  const copies = await Promise.all((await xlsxIn(folder, 'backups')).map((p) => folder.readFile(p)))
  expect(copies.filter((c) => c.equals(mine)), 'one copy of the app\'s version').toHaveLength(1)
})

// ---------------------------------------------------------------- «Abrir a cópia mais recente» (FE-2, #322)
const UNREADABLE = 'Não conseguimos ler o ficheiro de dados desta pasta'
const OPEN_COPY = { name: 'Abrir a cópia mais recente' }

/** A folder with `n` saves, and so `n` copies, whose data.xlsx another program then damages; the page on its screen. */
async function damagedFolder(page: Page, folder: MockFolder, xlsx: Buffer, n: number, damaged: Buffer) {
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, xlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  for (let i = 1; i <= n; i++) {
    await addExpense(page)
    await expect.poll(() => xlsxIn(folder, 'backups')).toHaveLength(i)
  }
  await expect(page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })).toHaveAttribute('data-save', 'saved')
  await folder.writeFile('data.xlsx', damaged)
}

test('a file that cannot be read: the newest copy that opens takes its place, the damaged file is kept, and Desfazer goes to the copy before (#322)', async ({ page, folder, syntheticXlsx, axeCheck }) => {
  const damaged = Buffer.from('not a workbook')
  await damagedFolder(page, folder, syntheticXlsx, 3, damaged)
  const copies = await xlsxIn(folder, 'backups')
  const [oldest, middle, newest] = await Promise.all(copies.map((p) => folder.readFile(p)))
  const cut = newest.subarray(0, newest.length - 400)
  await folder.writeFile(copies[2], cut)
  await page.reload()

  const screen = page.getByRole('main')
  await expect(page.getByRole('heading', { level: 1, name: UNREADABLE })).toBeVisible({ timeout: BOOT_MS })
  // the time in the copy's name is the person's own: the engine and the page agree on it (a few minutes ago)
  const [, h, m] = /-(\d\d)(\d\d)\d\d-\d+\.xlsx$/.exec(copies[1])!
  await expect(screen).toContainText(new RegExp(`Encontrámos 3 cópias de segurança nesta pasta\\. A mais recente que conseguimos abrir é de (hoje|ontem) às ${h}:${m} e pode não ter`))
  const now = await page.evaluate(() => new Date().getHours() * 60 + new Date().getMinutes())
  expect((now - (Number(h) * 60 + Number(m)) + 1440) % 1440, 'minutes since the copy').toBeLessThan(10)
  await axeCheck(page, 'unreadable, with copies')
  expect((await folder.readFile('data.xlsx')).equals(damaged), 'nothing is replaced before the click').toBe(true)

  await page.getByRole('button', OPEN_COPY).click()
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  await expect(page.getByRole('status').filter({ hasText: /Abrimos a cópia de segurança de (hoje|ontem) às/ })).toBeVisible()
  const disk = () => folder.readFile('data.xlsx')
  expect((await disk()).equals(middle), 'the file has the data of the copy').toBe(true)
  const kept = await xlsxIn(folder, 'backups/danificados')
  expect(kept).toHaveLength(1)
  expect((await folder.readFile(kept[0])).equals(damaged), 'the damaged file is still in the folder').toBe(true)
  expect(await xlsxIn(folder, 'backups'), 'every copy stays where it was').toEqual(copies)
  expect((await folder.readFile(copies[2])).equals(cut)).toBe(true)

  // another visit, and Desfazer: the copy before, never the damaged file nor the copy that does not open
  await page.reload()
  const undo = page.locator('[data-slot="undo"]')
  await expect(undo).not.toHaveAttribute('aria-disabled', 'true', { timeout: BOOT_MS })
  await undo.click()
  await expect.poll(async () => (await disk()).equals(oldest), { message: 'the copy before the one that was opened' }).toBe(true)
  await expect(page.getByRole('status').filter({ hasText: 'Última alteração desfeita.' }), 'one step: the damaged copy was newer').toBeVisible()
  expect((await folder.readFile(copies[2])).equals(cut), 'and it is still there').toBe(true)
  await addExpense(page) // and saving works from there
  await expect.poll(async () => (await disk()).equals(oldest)).toBe(false)
})

/** One part of a workbook with bytes changed in the middle, as a disk or a sync program can: the list of parts stays
 *  whole, so it still looks like an .xlsx (fixture_workbook.spoil). */
function spoiled(xlsx: Buffer, part: string): Buffer {
  const out = Buffer.from(xlsx)
  let at = out.indexOf('PK\x01\x02', 0, 'latin1') // the central directory
  while (out.toString('latin1', at + 46, at + 46 + out.readUInt16LE(at + 28)) !== part) {
    at = out.indexOf('PK\x01\x02', at + 46, 'latin1')
    if (at < 0) throw new Error(`no ${part}`)
  }
  const local = out.readUInt32LE(at + 42)
  const start = local + 30 + out.readUInt16LE(local + 26) + out.readUInt16LE(local + 28) + (out.readUInt32LE(at + 20) >> 1)
  for (let i = start; i < start + 8; i++) out[i] ^= 0xff
  return out
}

test('a file with one damaged sheet does not open: the newest copy is offered; and Desfazer passes a damaged copy, and says so (#362)', async ({ page, folder, syntheticXlsx, axeCheck }) => {
  const sheet = 'xl/worksheets/sheet3.xml'
  await damagedFolder(page, folder, syntheticXlsx, 3, spoiled(syntheticXlsx, sheet))
  const copies = await xlsxIn(folder, 'backups')
  const [oldest, middle, newest] = await Promise.all(copies.map((p) => folder.readFile(p)))
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: UNREADABLE })).toBeVisible({ timeout: BOOT_MS })
  await page.getByRole('button', OPEN_COPY).click()
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  expect((await folder.readFile('data.xlsx')).equals(newest)).toBe(true)

  await folder.writeFile(copies[1], spoiled(middle, sheet))
  await page.reload()
  const undo = page.locator('[data-slot="undo"]')
  await expect(undo).not.toHaveAttribute('aria-disabled', 'true', { timeout: BOOT_MS })
  await undo.click()
  const notice = page.getByRole('alert').filter({ hasText: 'Uma cópia de segurança está danificada e voltámos à anterior. Podem ter sido desfeitas várias alterações.' })
  await expect(notice).toBeVisible()
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(oldest)).toBe(true)
  expect((await folder.readFile(copies[1])).equals(spoiled(middle, sheet)), 'the damaged copy is not deleted').toBe(true)
  await axeCheck(page, 'undone past a damaged copy')
})

for (const [where, start] of [['in limited mode', '/?storage=limited#despesas'], ['for an empty folder', '/#despesas']] as const) {
  test(`a damaged file chosen ${where}: it says that it is damaged, not that it is something else (#362)`, async ({ page, folder, syntheticXlsx }) => {
    const DAMAGED = 'Este ficheiro está danificado e não o conseguimos abrir. Não o alterámos. Se tiveres outra cópia dele, abre essa.'
    const choose = (buffer: Buffer) => page.getByLabel('Abrir ficheiro de dados').setInputFiles({ name: 'livro.xlsx', mimeType: XLSX_TYPE, buffer })
    const problem = page.getByRole('alert')
    await page.goto(start)
    await page.getByRole('button', { name: where === 'in limited mode' ? 'Continuar em modo limitado' : 'Escolher pasta' }).click({ timeout: BOOT_MS })
    await choose(spoiled(syntheticXlsx, 'xl/worksheets/sheet3.xml'))
    await expect(problem).toHaveText(DAMAGED, { timeout: BOOT_MS })
    await choose(Buffer.from('not a workbook'))
    await expect(problem).toHaveText('Este ficheiro não é um ficheiro de dados do Pé-de-meia nem do Excel.')
    await choose(syntheticXlsx.subarray(0, syntheticXlsx.length - 400))
    await expect(problem).toHaveText(DAMAGED)
    expect(await folder.exists('data.xlsx'), 'nothing is written').toBe(false)
    await choose(syntheticXlsx)
    await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  })
}

test('a copy that cannot take the place of the damaged file changes nothing: a write refused, a full disk, a file that is whole again or damaged in another way (#322)', async ({ page, folder, syntheticXlsx }) => {
  const damaged = Buffer.from('not a workbook')
  await damagedFolder(page, folder, syntheticXlsx, 2, damaged)
  await page.reload()
  const heading = page.getByRole('heading', { level: 1, name: UNREADABLE })
  await expect(heading).toBeVisible({ timeout: BOOT_MS })
  const files = async () => Object.fromEntries(await Promise.all(['data.xlsx', ...await xlsxIn(folder, 'backups')].map(async (p) => [p, (await folder.readFile(p)).toString('base64')])))
  const before = await files()
  const problem = page.getByRole('main').getByRole('alert')
  const open = page.getByRole('button', OPEN_COPY)

  await failWrites(page, 'all', 'QuotaExceededError')
  await open.click()
  await expect(problem).toHaveText('Não foi possível abrir a cópia. O disco está cheio.')
  expect(await files()).toEqual(before)
  expect(await xlsxIn(folder, 'backups/danificados'), 'no empty file is left behind').toEqual([])

  await failWrites(page, 'data.xlsx', 'NoModificationAllowedError')
  await open.click()
  await expect(problem).toHaveText('Não foi possível abrir a cópia. Fecha o ficheiro no Excel e tenta outra vez.')
  expect(await files()).toEqual(before)
  await failWrites(page, 'all', null)

  // the other program was still writing: damaged in another way, then whole
  await folder.writeFile('data.xlsx', Buffer.from('still not a workbook'))
  await open.click()
  await expect(problem).toHaveText('O ficheiro ou as cópias mudaram entretanto. Confirma a data da cópia e tenta outra vez.')
  expect((await folder.readFile('data.xlsx')).toString()).toBe('still not a workbook')
  await folder.writeFile('data.xlsx', syntheticXlsx)
  await open.click()
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx), 'the file that opens is the one that stays').toBe(true)
  await expect(page.getByText(/Abrimos a cópia/)).toHaveCount(0)
  expect(await xlsxIn(folder, 'backups')).toEqual(Object.keys(before).slice(1))
  expect(await xlsxIn(folder, 'backups/danificados'), 'the damaged file, kept once however many tries').toHaveLength(1)
})

test('a copy never takes the place of the file while another window has the folder; once it is closed, it does (#322)', async ({ page, context, folder, syntheticXlsx }) => {
  const damaged = Buffer.from('not a workbook')
  await damagedFolder(page, folder, syntheticXlsx, 1, damaged) // this window has the folder open, and its lock
  const [copy] = await xlsxIn(folder, 'backups')
  const whole = await folder.readFile(copy)
  const b = await context.newPage()
  await MockFolder.install(b)
  await b.goto('/#despesas')
  await expect(b.getByRole('heading', { level: 1, name: UNREADABLE })).toBeVisible({ timeout: BOOT_MS })
  await expect(b.getByRole('main')).toContainText('Encontrámos 1 cópia de segurança nesta pasta. É de ')
  await b.getByRole('button', OPEN_COPY).click()
  await expect(b.getByRole('main').getByRole('alert')).toHaveText('Esta pasta está aberta noutra janela. Só uma janela pode guardar de cada vez.')
  const other = new MockFolder(b)
  expect((await other.readFile('data.xlsx')).equals(damaged)).toBe(true)

  await page.close()
  await b.getByRole('button', OPEN_COPY).click()
  await expect(b.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  expect((await other.readFile('data.xlsx')).equals(whole)).toBe(true)
  // the only copy is the one that is open: Desfazer says that there is nothing before it, and changes nothing
  await b.locator('[data-slot="undo"]').click()
  await expect(b.getByText('Não há alterações para desfazer').first()).toBeVisible()
  expect((await other.readFile('data.xlsx')).equals(whole)).toBe(true)
  expect((await other.readFile(copy)).equals(whole), 'the only copy stays in the folder').toBe(true)
})

test('while a copy is on its way to the place of the damaged file, another window takes the folder, or another program puts a whole file there: data.xlsx is not replaced (#322)', async ({ page, folder, syntheticXlsx }) => {
  const damaged = Buffer.from('not a workbook')
  await damagedFolder(page, folder, syntheticXlsx, 1, damaged)
  const copies = await xlsxIn(folder, 'backups')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: UNREADABLE })).toBeVisible({ timeout: BOOT_MS })
  const open = page.getByRole('button', OPEN_COPY)

  // it waits with the copy ready and data.xlsx about to be replaced
  const swap = await holdNextWrite(page, 'data.xlsx')
  await open.click()
  await swap.reached()
  await page.evaluate(async () => {
    const [lock] = (await navigator.locks.query()).held!.filter((l) => l.name!.startsWith('pe-de-meia:pasta:'))
    await new Promise<void>((taken) => {
      void navigator.locks.request(lock.name!, { steal: true }, () => new Promise<void>((r) => { (window as unknown as { __giveBack: () => void }).__giveBack = r; taken() }))
    })
  })
  await swap.go()
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Esta pasta está aberta noutra janela. Só uma janela pode guardar de cada vez.')
  expect((await folder.readFile('data.xlsx')).equals(damaged), 'nothing replaced once the folder was taken').toBe(true)
  await page.evaluate(() => (window as unknown as { __giveBack: () => void }).__giveBack())

  const again = await holdNextWrite(page, 'data.xlsx')
  await open.click()
  await again.reached()
  await folder.writeFile('data.xlsx', syntheticXlsx)
  await again.go()
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx), 'the whole file stays, and is the one that opens').toBe(true)
  await expect(page.getByText(/Abrimos a cópia/)).toHaveCount(0)
  expect(await xlsxIn(folder, 'backups')).toEqual(copies)
  expect(await xlsxIn(folder, 'backups/danificados'), 'kept once').toHaveLength(1)
})

test('the copy is already in the place of the damaged file, from a try that could not say so: the click says that it was opened (#322)', async ({ page, folder, syntheticXlsx }) => {
  await damagedFolder(page, folder, syntheticXlsx, 1, Buffer.from('not a workbook'))
  const [copy] = await xlsxIn(folder, 'backups')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: UNREADABLE })).toBeVisible({ timeout: BOOT_MS })
  await folder.writeFile('data.xlsx', await folder.readFile(copy))
  await page.getByRole('button', OPEN_COPY).click()
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  await expect(page.getByRole('status').filter({ hasText: /Abrimos a cópia de segurança de (hoje|ontem) às/ })).toBeVisible()
})

test('data.xlsx deleted outside the app while only a copy is left to delete: never «Guardado» without the file (QA-D13, #306)', async ({ page, folder, syntheticXlsx }) => {
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const popover = page.locator('.storage-popover')
  await addExpense(page)
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(false)
  // Desfazer writes data.xlsx, but not the deletion of the copy it used
  await failWrites(page, 'removals', 'NoModificationAllowedError')
  await page.locator('[data-slot="undo"]').click()
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await folder.remove('data.xlsx')
  await failWrites(page, 'removals', null)
  await page.goto('/#receitas') // a read repeats the save: only the deletion is missing, but so is the file
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  await pill.click()
  await popover.getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Pasta pronta para começar' })).toBeVisible({ timeout: 20_000 })
  expect(await folder.exists('data.xlsx')).toBe(false)
  const copies = await Promise.all((await xlsxIn(folder, 'backups')).map((p) => folder.readFile(p)))
  expect(copies.at(-1)!.equals(syntheticXlsx), 'the app\'s version is the newest copy').toBe(true)
})

test('the engine restarts and cannot read the file: the screen says so and trying again opens it, without reloading the page (QA-D13, #306)', async ({ page, folder, syntheticXlsx }) => {
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  await folder.writeFile('data.xlsx', Buffer.from('not a workbook'))
  // the engine worker dies: the page starts another one, which finds a file it cannot read
  await Promise.all(page.workers().map((w) => w.evaluate(() => { setTimeout(() => { throw new Error('simulated crash') }) })))
  const unreadable = page.getByRole('heading', { level: 1, name: 'Não conseguimos ler o ficheiro de dados desta pasta' })
  await page.goto('/#receitas') // a page that needs the engine
  await expect(unreadable).toBeVisible({ timeout: BOOT_MS })
  await folder.writeFile('data.xlsx', syntheticXlsx)
  await page.getByRole('button', { name: 'Tentar outra vez' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Receitas/ })).toBeVisible({ timeout: BOOT_MS })
  await expect(page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })).toHaveAttribute('data-state', 'ready')
})

/** The engine worker dies (an error nobody catches) and the page starts another one. Resolves with the new one there,
 *  which still has to load. */
async function crashEngine(page: Page) {
  const next = page.waitForEvent('worker')
  await page.workers()[0].evaluate(() => { setTimeout(() => { throw new Error('simulated crash') }) })
  await next
  await expect.poll(() => page.workers().length).toBe(1)
}

/** The engine worker dies in its next save: right before data.xlsx is replaced, or right after (before it can say so). */
async function dieOnSave(page: Page, when: 'before' | 'after') {
  await page.workers()[0].evaluate((at) => {
    const FH = (self as unknown as { FileSystemFileHandle: { prototype: Record<string, unknown> } }).FileSystemFileHandle.prototype
    const create = FH.createWritable as (this: FileSystemFileHandle, o?: unknown) => Promise<FileSystemWritableFileStream>
    FH.createWritable = async function (this: FileSystemFileHandle, o?: unknown) {
      const w = await create.call(this, o)
      if (this.name !== 'data.xlsx') return w
      const close = w.close.bind(w)
      w.close = async () => {
        if (at === 'after') await close()
        setTimeout(() => { throw new Error('simulated crash') })
        await new Promise(() => {})
      }
      return w
    }
  }, when)
}

const engineBanner = (page: Page) => page.getByRole('alert').filter({ hasText: 'A app teve um problema' })
const CRASH_TEXT = 'O que já estava guardado está seguro. Se a última alteração não aparecer, volta a fazê-la.'

test('the engine dies in the middle of a save: data.xlsx is whole, nothing stays «A guardar…», and the change is made once (§5.9, #164)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  test.setTimeout(240_000)
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const form = page.getByRole('dialog', { name: 'Adicionar' })
  const disk = () => folder.readFile('data.xlsx')
  const total = async (name: string, category: string) => {
    const file = testInfo.outputPath(name)
    await writeFile(file, await disk())
    return expenseTotal(file, 3, category)
  }
  const undo = async () => {
    await page.locator('[data-slot="undo"]').click()
    await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeVisible()
    await expect.poll(async () => (await disk()).equals(syntheticXlsx), { message: 'one Desfazer brings the file back' }).toBe(true)
  }

  for (const when of ['before', 'after'] as const) {
    await dieOnSave(page, when)
    const category = await tryExpense(page)
    await expect(engineBanner(page)).toContainText(CRASH_TEXT)
    // no answer came, so nothing says it was made: the form is still there, with what to do
    await expect(form.getByText(CRASH_TEXT)).toBeVisible()
    await expect(pill, `${when}: the save under way is over`).toHaveAttribute('data-save', 'saved', { timeout: BOOT_MS })
    await form.getByRole('button', { name: 'Fechar' }).first().click() // the form's own, not the toast's
    await expect(form).toBeHidden()
    await engineBanner(page).getByRole('button', { name: 'Fechar' }).click()
    const before = await total(`${when}.xlsx`, category)
    if (when === 'before') {
      expect((await disk()).equals(syntheticXlsx), 'data.xlsx is the version before the save').toBe(true)
      await addExpense(page) // as the message says: made again, and only this one counts
      await expect.poll(async () => (await disk()).equals(syntheticXlsx)).toBe(false)
      expect(await total('again.xlsx', category)).toBeCloseTo(before + 12.34, 2)
    } else {
      expect((await disk()).equals(syntheticXlsx), 'data.xlsx is the version after the save').toBe(false)
      await page.goto('/#receitas') // reads repeat a save that failed: there is none here
      await expect(page.getByRole('heading', { level: 1, name: /Receitas/ })).toBeVisible()
      await page.goto('/#despesas')
      await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
      expect(await total('after-reads.xlsx', category), 'not made twice').toBeCloseTo(before, 2)
    }
    await undo()
    if (when === 'after') expect(before, 'it was in the file').toBeCloseTo(await total('undone.xlsx', category) + 12.34, 2)
    await expect(page.getByRole('status').filter({ hasText: 'desfeita' })).toBeHidden({ timeout: 15_000 })
  }
})

test('the engine dies with a change that is only in the window: the next engine has it, and saves it once there is room, or access (QA-D15, #164)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  test.setTimeout(300_000)
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const popover = page.locator('.storage-popover')
  const disk = () => folder.readFile('data.xlsx')
  const copies = async () => (await folder.backups()).filter((b) => (b.size ?? 0) > 0).map((b) => b.path).sort()
  const total = async (bytes: Buffer, name: string, category: string) => {
    const file = testInfo.outputPath(name)
    await writeFile(file, bytes)
    return expenseTotal(file, 3, category)
  }
  const download = async () => {
    await expect(popover).toBeHidden()
    await pill.click()
    const file = page.waitForEvent('download')
    await popover.getByRole('button', { name: 'Descarregar ficheiro' }).click()
    return readFile(await (await file).path())
  }

  // the disk is full, for the new engine too: the indicator goes on saying the truth, and the change is there
  await failWrites(page, 'all', 'QuotaExceededError')
  const category = await tryExpense(page)
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await crashEngine(page)
  const refused = await failWrites(page, 'all', 'QuotaExceededError')
  await expect(engineBanner(page)).toContainText(CRASH_TEXT)
  await expect.poll(refused, { message: 'the new engine tries to save it', timeout: BOOT_MS }).toBeGreaterThan(0)
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await asksAndStays(page, 'a failed save, after a restart')
  const kept = await download()
  const before = await total(syntheticXlsx, 'original.xlsx', category)
  expect(await total(kept, 'kept.xlsx', category), 'the download has the change').toBeCloseTo(before + 12.34, 2)
  expect((await disk()).equals(syntheticXlsx), 'data.xlsx unchanged').toBe(true)

  // room again: exactly what was kept, with one copy, and Desfazer undoes it
  await failWrites(page, 'all', null)
  await page.locator('.ui-toast').getByRole('button', { name: 'Tentar outra vez' }).click()
  await expect(pill).toHaveAttribute('data-save', 'saved')
  expect((await disk()).equals(kept), 'data.xlsx is what was kept').toBe(true)
  const saved = await copies()
  expect(saved, 'one copy for the save').toHaveLength(1)
  expect((await folder.readFile(saved[0])).equals(syntheticXlsx), 'the file before the save').toBe(true)
  await page.locator('[data-slot="undo"]').click()
  await expect.poll(async () => (await disk()).equals(syntheticXlsx), { message: 'Desfazer brings the file back' }).toBe(true)

  // the access is lost, for the new engine too: it cannot read the folder, and still has the data and the change
  expect(await xlsxIn(folder, 'backups/redo'), 'the undone version, which the next change drops').toHaveLength(1)
  await failWrites(page, 'all', 'NotAllowedError')
  await tryExpense(page)
  await expect(pill).toHaveAttribute('data-state', 'lost')
  await crashEngine(page)
  await failReads(page, 'NotAllowedError')
  await failWrites(page, 'all', 'NotAllowedError')
  await page.goto('/#receitas')
  await expect(page.getByRole('heading', { level: 1, name: /Receitas/ })).toBeVisible({ timeout: BOOT_MS })
  await asksAndStays(page, 'access lost, after a restart')
  expect(await total(await download(), 'lost.xlsx', category)).toBeCloseTo(before + 12.34, 2)
  await failReads(page, null)
  await failWrites(page, 'all', null)
  await pill.click()
  await popover.getByRole('button', { name: 'Dar acesso outra vez' }).click()
  await expect(pill).toHaveAttribute('data-save', 'saved')
  expect(await total(await disk(), 'back.xlsx', category)).toBeCloseTo(before + 12.34, 2)
  expect(await xlsxIn(folder, 'backups/redo'), 'what that change dropped is gone too, though that engine never saw it').toEqual([])
})

test('the engine dies after a failed save and a change made outside the app: both versions are kept, and the one set aside does not come back (QA-D15, #164)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  test.setTimeout(240_000)
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const disk = () => folder.readFile('data.xlsx')
  const copies = async () => (await folder.backups()).filter((b) => (b.size ?? 0) > 0).map((b) => b.path).sort()
  const total = async (bytes: Buffer, name: string, category: string) => {
    const file = testInfo.outputPath(name)
    await writeFile(file, bytes)
    return expenseTotal(file, 3, category)
  }
  // the outside version: another valid file (an expense added here, then undone)
  const category = await addExpense(page)
  await expect.poll(async () => (await disk()).equals(syntheticXlsx)).toBe(false)
  const outside = await disk()
  await page.locator('[data-slot="undo"]').click()
  await expect.poll(async () => (await disk()).equals(syntheticXlsx)).toBe(true)
  const before = await total(syntheticXlsx, 'original.xlsx', category)

  await failWrites(page, 'all', 'QuotaExceededError')
  await tryExpense(page)
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await folder.writeFile('data.xlsx', outside)
  await crashEngine(page)
  // the new engine reads that version for the first time, and still knows that it is not the one it had
  await expect(pill).toHaveAttribute('data-state', 'external-change', { timeout: BOOT_MS })
  expect((await disk()).equals(outside), 'the outside version is still there').toBe(true)
  const older = await copies()
  await page.locator('.ui-toast').getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready')
  expect((await disk()).equals(outside)).toBe(true)
  const added = (await copies()).filter((c) => !older.includes(c))
  expect(added.length, 'the version made here is in the folder').toBeGreaterThan(0)
  expect(await total(await folder.readFile(added.at(-1)!), 'mine.xlsx', category)).toBeCloseTo(before + 12.34, 2)

  // from here on it is a copy like the others: an engine that dies now does not bring it back over the file
  await crashEngine(page)
  await addExpense(page)
  await expect(pill).toHaveAttribute('data-save', 'saved')
  await expect.poll(async () => (await disk()).equals(outside)).toBe(false)
  expect(await total(await disk(), 'next.xlsx', category)).toBeCloseTo((await total(outside, 'outside.xlsx', category)) + 12.34, 2)
})

test('the engine dies after a failed save and the next one cannot start with the change: it is still here, to download, and «Tentar outra vez» saves it (QA-D15, #164)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  test.setTimeout(180_000)
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const total = async (bytes: Buffer, name: string, category: string) => {
    const file = testInfo.outputPath(name)
    await writeFile(file, bytes)
    return expenseTotal(file, 3, category)
  }
  await failWrites(page, 'all', 'QuotaExceededError')
  const category = await tryExpense(page)
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await crashEngine(page)
  // no memory to put the change back: an error, but not one that ends the worker
  const memory = (enough: boolean) => page.workers()[0].evaluate((ok) => {
    const o = Object as unknown as { entries(v: object): unknown; real?: (v: object) => unknown }
    const real = o.real ??= o.entries
    o.entries = ok ? real : (v) => {
      if (Object.hasOwn(Object(v), 'data.xlsx')) throw new RangeError('Array buffer allocation failed')
      return real(v)
    }
  }, enough)
  await memory(false)
  await expect(page.getByRole('heading', { level: 1, name: 'Não conseguimos ler o ficheiro de dados desta pasta' })).toBeVisible({ timeout: BOOT_MS })
  await expect(page.getByText('As alterações que ainda não foram guardadas continuam aqui.')).toBeVisible()
  await asksAndStays(page, 'a change that is only in the window')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descarregar ficheiro' }).click()
  const kept = await readFile(await (await download).path())
  expect(await total(kept, 'kept.xlsx', category)).toBeCloseTo(await total(syntheticXlsx, 'original.xlsx', category) + 12.34, 2)
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx), 'data.xlsx unchanged').toBe(true)

  await memory(true)
  await page.getByRole('button', { name: 'Tentar outra vez' }).click()
  await expect(pill).toHaveAttribute('data-save', 'saved', { timeout: BOOT_MS })
  expect((await folder.readFile('data.xlsx')).equals(kept), 'data.xlsx is what was kept').toBe(true)
})

test('the engine dies after «Usar a versão do ficheiro» could not keep the app\'s version: that version is still here, and gets its copy later (QA-D15, #164)', async ({ page, folder, syntheticXlsx }) => {
  test.setTimeout(180_000)
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const popover = page.locator('.storage-popover')
  await addExpense(page)
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(false)
  const mine = await folder.readFile('data.xlsx')  // saved, and then replaced by another program
  await folder.writeFile('data.xlsx', syntheticXlsx)
  await tryExpense(page)
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  await page.keyboard.press('Escape')
  await failWrites(page, 'all', 'QuotaExceededError')
  await pill.click()
  await popover.getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(page.locator('.ui-toast').filter({ hasText: 'Não foi possível guardar. O disco está cheio.' })).toHaveCount(1)

  await crashEngine(page)
  await page.goto('/#receitas')
  await expect(page.getByRole('heading', { level: 1, name: /Receitas/ })).toBeVisible({ timeout: BOOT_MS })
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  await asksAndStays(page, 'the app\'s version is only in the window')
  await expect(popover).toBeHidden()
  await pill.click()
  await popover.getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })
  expect((await folder.readFile('data.xlsx')).equals(syntheticXlsx), 'the other program\'s version stays').toBe(true)
  const copies = await Promise.all((await xlsxIn(folder, 'backups')).map((p) => folder.readFile(p)))
  expect(copies.filter((c) => c.equals(mine)), 'one copy of the app\'s version').toHaveLength(1)
})

/** Python itself breaks (Pyodide's fatal error, as when memory runs out) in the next request: a browser function that
 *  its WebAssembly calls throws. The worker lives on, but nothing works in it any more. */
async function breakPython(page: Page) {
  await page.workers()[0].evaluate(() => {
    const breaks = (o: Record<string, unknown>, name: string) => {
      const real = o[name] as (...a: unknown[]) => unknown
      o[name] = function (this: unknown, ...a: unknown[]) {
        if (new Error().stack?.includes('wasm')) throw new Error('simulated fatal error')
        return real.apply(this, a)
      }
    }
    breaks(Date as unknown as Record<string, unknown>, 'now')
    breaks(TextDecoder.prototype as unknown as Record<string, unknown>, 'decode')
  })
}

test('Python breaks inside the engine: it starts again with the change that was not saved; when it stops for good, the change can still be downloaded (QA-D16, #164)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  test.setTimeout(240_000)
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const popover = page.locator('.storage-popover')
  const total = async (bytes: Buffer, name: string, category: string) => {
    const file = testInfo.outputPath(name)
    await writeFile(file, bytes)
    return expenseTotal(file, 3, category)
  }
  await failWrites(page, 'all', 'QuotaExceededError')
  const category = await tryExpense(page)
  await expect(pill).toHaveAttribute('data-save', 'failed')
  const before = await total(syntheticXlsx, 'original.xlsx', category)
  await breakPython(page)
  await page.goto('/#receitas')
  await expect(engineBanner(page)).toContainText('foi reiniciada')
  await expect(page.getByRole('heading', { level: 1, name: /Receitas/ })).toBeVisible({ timeout: BOOT_MS })
  await expect(pill).toHaveAttribute('data-save', 'saved', { timeout: BOOT_MS })
  expect(await total(await folder.readFile('data.xlsx'), 'saved.xlsx', category)).toBeCloseTo(before + 12.34, 2)

  // it is in the folder, and then undone: an engine that dies now has nothing to put back over the file
  await page.locator('[data-slot="undo"]').click()
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)
  await crashEngine(page)
  await page.goto('/#despesas')
  await failWrites(page, 'all', 'QuotaExceededError')
  await tryExpense(page)
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await crashEngine(page)
  await page.workers()[0].evaluate(() => { setTimeout(() => { throw new Error('simulated crash') }) })
  await expect(engineBanner(page)).toContainText('Recarrega a página para continuar.')
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await asksAndStays(page, 'no engine any more')
  await pill.click()
  const file = page.waitForEvent('download')
  await popover.getByRole('button', { name: 'Descarregar ficheiro' }).click()
  expect(await total(await readFile(await (await file).path()), 'rescued.xlsx', category)).toBeCloseTo(before + 12.34, 2)
})

/** Tries to close the window: the browser must ask, and the answer is to stay. */
async function asksAndStays(page: Page, what: string) {
  const dialog = page.waitForEvent('dialog', { timeout: 5_000 }).catch(() => null)
  await page.close({ runBeforeUnload: true })
  const d = await dialog
  expect(d?.type(), `${what}: the browser asks`).toBe('beforeunload')
  await d!.dismiss()
}

test('closing the window with a change that is only in it: the browser asks, for as long as the change is not in the folder; with everything saved it never does (QA-D14, #307)', async ({ page, folder, syntheticXlsx }) => {
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const popover = page.locator('.storage-popover')
  // the outside version used below: another valid file (an expense added here, then undone)
  await addExpense(page)
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(false)
  const outside = await folder.readFile('data.xlsx')
  await page.locator('[data-slot="undo"]').click()
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(syntheticXlsx)).toBe(true)

  // the save fails, and then the file is also changed outside the app
  await failWrites(page, 'all', 'QuotaExceededError')
  await tryExpense(page)
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await asksAndStays(page, 'a failed save')
  await folder.writeFile('data.xlsx', outside)
  await failWrites(page, 'all', null)
  await page.goto('/#receitas') // a read repeats the save, which notices it
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  await asksAndStays(page, 'changed outside the app')
  await pill.click()
  await popover.getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready')

  // the access is lost in the middle of a save
  await page.goto('/#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
  await failWrites(page, 'all', 'NotAllowedError')
  await tryExpense(page)
  await expect(pill).toHaveAttribute('data-state', 'lost')
  await asksAndStays(page, 'access lost')
  await failWrites(page, 'all', null)
  await pill.click()
  await popover.getByRole('button', { name: 'Dar acesso outra vez' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready')
  await expect(pill).toHaveAttribute('data-save', 'saved')

  // everything is in the folder: nothing is asked, even with the access lost
  await folder.configure({ permission: 'prompt' })
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(pill).toHaveAttribute('data-state', 'lost')
  let asked = false
  page.on('dialog', (d) => { asked = true; void d.accept() })
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Continuar com «Casa Teste»?' })).toBeVisible({ timeout: BOOT_MS })
  expect(asked, 'nothing is asked with everything saved').toBe(false)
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

/** Limited mode with the synthetic workbook open on Despesas. */
async function openLimited(page: Page, browserName: string, xlsx: Buffer, name = 'data.xlsx') {
  await page.goto(browserName === 'chromium' ? '/?storage=limited#despesas' : '/#despesas')
  await page.getByRole('button', { name: 'Continuar em modo limitado' }).click({ timeout: BOOT_MS })
  await page.getByLabel('Abrir ficheiro de dados').setInputFiles({ name, mimeType: XLSX_TYPE, buffer: xlsx })
  await expect(limitedPill(page)).toHaveAccessibleName(/tudo descarregado$/, { timeout: BOOT_MS })
}
const limitedPill = (page: Page) => page.getByRole('banner').getByRole('button', { name: /: Modo limitado · / })
/** What the recovery copies in the browser's storage say, without their content. */
const keptCopies = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('pe-de-meia-recuperacao', 1); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
  const all = await new Promise<{ name: string; changes: number; downloadedAt: number | null }[]>((ok) => { const r = db.transaction('copies').objectStore('copies').getAll(); r.onsuccess = () => ok(r.result) })
  db.close()
  return all.map((c) => ({ name: c.name, changes: c.changes, downloaded: c.downloadedAt != null }))
})

test('limited mode (no folder access), the recovery copy: change, reload, go on, close without warning, download from the copy (#294)', async ({ page, context, syntheticXlsx, browserName }, testInfo) => {
  await openLimited(page, browserName, syntheticXlsx)
  const category = await addExpense(page)
  await expect(limitedPill(page)).toHaveAccessibleName(/ 1 alteração por descarregar$/)
  page.on('dialog', (d) => void d.accept()) // «Sair do site?»
  await page.reload()

  const h1 = (p: Page, name: string) => p.getByRole('heading', { level: 1, name })
  await expect(h1(page, 'Tens 1 alteração por descarregar')).toBeVisible({ timeout: BOOT_MS })
  await expect(h1(page, 'Tens 1 alteração por descarregar')).toBeFocused()
  await expect(page.getByText('«data» · última alteração agora mesmo')).toBeVisible()
  await page.getByRole('button', { name: 'Continuar com este ficheiro' }).click()
  await expect(limitedPill(page)).toHaveAccessibleName(/ 1 alteração por descarregar$/, { timeout: BOOT_MS })
  // the screen said so: what was done before cannot be undone any more, and trying changes nothing
  await page.locator('[data-slot="undo"]').click()
  await expect(page.getByText('Não há alterações para desfazer').first()).toBeVisible()
  await expect(limitedPill(page)).toHaveAccessibleName(/ 1 alteração por descarregar$/)
  await addExpense(page)
  await expect(limitedPill(page)).toHaveAccessibleName(/ 2 alterações por descarregar$/)

  // the window goes without any question, as when an iPhone discards it; the next one downloads the copy at once
  const next = await context.newPage()
  await page.close()
  await next.goto(browserName === 'chromium' ? '/?storage=limited' : '/')
  await expect(h1(next, 'Tens 2 alterações por descarregar')).toBeVisible({ timeout: BOOT_MS })
  const download = next.waitForEvent('download')
  await next.getByRole('button', { name: 'Descarregar ficheiro' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('data.xlsx')
  const saved = testInfo.outputPath('data.xlsx')
  await file.saveAs(saved)
  const original = testInfo.outputPath('original.xlsx')
  await writeFile(original, syntheticXlsx)
  expect(expenseTotal(saved, 3, category)).toBeCloseTo(expenseTotal(original, 3, category) + 2 * 12.34, 2)
  await expect(h1(next, 'Confirma que o ficheiro ficou guardado')).toBeVisible()

  // nobody confirmed it: the next visit asks nothing first, but the copy is still there to download
  await next.reload()
  await next.getByRole('button', { name: 'Continuar em modo limitado' }).click({ timeout: BOOT_MS })
  await expect(next.getByText('Descarregaste «data» agora mesmo. Não encontras o ficheiro?')).toBeVisible()
  // opening the downloaded file proves that it was saved: the copy goes
  await next.getByLabel('Abrir ficheiro de dados').setInputFiles(saved)
  await expect(limitedPill(next)).toHaveAccessibleName(/tudo descarregado$/, { timeout: BOOT_MS })
  await expect.poll(() => keptCopies(next)).toEqual([])
})

test('limited mode (no folder access), the recovery copy with two windows: each keeps its own, an open one is not offered, deleting asks first (#294)', async ({ page, context, syntheticXlsx, browserName }) => {
  await openLimited(page, browserName, syntheticXlsx, 'casa.xlsx')
  await addExpense(page)
  await expect.poll(() => keptCopies(page)).toEqual([{ name: 'casa', changes: 1, downloaded: false }])
  // back from the browser's page cache, which lets go of the locks: the window goes on under a new id, with one copy
  const lockNames = () => page.evaluate(async () => (await navigator.locks.query()).held!.map((l) => l.name!).filter((n) => n.includes(':recuperacao:')))
  const before = await lockNames()
  expect(before).toHaveLength(1)
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await expect.poll(async () => { const now = await lockNames(); return now.length === 1 && now[0] !== before[0] }).toBe(true)
  await expect.poll(() => keptCopies(page)).toEqual([{ name: 'casa', changes: 1, downloaded: false }])

  // the first window is still open: the second starts as usual, and keeps a copy of its own
  const second = await context.newPage()
  await openLimited(second, browserName, syntheticXlsx, 'outra.xlsx')
  await addExpense(second)
  await expect.poll(async () => (await keptCopies(second)).map((c) => c.name).sort()).toEqual(['casa', 'outra'])
  await second.close()

  const third = await context.newPage()
  await third.goto(browserName === 'chromium' ? '/?storage=limited' : '/')
  await expect(third.getByText(/^«outra» · /)).toBeVisible({ timeout: BOOT_MS })
  await expect(third.getByText(/^Há mais/)).toHaveCount(0)
  await third.getByRole('button', { name: 'Apagar esta alteração' }).click()
  const ask = third.getByRole('alertdialog', { name: 'Apagar esta alteração?' })
  await ask.getByRole('button', { name: 'Cancelar' }).click()
  await expect(ask).toHaveCount(0)
  await expect(third.getByText(/^«outra» · /)).toBeVisible()
  await third.getByRole('button', { name: 'Apagar esta alteração' }).click()
  await ask.getByRole('button', { name: 'Apagar esta alteração' }).click()
  await expect(third.getByRole('heading', { level: 1, name: 'Abrir o ficheiro de dados' })).toBeVisible()
  expect(await keptCopies(third)).toEqual([{ name: 'casa', changes: 1, downloaded: false }])
  // and the window that was open all the time lost nothing
  await expect(limitedPill(page)).toHaveAccessibleName(/ 1 alteração por descarregar$/)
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

/** A second window on the folder `page` has open: it reads, and says that the other one has it. */
async function secondWindow(page: Page) {
  const pageB = await page.context().newPage()
  pageB.setDefaultTimeout(20_000)
  await MockFolder.install(pageB)
  await pageB.goto('/#despesas')
  await expect(pageB.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pillB = pageB.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  await expect(pillB).toHaveAttribute('data-state', 'locked-elsewhere')
  return { pageB, pillB }
}
const KEPT_HERE = 'Esta pasta está aberta noutra janela. As alterações que ainda não foram guardadas continuam aqui. Para as guardares, carrega em «Usar aqui».'

test('the folder is taken by another window while a change here could not be saved: it says so, writes nothing, and «Usar aqui» saves it or keeps both versions (QA-D12, #305)', async ({ page, folder, syntheticXlsx }, testInfo) => {
  test.setTimeout(240_000)
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const popover = page.locator('.storage-popover')
  const notice = page.locator('.storage-notice')
  const disk = () => folder.readFile('data.xlsx')
  const copies = async () => (await folder.backups()).filter((b) => (b.size ?? 0) > 0).map((b) => b.path).sort()
  const added = async (after: Buffer, before: Buffer, category: string) => {
    const [a, b] = [testInfo.outputPath('after.xlsx'), testInfo.outputPath('before.xlsx')]
    await writeFile(a, after)
    await writeFile(b, before)
    return Math.round((expenseTotal(a, 3, category) - expenseTotal(b, 3, category)) * 100) / 100
  }
  const { pageB, pillB } = await secondWindow(page)
  const takeB = async () => {
    await pageB.locator('.storage-notice').getByRole('button', { name: 'Usar aqui' }).click()
    await expect(pillB).toHaveAttribute('data-state', 'ready')
  }

  await failWrites(page, 'all', 'QuotaExceededError')
  const category = await tryExpense(page)
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await takeB()
  await expect(pill).toHaveAttribute('data-state', 'locked-elsewhere')
  await expect(notice).toContainText(KEPT_HERE)
  await expect(page.locator('.ui-toast').filter({ hasText: 'Não foi possível guardar.' }), 'said once, with what works now').toHaveCount(0)

  // the disk works again: the reads that used to repeat the save write nothing without the lock
  await failWrites(page, 'all', null)
  await page.goto('/#receitas')
  await expect(page.getByRole('heading', { level: 1, name: /Receitas/ })).toBeVisible()
  await page.goto('/#despesas')
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect((await disk()).equals(syntheticXlsx), 'A wrote nothing').toBe(true)
  expect(await copies()).toEqual([])
  await expect(notice).toContainText(KEPT_HERE)

  // leaving would lose the change: the tab and the folder ask
  await asksAndStays(page, 'the folder taken by another window')
  await pill.click()
  await popover.getByRole('button', { name: 'Esquecer esta pasta' }).click()
  const ask = page.getByRole('alertdialog', { name: 'Esquecer esta pasta sem guardar?' })
  await ask.getByRole('button', { name: 'Cancelar' }).click()
  await expect(ask).toBeHidden()

  // «Usar aqui»: B did not write, so the change is saved, once, with one copy
  await notice.getByRole('button', { name: 'Usar aqui' }).click()
  await expect(pill).toHaveAttribute('data-save', 'saved')
  await expect(pillB).toHaveAttribute('data-state', 'locked-elsewhere')
  await expect(pageB.locator('.storage-notice')).toContainText('Só uma pode guardar de cada vez.')
  const first = await disk()
  expect(await added(first, syntheticXlsx, category)).toBe(12.34)
  const [copy, ...more] = await copies()
  expect(more).toEqual([])
  expect((await folder.readFile(copy)).equals(syntheticXlsx)).toBe(true)

  // again, but this time B saves a change of its own: neither is lost
  await failWrites(page, 'all', 'QuotaExceededError')
  await tryExpense(page)
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await takeB()
  await addExpense(pageB)
  await expect.poll(async () => (await disk()).equals(first)).toBe(false)
  const fromB = await disk()
  await failWrites(page, 'all', null)
  await notice.getByRole('button', { name: 'Usar aqui' }).click()
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  expect((await disk()).equals(fromB), "B's version is still there").toBe(true)
  await page.locator('.ui-toast').getByRole('button', { name: 'Usar a versão do ficheiro' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready')
  expect((await disk()).equals(fromB)).toBe(true)
  const mine = await folder.readFile((await copies()).at(-1)!)
  expect(mine.equals(fromB)).toBe(false)
  expect(await added(mine, first, category), 'the change made here is the newest copy').toBe(12.34)
  await page.locator('[data-slot="undo"]').click()
  await expect.poll(async () => (await disk()).equals(mine), { message: 'Desfazer brings it back' }).toBe(true)
})

/** The engine worker's next write of data.xlsx, or of a copy, waits at the last moment: its content written, nothing
 *  committed. `reached`: it is waiting; `go`: let it end. */
async function holdNextWrite(page: Page, what: 'data.xlsx' | 'copy') {
  const engine = page.workers()[0]
  await engine.evaluate((want) => {
    const g = self as unknown as { __pdmGo?: (() => void) | null; __pdmHold?: string | null; __pdmHoldPatched?: boolean }
    g.__pdmHold = want
    g.__pdmGo = null
    if (g.__pdmHoldPatched) return
    g.__pdmHoldPatched = true
    const FH = (self as unknown as { FileSystemFileHandle: { prototype: Record<string, unknown> } }).FileSystemFileHandle.prototype
    const create = FH.createWritable as (this: FileSystemFileHandle, o?: unknown) => Promise<FileSystemWritableFileStream>
    FH.createWritable = async function (this: FileSystemFileHandle, o?: unknown) {
      const w = await create.call(this, o)
      if (g.__pdmHold && (g.__pdmHold === 'data.xlsx') === (this.name === 'data.xlsx')) {
        g.__pdmHold = null
        const write = w.write.bind(w)
        w.write = async (data) => {
          await write(data)
          await new Promise<void>((r) => { g.__pdmGo = r })
        }
      }
      return w
    }
  }, what)
  return {
    reached: () => expect.poll(() => engine.evaluate(() => !!(self as unknown as { __pdmGo?: unknown }).__pdmGo)).toBe(true),
    go: () => engine.evaluate(() => (self as unknown as { __pdmGo: () => void }).__pdmGo()),
  }
}

test('the folder is taken by another window in the middle of a save, or of «Usar a versão do ficheiro»: it stops there, what waited is refused, and «Usar aqui» goes on (QA-D12, #305)', async ({ page, folder, syntheticXlsx }) => {
  page.setDefaultTimeout(20_000)
  await openFolder(page, folder, syntheticXlsx, '#planear/objetivos')
  const add = page.getByRole('button', { name: 'Adicionar objetivo', exact: true })
  await expect(add).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  const notice = page.locator('.storage-notice')
  const goals = page.locator('.goals .goal-top b')
  const fill = async (name: string) => {
    await add.click()
    await page.getByRole('textbox', { name: 'Nome' }).fill(name)
    await page.getByRole('textbox', { name: 'Valor objetivo (€)' }).fill('1000')
  }
  const disk = () => folder.readFile('data.xlsx')
  await fill('Carro')
  await page.getByRole('button', { name: 'Guardar objetivo' }).click()
  await expect(goals.filter({ hasText: 'Carro' })).toHaveCount(1)
  await expect.poll(async () => (await disk()).equals(syntheticXlsx)).toBe(false)
  const withCar = await disk()
  const { pageB, pillB } = await secondWindow(page)
  const takeB = async () => {
    await pageB.locator('.storage-notice').getByRole('button', { name: 'Usar aqui' }).click()
    await expect(pillB).toHaveAttribute('data-state', 'ready')
    await expect(pill).toHaveAttribute('data-state', 'locked-elsewhere')
  }

  // A undoes, and that save waits right before data.xlsx is replaced; a second change waits behind it
  await fill('Obras')
  const save = await holdNextWrite(page, 'data.xlsx')
  await page.locator('[data-slot="undo"]').click()
  await save.reached()
  await page.getByRole('button', { name: 'Guardar objetivo' }).click()
  await takeB()
  await save.go()

  // the first one is made here and not in the folder; the second one is not made at all, and its form is still there
  await expect(notice).toContainText(KEPT_HERE)
  await expect(page.getByText(/Esta pasta está aberta noutra janela\. Só uma janela pode guardar/).first()).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Nome' })).toHaveValue('Obras')
  await expect(goals.filter({ hasText: 'Obras' })).toHaveCount(0)
  expect((await disk()).equals(withCar), 'nothing written after the folder was taken').toBe(true)

  await notice.getByRole('button', { name: 'Usar aqui' }).click()
  await expect(pill).toHaveAttribute('data-save', 'saved')
  expect((await disk()).equals(syntheticXlsx), 'the undone goal, and nothing else').toBe(true)

  // «Usar a versão do ficheiro», cut while it keeps the version made here as a copy
  await failWrites(page, 'all', 'QuotaExceededError')
  await page.getByRole('button', { name: 'Guardar objetivo' }).click()
  await expect(pill).toHaveAttribute('data-save', 'failed')
  await folder.writeFile('data.xlsx', withCar)
  await failWrites(page, 'all', null)
  await page.goto('/#receitas') // a read repeats the save, which notices the other version
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  const copies = async () => (await folder.backups()).filter((b) => (b.size ?? 0) > 0).map((b) => b.path).sort()
  const before = await copies()
  const reload = await holdNextWrite(page, 'copy')
  const useFile = page.locator('.ui-toast').getByRole('button', { name: 'Usar a versão do ficheiro' })
  await useFile.click()
  await reload.reached()
  await takeB()
  await reload.go()
  await expect(notice).toContainText(KEPT_HERE)
  expect(await copies(), 'no copy written after the folder was taken').toEqual(before)

  await notice.getByRole('button', { name: 'Usar aqui' }).click()
  await expect(pill).toHaveAttribute('data-state', 'external-change')
  await useFile.click()
  await expect(pill).toHaveAttribute('data-state', 'ready')
  expect((await disk()).equals(withCar)).toBe(true)
  expect((await copies()).length, 'the version made here is in the folder').toBeGreaterThan(before.length)
  await page.locator('[data-slot="undo"]').click()
  await page.goto('/#planear/objetivos')
  await expect(goals.filter({ hasText: 'Obras' }), 'and Desfazer brings it back').toHaveCount(1)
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

  // the same way out in the toast, which stays until the access is back, and in the indicator (#304)
  const toast = page.locator('.ui-toast').filter({ hasText: 'Sem acesso à pasta «Casa Teste».' })
  await expect(toast.getByRole('button', { name: 'Dar acesso outra vez' })).toHaveCount(1)
  await pill.click()
  await page.locator('.storage-popover').getByRole('button', { name: 'Dar acesso outra vez' }).click()
  await expect(pill).toHaveAttribute('data-state', 'ready')
  await expect(toast).toHaveCount(0)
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

/** Fill the expense dialog and submit, without expecting it to close (the save may be refused). Returns the category. */
async function tryExpense(page: Page): Promise<string> {
  await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Adicionar' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Ano', exact: true }).selectOption(String(YEAR))
  await dialog.getByRole('combobox', { name: 'Mês', exact: true }).selectOption('3')
  const category = dialog.getByRole('combobox', { name: /^Categoria/ })
  await expect(category).toBeEnabled()
  const chosen = await category.inputValue()
  await dialog.getByRole('textbox', { name: /^Valor/ }).fill('12,34')
  await dialog.getByRole('textbox', { name: /^Nota/ }).press('Enter')
  return chosen
}

test('two windows with no saved folder choose the same one: the second sees «aberta noutra janela» at once (#302)', async ({ page, context, folder, syntheticXlsx }) => {
  // both on the entry screen before either has chosen: the saved folder of one is news to the other
  const pageB = await context.newPage()
  const folderB = await MockFolder.install(pageB)
  await pageB.goto('/#despesas')
  const chooseB = pageB.getByRole('button', { name: 'Escolher pasta' })
  await expect(chooseB).toBeVisible({ timeout: BOOT_MS })
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  const pillA = page.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  await expect(pillA).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })

  await chooseB.click()
  const pillB = pageB.getByRole('banner').getByRole('button', { name: /^Casa Teste: / })
  await expect(pillB).toHaveAttribute('data-state', 'locked-elsewhere', { timeout: BOOT_MS })
  await expect(pillA).toHaveAttribute('data-state', 'ready')
  await tryExpense(pageB) // refused: nothing is written
  await expect(pageB.getByText(/Esta pasta está aberta noutra janela\. Só uma janela pode guardar/).first()).toBeVisible()
  await pageB.keyboard.press('Escape')
  expect(await xlsxIn(folderB, 'backups')).toHaveLength(0)
  expect((await folderB.readFile('data.xlsx')).equals(syntheticXlsx), 'B wrote nothing').toBe(true)

  // «Usar aqui» moves the saving, as with a saved folder (#76)
  await pageB.getByRole('button', { name: 'Usar aqui' }).first().click()
  await expect(pillB).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })
  await expect(pillA).toHaveAttribute('data-state', 'locked-elsewhere')
})

/** How many folders the browser still remembers: the last one chosen and the ones a window has open (handles.ts). */
const foldersKept = (page: Page) => page.evaluate(() => new Promise<string[]>((resolve, reject) => {
  const req = indexedDB.open('pe-de-meia', 1)
  req.onerror = () => reject(req.error)
  req.onsuccess = () => {
    const all = req.result.transaction('folders').objectStore('folders').getAll()
    all.onsuccess = () => { req.result.close(); resolve((all.result as unknown[]).flat().map((f) => (f as { name: string }).name)) }
  }
}))

test('a window that leaves the folder and comes back finds the same lock: after choosing another one, and after forgetting it (#320)', async ({ page, context, folder, syntheticXlsx }) => {
  await openFolder(page, folder, syntheticXlsx, '#despesas')
  const pill = (p: Page, name = 'Casa Teste') => p.getByRole('banner').getByRole('button', { name: new RegExp(`^${name}: `) })
  await expect(pill(page)).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })
  const pageB = await context.newPage()
  const folderB = await MockFolder.install(pageB)
  await pageB.goto('/#despesas')
  await expect(pill(pageB)).toHaveAttribute('data-state', 'locked-elsewhere', { timeout: BOOT_MS })

  // B: another folder, which it can write to, and then the first one again
  await folderB.configure({ folderName: 'Outra Casa' })
  await folderB.writeFile('data.xlsx', syntheticXlsx)
  await pill(pageB).click()
  await pageB.getByRole('button', { name: 'Escolher outra pasta' }).click()
  await expect(pill(pageB, 'Outra Casa')).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })
  expect((await foldersKept(pageB)).sort()).toEqual(['Casa Teste', 'Outra Casa'])
  await folderB.configure({ folderName: 'Casa Teste' })
  await pill(pageB, 'Outra Casa').click()
  await pageB.getByRole('button', { name: 'Escolher outra pasta' }).click()
  await expect(pill(pageB)).toHaveAttribute('data-state', 'locked-elsewhere', { timeout: BOOT_MS })
  await expect(pill(page)).toHaveAttribute('data-state', 'ready')
  expect(await foldersKept(pageB), 'no window has the other one any more').toEqual(['Casa Teste'])

  // B: forgets the folder and chooses it again
  await pill(pageB).click()
  await pageB.getByRole('button', { name: 'Esquecer esta pasta' }).click()
  await pageB.getByRole('button', { name: 'Escolher pasta' }).click()
  await expect(pill(pageB)).toHaveAttribute('data-state', 'locked-elsewhere', { timeout: BOOT_MS })
  await expect(pill(page)).toHaveAttribute('data-state', 'ready')
  await tryExpense(pageB) // refused: nothing is written
  await expect(pageB.getByText(/Esta pasta está aberta noutra janela\. Só uma janela pode guardar/).first()).toBeVisible()
  await pageB.keyboard.press('Escape')
  expect((await folderB.readFile('data.xlsx')).equals(syntheticXlsx), 'B wrote nothing').toBe(true)

  await pageB.getByRole('button', { name: 'Usar aqui' }).first().click()
  await expect(pill(pageB)).toHaveAttribute('data-state', 'ready', { timeout: BOOT_MS })
  await expect(pill(page)).toHaveAttribute('data-state', 'locked-elsewhere')

  // no window has the folder: forgetting it leaves nothing in the browser
  await page.close()
  await pill(pageB).click()
  await pageB.getByRole('button', { name: 'Esquecer esta pasta' }).click()
  await expect(pageB.getByRole('button', { name: 'Escolher pasta' })).toBeVisible()
  await expect.poll(() => foldersKept(pageB)).toEqual([])
})

// ---------------------------------------------------------------- the setup in an empty folder (P0-1, #276)

const SETUP_STEP = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })

/** Focus a control and press a key: the keyboard path, without counting Tab presses. */
async function press(target: Locator, key = 'Enter') {
  await target.focus()
  await target.press(key)
}

/** Steps 1 to 6 with the fewest answers: one person, the suggested expenses, nothing else. */
async function minimalAnswers(page: Page, household?: string) {
  await expect(SETUP_STEP(page, 'A tua casa')).toBeVisible()
  if (household != null) await page.getByRole('textbox', { name: /^Nome da casa/ }).fill(household)
  await page.getByRole('textbox', { name: 'Nome da pessoa 1' }).fill('Ana')
  await press(page.getByRole('button', { name: 'Continuar', exact: true }))
  await expect(SETUP_STEP(page, 'Em que mês começas?')).toBeVisible()
  await press(page.getByRole('button', { name: 'Continuar', exact: true }))
  await expect(SETUP_STEP(page, 'As despesas da casa')).toBeVisible()
  await press(page.getByRole('button', { name: 'Continuar', exact: true }))
  await press(page.getByRole('button', { name: 'Continuar sem vencimentos' }))
  await press(page.getByRole('button', { name: 'Continuar sem preencher' }))
  await expect(SETUP_STEP(page, 'Confirma antes de criar')).toBeVisible()
}

test('the setup, keyboard only with reduced motion: an empty folder, six steps, «Pronto», the app under the household\'s name (P0-1)', async ({ page, folder, axeCheck }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await press(page.getByRole('button', { name: 'Escolher pasta' }), 'Enter')
  await expect(SETUP_STEP(page, 'Pasta pronta para começar')).toBeVisible({ timeout: BOOT_MS })
  await expect(page.getByText(/cópias? de segurança de um ficheiro anterior/)).toHaveCount(0)
  await axeCheck(page, 'setup 3a')

  await press(page.getByRole('button', { name: 'Começar do zero' }))
  const h1 = SETUP_STEP(page, 'A tua casa')
  await expect(h1).toBeFocused()
  await expect(page).toHaveTitle(/^Passo 1 de 6: A casa/)
  // only the brand and the indicator in the top bar; the folder's name until the file exists
  await expect(page.getByRole('banner').getByRole('button')).toHaveCount(1)
  await expect(page.getByRole('banner').getByRole('button', { name: /^Casa Teste: Ficheiro por criar$/ })).toBeVisible()
  const household = page.getByRole('textbox', { name: /^Nome da casa/ })
  await expect(household).toHaveValue('Casa Teste')
  await household.focus()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('Casa E2E')
  // «Continuar» with the person's name missing: the field says so and takes the focus
  await press(page.getByRole('button', { name: 'Continuar', exact: true }))
  const person = page.getByRole('textbox', { name: 'Nome da pessoa 1' })
  await expect(person).toBeFocused()
  await expect(page.getByText('Escreve o nome da pessoa.')).toBeVisible()
  await axeCheck(page, 'setup step 1 with an error')
  await page.keyboard.type('Ana')
  await page.keyboard.press('Enter')  // Enter adds the next person
  await expect(page.getByRole('textbox', { name: 'Nome da pessoa 2' })).toBeFocused()
  await page.keyboard.type('Bruno')
  await press(page.getByRole('button', { name: 'Continuar', exact: true }))

  await expect(SETUP_STEP(page, 'Em que mês começas?')).toBeFocused()
  // the browser's Back goes to the previous step with the answers kept, Forward comes back
  await page.goBack()
  await expect(SETUP_STEP(page, 'A tua casa')).toBeFocused()
  await expect(page.getByRole('textbox', { name: 'Nome da pessoa 2' })).toHaveValue('Bruno')
  await page.goForward()
  await expect(SETUP_STEP(page, 'Em que mês começas?')).toBeFocused()
  await press(page.getByRole('button', { name: 'Continuar', exact: true }))

  // the category editor: Alt+↓ moves the first category one place down and keeps the focus on it
  await expect(SETUP_STEP(page, 'As despesas da casa')).toBeFocused()
  const first = page.getByRole('region', { name: 'Grupo Casa' }).getByRole('textbox', { name: 'Categoria em Casa' })
  await expect(first.nth(0)).toHaveValue('Renda ou prestação')
  await first.nth(0).focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(first.nth(1)).toHaveValue('Renda ou prestação')
  await expect(first.nth(1)).toBeFocused()
  await axeCheck(page, 'setup step 3')
  await press(page.getByRole('button', { name: 'Continuar', exact: true }))

  await expect(SETUP_STEP(page, 'Vencimentos')).toBeFocused()
  await page.getByRole('textbox', { name: /^Vencimento líquido de Ana/ }).focus()
  await page.keyboard.type('1234,5')
  await press(page.getByRole('button', { name: 'Continuar', exact: true }))
  await expect(SETUP_STEP(page, 'Contas')).toBeFocused()
  // the main account's balance: the Disponível opens at it (#298)
  await expect(page.getByRole('button', { name: 'Continuar sem preencher' })).toBeVisible()
  await page.getByRole('textbox', { name: /^Saldo da conta principal no início de / }).focus()
  await page.keyboard.type('2468,1')
  // another account, on its own: its name first, with room to write it
  await press(page.getByRole('button', { name: 'Adicionar conta' }))
  const name = page.getByRole('textbox', { name: 'Nome da conta' })
  await expect(name).toBeFocused()
  await page.keyboard.type('Mealheiro')
  await page.getByRole('textbox', { name: /^Saldo no início de / }).focus()
  await page.keyboard.type('100')
  const nameBox = (await name.boundingBox())!, typeBox = (await page.getByRole('radiogroup', { name: 'Tipo' }).boundingBox())!
  expect(nameBox.width).toBeGreaterThan(300)
  expect(nameBox.y + nameBox.height).toBeLessThanOrEqual(typeBox.y)
  await axeCheck(page, 'setup step 5')
  await press(page.getByRole('button', { name: 'Continuar', exact: true }))

  await expect(SETUP_STEP(page, 'Confirma antes de criar')).toBeFocused()
  await expect(page.getByText(/^Conta principal\s*2\s468,10\s€$/)).toBeVisible()
  await expect(page.getByText(/^«Mealheiro» \(Conta poupança\)\s*100,00\s€$/)).toBeVisible()
  await axeCheck(page, 'setup step 6')
  expect(await folder.list(''), 'the folder unchanged before «Criar ficheiro de dados»').toEqual([])
  await press(page.getByRole('button', { name: 'Criar ficheiro de dados' }))

  await expect(SETUP_STEP(page, 'Está tudo pronto')).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa E2E: / })
  await expect(pill).toHaveAttribute('data-state', 'ready')
  await expect(pill).toHaveAccessibleName('Casa E2E: Guardado agora mesmo')
  expect(await folder.exists('data.xlsx')).toBe(true)
  expect(await xlsxIn(folder, 'backups')).toEqual([])
  await axeCheck(page, 'setup done')
  await press(page.getByRole('button', { name: 'Começar a usar' }))
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible()
  await expect(pill).toBeVisible()
  // the app starts from that money: the Disponível is the main account's balance, the Património has both
  await expect(page.getByText(/^2\s468,10\s€$/).first()).toBeVisible()
  await expect(page.getByText(/^2\s568,10\s€$/).first()).toBeVisible()
  // no toast after the setup (Q5)
  await expect(page.getByRole('status').filter({ hasText: /pronta/ })).toHaveCount(0)

  // the balance can be corrected later, in Contas (#311): one save and one copy in the folder, and Desfazer gives the
  // file back as the setup made it
  const created = await folder.readFile('data.xlsx')
  await press(page.getByRole('navigation', { name: 'Páginas' }).getByRole('link', { name: 'Contas' }))
  await press(page.getByRole('button', { name: 'Alterar saldo inicial' }))
  const dialog = page.getByRole('dialog', { name: 'Saldo inicial da conta principal' })
  const balance = dialog.getByRole('textbox', { name: /^Saldo no início de / })
  await expect(balance).toBeFocused()
  await expect(balance).toHaveValue(/^2\s468,10$/)
  await axeCheck(page, 'the main account\'s opening balance')
  await balance.fill('')
  await page.keyboard.type('-50,5')
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(page.getByText(/^-50,50\s€$/).first()).toBeVisible()
  await expect.poll(async () => (await xlsxIn(folder, 'backups')).length).toBe(1)
  expect((await folder.readFile('data.xlsx')).equals(created)).toBe(false)
  await press(page.getByRole('status').getByRole('button', { name: 'Desfazer' }))
  await expect(page.getByText(/^2\s468,10\s€$/).first()).toBeVisible()
  await expect.poll(async () => (await folder.readFile('data.xlsx')).equals(created), { message: 'the file as the setup made it' }).toBe(true)
})

test('the setup with copies of a previous file: a warning before; a write that fails half way loses none; the copies end in backups/anteriores/ (P0-1, Q3)', async ({ page, folder, syntheticXlsx }) => {
  // the engine writes the folder from its Web Worker, where the folder mock's failures do not reach: the
  // worker's own data.xlsx writes are made to fail (a full disk) after the copies are already in place
  page.on('worker', (w) => void w.evaluate(() => {
    const g = self as unknown as { __pdmFailData?: boolean; __pdmPatched?: boolean }
    if (g.__pdmPatched) return
    g.__pdmPatched = true
    g.__pdmFailData = true
    const create = FileSystemFileHandle.prototype.createWritable
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, ...a: Parameters<typeof create>) {
      if (g.__pdmFailData && this.name === 'data.xlsx') return Promise.reject(new DOMException('Simulated', 'QuotaExceededError'))
      return create.apply(this, a)
    }
  }))
  await page.goto('/')
  const copy = 'backups/data-20261201-101010-000001.xlsx'
  await folder.writeFile(copy, syntheticXlsx)
  await page.getByRole('button', { name: 'Escolher pasta' }).click({ timeout: BOOT_MS })
  await expect(SETUP_STEP(page, 'Pasta pronta para começar')).toBeVisible({ timeout: BOOT_MS })
  await expect(page.getByText('Esta pasta tem 1 cópia de segurança de um ficheiro anterior. Se começares do zero, fica guardada à parte.')).toBeVisible()
  await page.getByRole('button', { name: 'Começar do zero' }).click()

  // the editor with the mouse only: drag «Renda ou prestação» by its handle to below «Água, luz e gás»
  await expect(SETUP_STEP(page, 'A tua casa')).toBeVisible()
  await page.getByRole('textbox', { name: 'Nome da pessoa 1' }).fill('Ana')
  await page.getByRole('button', { name: 'Continuar', exact: true }).click()
  await page.getByRole('button', { name: 'Continuar', exact: true }).click()
  await expect(SETUP_STEP(page, 'As despesas da casa')).toBeVisible()
  const casa = page.getByRole('region', { name: 'Grupo Casa' })
  const rows = casa.locator('[data-cat]')
  const from = (await rows.nth(0).locator('.setup-handle').boundingBox())!
  const to = (await rows.nth(3).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, to.y + 2, { steps: 12 })
  await page.mouse.up()
  await expect.poll(() => casa.getByRole('textbox', { name: 'Categoria em Casa' }).evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value)))
    .toEqual(['Supermercado', 'Água, luz e gás', 'Renda ou prestação', 'Internet e telemóvel'])
  // and remove one with the mouse, then Desfazer
  await casa.getByRole('button', { name: 'Remover Internet e telemóvel' }).click()
  // in the group: the same words are also announced in a live region elsewhere on the page
  await expect(casa.getByText('Categoria «Internet e telemóvel» removida.')).toBeVisible()
  await page.getByRole('button', { name: 'Desfazer' }).click()
  await expect(casa.getByRole('textbox', { name: 'Categoria em Casa' })).toHaveCount(4)
  await page.getByRole('button', { name: 'Continuar', exact: true }).click()
  await page.getByRole('button', { name: 'Continuar sem vencimentos' }).click()
  await page.getByRole('button', { name: 'Continuar sem preencher' }).click()
  await expect(SETUP_STEP(page, 'Confirma antes de criar')).toBeVisible()

  await page.getByRole('button', { name: 'Criar ficheiro de dados' }).click()
  const failed = page.getByRole('alert').filter({ hasText: 'Não foi possível criar o ficheiro de dados' })
  await expect(failed).toBeVisible({ timeout: BOOT_MS })
  await expect(failed).toContainText('O disco está cheio. As tuas respostas continuam aqui.')
  // stopped before data.xlsx: the copy is already in its new place, so it was not lost
  expect(await folder.exists('data.xlsx')).toBe(false)
  const all = [...await xlsxIn(folder, 'backups'), ...await xlsxIn(folder, 'backups/anteriores')]
  expect(all).toContain('backups/anteriores/data-20261201-101010-000001.xlsx')
  expect((await folder.readFile('backups/anteriores/data-20261201-101010-000001.xlsx')).equals(syntheticXlsx), 'the copy, byte for byte').toBe(true)

  for (const w of page.workers()) await w.evaluate(() => { (self as unknown as { __pdmFailData?: boolean }).__pdmFailData = false })
  await failed.getByRole('button', { name: 'Tentar outra vez' }).click()
  await expect(SETUP_STEP(page, 'Está tudo pronto')).toBeVisible({ timeout: BOOT_MS })
  // the first try had already put the copy aside: it is still told, and there is only one of it
  await expect(page.getByText(/Esta pasta tinha 1 cópia de segurança de um ficheiro anterior\./)).toBeVisible()
  expect(await folder.exists('data.xlsx')).toBe(true)
  expect(await xlsxIn(folder, 'backups')).toEqual([])
  expect(await xlsxIn(folder, 'backups/anteriores')).toEqual(['backups/anteriores/data-20261201-101010-000001.xlsx'])
  expect((await folder.readFile('backups/anteriores/data-20261201-101010-000001.xlsx')).equals(syntheticXlsx)).toBe(true)
})

test('the setup with copies of a previous file, the undone one too: «Pronto» says where they went (P0-1, Q3)', async ({ page, folder, syntheticXlsx }) => {
  await page.goto('/')
  await folder.writeFile('backups/data-20261201-101010-000001.xlsx', syntheticXlsx)
  await folder.writeFile('backups/redo/data-20261202-101010-000001.xlsx', syntheticXlsx)  // the version a Desfazer took back
  await page.getByRole('button', { name: 'Escolher pasta' }).click({ timeout: BOOT_MS })
  await expect(page.getByText('Esta pasta tem 2 cópias de segurança de um ficheiro anterior. Se começares do zero, ficam guardadas à parte.')).toBeVisible({ timeout: BOOT_MS })
  await page.getByRole('button', { name: 'Começar do zero' }).click()
  await minimalAnswers(page)
  await page.getByRole('button', { name: 'Criar ficheiro de dados' }).click()
  await expect(SETUP_STEP(page, 'Está tudo pronto')).toBeVisible({ timeout: BOOT_MS })
  await expect(page.getByText(/Esta pasta tinha 2 cópias de segurança de um ficheiro anterior\. Guardámo-las à parte/)).toBeVisible()
  expect(await xlsxIn(folder, 'backups')).toEqual([])
  expect(await xlsxIn(folder, 'backups/redo')).toEqual([])
  expect(await xlsxIn(folder, 'backups/anteriores')).toEqual(['backups/anteriores/data-20261201-101010-000001.xlsx', 'backups/anteriores/data-20261202-101010-000001.xlsx'])
})

test('the setup where a creation was cut short: the empty data.xlsx it left is no data file, and is written over (P0-1)', async ({ page, folder }) => {
  await page.goto('/')
  await folder.writeFile('data.xlsx', Buffer.alloc(0))
  await folder.writeFile('backups/data-copia.xlsx', Buffer.from('minha'))  // the person's own file: not a copy of the app's
  await page.getByRole('button', { name: 'Escolher pasta' }).click({ timeout: BOOT_MS })
  await expect(SETUP_STEP(page, 'Pasta pronta para começar')).toBeVisible({ timeout: BOOT_MS })
  await page.getByRole('button', { name: 'Começar do zero' }).click()
  await minimalAnswers(page)
  await page.getByRole('button', { name: 'Criar ficheiro de dados' }).click()
  await expect(SETUP_STEP(page, 'Está tudo pronto')).toBeVisible({ timeout: BOOT_MS })
  expect((await folder.readFile('data.xlsx')).length).toBeGreaterThan(1000)
  expect((await folder.readFile('backups/data-copia.xlsx')).toString()).toBe('minha')
  // and it is a workbook the engine opens again
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible({ timeout: BOOT_MS })
})

test('an empty data.xlsx next to copies of the app\'s is a damaged file, not an empty folder: nothing is offered over it (P0-1)', async ({ page, folder, syntheticXlsx }) => {
  await page.goto('/')
  await folder.writeFile('data.xlsx', Buffer.alloc(0))
  await folder.writeFile('backups/data-20261201-101010-000001.xlsx', syntheticXlsx)
  await page.getByRole('button', { name: 'Escolher pasta' }).click({ timeout: BOOT_MS })
  await expect(SETUP_STEP(page, 'Não conseguimos ler o ficheiro de dados desta pasta')).toBeVisible({ timeout: BOOT_MS })
  await expect(page.getByRole('button', { name: 'Começar do zero' })).toHaveCount(0)
})

test('the setup: an answer the engine refuses leads to its field, nothing is written, and the next try creates the file (P0-1, P3)', async ({ page, folder }) => {
  // the browser checks the same rules, so the engine is made to see a reserved name once, on the way to the worker
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage
    let once = true
    Worker.prototype.postMessage = function (this: Worker, msg: unknown, ...rest: unknown[]) {
      const c = (msg as { control?: { op?: string; answers?: { groups: { categories: string[] }[] } } })?.control
      if (once && c?.op === 'create' && c.answers) { once = false; c.answers.groups[0].categories[1] = 'Total' }
      return (post as (...a: unknown[]) => void).call(this, msg, ...rest)
    } as typeof Worker.prototype.postMessage
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Escolher pasta' }).click({ timeout: BOOT_MS })
  await expect(SETUP_STEP(page, 'Pasta pronta para começar')).toBeVisible({ timeout: BOOT_MS })
  await page.getByRole('button', { name: 'Começar do zero' }).click()
  await minimalAnswers(page)
  await page.getByRole('button', { name: 'Criar ficheiro de dados' }).click()

  const alert = page.getByRole('alert').filter({ hasText: 'Há um campo por corrigir' })
  await expect(alert).toBeVisible({ timeout: BOOT_MS })
  await expect(alert).toContainText('Supermercado: A app já usa «Supermercado» para outra coisa.')
  expect(await folder.exists('data.xlsx'), 'a refusal writes nothing').toBe(false)
  await alert.getByRole('button', { name: 'Ir para Despesas' }).click()
  await expect(SETUP_STEP(page, 'As despesas da casa')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Categoria em Casa' }).nth(1)).toBeFocused()
  await expect(page.getByRole('textbox', { name: 'Categoria em Casa' }).nth(1)).toHaveValue('Supermercado')
  // the refusal stays on the field until it changes; «Voltar à revisão» stops on it
  await page.getByRole('button', { name: 'Voltar à revisão' }).click()
  await expect(SETUP_STEP(page, 'As despesas da casa')).toBeVisible()
  await page.getByRole('textbox', { name: 'Categoria em Casa' }).nth(1).fill('Mercearia')
  await expect(page.getByText('A app já usa «Supermercado» para outra coisa.', { exact: false })).toHaveCount(0)

  await page.getByRole('button', { name: 'Voltar à revisão' }).click()
  await page.getByRole('button', { name: 'Criar ficheiro de dados' }).click()
  await expect(SETUP_STEP(page, 'Está tudo pronto')).toBeVisible({ timeout: BOOT_MS })
  expect(await folder.exists('data.xlsx')).toBe(true)
})

test('the setup in limited mode: the file is made in this window and the download is a workbook the engine reads (P0-1)', async ({ page }, testInfo) => {
  await page.goto('/?storage=limited')
  await expect(page.getByRole('heading', { level: 1, name: 'Modo limitado' })).toBeVisible({ timeout: BOOT_MS })
  await page.getByRole('button', { name: 'Continuar em modo limitado' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Abrir o ficheiro de dados' })).toBeVisible()
  await page.getByRole('button', { name: 'Começar do zero' }).click()
  await expect(page.getByRole('banner').getByRole('button', { name: 'Modo limitado · ficheiro por criar' })).toBeVisible()
  await minimalAnswers(page, 'Casa Limitada')
  await page.getByRole('button', { name: 'Criar ficheiro de dados' }).click()

  await expect(SETUP_STEP(page, 'O ficheiro de dados está criado')).toBeVisible({ timeout: BOOT_MS })
  const pill = page.getByRole('banner').getByRole('button', { name: /^Casa Limitada: Modo limitado · / })
  await expect(pill).toHaveAccessibleName('Casa Limitada: Modo limitado · ficheiro por descarregar')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descarregar ficheiro' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('data.xlsx')
  const saved = testInfo.outputPath('data.xlsx')
  await file.saveAs(saved)
  await expect(pill).toHaveAccessibleName('Casa Limitada: Modo limitado · tudo descarregado')
  // the engine reads it: the year the setup started in, with no expenses yet
  const year = await page.evaluate(() => new Date().getFullYear())
  expect(expenseTotal(saved, 1, 'Supermercado', year)).toBe(0)

  await page.getByRole('button', { name: 'Começar a usar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible()
})

test('limited mode (no folder access), the setup answers at once in every step, with a long list of categories too (MOB-12, #338)', async ({ page, browserName }) => {
  await page.goto(browserName === 'chromium' ? '/?storage=limited' : '/')
  await page.getByRole('button', { name: 'Continuar em modo limitado' }).click({ timeout: BOOT_MS })
  // the longest time the page was blocked: a timer that should fire every 50 ms
  await page.evaluate(() => {
    let last = performance.now()
    Object.assign(window, { __blocked: 0 })
    setInterval(() => { const now = performance.now(); (window as any).__blocked = Math.max((window as any).__blocked, now - last); last = now }, 50)
  })
  const answers = async (what: string) => {
    // grids directly inside grids, the most in a row: WebKit lays the content out again at every level. Counted in every
    // browser, because CI only has Chromium, which does not mind them
    const nested = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.setup *')].map((el) => {
      let n = 0
      for (let e: Element | null = el; e && getComputedStyle(e).display.endsWith('grid'); e = e.parentElement) n++
      return n
    })))
    expect(nested, `${what}: grids in a row`).toBeLessThanOrEqual(4)
    await page.waitForTimeout(100)
    expect(await page.evaluate(() => (window as any).__blocked), `${what}: ms blocked`).toBeLessThan(3000)
  }
  const next = (name: string) => page.getByRole('button', { name, exact: true }).click()

  await next('Começar do zero')
  await page.getByRole('textbox', { name: /^Nome da casa/ }).fill('Casa Teste')
  await page.getByRole('textbox', { name: 'Nome da pessoa 1' }).fill('Ana')
  await answers('step 1')
  await next('Continuar')
  await answers('step 2')
  await next('Continuar')
  await expect(SETUP_STEP(page, 'As despesas da casa')).toBeVisible()
  await answers('step 3')
  const home = page.getByRole('region', { name: 'Grupo Casa' })
  for (let i = 1; i <= 15; i++) {
    await home.getByRole('button', { name: 'Adicionar categoria' }).click()
    await home.getByRole('textbox', { name: 'Categoria em Casa' }).last().fill(`Categoria ${i}`)
  }
  await answers('step 3, a long list')
  await next('Continuar')
  await expect(SETUP_STEP(page, 'Vencimentos')).toBeVisible()
  await answers('step 4')
  await next('Continuar sem vencimentos')
  for (let i = 1; i <= 4; i++) {
    await next('Adicionar conta')
    await page.getByRole('textbox', { name: 'Nome da conta' }).last().fill(`Conta ${i}`)
  }
  await answers('step 5, with accounts')
  await next('Continuar')
  await expect(SETUP_STEP(page, 'Confirma antes de criar')).toBeVisible()
  await answers('step 6')
})

test.describe('on Android, where Chrome can open folders', () => {
  // as Chrome does when it asks for the desktop site: the user agent says Linux, so it cannot be what decides
  test.use({
    viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true,
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36',
  })

  test('the app stays in limited mode until folder mode is checked on real phones; ?storage=folder is for those checks (ADR-0011, #296)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Modo limitado' })).toBeVisible({ timeout: BOOT_MS })
    expect(await page.evaluate(() => 'showDirectoryPicker' in window), 'this browser can open folders').toBe(true)
    await page.getByRole('button', { name: 'Continuar em modo limitado' }).tap()
    await expect(page.getByRole('heading', { level: 1, name: 'Abrir o ficheiro de dados' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Escolher pasta' })).toHaveCount(0)

    await page.goto('/?storage=folder')
    await expect(page.getByRole('heading', { level: 1, name: 'Onde queres guardar os teus dados?' })).toBeVisible({ timeout: BOOT_MS })
    await expect(page.getByRole('button', { name: 'Escolher pasta' })).toBeVisible()
  })
})

test.describe('on a computer with a touch screen', () => {
  test.use({ hasTouch: true })

  test('folder mode, as on any computer (ADR-0011)', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Onde queres guardar os teus dados?' })).toBeVisible({ timeout: BOOT_MS })
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: 'reduce' } })

  test('a new file never downloaded survives a reload; the resume screens fit at 320 px, in both themes, with 44 px targets (#294)', async ({ page, axeCheck }, testInfo) => {
    const fits = async (what: string) => {
      for (const theme of ['light', 'dark'] as const) {
        // as themePref.ts does; the entry screens read the preference only when the page loads
        await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
        expect(await page.evaluate(() => document.documentElement.scrollWidth), what).toBeLessThanOrEqual(320)
        const cut = await page.locator('.entry-card :is(h1, p, .ui-notice__body):visible').evaluateAll((els) => els
          .filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent))
        expect(cut, `${what}: text wider than its box runs under what is beside it`).toEqual([])
        const small = await page.locator('.entry-card button:visible').evaluateAll((els) => els
          .map((el) => ({ name: el.textContent, r: el.getBoundingClientRect() })).filter(({ r }) => r.height < 44 || r.width < 44 || r.right > 320).map((x) => x.name))
        expect(small, what).toEqual([])
        await axeCheck(page, `${what} (${theme})`)
        await page.screenshot({ path: testInfo.outputPath(`${what}-${theme}.png`), fullPage: true })
      }
    }
    await page.goto('/?storage=limited')
    await expect(page.getByRole('heading', { level: 1, name: 'Modo limitado' })).toBeVisible({ timeout: BOOT_MS })
    await expect(page.getByText(/usa o Chrome ou o Edge num computador/)).toBeHidden()
    await fits('limited')
    await page.getByRole('button', { name: 'Continuar em modo limitado' }).tap()
    await page.getByRole('button', { name: 'Começar do zero' }).tap()
    await minimalAnswers(page, 'Casa Pequena')
    await page.getByRole('button', { name: 'Criar ficheiro de dados' }).tap()
    await expect(SETUP_STEP(page, 'O ficheiro de dados está criado')).toBeVisible({ timeout: BOOT_MS })
    page.on('dialog', (d) => void d.accept())
    await page.reload()

    await expect(page.getByRole('heading', { level: 1, name: 'Tens um ficheiro novo por descarregar' })).toBeVisible({ timeout: BOOT_MS })
    await expect(page.getByText('«Casa Pequena» · criado agora mesmo')).toBeVisible()
    await fits('new-file')
    await page.getByRole('button', { name: 'Abrir outro ficheiro' }).tap()
    await expect(page.getByText('Tens um ficheiro por descarregar: «Casa Pequena».')).toBeVisible()
    await fits('pick-waiting')
    await page.getByRole('button', { name: 'Voltar a este ficheiro' }).tap()
    await page.getByRole('button', { name: 'Descarregar ficheiro' }).tap()
    await expect(page.getByRole('heading', { level: 1, name: 'Confirma que o ficheiro ficou guardado' })).toBeVisible()
    await fits('downloaded')
    await page.getByRole('button', { name: 'Abrir outro ficheiro' }).tap()
    await expect(page.getByText(/^Descarregaste «Casa Pequena»/)).toBeVisible()
    await fits('pick-downloaded')
    await page.reload()
    await page.getByRole('button', { name: 'Continuar em modo limitado' }).tap()
    await page.getByRole('button', { name: 'Apagar a cópia' }).tap()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Apagar a cópia' }).tap()
    await expect(page.getByText(/^Descarregaste/)).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1, name: 'Abrir o ficheiro de dados' })).toBeFocused()
    expect(await keptCopies(page)).toEqual([])
  })

  test('the setup on a phone (320 px, touch): every step fits the screen, the row menu does it all, and no answer is kept in the browser (P0-1, ADR-0011)', async ({ page }) => {
    /** nothing sticks out sideways (the page would scroll, or widen, on a phone) */
    const fits = async (what: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth), what).toBeLessThanOrEqual(320)
      const out = await page.locator('button:visible, input:visible, select:visible').evaluateAll((els) => els
        .filter((el) => { const r = el.getBoundingClientRect(); return r.right > 321 || r.left < -1 }).map((el) => el.getAttribute('aria-label') ?? el.textContent))
      expect(out, what).toEqual([])
    }
    const next = async (name: string) => page.getByRole('button', { name, exact: true }).tap()

    await page.goto('/?storage=limited')
    await page.getByRole('button', { name: 'Continuar em modo limitado' }).tap({ timeout: BOOT_MS })
    await next('Começar do zero')
    await expect(SETUP_STEP(page, 'A tua casa')).toBeVisible()
    await page.getByRole('textbox', { name: /^Nome da casa/ }).fill('Casa Pequena')
    await page.getByRole('textbox', { name: 'Nome da pessoa 1' }).fill('Zulmira')
    await fits('step 1')
    await next('Continuar')
    await fits('step 2')
    await next('Continuar')
    await expect(SETUP_STEP(page, 'As despesas da casa')).toBeVisible()
    await fits('step 3')
    // no handle and no × here: the row's menu moves (its groups open inside it) and removes
    await page.getByRole('button', { name: 'Mais ações para Supermercado' }).tap()
    await page.getByRole('menuitem', { name: /^Mover para outro grupo/ }).tap()
    await fits('step 3, menu')
    await page.getByRole('menuitem', { name: 'Lazer', exact: true }).tap()
    await expect(page.getByRole('region', { name: 'Grupo Lazer' }).getByRole('textbox', { name: 'Categoria em Lazer' })).toHaveCount(4)
    await page.getByRole('button', { name: 'Mais ações para Farmácia' }).tap()
    await page.getByRole('menuitem', { name: /^Remover categoria/ }).tap()
    await expect(page.getByRole('region', { name: /^Grupo / }).getByText('Categoria «Farmácia» removida.')).toBeVisible()
    await fits('step 3, undo')
    await next('Continuar')
    await fits('step 4')
    await next('Continuar sem vencimentos')
    await fits('step 5')
    await page.getByRole('textbox', { name: /^Saldo da conta principal/ }).fill('4321,09')
    await next('Adicionar conta')
    await page.getByRole('textbox', { name: 'Nome da conta' }).fill('Conta Azul')
    await fits('step 5, an account')
    await next('Continuar')
    await expect(SETUP_STEP(page, 'Confirma antes de criar')).toBeVisible()
    await fits('step 6')

    // the answers have names and amounts: only in this page's memory (assistente.md §11, §13.14)
    const kept = await page.evaluate(async () => {
      const out = [JSON.stringify(localStorage), JSON.stringify(sessionStorage), JSON.stringify(history.state), document.cookie, location.href]
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open(name!); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
        for (const store of db.objectStoreNames) {
          out.push(JSON.stringify(await new Promise((ok, no) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })))
        }
        db.close()
      }
      return out.join('\n')
    })
    for (const answer of ['Casa Pequena', 'Zulmira', 'Conta Azul', '4321']) expect(kept).not.toContain(answer)

    await next('Criar ficheiro de dados')
    await expect(SETUP_STEP(page, 'O ficheiro de dados está criado')).toBeVisible({ timeout: BOOT_MS })
    await fits('done')
    await next('Continuar sem descarregar')
    await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible()
    // the whole navigation is back
    await expect(page.getByRole('navigation', { name: 'Páginas' }).getByRole('link')).toHaveCount(5)
  })
})
