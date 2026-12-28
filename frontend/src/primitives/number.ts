/** pt-PT decimal numbers typed by people: comma decimal, space (or dot) thousands separators. */

const SPACES = /[\s    ]/g
const MINUS = /^[-−]/

export type ParseResult =
  | { ok: true; value: number | null }
  | { ok: false; reason: 'format' | 'decimals' | 'negative' }

/**
 * Reads what someone typed into a number.
 * - Comma is the decimal separator: `1234,5`, `1 234,50`, `1.234,50`, `,5`.
 * - Without a comma, dots are thousands separators when every group after them has 3 digits
 *   (`1.234`, `1.234.567`); a single dot followed by 1, 2 or 4+ digits is a decimal point (`12.5`).
 * - Spaces of any kind (also the narrow no-break space Intl uses) and a trailing € are ignored.
 * - A leading `-` or `−` (U+2212) makes it negative, unless `allowNegative` is false.
 * Empty text is `{ ok: true, value: null }`.
 */
export function parseDecimal(text: string, { decimals = 2, allowNegative = true }: { decimals?: number; allowNegative?: boolean } = {}): ParseResult {
  let s = text.replace(SPACES, '').replace(/€$/, '')
  if (!s) return { ok: true, value: null }
  let sign = 1
  if (MINUS.test(s)) { sign = -1; s = s.slice(1) } else if (s.startsWith('+')) s = s.slice(1)
  let int: string
  let frac = ''
  if (s.includes(',')) {
    const parts = s.split(',')
    if (parts.length !== 2) return { ok: false, reason: 'format' }
    ;[int, frac] = parts
    if (int.includes('.')) {
      if (!/^\d{1,3}(\.\d{3})+$/.test(int)) return { ok: false, reason: 'format' }
      int = int.replace(/\./g, '')
    }
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    int = s.replace(/\./g, '')
  } else {
    const parts = s.split('.')
    if (parts.length > 2) return { ok: false, reason: 'format' }
    ;[int, frac = ''] = parts
  }
  if (!/^\d*$/.test(int) || !/^\d*$/.test(frac) || (!int && !frac)) return { ok: false, reason: 'format' }
  if (frac.length > decimals) return { ok: false, reason: 'decimals' }
  const value = sign * Number(`${int || '0'}.${frac || '0'}`)
  if (!Number.isFinite(value)) return { ok: false, reason: 'format' }
  if (value < 0 && !allowNegative) return { ok: false, reason: 'negative' }
  return { ok: true, value: Object.is(value, -0) ? 0 : value }
}

/** The same text with the other sign. Empty text becomes a lone «-», to type the amount after it. */
export const flipSign = (text: string) => (MINUS.test(text.trim()) ? text.trim().slice(1).trim() : `-${text.trim()}`)

/** Only a sign so far: not a number yet, and not a mistake either while it is being typed. */
export const onlySign = (text: string) => /^[-−+]$/.test(text.trim())

const formatters = new Map<number, Intl.NumberFormat>()

/** `1234.5` → `1 234,50`: pt-PT, always grouped (also with 4 digits, voz.md V2), like fmt.eur
 *  without the currency. */
export function formatDecimal(n: number, decimals = 2): string {
  let f = formatters.get(decimals)
  if (!f) {
    f = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: 'always' })
    formatters.set(decimals, f)
  }
  return f.format(n)
}
