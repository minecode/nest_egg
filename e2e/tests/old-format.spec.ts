/**
 * One workbook format (ADR-0007, #212) in a real browser: a workbook in the old format is refused with its message,
 * never converted, and left as it was. Synthetic data only (fixture-old.xlsx, written by scripts/seed_workspace.py).
 */
import { copyFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { API_URL, RUN_DIR } from '../fixtures/paths'
import { expect, test } from '../fixtures/test'

const OLD = join(RUN_DIR, 'fixture-old.xlsx')

test('a new workspace from an old workbook is refused with file_old_format', async ({ request }) => {
  const res = await request.post(`${API_URL}/api/workspaces`, {
    multipart: { name: 'E2E antigo', file: { name: 'antigo.xlsx', mimeType: 'application/octet-stream', buffer: await readFile(OLD) } },
  })
  expect(res.status()).toBe(400)
  const body = (await res.json()) as { code: string; detail: string }
  expect(body.code).toBe('file_old_format')
  expect(body.detail).toMatch(/^Este ficheiro está num formato antigo/)
})

test('a workbook already in the app in the old format: the message, and the file untouched', async ({ page, workspace }) => {
  const data = join(workspace.dir, 'data.xlsx')
  await copyFile(OLD, data)  // as if it had been there before the single format
  const raw = await readFile(data)
  const backups = (await workspace.backups()).length
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  await expect(page.getByText(/^Este ficheiro está num formato antigo que o Pé-de-meia já não abre\./).first()).toBeVisible()
  expect((await readFile(data)).equals(raw)).toBe(true)
  expect((await workspace.backups()).length).toBe(backups)
})
