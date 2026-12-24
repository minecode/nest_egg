import { describe, expect, it } from 'vitest'
import { fakeDirectory, fakeMemFS } from '../test/fakeFolder'
import { changedOutside, classify, copyIn, diff, diskStamp, sameStamp, snapshot, writeChanges } from './folderSync'

const enc = (s: string) => new TextEncoder().encode(s)
const ROOT = '/pasta'

describe('copyIn', () => {
  it('copies only the app files and notes the others without reading them', async () => {
    const dir = fakeDirectory('Casa Teste', {
      'data.xlsx': 'livro', 'backups/data-1.xlsx': 'b1', 'backups/redo/data-2.xlsx': 'r1',
      'backups/notas.txt': 'não é da app', 'fotos/praia.jpg': 'x',
    })
    const fs = fakeMemFS()
    const c = await copyIn(dir, fs, ROOT)
    expect(c).toEqual({ hasData: true, otherFiles: true })
    expect(fs.files()).toEqual({ '/pasta/data.xlsx': 'livro', '/pasta/backups/data-1.xlsx': 'b1', '/pasta/backups/redo/data-2.xlsx': 'r1' })
  })

  it('reports an empty folder', async () => {
    expect(await copyIn(fakeDirectory('Vazia'), fakeMemFS(), ROOT)).toEqual({ hasData: false, otherFiles: false })
  })
})

describe('snapshot + diff + writeChanges', () => {
  it('writes new backups before data.xlsx, then deletes rotated backups; temp files never leave memory', async () => {
    const dir = fakeDirectory('Casa Teste', { 'data.xlsx': 'v1', 'backups/data-1.xlsx': 'old' })
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT)
    const before = snapshot(fs, ROOT)

    // what an engine write does: backup, rotation, new data.xlsx, a temp file left behind
    fs.writeFile(`${ROOT}/backups/data-2.xlsx`, enc('v1'))
    fs.unlink(`${ROOT}/backups/data-1.xlsx`)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('v2'))
    fs.writeFile(`${ROOT}/.data-tmp.tmp`, enc('temp'))
    const changes = diff(before, snapshot(fs, ROOT))
    expect(changes).toEqual({ write: ['backups/data-2.xlsx', 'data.xlsx'], remove: ['backups/data-1.xlsx'] })

    await writeChanges(dir, fs, ROOT, changes)
    expect(dir.log).toEqual(['write backups/data-2.xlsx', 'write data.xlsx', 'remove backups/data-1.xlsx'])
    expect(dir.files()).toEqual({ 'data.xlsx': 'v2', 'backups/data-2.xlsx': 'v1' })
  })

  it('sees a replaced file even with the same size (undo restores an older copy)', () => {
    const fs = fakeMemFS()
    fs.mkdirTree(ROOT)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('aa'))
    const a = snapshot(fs, ROOT)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('bb'))
    expect(diff(a, snapshot(fs, ROOT)).write).toEqual(['data.xlsx'])
  })

  it('stops at the first failure and leaves later files untouched', async () => {
    const dir = fakeDirectory('Casa Teste', { 'data.xlsx': 'v1' })
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT)
    const before = snapshot(fs, ROOT)
    fs.mkdirTree(`${ROOT}/backups`)
    fs.writeFile(`${ROOT}/backups/data-2.xlsx`, enc('v1'))
    fs.writeFile(`${ROOT}/data.xlsx`, enc('v2'))
    dir.failNext = new DOMException('cheio', 'QuotaExceededError')
    await expect(writeChanges(dir, fs, ROOT, diff(before, snapshot(fs, ROOT)))).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(dir.files()['data.xlsx']).toBe('v1')
  })
})

describe('QA cases', () => {
  it('says which files landed even when a later step fails: a retry must not take the app\'s own save for an outside one (QA-D9)', async () => {
    const dir = fakeDirectory('Casa Teste', { 'data.xlsx': 'v1', 'backups/data-1.xlsx': 'old' })
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT)
    const before = snapshot(fs, ROOT)
    fs.writeFile(`${ROOT}/backups/data-2.xlsx`, enc('v1'))
    fs.unlink(`${ROOT}/backups/data-1.xlsx`)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('v2'))
    const landed: string[] = []
    const run = writeChanges(dir, fs, ROOT, diff(before, snapshot(fs, ROOT)), {
      onWritten: async (rel) => {
        landed.push(`${rel}=${dir.files()[rel]}`)
        if (rel === 'data.xlsx') dir.failNext = new DOMException('ocupado', 'NoModificationAllowedError')  // the removal fails
      },
    })
    await expect(run).rejects.toMatchObject({ name: 'NoModificationAllowedError' })
    expect(landed).toEqual(['backups/data-2.xlsx=v1', 'data.xlsx=v2'])
  })

  it('a refusal right before data.xlsx is replaced leaves it as it is, with the copies already written (QA-D9)', async () => {
    const dir = fakeDirectory('Casa Teste', { 'data.xlsx': 'v1' })
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT)
    const before = snapshot(fs, ROOT)
    fs.mkdirTree(`${ROOT}/backups`)
    fs.writeFile(`${ROOT}/backups/data-2.xlsx`, enc('v1'))
    fs.writeFile(`${ROOT}/data.xlsx`, enc('v2'))
    const beforeCommit = async (rel: string) => { if (rel === 'data.xlsx') throw new Error('outside') }
    await expect(writeChanges(dir, fs, ROOT, diff(before, snapshot(fs, ROOT)), { beforeCommit })).rejects.toThrow('outside')
    expect(dir.files()).toEqual({ 'data.xlsx': 'v1', 'backups/data-2.xlsx': 'v1' })
  })

  it('changedOutside: another version on disk, never a missing or an empty data.xlsx (QA-D9)', async () => {
    const dir = fakeDirectory('Casa Teste', { 'data.xlsx': 'v1' })
    const known = await diskStamp(dir)
    expect(await changedOutside(dir, known)).toBe(false)
    expect(await changedOutside(fakeDirectory('Casa Teste', { 'data.xlsx': 'saved in Excel' }), known)).toBe(true)
    expect(await changedOutside(fakeDirectory('Casa Teste', { 'data.xlsx': 'x' }), null)).toBe(true)  // appeared since
    expect(await changedOutside(fakeDirectory('Casa Teste', { 'data.xlsx': '' }), known)).toBe(false)  // our own failed first write
    expect(await changedOutside(fakeDirectory('Casa Teste'), known)).toBe(false)
  })

  it('same mtime, same size, same inode but different bytes is still a change', async () => {
    const fs = fakeMemFS()
    fs.mkdirTree(ROOT)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('aa'))
    const a = snapshot(fs, ROOT)
    fs.overwriteInPlace(`${ROOT}/data.xlsx`, enc('bb'))
    expect(diff(a, snapshot(fs, ROOT)).write).toEqual(['data.xlsx'])
  })

  it('a backup already deleted on disk is not an error when rotation removes it', async () => {
    const dir = fakeDirectory('Casa Teste', { 'data.xlsx': 'v1', 'backups/data-1.xlsx': 'old' })
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT)
    const before = snapshot(fs, ROOT)
    await dir.getDirectoryHandle('backups').then((b) => b.removeEntry('data-1.xlsx'))  // deleted by hand
    fs.unlink(`${ROOT}/backups/data-1.xlsx`)
    await expect(writeChanges(dir, fs, ROOT, diff(before, snapshot(fs, ROOT)))).resolves.toBeUndefined()
  })

  it('data.xlsx deleted on disk shows up as an outside change', async () => {
    const dir = fakeDirectory('Casa Teste', { 'data.xlsx': 'v1' })
    const stamp = await diskStamp(dir)
    await dir.removeEntry('data.xlsx')
    expect(sameStamp(stamp, await diskStamp(dir))).toBe(false)
  })

  it('a sync that fails half way through backups/ writes nothing after it, and a retry finishes the job', async () => {
    const dir = fakeDirectory('Casa Teste', { 'data.xlsx': 'v1' })
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT)
    const synced = snapshot(fs, ROOT)
    fs.mkdirTree(`${ROOT}/backups`)
    fs.writeFile(`${ROOT}/backups/data-2.xlsx`, enc('v1'))
    fs.writeFile(`${ROOT}/backups/data-3.xlsx`, enc('v1b'))
    fs.writeFile(`${ROOT}/data.xlsx`, enc('v2'))
    dir.failWrite = { path: 'backups/data-3.xlsx', error: new DOMException('io', 'InvalidModificationError') }
    const now = snapshot(fs, ROOT)
    await expect(writeChanges(dir, fs, ROOT, diff(synced, now))).rejects.toMatchObject({ name: 'InvalidModificationError' })
    expect(dir.files()).toEqual({ 'data.xlsx': 'v1', 'backups/data-2.xlsx': 'v1' })  // old data.xlsx kept

    // the worker keeps the last synced snapshot, so the retry writes everything again
    await writeChanges(dir, fs, ROOT, diff(synced, now))
    expect(dir.files()).toEqual({ 'data.xlsx': 'v2', 'backups/data-2.xlsx': 'v1', 'backups/data-3.xlsx': 'v1b' })
  })
})

describe('diskStamp', () => {
  it('changes when the file on disk changes, and is null without a data file', async () => {
    const dir = fakeDirectory('Casa Teste', { 'data.xlsx': 'v1' })
    const a = await diskStamp(dir)
    expect(sameStamp(a, await diskStamp(dir))).toBe(true)
    const w = await (await dir.getFileHandle('data.xlsx')).createWritable()
    await w.write(enc('versão do Excel'))
    await w.close()
    expect(sameStamp(a, await diskStamp(dir))).toBe(false)
    expect(await diskStamp(fakeDirectory('Vazia'))).toBeNull()
  })
})

describe('classify', () => {
  it.each([
    ['NotAllowedError', 'permission_lost', 'denied'],
    ['NotFoundError', 'permission_lost', 'not_found'],
    ['QuotaExceededError', 'write_failed', 'disk_full'],
    ['NoModificationAllowedError', 'write_failed', 'busy'],
    ['AbortError', 'write_failed', 'io'],
  ])('%s → %s (%s)', (name, code, reason) => {
    expect(classify(new DOMException('x', name))).toEqual({ code, reason })
  })
})
