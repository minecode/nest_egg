/** The seam between api.ts and the engine (plan FE-1). api.ts builds an EngineRequest; a Transport
 *  carries it: FetchTransport to the FastAPI dev server, WorkerTransport to the Pyodide engine in a
 *  Web Worker. Pages never see either. Same paths, methods and JSON bodies on both. */

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type EngineRequest = {
  method: Method
  /** e.g. '/api/w/{ws}/summary/2026' (no query string; use `query`) */
  path: string
  query?: Record<string, string>
  /** JSON body (not with files) */
  body?: unknown
  /** Uploads by form field name. FetchTransport sends multipart form data; WorkerTransport sends bytes. */
  files?: Record<string, File>
  /** Text form fields that go with `files` */
  fields?: Record<string, string>
  /** 'file' for downloads: the response is a file instead of JSON */
  expect?: 'json' | 'file'
}

/** A downloaded file. */
export type EngineFile = { name: string; type: string; blob: Blob }

export type Progress = { done: number; total: number; label: string }

export type RequestOptions = {
  signal?: AbortSignal
  /** Long engine operations report progress (WorkerTransport only). */
  onProgress?: (p: Progress) => void
}

/** Successful response (2xx). Errors reject with EngineError; an abort rejects with the signal's reason. */
export type EngineResult = { status: number; body?: unknown; file?: EngineFile }

export interface Transport {
  request(req: EngineRequest, opts?: RequestOptions): Promise<EngineResult>
}
