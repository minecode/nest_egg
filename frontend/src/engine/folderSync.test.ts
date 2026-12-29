import { describe, expect, it } from 'vitest'
import { fakeDirectory, fakeMemFS } from '../test/fakeFolder'
import { changedOutside, classify, copyIn, diff, diskStamp, keepUnsaved, restoreUnsaved, sameStamp, snapshot, writeChanges, writeNewFile, writePutBack } from './folderSync'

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
    expect(c).toEqual({ hasData: true, otherFiles: true, stamp: await diskStamp(dir) })
    expect(fs.files()).toEqual({ '/pasta/data.xlsx': 'livro', '/pasta/backups/data-1.xlsx': 'b1', '/pasta/backups/redo/data-2.xlsx': 'r1' })
  })

  it('reports an empty folder', async () => {
    expect(await copyIn(fakeDirectory('Vazia'), fakeMemFS(), ROOT)).toEqual({ hasData: false, otherFiles: false, stamp: null })
  })

  it('stamps the version it read: a save made outside before the copy ends shows up as a change (QA-D10)', async () => {
    const dir = fakeDirectory('Casa Teste', { 'data.xlsx': 'v1', 'backups/data-1.xlsx': 'b1' })
    const before = await diskStamp(dir)
    const entries = dir.entries.bind(dir)
    dir.entries = async function* () {
      for await (const [name, h] of entries()) {
        yield [name, name !== 'data.xlsx' ? h : { ...h, getFile: async () => {
          const f = await (h as FileSystemFileHandle).getFile()
          const read = f.arrayBuffer.bind(f)
          f.arrayBuffer = async () => {
            const bytes = await read()
            const w = await (await dir.getFileHandle('data.xlsx')).createWritable()
            await w.write(enc('v2 from Excel'))
            await w.close()
            return bytes
          }
          return f
        } }] as [string, FileSystemHandle]
      }
    } as typeof dir.entries
    const fs = fakeMemFS()
    const { stamp } = await copyIn(dir, fs, ROOT)
    expect(fs.files()['/pasta/data.xlsx']).toBe('v1')
    expect(stamp).toEqual(before)
    expect(sameStamp(stamp, await diskStamp(dir))).toBe(false)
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

describe('a change that is not in the folder, in a new worker (QA-D15)', () => {
  /** A save that failed: a new copy, one copy rotated out, a new data.xlsx, and nothing of it in the folder. */
  async function failedSave() {
    const dir = fakeDirectory('Casa Teste', { 'data.xlsx': 'v1', 'backups/data-1.xlsx': 'old' })
    const fs = fakeMemFS()
    const { stamp } = await copyIn(dir, fs, ROOT)
    const synced = snapshot(fs, ROOT)
    fs.writeFile(`${ROOT}/backups/data-2.xlsx`, enc('v1'))
    fs.unlink(`${ROOT}/backups/data-1.xlsx`)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('v2'))
    return { dir, kept: keepUnsaved(fs, ROOT, diff(synced, snapshot(fs, ROOT)), stamp) }
  }
  async function newWorker(dir: FileSystemDirectoryHandle) {
    const fs = fakeMemFS()
    const { stamp } = await copyIn(dir, fs, ROOT)
    return { fs, stamp, inFolder: snapshot(fs, ROOT) }
  }

  it('is all that is left to save, and saving it ends the same way', async () => {
    const { dir, kept } = await failedSave()
    expect(kept.stamp).toEqual(await diskStamp(dir))
    const { fs, stamp, inFolder } = await newWorker(dir)
    expect(restoreUnsaved(fs, ROOT, kept, stamp)).toBe(true)
    const left = diff(inFolder, snapshot(fs, ROOT))
    expect(left).toEqual({ write: ['backups/data-2.xlsx', 'data.xlsx'], remove: ['backups/data-1.xlsx'] })
    await writeChanges(dir, fs, ROOT, left)
    expect(dir.files()).toEqual({ 'data.xlsx': 'v2', 'backups/data-2.xlsx': 'v1' })
  })

  it('the copy that failed left an empty file under its name: that is not the copy', async () => {
    const { dir, kept } = await failedSave()
    const w = await (await (await dir.getDirectoryHandle('backups')).getFileHandle('data-2.xlsx', { create: true })).createWritable()
    await w.close()
    const { fs, stamp, inFolder } = await newWorker(dir)
    restoreUnsaved(fs, ROOT, kept, stamp)
    expect(fs.files()['/pasta/backups/data-2.xlsx']).toBe('v1')
    expect(diff(inFolder, snapshot(fs, ROOT)).write).toEqual(['backups/data-2.xlsx', 'data.xlsx'])
  })

  it('a copy that is in the folder is not written again; with data.xlsx there too, nothing is left', async () => {
    const { dir, kept } = await failedSave()
    const first = await newWorker(dir)
    restoreUnsaved(first.fs, ROOT, kept, first.stamp)
    await writeChanges(dir, first.fs, ROOT, { write: ['backups/data-2.xlsx'], remove: [] })
    const second = await newWorker(dir)
    expect(restoreUnsaved(second.fs, ROOT, kept, second.stamp)).toBe(true)
    expect(diff(second.inFolder, snapshot(second.fs, ROOT)).write).toEqual(['data.xlsx'])
    // that worker died after writing data.xlsx and before it could say so
    await writeChanges(dir, second.fs, ROOT, { write: ['data.xlsx'], remove: [] })
    const third = await newWorker(dir)
    expect(restoreUnsaved(third.fs, ROOT, kept, third.stamp)).toBe(false)
    expect(diff(third.inFolder, snapshot(third.fs, ROOT))).toEqual({ write: [], remove: [] })
  })

  it('the next change reached the folder with it, and that worker died: it is there, as a copy', async () => {
    const { dir, kept } = await failedSave()
    const next = fakeDirectory('Casa Teste', { 'data.xlsx': 'v3 with v2 in it', 'backups/data-2.xlsx': 'v1', 'backups/data-3.xlsx': 'v2' })
    const there = await newWorker(next)
    expect(restoreUnsaved(there.fs, ROOT, kept, there.stamp)).toBe(false)
    expect(there.fs.files()['/pasta/data.xlsx']).toBe('v3 with v2 in it')

    // the copy got there and data.xlsx did not: the change is still to save
    const half = await (await (await dir.getDirectoryHandle('backups')).getFileHandle('data-3.xlsx', { create: true })).createWritable()
    await half.write(enc('v2'))
    await half.close()
    const back = await newWorker(dir)
    expect(restoreUnsaved(back.fs, ROOT, kept, back.stamp)).toBe(true)
    // and with no data.xlsx at all it is put back, never «Pasta pronta para começar»
    const gone = await newWorker(fakeDirectory('Casa Teste', { 'backups/data-3.xlsx': 'v2' }))
    expect(restoreUnsaved(gone.fs, ROOT, kept, gone.stamp)).toBe(true)
    expect(gone.fs.files()['/pasta/data.xlsx']).toBe('v2')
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

  it('a folder that is gone (moved, deleted, disk unplugged) is an error, not a missing data file (#109)', async () => {
    const notFound = () => new DOMException('gone', 'NotFoundError')
    const gone = {
      getFileHandle: async () => { throw notFound() },
      entries: () => ({ [Symbol.asyncIterator]: () => ({ next: async () => { throw notFound() } }) }),
    } as unknown as FileSystemDirectoryHandle
    const err = await diskStamp(gone).catch((e: unknown) => e)
    expect(err).toMatchObject({ name: 'NotFoundError' })
    expect(classify(err)).toEqual({ code: 'permission_lost', reason: 'not_found' })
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

describe('a new file from the setup (P0-1)', () => {
  const OLD = { 'backups/data-20261201-101010-000001.xlsx': 'b1', 'backups/redo/data-20261202-101010-000001.xlsx': 'r1', 'backups/anteriores/data-x.xlsx': 'a0' }

  it('copyIn brings backups/anteriores only when asked', async () => {
    const fs = fakeMemFS()
    await copyIn(fakeDirectory('Casa', OLD), fs, ROOT)
    expect(Object.keys(fs.files())).not.toContain('/pasta/backups/anteriores/data-x.xlsx')
    const fs2 = fakeMemFS()
    expect(await copyIn(fakeDirectory('Casa', OLD), fs2, ROOT, { aside: 'anteriores' })).toEqual({ hasData: false, otherFiles: false, stamp: null })
    expect(fs2.files()['/pasta/backups/anteriores/data-x.xlsx']).toBe('a0')
  })

  it('says when data.xlsx is empty (a creation cut short, or a damaged file: the worker tells them apart)', async () => {
    expect(await copyIn(fakeDirectory('Casa', { 'data.xlsx': '' }), fakeMemFS(), ROOT)).toEqual({ hasData: true, otherFiles: false, stamp: { size: 0, lastModified: 0 }, empty: true })
    expect(await copyIn(fakeDirectory('Casa', { 'data.xlsx': 'x' }), fakeMemFS(), ROOT)).toEqual({ hasData: true, otherFiles: false, stamp: { size: 1, lastModified: 7 } })
  })

  it.each([
    ['data.xlsx', {}],
    ['backups/anteriores/data-1.xlsx', { 'backups/data-1.xlsx': 'b1' }],
  ])('a write of %s that fails never removes the one another window wrote meanwhile', async (rel, initial) => {
    const dir = fakeDirectory('Casa', initial)
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT, { aside: 'anteriores' })
    const before = snapshot(fs, ROOT)
    fs.mkdirTree(`${ROOT}/backups/anteriores`)
    fs.writeFile(`${ROOT}/${rel}`, enc('meu'))
    // the other window finishes its own write while ours is under way, and ours then fails
    dir.failWrite = { path: rel, error: new DOMException('io', 'InvalidModificationError'), written: 'da outra janela' }
    await expect(writeNewFile(dir, fs, ROOT, diff(before, snapshot(fs, ROOT)))).rejects.toMatchObject({ name: 'InvalidModificationError' })
    expect(dir.files()[rel]).toBe('da outra janela')
  })

  it('a write that fails over an empty data.xlsx removes it', async () => {
    const dir = fakeDirectory('Casa', { 'data.xlsx': '' })
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT, { aside: 'anteriores' })
    const before = snapshot(fs, ROOT)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('novo'))
    dir.failWrite = { path: 'data.xlsx', error: new DOMException('cheio', 'QuotaExceededError') }
    await expect(writeNewFile(dir, fs, ROOT, diff(before, snapshot(fs, ROOT)))).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(dir.files()).toEqual({})
  })

  it('writes the moved copies first, then removes the old ones, then data.xlsx last', async () => {
    const dir = fakeDirectory('Casa', OLD)
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT, { aside: 'anteriores' })
    const before = snapshot(fs, ROOT)
    // what create does: move the copies of the previous file, the undone ones too, to anteriores; write data.xlsx
    fs.mkdirTree(`${ROOT}/backups/anteriores`)
    fs.writeFile(`${ROOT}/backups/anteriores/data-20261201-101010-000001.xlsx`, enc('b1'))
    fs.writeFile(`${ROOT}/backups/anteriores/data-20261202-101010-000001.xlsx`, enc('r1'))
    fs.unlink(`${ROOT}/backups/data-20261201-101010-000001.xlsx`)
    fs.unlink(`${ROOT}/backups/redo/data-20261202-101010-000001.xlsx`)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('novo'))
    const checks: string[] = []
    await writeNewFile(dir, fs, ROOT, diff(before, snapshot(fs, ROOT)), async () => { checks.push(`check after ${dir.log.length}`) })
    expect(dir.log).toEqual([
      'write backups/anteriores/data-20261201-101010-000001.xlsx',
      'write backups/anteriores/data-20261202-101010-000001.xlsx',
      'remove backups/data-20261201-101010-000001.xlsx',
      'remove backups/redo/data-20261202-101010-000001.xlsx',
      'write data.xlsx',
    ])
    expect(checks).toEqual(['check after 0', 'check after 4'])
    expect(dir.files()).toEqual({
      'data.xlsx': 'novo', 'backups/anteriores/data-20261201-101010-000001.xlsx': 'b1',
      'backups/anteriores/data-20261202-101010-000001.xlsx': 'r1', 'backups/anteriores/data-x.xlsx': 'a0',
    })
  })

  it('a check that fails before publishing leaves data.xlsx unwritten and no copy lost', async () => {
    const dir = fakeDirectory('Casa', { 'backups/data-1.xlsx': 'b1' })
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT, { aside: 'anteriores' })
    const before = snapshot(fs, ROOT)
    fs.mkdirTree(`${ROOT}/backups/anteriores`)
    fs.writeFile(`${ROOT}/backups/anteriores/data-1.xlsx`, enc('b1'))
    fs.unlink(`${ROOT}/backups/data-1.xlsx`)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('novo'))
    let n = 0
    await expect(writeNewFile(dir, fs, ROOT, diff(before, snapshot(fs, ROOT)), async () => { if (++n === 2) throw new Error('conflict') })).rejects.toThrow('conflict')
    expect(dir.files()).toEqual({ 'backups/anteriores/data-1.xlsx': 'b1' })
  })

  it('a failed copy stops before any removal', async () => {
    const dir = fakeDirectory('Casa', { 'backups/data-1.xlsx': 'b1' })
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT, { aside: 'anteriores' })
    const before = snapshot(fs, ROOT)
    fs.mkdirTree(`${ROOT}/backups/anteriores`)
    fs.writeFile(`${ROOT}/backups/anteriores/data-1.xlsx`, enc('b1'))
    fs.unlink(`${ROOT}/backups/data-1.xlsx`)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('novo'))
    dir.failNext = new DOMException('cheio', 'QuotaExceededError')
    await expect(writeNewFile(dir, fs, ROOT, diff(before, snapshot(fs, ROOT)))).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(dir.files()['backups/data-1.xlsx']).toBe('b1')
    expect(dir.files()['data.xlsx']).toBeUndefined()
  })

  it('a data.xlsx write that fails leaves no empty data.xlsx behind (the real API creates it on open), and the copies stay', async () => {
    const dir = fakeDirectory('Casa', { 'backups/data-1.xlsx': 'b1', 'notas.txt': 'minhas' })
    dir.createOnOpen = true
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT, { aside: 'anteriores' })
    const before = snapshot(fs, ROOT)
    fs.mkdirTree(`${ROOT}/backups/anteriores`)
    fs.writeFile(`${ROOT}/backups/anteriores/data-1.xlsx`, enc('b1'))
    fs.unlink(`${ROOT}/backups/data-1.xlsx`)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('novo'))
    dir.failWrite = { path: 'data.xlsx', error: new DOMException('cheio', 'QuotaExceededError') }
    await expect(writeNewFile(dir, fs, ROOT, diff(before, snapshot(fs, ROOT)))).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(dir.files()).toEqual({ 'backups/anteriores/data-1.xlsx': 'b1', 'notas.txt': 'minhas' })
    expect(await diskStamp(dir)).toBeNull()
  })

  it('a failed copy leaves no empty copy behind, and the original where it was', async () => {
    const dir = fakeDirectory('Casa', { 'backups/data-1.xlsx': 'b1' })
    dir.createOnOpen = true
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT, { aside: 'anteriores' })
    const before = snapshot(fs, ROOT)
    fs.mkdirTree(`${ROOT}/backups/anteriores`)
    fs.writeFile(`${ROOT}/backups/anteriores/data-1.xlsx`, enc('b1'))
    fs.unlink(`${ROOT}/backups/data-1.xlsx`)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('novo'))
    dir.failWrite = { path: 'backups/anteriores/data-1.xlsx', error: new DOMException('io', 'InvalidModificationError') }
    await expect(writeNewFile(dir, fs, ROOT, diff(before, snapshot(fs, ROOT)))).rejects.toMatchObject({ name: 'InvalidModificationError' })
    expect(dir.files()).toEqual({ 'backups/data-1.xlsx': 'b1' })
  })
})

describe('a copy in the place of a data file that cannot be read (#322)', () => {
  const FOLDER = { 'data.xlsx': 'estragado', 'backups/data-1.xlsx': 'b1', 'backups/data-2.xlsx': 'cortada', 'backups/danificados/data-0.xlsx': 'd0', 'notas.txt': 'minhas' }

  /** What the engine leaves in memory: the copy as data.xlsx, and the file that cannot be read, kept. */
  async function putBack(dir: FileSystemDirectoryHandle) {
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT, { aside: 'danificados' })
    expect(fs.files()['/pasta/backups/danificados/data-0.xlsx'], 'the names already taken are known').toBe('d0')
    const before = snapshot(fs, ROOT)
    fs.writeFile(`${ROOT}/backups/danificados/data-3.xlsx`, enc('estragado'))
    fs.writeFile(`${ROOT}/data.xlsx`, enc('b1'))
    return { fs, changes: diff(before, snapshot(fs, ROOT)) }
  }
  const KEPT = { 'backups/danificados/data-3.xlsx': 'estragado' }

  it('the damaged file is kept first and data.xlsx is written last, checked before it is touched and before it is replaced', async () => {
    const dir = fakeDirectory('Casa', FOLDER)
    const { fs, changes } = await putBack(dir)
    await writePutBack(dir, fs, ROOT, changes, async () => { dir.log.push('check') })
    expect(dir.log).toEqual(['write backups/danificados/data-3.xlsx', 'check', 'check', 'write data.xlsx'])
    expect(dir.files()).toEqual({ ...FOLDER, ...KEPT, 'data.xlsx': 'b1' })
  })

  it.each([1, 2])('check number %i says no: data.xlsx and the copies stay as they were', async (n) => {
    const dir = fakeDirectory('Casa', FOLDER)
    dir.createOnOpen = true
    const { fs, changes } = await putBack(dir)
    let checks = 0
    await expect(writePutBack(dir, fs, ROOT, changes, async () => { if (++checks === n) throw new Error('changed') })).rejects.toThrow('changed')
    expect(dir.files()).toEqual({ ...FOLDER, ...KEPT })
  })

  it('data.xlsx deleted meanwhile is not created again, not even empty', async () => {
    const dir = fakeDirectory('Casa', FOLDER)
    dir.createOnOpen = true
    const { fs, changes } = await putBack(dir)
    const stamp = await diskStamp(dir)
    await dir.removeEntry('data.xlsx')
    const check = async () => { if (!sameStamp(await diskStamp(dir), stamp)) throw new Error('changed') }
    await expect(writePutBack(dir, fs, ROOT, changes, check)).rejects.toThrow('changed')
    expect(Object.keys(dir.files())).not.toContain('data.xlsx')
  })

  it('a damaged file that cannot be kept stops there, and leaves no empty file', async () => {
    const dir = fakeDirectory('Casa', FOLDER)
    dir.createOnOpen = true
    const { fs, changes } = await putBack(dir)
    dir.failWrite = { path: 'backups/danificados/data-3.xlsx', error: new DOMException('cheio', 'QuotaExceededError') }
    await expect(writePutBack(dir, fs, ROOT, changes, async () => {})).rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(dir.files()).toEqual(FOLDER)
  })

  it('the damaged files are not read, nor taken for a change, in any other visit', async () => {
    const dir = fakeDirectory('Casa', FOLDER)
    dir.failRead = { path: 'backups/danificados/data-0.xlsx', error: new DOMException('offline', 'NotReadableError') }
    const fs = fakeMemFS()
    expect(await copyIn(dir, fs, ROOT)).toMatchObject({ hasData: true })
    expect(Object.keys(fs.files()).filter((p) => p.includes('danificados'))).toEqual([])
    const before = snapshot(fs, ROOT)
    fs.writeFile(`${ROOT}/data.xlsx`, enc('novo'))
    expect(diff(before, snapshot(fs, ROOT))).toEqual({ write: ['data.xlsx'], remove: [] })
  })

  it('one that cannot be read does not stop a copy from being opened, and is never written over; a lost permission does', async () => {
    const dir = fakeDirectory('Casa', FOLDER)
    dir.failRead = { path: 'backups/danificados/data-0.xlsx', error: new DOMException('offline', 'NotReadableError') }
    const fs = fakeMemFS()
    await copyIn(dir, fs, ROOT, { aside: 'danificados' })
    expect(fs.files()).toMatchObject({ '/pasta/data.xlsx': 'estragado', '/pasta/backups/danificados/data-0.xlsx': '' })
    expect(diff(snapshot(fs, ROOT), snapshot(fs, ROOT))).toEqual({ write: [], remove: [] })

    dir.failRead = { ...dir.failRead, error: new DOMException('denied', 'NotAllowedError') }
    await expect(copyIn(dir, fs, ROOT, { aside: 'danificados' })).rejects.toMatchObject({ name: 'NotAllowedError' })
    dir.failRead = { path: 'backups/data-1.xlsx', error: new DOMException('offline', 'NotReadableError') }
    await expect(copyIn(dir, fs, ROOT), 'a copy that Desfazer needs still does').rejects.toMatchObject({ name: 'NotReadableError' })
  })
})
