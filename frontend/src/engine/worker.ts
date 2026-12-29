/** The engine worker (roadmap Phase 2, ADR-003): Pyodide + the Python engine (backend/app), answering the
 *  API wire contract of transport/worker.ts plus the control messages of ./protocol.ts.
 *
 *  - Loading starts as soon as the worker exists ('loading' / 'ready' events), before any folder is chosen.
 *  - Messages are handled one at a time, in order: a request never sees a half-synced folder.
 *  - Folder mode: the folder's app files are copied into memory (ENGINE_DIR) at boot; after every request
 *    the changed files are written back to the folder BEFORE the answer is posted. If that fails, the change
 *    stays in memory until a later sync works, the save_failed event says so, and the request still gets the
 *    engine's answer: the change was made, only not saved yet (QA-D11). The page is given a copy of it ('unsaved'),
 *    for the worker that takes the place of this one if it dies (QA-D15).
 *  - Before every write request, and again before data.xlsx is written (a retry, or a read that repeats a failed
 *    save, comes later), data.xlsx on disk is compared with what was last read or written: a difference (edited
 *    in Excel) refuses the write with external_change.
 *  - Static assets are fetched from this origin only (public/engine/, built by `npm run engine`). */
import type { WireFile, WorkerControlMessage, WorkerEventMessage, WorkerRequestMessage, WorkerResponseMessage } from '../transport/worker'
import { changedOutside, classify, copyIn, DATA_FILE, diff, diskStamp, keepUnsaved, restoreUnsaved, sameStamp, snapshot, writeChanges, writeNewFile, writePutBack, type DiskStamp, type FolderContents, type MemFS, type Snapshot } from './folderSync'
import { ENGINE_DIR, type BootResult, type BootSource, type ControlMessage, type CopyOffer, type CopyTarget, type CreateResult, type CreateTarget, type EngineEvent, type OpenCopyResult, type SetupBody } from './protocol'
import { engineBaseURL } from './paths'

type PyProxy = { toJs(opts?: object): unknown; destroy(): void }
type Pyodide = {
  FS: MemFS & { mkdirTree(p: string): void }
  loadPackage(names: string[], opts?: object): Promise<unknown>
  unpackArchive(buf: ArrayBuffer, format: string, opts?: { extractDir?: string }): void
  runPython(code: string): unknown
  pyimport(name: string): Record<string, (...args: unknown[]) => PyProxy>
  toPy(v: unknown): PyProxy
  globals: { get(name: string): (...args: unknown[]) => PyProxy }
}

type WorkerScope = {
  location: Location
  postMessage(message: unknown, transfer?: Transferable[]): void
  onmessage: ((e: MessageEvent) => void) | null
}
const scope = self as unknown as WorkerScope
// Pyodide tells classic from module workers by calling importScripts('data:…') in a try/catch. A module
// worker cannot use importScripts anyway, but under Trusted Types that probe is reported as a CSP
// violation. Hiding the function makes Pyodide take the module-worker path without the probe.
;(self as unknown as { importScripts?: unknown }).importScripts = undefined
// the same folder the build's preload links point at (vite.config.ts); throws on a non-local base
const ENGINE_BASE = engineBaseURL(import.meta.env.BASE_URL, scope.location.origin)
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const t0 = performance.now()

const emit = (event: EngineEvent, transfer: Transferable[] = []) => scope.postMessage({ event } satisfies WorkerEventMessage, transfer)
const json = (status: number, body: unknown): Omit<WorkerResponseMessage, 'id'> => ({ status, body })
const fail = (status: number, code: string, detail: string, params?: Record<string, unknown>) =>
  json(status, params ? { detail, code, params } : { detail, code })
/** No folder is open here (also after a restart that could not read the file): `closed` tells the page to open it
 *  again (QA-D13). The code alone does not: the engine answers `precondition` for its own reasons too. */
const noFolder = () => fail(409, 'precondition', 'Ainda não há uma pasta aberta.', { closed: true })

// ---------------------------------------------------------------- loading
async function fetchBytes(rel: string, cache: RequestCache = 'default'): Promise<ArrayBuffer> {
  const url = new URL(rel, ENGINE_BASE)
  if (url.origin !== scope.location.origin) throw new Error('engine assets must be same-origin')
  const res = await fetch(url, { cache, credentials: 'same-origin' })
  if (!res.ok) throw new Error(`engine asset ${res.status}`)
  return res.arrayBuffer()
}

type Manifest = { pyodide: string; packages: string[]; wheels: string[]; engine: string; pdf: { packages: string[]; wheels: string[] } | null }
let manifest: Manifest | null = null

async function load(): Promise<Pyodide> {
  const steps = 5
  const step = (done: number, label: string) => emit({ type: 'loading', done, total: steps, label })
  step(0, 'A preparar a app')
  manifest = JSON.parse(new TextDecoder().decode(await fetchBytes('manifest.json', 'no-cache'))) as Manifest
  const indexURL = new URL(manifest.pyodide, ENGINE_BASE).href
  const mod = await import(/* @vite-ignore */ `${indexURL}pyodide.mjs`) as { loadPyodide(o: object): Promise<Pyodide> }
  step(1, 'A preparar a app')
  // Python's own output never reaches the console: it could carry workbook values (CLAUDE.md, privacy).
  const py = await mod.loadPyodide({ indexURL, packageBaseUrl: indexURL, stdout: () => {}, stderr: () => {}, checkAPIVersion: true })
  step(2, 'A preparar a app')
  await py.loadPackage(['pydantic'], { messageCallback: () => {}, errorCallback: () => {} })
  step(3, 'A preparar a app')
  const site = String(py.runPython('import site; site.getsitepackages()[0]'))
  const [engine, ...wheels] = await Promise.all([fetchBytes(manifest.engine), ...manifest.wheels.map((w) => fetchBytes(w))])
  for (const w of wheels) py.unpackArchive(w, 'zip', { extractDir: site })
  py.unpackArchive(engine, 'zip', { extractDir: '/engine-src' })
  step(4, 'A preparar a app')
  py.runPython(BOOTSTRAP)
  emit({ type: 'ready', ms: Math.round(performance.now() - t0) })
  return py
}

const BOOTSTRAP = `
import os, sys, json
sys.dont_write_bytecode = True
sys.path.insert(0, "/engine-src")
os.environ["SEED_XLSX"] = ""          # the dev harness seeds from data/data.xlsx; never here
os.environ["WORKSPACES_DIR"] = "/"    # only used by the stub below
from pathlib import Path
from app import worker_api, storage
from app.folder import is_damaged
from app.workspaces import WorkspaceError, validate_template

def _pdm_boot(folder, name):
    if hasattr(worker_api, "boot"):
        return worker_api.boot(folder, name)
    # TODO(backend boot): stub until app.worker_api.boot(folder) lands: one workspace "pasta" at /pasta
    from app import api
    from app.workbook_cache import forget
    if not Path(folder, "data.xlsx").is_file():
        return {"code": "folder_empty", "detail": "A pasta não tem um ficheiro de dados"}
    Path("/workspaces.json").write_text(json.dumps({"workspaces": [{"id": "pasta", "name": name,
        "created_at": "", "updated_at": "", "original_filename": "data.xlsx"}]}))
    api.store.cache_clear()
    forget(Path(folder, "data.xlsx"))
    return {"ws_id": "pasta", "name": name}

def _pdm_create(folder, body, name):
    return worker_api.create(folder, body, name)

def _pdm_open_copy(folder, copy, name):
    return worker_api.open_copy(folder, copy, name)

def _pdm_is_copy(folder, copy):
    path = Path(folder, "data.xlsx")
    return any(c.name == copy and c.read_bytes() == path.read_bytes() for c in storage.list_backups(path))

def _pdm_backup(folder):
    path = Path(folder, "data.xlsx")
    copies = storage.list_backups(path)
    if not copies or copies[-1].read_bytes() != path.read_bytes():  # one copy, however many tries (QA-D13)
        storage.backup(path)

def _pdm_backups(folder):
    return len(storage.list_backups(Path(folder, "data.xlsx")))

def _pdm_previous(folder):
    path = Path(folder, "data.xlsx")
    return len(storage.list_backups(path)) + len(storage.list_redo(path))

def _pdm_validate(path):
    try:
        validate_template(Path(path))
        return None
    except WorkspaceError as exc:
        return {"code": exc.code, "detail": str(exc), "damaged": is_damaged(Path(path))}
`

const engineReady: Promise<Pyodide> = load().catch((e: unknown) => {
  emit({ type: 'load_failed' })
  throw e
})
engineReady.catch(() => {})  // handled per message (engine_crash answers); not an unhandled rejection

/** The PDF stack (pdfplumber, pdfminer, cryptography…, ~3 MB) is loaded the first time a PDF arrives. */
let pdfReady: Promise<void> | null = null
function loadPdf(py: Pyodide): Promise<void> {
  pdfReady ??= (async () => {
    const pdf = manifest?.pdf
    if (!pdf) return  // not bundled: the engine answers with its own "cannot read PDF" error
    await py.loadPackage(pdf.packages, { messageCallback: () => {}, errorCallback: () => {} })
    const site = String(py.runPython('import site; site.getsitepackages()[0]'))
    for (const w of await Promise.all(pdf.wheels.map((w) => fetchBytes(w)))) py.unpackArchive(w, 'zip', { extractDir: site })
  })().catch((e: unknown) => { pdfReady = null; throw e })
  return pdfReady
}
const hasPdf = (files: Record<string, WireFile> | undefined) =>
  !!files && Object.values(files).some((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'))

// ---------------------------------------------------------------- state
type Served =
  /** `kept`: the data.xlsx (as in Snapshot) of the 'unsaved' the page has, if any */
  | { kind: 'folder'; handle: FileSystemDirectoryHandle; name: string; synced: Snapshot; stamp: DiskStamp; failed?: Snapshot; kept?: string }
  | { kind: 'memory'; name: string; demo: boolean; last: Snapshot }
let served: Served | null = null

const pyCall = (py: Pyodide, fn: string, ...args: unknown[]) => {
  const r = py.globals.get(fn)(...args)
  try {
    return (r && typeof r === 'object' && 'toJs' in r ? r.toJs({ dict_converter: Object.fromEntries }) : r) as Record<string, unknown> | null
  } finally {
    if (r && typeof r === 'object' && 'destroy' in r) r.destroy()
  }
}

/** How many backups Desfazer can use: the engine's own count (storage.list_backups), so a file the user put in
 *  backups/ by hand is never counted (#270). It runs after a write is already on disk, so it must never fail it:
 *  on any error it says 0 (Desfazer disabled, never wrongly enabled). */
const backupCount = (py: Pyodide, fn: '_pdm_backups' | '_pdm_previous' = '_pdm_backups'): number => {
  try {
    return Number(pyCall(py, fn, ENGINE_DIR)) || 0
  } catch {
    return 0
  }
}

/** A workbook of another format (ADR-0007): the engine's own code and text, never converted. */
const CONFLICT_TEXT = 'Esta pasta já tem um ficheiro de dados.'
const FORMAT_CODES = ['file_old_format', 'file_newer_format'] as const
const formatCode = (code: unknown): (typeof FORMAT_CODES)[number] | null =>
  FORMAT_CODES.find((c) => c === code) ?? null

const NOT_DATA_TEXT = 'Este ficheiro não é um ficheiro de dados do Pé-de-meia nem do Excel.'
const DAMAGED_TEXT = 'Este ficheiro está danificado e não o conseguimos abrir. Não o alterámos. Se tiveres outra cópia dele, abre essa.'
const notOpened = (reason?: string, params?: CopyOffer) =>
  fail(400, 'file_invalid', reason === 'damaged' ? DAMAGED_TEXT : NOT_DATA_TEXT, { ...params, ...(reason ? { reason } : {}) })

function bootEngine(py: Pyodide, name: string): Omit<WorkerResponseMessage, 'id'> {
  return bootAnswer(pyCall(py, '_pdm_boot', ENGINE_DIR, name) as EngineBoot, name)
}

type EngineBoot = { ws_id?: string; name?: string; code?: string; detail?: string; reason?: string; params?: CopyOffer } | null
function bootAnswer(r: EngineBoot, name: string): Omit<WorkerResponseMessage, 'id'> {
  if (!r?.ws_id) {
    served = null
    const format = formatCode(r?.code)
    if (format) return fail(400, format, r?.detail ?? '')
    return r?.code === 'folder_empty'
      ? fail(409, 'folder_empty', r.detail ?? '', { other_files: false })
      : notOpened(r?.reason, r?.params)
  }
  return json(200, { ws_id: r.ws_id, name: r.name ?? name } satisfies BootResult)
}

const writeMem = (py: Pyodide, path: string, bytes: ArrayBuffer) => {
  py.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')))
  py.FS.writeFile(path, new Uint8Array(bytes))
}

/** The folder's data.xlsx cannot be read: the offer to open a copy (CopyOffer) is about this very file. */
function offerFor(res: Omit<WorkerResponseMessage, 'id'>, stamp: DiskStamp): Omit<WorkerResponseMessage, 'id'> {
  const body = res.body as { code?: string; params?: CopyOffer } | undefined
  return body?.code === 'file_invalid' && body.params ? { ...res, body: { ...body, params: { ...body.params, stamp } } } : res
}

/** copyIn, with an empty data.xlsx (a creation cut short) taken for what it is: no data file, so the setup can
 *  start again. Only when the engine finds no copies of its own next to it: with copies it may be a real file
 *  that was damaged, and the app says it cannot read it (P0-1). */
async function readFolder(py: Pyodide, handle: FileSystemDirectoryHandle, opts?: Parameters<typeof copyIn>[3]) {
  const contents = await copyIn(handle, py.FS, ENGINE_DIR, opts)
  if (!contents.empty || backupCount(py, '_pdm_previous') > 0) return contents
  py.FS.unlink(`${ENGINE_DIR}/${DATA_FILE}`)
  return { ...contents, hasData: false }
}

/** Something else wrote data.xlsx since `atStart` (null, or the empty file of a creation cut short): a new file
 *  never goes over it. */
async function appeared(handle: FileSystemDirectoryHandle, atStart: DiskStamp): Promise<boolean> {
  const now = await diskStamp(handle)
  return !!now && !sameStamp(now, atStart)
}

async function boot(py: Pyodide, source: BootSource): Promise<Omit<WorkerResponseMessage, 'id'>> {
  served = null
  if (source.kind !== 'folder') {
    const bytes = source.kind === 'demo' ? await fetchBytes('demo.xlsx') : source.bytes
    clearDir(py.FS, ENGINE_DIR)
    writeMem(py, `${ENGINE_DIR}/${DATA_FILE}`, bytes)
    const name = source.kind === 'demo' ? 'Dados de exemplo' : source.name.replace(/\.xlsx$/i, '')
    const res = bootEngine(py, name)
    if (res.status === 200) served = { kind: 'memory', name, demo: source.kind === 'demo', last: snapshot(py.FS, ENGINE_DIR) }
    return res
  }
  const { handle, name, unsaved } = source
  let contents: FolderContents
  let atStart: DiskStamp = null
  try {
    if (source.seed) atStart = await diskStamp(handle)
    contents = await readFolder(py, handle)
  } catch (e) {
    const { code, reason } = classify(e)
    if (!unsaved) return fail(code === 'permission_lost' ? 403 : 500, code, permissionText(name), { reason })
    // The change does not need the folder to stay here, which is what the screen promises (QA-D15). The copies in the
    // folder are not known until it is opened again: Desfazer has only the ones not saved yet, and none is deleted.
    clearDir(py.FS, ENGINE_DIR)
    py.FS.mkdirTree(ENGINE_DIR)
    contents = { hasData: false, otherFiles: false, stamp: null }
  }
  if (source.seed) {
    if (contents.hasData) return fail(409, 'conflict', CONFLICT_TEXT)
    writeMem(py, '/tmp/seed.xlsx', source.seed.bytes)
    const problem = pyCall(py, '_pdm_validate', '/tmp/seed.xlsx') as { code?: string; detail?: string; damaged?: boolean } | null
    py.FS.unlink('/tmp/seed.xlsx')
    const format = formatCode(problem?.code)
    if (format) return fail(400, format, problem?.detail ?? '')
    if (problem) return notOpened(problem.damaged ? 'damaged' : 'not_template')
    writeMem(py, `${ENGINE_DIR}/${DATA_FILE}`, source.seed.bytes)
    try {
      if (await appeared(handle, atStart)) return fail(409, 'conflict', CONFLICT_TEXT)
      await writeChanges(handle, py.FS, ENGINE_DIR, { write: [DATA_FILE], remove: [] })
    } catch (e) {
      const { code, reason } = classify(e)
      return fail(code === 'permission_lost' ? 403 : 500, code, code === 'permission_lost' ? permissionText(name) : writeFailedText(reason), { reason })
    }
    contents = { ...contents, hasData: true, stamp: await diskStamp(handle).catch(() => null) }
  }
  const inFolder = snapshot(py.FS, ENGINE_DIR)
  const restored = !!unsaved && restoreUnsaved(py.FS, ENGINE_DIR, unsaved, contents.stamp)
  if (restored) unsaved.removed.forEach((rel) => inFolder.set(rel, ''))  // still to delete, also when the folder was not read
  else if (unsaved) emit({ type: 'unsaved', kept: null })
  if (!contents.hasData && !restored) {
    // copies of a previous file (the data file was deleted), the undone ones too: what «Começar do zero» sets aside
    return fail(409, 'folder_empty', 'A pasta não tem um ficheiro de dados', { other_files: contents.otherFiles, backups: backupCount(py, '_pdm_previous') })
  }
  const res = bootEngine(py, name)
  // with a change not saved yet, it is that version that does not open: a copy in its place would lose the change
  if (res.status !== 200) return restored ? res : offerFor(res, contents.stamp)
  // The stamp of the version read above, never of what is on disk by now: another program may have saved meanwhile,
  // and the next write has to see that as an outside change (QA-D10).
  served = restored
    ? { kind: 'folder', handle, name, synced: inFolder, stamp: unsaved.stamp, kept: snapshot(py.FS, ENGINE_DIR).get(DATA_FILE) }
    : { kind: 'folder', handle, name, synced: inFolder, stamp: contents.stamp }
  return json(200, { ...(res.body as BootResult), backups: backupCount(py) })
}

// ---------------------------------------------------------------- a new file (P0-1)
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const CREATE_STATUS: Record<string, number> = { validation: 400, conflict: 409 }

/** Thrown by the check before publishing: data.xlsx appeared in the folder meanwhile (another window). */
class AlreadyThere extends Error {}

/** The engine's create, in memory. Answers the engine's error as is ({code, detail, params}), or null. */
function createInMemory(py: Pyodide, answers: SetupBody, name: string): Omit<WorkerResponseMessage, 'id'> | CreateResult {
  const r = pyCall(py, '_pdm_create', ENGINE_DIR, JSON.stringify(answers), name) as
    (Partial<CreateResult> & { code?: string; detail?: string; params?: Record<string, unknown> }) | null
  if (r?.ws_id) return { ws_id: r.ws_id, name: r.name ?? name, household: r.household ?? answers.household, previous_backups: Number(r.previous_backups) || 0 }
  const code = typeof r?.code === 'string' ? r.code : 'engine_crash'
  return fail(CREATE_STATUS[code] ?? 500, code, r?.detail ?? 'Não foi possível criar o ficheiro de dados', r?.params)
}

async function create(py: Pyodide, target: CreateTarget, answers: SetupBody): Promise<Omit<WorkerResponseMessage, 'id'>> {
  if (target.kind === 'memory') {
    served = null
    clearDir(py.FS, ENGINE_DIR)
    py.FS.mkdirTree(ENGINE_DIR)
    const made = createInMemory(py, answers, target.name)
    if ('status' in made) return made
    served = { kind: 'memory', name: target.name, demo: false, last: snapshot(py.FS, ENGINE_DIR) }
    const bytes = py.FS.readFile(`${ENGINE_DIR}/${DATA_FILE}`).slice().buffer
    return { status: 200, body: { ...made, previous_backups: 0, backups: backupCount(py) } satisfies CreateResult, file: { name: DATA_FILE, type: XLSX_TYPE, bytes } }
  }
  const { handle, name } = target
  const failed = (e: unknown) => {
    if (e instanceof AlreadyThere) return fail(409, 'conflict', CONFLICT_TEXT)
    const { code, reason } = classify(e)
    return fail(code === 'permission_lost' ? 403 : 500, code, code === 'permission_lost' ? permissionText(name) : writeFailedText(reason), { reason })
  }
  let contents
  let atStart: DiskStamp  // null, or the empty data.xlsx of a creation cut short: the only one written over
  try {
    atStart = await diskStamp(handle)
    // a data file: refused before touching what this worker serves (it may be this very folder, just created)
    if (atStart?.size) return fail(409, 'conflict', CONFLICT_TEXT)
    served = null
    contents = await readFolder(py, handle, { aside: 'anteriores' })
  } catch (e) {
    return failed(e)
  }
  if (contents.hasData) return fail(409, 'conflict', CONFLICT_TEXT)
  const before = snapshot(py.FS, ENGINE_DIR)
  const made = createInMemory(py, answers, name)
  if ('status' in made) return made
  const after = snapshot(py.FS, ENGINE_DIR)
  try {
    // never over a data.xlsx that another window created meanwhile
    await writeNewFile(handle, py.FS, ENGINE_DIR, diff(before, after), async () => {
      if (await appeared(handle, atStart)) throw new AlreadyThere()
    })
  } catch (e) {
    return failed(e)
  }
  served = { kind: 'folder', handle, name, synced: after, stamp: await diskStamp(handle).catch(() => null) }
  return json(200, { ...made, backups: backupCount(py) } satisfies CreateResult)
}

// ---------------------------------------------------------------- the newest copy, for a file that cannot be read (#322)
async function openCopy(py: Pyodide, { handle, name, copy, stamp }: CopyTarget): Promise<Omit<WorkerResponseMessage, 'id'>> {
  served = null
  const check = async () => {
    // written by another program since the person was told: it may be whole by now
    if (!sameStamp(await diskStamp(handle), stamp)) throw new OutsideChange()
    if (lockedElsewhere) throw new LockedElsewhere()  // last: nothing is awaited between this and the write
  }
  try {
    await check()
    const contents = await copyIn(handle, py.FS, ENGINE_DIR, { aside: 'danificados' })
    if (!sameStamp(contents.stamp, stamp)) throw new OutsideChange()
    const before = snapshot(py.FS, ENGINE_DIR)
    const r = pyCall(py, '_pdm_open_copy', ENGINE_DIR, copy, name) as EngineBoot
    if (r?.code === 'engine_crash' || r?.code === 'conflict') return fail(500, r.code, r.detail ?? '')
    const res = bootAnswer(r, name)
    if (res.status !== 200) return offerFor(res, stamp)
    const after = snapshot(py.FS, ENGINE_DIR)
    const changes = diff(before, after)
    if (!changes.write.includes(DATA_FILE)) throw new OutsideChange()  // it opens after all: nothing was replaced
    await writePutBack(handle, py.FS, ENGINE_DIR, changes, check)
    served = { kind: 'folder', handle, name, synced: after, stamp: await diskStamp(handle).catch(() => null) }
    return json(200, { ...(res.body as BootResult), backups: backupCount(py), copy_opened: true } satisfies OpenCopyResult)
  } catch (e) {
    if (e instanceof OutsideChange) return openAsItIs(py, handle, name, copy)
    if (e instanceof LockedElsewhere) return lockedAnswer()
    if (!(e instanceof DOMException)) throw e  // not the folder: the engine itself (QA-D16)
    const { code, reason } = classify(e)
    return fail(code === 'permission_lost' ? 403 : 500, code, code === 'permission_lost' ? permissionText(name) : writeFailedText(reason), { reason })
  }
}

/** The folder, with nothing replaced. When the file is that copy, an earlier try did put it there (the engine died
 *  before it could say so), and the person is told now. */
async function openAsItIs(py: Pyodide, handle: FileSystemDirectoryHandle, name: string, copy: string): Promise<Omit<WorkerResponseMessage, 'id'>> {
  const res = await boot(py, { kind: 'folder', handle, name })
  if (res.status !== 200) return res
  const same = pyCall(py, '_pdm_is_copy', ENGINE_DIR, copy) as unknown
  return same ? { ...res, body: { ...(res.body as BootResult), copy_opened: true } satisfies OpenCopyResult } : res
}

function clearDir(fs: MemFS, path: string) {
  try { fs.stat(path) } catch { return }
  for (const n of fs.readdir(path)) {
    if (n === '.' || n === '..') continue
    const p = `${path}/${n}`
    if (fs.isDir(fs.stat(p).mode)) { clearDir(fs, p); (fs as MemFS & { rmdir(p: string): void }).rmdir(p) } else fs.unlink(p)
  }
}

// ---------------------------------------------------------------- texts (mensagens.md §3)
const permissionText = (name: string) => `Sem acesso à pasta «${name}». As alterações que ainda não foram guardadas continuam aqui.`
const writeFailedText = (reason: string) => reason === 'disk_full'
  ? 'Não foi possível guardar. O disco está cheio. As tuas alterações continuam aqui.'
  : reason === 'busy'
    ? 'Não foi possível guardar. Fecha o ficheiro no Excel e tenta outra vez. As tuas alterações continuam aqui.'
    : 'Não foi possível guardar. As tuas alterações continuam aqui.'
const LOCKED_TEXT = 'Esta pasta está aberta noutra janela. Só uma janela pode guardar de cada vez.'
const EXTERNAL_TEXT = 'O ficheiro foi alterado noutro programa. Para não perderes nada, vamos usar a versão do ficheiro.'

// ---------------------------------------------------------------- folder sync
/** data.xlsx on disk is a version this app has not read: writing would lose it (QA-D9). */
class OutsideChange extends Error {}

/** Another window has the folder's lock: nothing is written to it from here, and what was changed here stays in
 *  memory (QA-D12). Set as soon as the page says so, also in the middle of a save. */
let lockedElsewhere = false
class LockedElsewhere extends Error {}
const lockedAnswer = () => fail(423, 'locked_elsewhere', LOCKED_TEXT)

/** Gives the page a copy of what is only in memory, or tells it that nothing is any more. `replaced`: the folder's
 *  data.xlsx is another program's, so the version here is not in the folder even if it was saved. */
function tellUnsaved(py: Pyodide, target: Extract<Served, { kind: 'folder' }>, now: Snapshot, replaced = false) {
  const left = diff(target.synced, now)
  if (replaced && !left.write.includes(DATA_FILE)) left.write.push(DATA_FILE)
  const kept = left.write.includes(DATA_FILE) ? now.get(DATA_FILE) : undefined  // with data.xlsx saved, nothing can be lost
  if (kept === target.kept) return
  target.kept = kept
  if (!kept) return emit({ type: 'unsaved', kept: null })
  const unsaved = keepUnsaved(py.FS, ENGINE_DIR, left, target.stamp)
  emit({ type: 'unsaved', kept: unsaved }, Object.values(unsaved.files))
}

/** Writes memory → folder. Returns an error answer, or null when the folder matches memory. After a failed save, a
 *  request that changed nothing repeats it in silence: «A guardar…» and the same error again would be announced
 *  once per read. `asked`: the person chose to try again, so they see it happen. */
async function sync(py: Pyodide, asked = false): Promise<Omit<WorkerResponseMessage, 'id'> | null> {
  if (served?.kind !== 'folder') return null
  const target = served
  const now = snapshot(py.FS, ENGINE_DIR)
  const changes = diff(target.synced, now)
  if (!changes.write.length && !changes.remove.length) return null
  // Never over a version this app has not read: between a failed save and its retry the file may have been saved in
  // Excel. Checked before anything is touched, even when only a copy is left to delete (the folder is not «Guardado»
  // with a version not read here), and again when data.xlsx is about to be replaced (the copies take time).
  const check = async (rel: string) => {
    if (rel === DATA_FILE && await changedOutside(target.handle, target.stamp)) throw new OutsideChange()
    if (lockedElsewhere) throw new LockedElsewhere()  // last: nothing is awaited between this and the write
  }
  const since = target.failed && diff(target.failed, now)
  const repeated = !asked && !!since && !since.write.length && !since.remove.length
  try {
    if (lockedElsewhere) throw new LockedElsewhere()
    if (changes.write.includes(DATA_FILE)) await check(DATA_FILE)
    // the file on disk is meant to be the one here: also not when it is gone (the copy alone is not «Guardado»)
    else if (await externallyChanged()) throw new OutsideChange()
    if (!repeated) emit({ type: 'saving' })
    await writeChanges(target.handle, py.FS, ENGINE_DIR, changes, {
      beforeCommit: check,
      // what is on disk is known file by file: if a later step fails, a retry writes only what is missing, and does
      // not take our own data.xlsx for a change made outside
      onWritten: async (rel) => {
        target.synced.set(rel, now.get(rel)!)
        if (rel === DATA_FILE) target.stamp = await diskStamp(target.handle).catch(() => target.stamp)
      },
    })
  } catch (e) {
    target.failed = now
    tellUnsaved(py, target, now, e instanceof OutsideChange)
    if (e instanceof LockedElsewhere) {
      if (!repeated) emit({ type: 'save_failed', code: 'locked_elsewhere' })
      return lockedAnswer()
    }
    if (e instanceof OutsideChange) {
      emit({ type: 'save_failed', code: 'external_change' })
      return fail(409, 'external_change', EXTERNAL_TEXT)
    }
    const { code, reason } = classify(e)
    const backups = backupCount(py)  // the change is made, in memory: Desfazer can undo it
    emit({ type: 'save_failed', code, reason, backups })
    return code === 'permission_lost'
      ? fail(403, code, permissionText(target.name), { reason, backups })
      : fail(500, code, writeFailedText(reason), { reason, backups })
  }
  target.synced = now
  target.failed = undefined
  tellUnsaved(py, target, now)
  emit({ type: 'saved', at: Date.now(), backups: backupCount(py) })
  return null
}

async function externallyChanged(): Promise<boolean> {
  if (served?.kind !== 'folder') return false
  return !sameStamp(await diskStamp(served.handle), served.stamp)
}

/** The answer when data.xlsx on disk is not the version known here, or cannot be looked at; null when it is. */
async function outsideChange(name: string): Promise<Omit<WorkerResponseMessage, 'id'> | null> {
  try {
    return await externallyChanged() ? fail(409, 'external_change', EXTERNAL_TEXT) : null
  } catch (e) {
    const { code, reason } = classify(e)
    return code === 'permission_lost' ? fail(403, code, permissionText(name), { reason }) : fail(500, code, writeFailedText(reason), { reason })
  }
}

// ---------------------------------------------------------------- requests
function toPyFiles(py: Pyodide, files: Record<string, WireFile> | undefined) {
  if (!files) return undefined
  return py.toPy(Object.fromEntries(Object.entries(files).map(([k, f]) => [k, { name: f.name, type: f.type, bytes: new Uint8Array(f.bytes) }])))
}

async function request(py: Pyodide, m: WorkerRequestMessage): Promise<Omit<WorkerResponseMessage, 'id'>> {
  if (!served) return noFolder()
  const writes = MUTATING.has(m.method)
  if (served.kind === 'folder' && writes) {
    if (lockedElsewhere) return lockedAnswer()  // sent before the page knew: nothing is changed
    const problem = await outsideChange(served.name)
    if (problem) return problem
  }
  if (hasPdf(m.files)) await loadPdf(py)
  const handle = py.pyimport('app.worker_api').handle
  const args: PyProxy[] = []
  const conv = <T>(v: T) => { if (v && typeof v === 'object') { const p = py.toPy(v); args.push(p); return p } return v }
  const files = toPyFiles(py, m.files)
  if (files) args.push(files)
  const r = handle(m.method, m.path, conv(m.query ?? null), m.body === undefined ? null : JSON.stringify(m.body), files ?? null, conv(m.fields ?? null))
  let out: Omit<WorkerResponseMessage, 'id'>
  try {
    const res = r.toJs({ dict_converter: Object.fromEntries }) as { status: number; body?: string; file?: { name: string; type: string; bytes: Uint8Array } }
    out = res.file
      ? { status: res.status, file: { name: res.file.name, type: res.file.type, bytes: res.file.bytes.slice().buffer } }
      : { status: res.status, body: res.body ? JSON.parse(res.body) : undefined }
  } finally {
    r.destroy()
    args.forEach((a) => a.destroy())
  }
  if (served.kind === 'folder') {
    // When the folder cannot be written, the answer is still the engine's: the change is made, in memory, and stays
    // there until a save works; the save_failed event is what says it is not in the folder yet, and «Descarregar
    // ficheiro» gets it out (#164). An error here left the form open and the old list on screen, so the next click
    // made the same change twice, or deleted the row below (QA-D11).
    // Not when the file changed outside the app (409): the person will take the file's version, without this change.
    const failed = await sync(py)
    if (failed?.status === 409 && writes) return failed
  } else if (!served.demo) {
    const now = snapshot(py.FS, ENGINE_DIR)
    if (now.get(DATA_FILE) !== served.last.get(DATA_FILE)) {
      const bytes = py.FS.readFile(`${ENGINE_DIR}/${DATA_FILE}`).slice().buffer
      scope.postMessage({ event: { type: 'changed', bytes, at: Date.now() } satisfies EngineEvent }, [bytes])
    }
    served.last = now
  }
  return out
}

async function control(py: Pyodide, c: Exclude<ControlMessage, { op: 'lock' }>): Promise<Omit<WorkerResponseMessage, 'id'>> {
  switch (c.op) {
    case 'boot': return boot(py, c.source)
    case 'create': return create(py, c.target, c.answers)
    case 'open_copy': return openCopy(py, c.target)
    case 'sync':
      if (served?.kind !== 'folder') return noFolder()
      // «Guardado» is said of the file on disk: with nothing to write, it may still have changed
      return (await sync(py, true)) ?? (await outsideChange(served.name)) ?? json(200, { ok: true, backups: backupCount(py) })
    case 'check':
      if (served?.kind !== 'folder') return noFolder()
      try {
        return json(200, { changed: await externallyChanged() })
      } catch (e) {
        const { code, reason } = classify(e)
        return fail(code === 'permission_lost' ? 403 : 500, code, served?.kind === 'folder' ? permissionText(served.name) : writeFailedText(reason), { reason })
      }
    case 'reload': {
      if (served?.kind !== 'folder') return noFolder()
      if (lockedElsewhere) return lockedAnswer()
      const { handle, name } = served
      // Keep the app's version as the newest backup, then take the file from disk. Never write data.xlsx here.
      pyCall(py, '_pdm_backup', ENGINE_DIR)
      const changes = diff(served.synced, snapshot(py.FS, ENGINE_DIR))
      try {
        await writeChanges(handle, py.FS, ENGINE_DIR, { write: changes.write.filter((p) => p !== DATA_FILE), remove: changes.remove },
          { beforeCommit: async () => { if (lockedElsewhere) throw new LockedElsewhere() } })
      } catch (e) {
        if (e instanceof LockedElsewhere) return lockedAnswer()
        tellUnsaved(py, served, snapshot(py.FS, ENGINE_DIR), true)
        const { code, reason } = classify(e)
        return fail(code === 'permission_lost' ? 403 : 500, code, code === 'permission_lost' ? permissionText(name) : writeFailedText(reason), { reason })
      }
      if (served.kept) emit({ type: 'unsaved', kept: null })
      // From here on the app's version is a copy in the folder, and this worker lets go of it: if the file cannot be
      // read (damaged, being written, no access), the page has to open the folder again (QA-D13).
      const out = await boot(py, { kind: 'folder', handle, name })
      if (out.status === 200) return out
      const body = out.body as { params?: Record<string, unknown> }
      return { ...out, body: { ...body, params: { ...body.params, closed: true } } }
    }
  }
}

// ---------------------------------------------------------------- message loop (one at a time)
/** Pyodide does not work again after a fatal error (no memory, endless recursion), but the worker lives on and the page
 *  would get an error for everything until it is reloaded (QA-D16). It marks the error, and then refuses every call. */
async function isBroken(err: unknown): Promise<boolean> {
  if ((err as { pyodide_fatal_error?: boolean } | null)?.pyodide_fatal_error) return true
  const py = await engineReady.catch(() => null)  // null: it never loaded, and the page knows ('load_failed')
  try {
    py?.runPython('0')
    return false
  } catch {
    return true
  }
}

let queue: Promise<void> = Promise.resolve()

scope.onmessage = (e: MessageEvent<WorkerRequestMessage | WorkerControlMessage>) => {
  const m = e.data
  const c = 'control' in m ? m.control as ControlMessage : null
  if (c?.op === 'lock') {
    lockedElsewhere = !c.held
    scope.postMessage({ id: m.id, status: 200, body: { ok: true } } satisfies WorkerResponseMessage)
    return
  }
  queue = queue.then(async () => {
    let out: Omit<WorkerResponseMessage, 'id'>
    try {
      const py = await engineReady
      out = c ? await control(py, c) : await request(py, m as WorkerRequestMessage)
    } catch (err) {
      // Never the message: it can carry workbook values. The type is enough to find the bug.
      console.error('engine worker error', err instanceof Error ? err.name : typeof err)
      if (await isBroken(err)) {
        // an error that nobody catches: the page starts another worker and fails everything that waits for this one
        setTimeout(() => { throw new Error('engine stopped') })
        return new Promise<void>(() => {})
      }
      out = fail(500, 'engine_crash', 'Erro interno do motor')
    }
    const transfer = out.file ? [out.file.bytes] : []
    scope.postMessage({ id: m.id, ...out } satisfies WorkerResponseMessage, transfer)
  })
}
