/** The engine's rules for a new file (backend/app/blank_workbook.py), read from engineRules.json, which a backend
 *  test checks against the engine. The setup checks them before «Criar ficheiro de dados», so the engine
 *  rarely refuses (assistente.md §6). */
import rules from './engineRules.json'

export const LIMITS = rules.limits
export const SUGGESTED_GROUPS: readonly { name: string; categories: readonly string[] }[] = rules.groups
export const ACCOUNT_TYPES: readonly string[] = rules.accountTypes
export const FORBIDDEN_FIRST = rules.forbiddenFirst
const RESERVED = new Set(rules.reserved)

/** The characters Python's str.split() and re's \s take as whitespace (not quite JS's \s: no U+FEFF, plus
 *  U+001C–U+001F and U+0085). */
const PY_SPACE = '\\t\\n\\v\\f\\r\\u001c-\\u0020\\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'
const SPACES = new RegExp(`[${PY_SPACE}]+`, 'g')
const EDGES = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, 'g')
const MARKS = /\p{Mn}/gu

/** A name as the engine keeps it: spaces before, after and repeated taken out (`" ".join(text.split())`). */
export const tidy = (text: string): string => text.replace(EDGES, '').replace(SPACES, ' ')

/** parsing.normalize: NFKD (which also folds full-width letters), no combining marks, spaces joined, lowercase.
 *  Two names are the same when this is the same. (The engine drops marks by combining class; \p{Mn} is the
 *  same set for every letter a name is likely to have.) */
export const normalize = (text: string): string =>
  tidy(text.normalize('NFKD').replace(MARKS, '')).toLowerCase()

/** A name the app already uses for something else in the file (the reader would take it as a section). */
export const isReserved = (name: string): boolean => {
  const n = normalize(name)
  return RESERVED.has(n) || n.startsWith(rules.reservedPrefix)
}

/** Length as Python counts it (code points, not UTF-16 units). */
export const nameLength = (text: string): number => [...text].length

// openpyxl's ILLEGAL_CHARACTERS_RE ([\000-\010]|[\013-\014]|[\016-\037]) less what tidy() already took out
// as whitespace, plus what cannot be written as UTF-8 (a lone surrogate) and U+FFFD
// eslint-disable-next-line no-control-regex
const ILLEGAL = /[\u0000-\u0008\u000e-\u001b\ufffd\ud800-\udfff]/u  // with the u flag, only a lone surrogate matches
export const hasInvisible = (text: string): boolean => ILLEGAL.test(text)

export type NameRule = 'required' | 'too_long' | 'leading_char' | 'invalid_chars'
/** The first rule a name breaks, in the engine's order (_name), or null. */
export function nameProblem(raw: string): { rule: NameRule; length?: number; char?: string } | null {
  const text = tidy(raw)
  if (hasInvisible(text)) return { rule: 'invalid_chars' }
  if (!text) return { rule: 'required' }
  const length = nameLength(text)
  if (length > LIMITS.name) return { rule: 'too_long', length }
  if (FORBIDDEN_FIRST.includes(text[0])) return { rule: 'leading_char', char: text[0] }
  return null
}
