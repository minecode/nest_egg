/** Control messages and events between the page and the engine worker (src/engine/worker.ts), on top
 *  of the API wire contract in transport/worker.ts. Shared by both sides; types only. */
import type { DiskStamp } from './folderSync'

/** What the engine serves. The folder's files are copied into the worker's memory; changes are
 *  written back to the folder before each answer. 'file' and 'demo' live in memory only (limited mode). */
export type BootSource =
  /** `unsaved`: what the worker before this one could not save. It goes back into memory, still to be saved. */
  | { kind: 'folder'; handle: FileSystemDirectoryHandle; name: string; seed?: { name: string; bytes: ArrayBuffer }; unsaved?: Unsaved }
  | { kind: 'file'; name: string; bytes: ArrayBuffer }
  | { kind: 'demo' }

/** What a failed save left only in the worker's memory: data.xlsx, the copies that go with it, and the copies to
 *  delete. The page keeps it, because the worker may die (QA-D15). `stamp`: the data.xlsx on disk that this version was
 *  made from; any other one there is a change made outside the app. */
export type Unsaved = { files: Record<string, ArrayBuffer>; removed: string[]; stamp: DiskStamp }

/** Where a new file is created (P0-1): in the folder (written there at once) or in memory (limited mode). */
export type CreateTarget =
  | { kind: 'folder'; handle: FileSystemDirectoryHandle; name: string }
  | { kind: 'memory'; name: string }

/** The setup's answers as the engine reads them (backend/app/blank_workbook.clean). Groups always explicit. */
export type SetupBody = {
  household: string
  people: { name: string; net: number | null }[]
  start_year: number
  start_month: number
  groups: { name: string; categories: string[] }[]
  /** the main account's balance when the start month begins: the Disponível opens at it (#298) */
  opening_available: number
  accounts: { name: string; type: string; balance: number }[]
}

export type ControlMessage =
  /** Serve this folder or file. Answer: BootResult (200) or an error ({detail, code}). */
  | { op: 'boot'; source: BootSource }
  /** Create data.xlsx from the setup's answers, then serve it (P0-1). Answer: CreateResult (200), with the new
   *  file's bytes as `file` in memory mode; or an error {detail, code, params?}: validation / conflict (params
   *  {field, rule, …}), permission_lost / write_failed (folder), engine_crash. */
  | { op: 'create'; target: CreateTarget; answers: SetupBody }
  /** «Abrir a cópia mais recente» (#322): the copy offered with file_invalid takes the place of data.xlsx, which is kept
   *  in backups/danificados/, and the folder is served. Answer: OpenCopyResult (200). When data.xlsx is not the file of
   *  that offer any more, nothing is replaced and the answer is boot's for what is there now: open, or its error. Any
   *  other error left data.xlsx and the copies as they were: permission_lost, write_failed, locked_elsewhere. */
  | { op: 'open_copy'; target: CopyTarget }
  /** Write to the folder whatever is still unsaved (after write_failed / permission_lost). Answer: {ok: true, backups},
   *  or external_change when data.xlsx was changed outside the app meanwhile (nothing is written). With no
   *  folder open here, this and every other message is refused: precondition, with params.closed. */
  | { op: 'sync' }
  /** Does this window have the folder's lock («Aberto noutra janela»)? Without it nothing is written to the folder:
   *  writes, `sync` and `reload` are refused (locked_elsewhere) and a change already made stays in memory. Acts as
   *  soon as it arrives, not in its turn: a save under way stops before it replaces a file. Once data.xlsx is replaced
   *  that save is done, and it still deletes the copies that go with it (QA-D12). */
  | { op: 'lock'; held: boolean }
  /** Was data.xlsx changed outside the app since the last read or save? Answer: {changed: boolean}. */
  | { op: 'check' }
  /** "Usar a versão do ficheiro": back up the app's version in backups/, then serve the file on disk. An error with
   *  params.closed: that version is in backups/, but the file could not be read and no folder is open any more. Without
   *  it, the copy could not be written, and the folder is still open with the app's version. */
  | { op: 'reload' }

export type BootResult = {
  ws_id: string
  name: string
  /** folder only: how many backups Desfazer can use (the engine's count, not every file in backups/) */
  backups?: number
}

/** The way back when data.xlsx cannot be read: the params of file_invalid, for a folder (ligar-pasta.md §3, 3d).
 *  `copies`: how many the folder has; `copy`: the newest one that opens, with the local time it was made (before the
 *  change it was made for) and how many newer ones do not open. `stamp`: of the data.xlsx that was read; without it
 *  (a file in memory, a change not saved yet) there is nothing to offer. */
export type CopyOffer = { copies: number; copy?: { name: string; at: string; skipped: number } | null; stamp?: DiskStamp }
export type CopyTarget = { handle: FileSystemDirectoryHandle; name: string; copy: string; stamp: DiskStamp }
/** Without `copy_opened`, data.xlsx opened by itself and nothing was replaced. */
export type OpenCopyResult = BootResult & { copy_opened?: true }

export type CreateResult = BootResult & {
  household: string
  /** copies of a file that was in the folder before, now in backups/anteriores/ (always 0 in memory) */
  previous_backups: number
}

/** The folder has no data file: ligar-pasta.md §3a (empty) / §3c (other files). Status 409.
 *  `backups`: copies of a previous file in backups/ (the engine's own count, like BootResult.backups). */
export type FolderEmptyBody = { detail: string; code: 'folder_empty'; params: { other_files: boolean; backups: number } }

export type EngineEvent =
  /** Loading Pyodide and the engine (starts as soon as the worker exists, before any folder). */
  | { type: 'loading'; done: number; total: number; label: string }
  | { type: 'ready'; ms: number }
  | { type: 'load_failed' }
  /** Writing changed files to the folder. */
  | { type: 'saving' }
  /** The folder on disk now matches the engine. `at` = epoch ms; `backups` = how many Desfazer can use now. */
  | { type: 'saved'; at: number; backups: number }
  /** Writing to the folder failed, or was refused because data.xlsx changed outside the app or another window took the
   *  folder; the change is still in memory.
   *  Comes before the answer to the request, which is the engine's own unless the file changed outside the app.
   *  `backups`: how many Desfazer can use now, the copy of that change included (also in the params of a failed `sync`). */
  | { type: 'save_failed'; code: 'permission_lost' | 'write_failed' | 'external_change' | 'locked_elsewhere'; reason?: string; backups?: number }
  /** What is only in memory after a save that failed; null once it is in the folder. Comes before `saved` and
   *  `save_failed`, and only when it is not what the page was last given. */
  | { type: 'unsaved'; kept: Unsaved | null }
  /** Limited mode: the workbook changed in memory; `bytes` is the new data.xlsx (to download, or to boot a restarted worker). */
  | { type: 'changed'; bytes: ArrayBuffer; at: number }

export const ENGINE_DIR = '/pasta'
