/** The chosen folder's handle, kept in IndexedDB so the next visit can ask for access with one click
 *  (ligar-pasta.md §4 P4). Only the handle, an id and the folder's name: never file contents. */

export type SavedFolder = {
  /** stable id for this folder (Web Locks key), kept when the same folder is chosen again */
  id: string
  handle: FileSystemDirectoryHandle
  name: string
}

export interface HandleStore {
  get(): Promise<SavedFolder | null>
  put(f: SavedFolder): Promise<void>
  clear(): Promise<void>
  /** The folders some window still has open, besides the saved one: whoever chooses one of them again finds its id
   *  (#320). Gone once no window has them open (FolderStore.keep). */
  others(): Promise<SavedFolder[]>
  putOthers(list: SavedFolder[]): Promise<void>
}

const DB = 'pe-de-meia'
const STORE = 'folders'
const KEY = 'current'
const OTHERS = 'open'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE))
      req.onsuccess = () => resolve(req.result as T)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

export const idbHandleStore: HandleStore = {
  get: async () => (await run<SavedFolder | undefined>('readonly', (s) => s.get(KEY))) ?? null,
  put: async (f) => { await run('readwrite', (s) => s.put(f, KEY)) },
  clear: async () => { await run('readwrite', (s) => s.delete(KEY)) },
  others: async () => (await run<SavedFolder[] | undefined>('readonly', (s) => s.get(OTHERS))) ?? [],
  putOthers: async (list) => { await run('readwrite', (s) => (list.length ? s.put(list, OTHERS) : s.delete(OTHERS))) },
}
