/** Engine errors with stable codes (docs/design/mensagens.md §3). The message is the text the app
 *  shows today (the engine's `detail`), so nothing changes on screen yet; the code lets FE-7 and the
 *  pages choose the §3 texts and actions later. */

export const ENGINE_ERROR_CODES = [
  'validation', 'conflict', 'not_found', 'precondition', 'year_missing', 'permission_lost', 'external_change',
  'locked_elsewhere', 'read_only', 'writes_paused', 'write_failed', 'write_refused', 'file_invalid', 'file_damaged',
  'cell_not_editable', 'too_large', 'pdf_protected', 'pdf_no_text', 'pdf_unreadable', 'pdf_unrecognized',
  'irs_table_missing', 'nothing_to_undo', 'folder_empty', 'offline', 'session_expired', 'unsupported_browser', 'engine_crash', 'unknown',
  // ADR-0007: a workbook in an old format, or one written by a newer app (the app never converts)
  'file_old_format', 'file_newer_format',
] as const

export type EngineErrorCode = (typeof ENGINE_ERROR_CODES)[number]

export class EngineError extends Error {
  readonly code: EngineErrorCode
  /** HTTP-style status from the engine (0 when there was no response) */
  readonly status: number
  readonly params?: Record<string, unknown>
  /** form field the error is about (422 validation: the last `loc` entry) */
  readonly field?: string

  constructor(code: EngineErrorCode, message: string, opts: { status?: number; params?: Record<string, unknown>; field?: string; cause?: unknown } = {}) {
    super(message, opts.cause === undefined ? undefined : { cause: opts.cause })
    this.name = 'EngineError'
    this.code = code
    this.status = opts.status ?? 0
    this.params = opts.params
    this.field = opts.field
  }
}

export const isEngineError = (e: unknown): e is EngineError => e instanceof EngineError

/** What fetch's statusText said when the engine sent no usable detail (kept for identical text). */
const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 413: 'Content Too Large',
  422: 'Unprocessable Content', 423: 'Locked', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable',
}

/** Known engine messages for 400 errors that have a more specific code (until the engine sends codes). */
const DETAIL_CODES: [RegExp, EngineErrorCode][] = [
  [/mudou entretanto/i, 'conflict'],
  [/^Não há alterações para (desfazer|refazer)/i, 'nothing_to_undo'],
  [/PDF está protegido/i, 'pdf_protected'],
  [/PDF não tem texto/i, 'pdf_no_text'],
  [/^Não consegui ler o PDF/i, 'pdf_unreadable'],
  [/^Não encontrei movimentos no PDF/i, 'pdf_unrecognized'],
  [/^Escolhe um ficheiro \.xlsx/i, 'file_invalid'],
  [/não encontrad[oa]\b/i, 'not_found'],
]

const STATUS_CODES: Record<number, EngineErrorCode> = {
  400: 'validation', 403: 'read_only', 404: 'not_found', 409: 'conflict', 413: 'too_large', 422: 'validation', 423: 'locked_elsewhere',
}

type ValidationItem = { loc?: unknown[]; msg?: string }
type StructuredDetail = { code: string; params?: Record<string, unknown>; field?: string; detail?: string }

const isCode = (c: unknown): c is EngineErrorCode => typeof c === 'string' && (ENGINE_ERROR_CODES as readonly string[]).includes(c)

/**
 * EngineError for a non-2xx response. `body` is the parsed JSON body or null; `statusText` is the HTTP
 * status text (the worker has none). Message rules are the ones api.ts used before FE-1:
 * a string `detail` as is; a 422 list as its messages joined by "; "; otherwise the status text.
 * A future structured detail ({code, params, field, detail}, mensagens.md §3) is honoured as well.
 */
export function toEngineError(status: number, body: unknown, statusText?: string): EngineError {
  const { detail, code: topCode, params } = (body ?? {}) as { detail?: unknown; code?: unknown; params?: Record<string, unknown> }
  const fallback = statusText || STATUS_TEXT[status] || `Erro ${status}`
  // {detail, code[, params]} at the top level (mensagens.md §3): the engine's code wins over any guess
  if (isCode(topCode) && !Array.isArray(detail)) {
    return new EngineError(topCode, typeof detail === 'string' ? detail : fallback, { status, params })
  }
  if (typeof detail === 'string') {
    const code = (status === 400 && DETAIL_CODES.find(([re]) => re.test(detail))?.[1]) || STATUS_CODES[status] || 'unknown'
    return new EngineError(code, detail, { status })
  }
  if (Array.isArray(detail)) {
    const items = detail as ValidationItem[]
    const loc = items[0]?.loc
    const field = Array.isArray(loc) && loc.length ? String(loc[loc.length - 1]) : undefined
    return new EngineError(isCode(topCode) ? topCode : STATUS_CODES[status] ?? 'validation', items.map((d) => d.msg).join('; '), { status, field })
  }
  if (detail && typeof detail === 'object' && 'code' in detail) {
    const d = detail as StructuredDetail
    return new EngineError(isCode(d.code) ? d.code : 'unknown', d.detail ?? fallback, { status, params: d.params, field: d.field })
  }
  return new EngineError(STATUS_CODES[status] ?? 'unknown', fallback, { status })
}
