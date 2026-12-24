/** The setup's texts that depend on a number or a name (assistente.md §4, §5, §7, §14): singular and plural,
 *  the noun first so the agreement never depends on the name (§5.5). */
import { LIMITS } from './rules'
import { MONTHS } from './model'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
export const grupos = (n: number) => plural(n, 'grupo', 'grupos')
export const categorias = (n: number) => plural(n, 'categoria', 'categorias')

/** «5 grupos · 16 categorias»; near the limits (25 groups or 180 categories) with the maximum (§5.7). */
export function countText(groups: number, cats: number): string {
  if (groups >= 25 || cats >= 180) return `${groups} de ${LIMITS.groups} grupos · ${cats} de ${LIMITS.categories} categorias`
  return `${grupos(groups)} · ${categorias(cats)}`
}

export const monthYear = (month: number, year: number) => `${MONTHS[month - 1]} de ${year}`

/** The months before the start that stay empty (§4.2), or null in January. */
export function emptyMonthsText(month: number, year: number): string | null {
  if (month === 1) return null
  if (month === 2) return `O mês de janeiro de ${year} fica vazio.`
  return `Os meses de janeiro a ${MONTHS[month - 2]} de ${year} ficam vazios.`
}

/** «Ana», «Ana e Bruno», «Ana, Bruno e Carla». */
const LIST = new Intl.ListFormat('pt-PT', { type: 'conjunction' })
export const listText = (names: string[]) => LIST.format(names)

// ---------------------------------------------------------------- undo lines (§5.5) and announcements (§7)
export type UndoKind = 'category' | 'group' | 'person' | 'account'
const NOUN: Record<UndoKind, string> = { category: 'Categoria', group: 'Grupo', person: 'Pessoa', account: 'Conta' }

/** «Categoria «Supermercado» removida.»; without a name «Categoria sem nome removida.»; a group says how many
 *  categories went with it. */
export function removedText(kind: UndoKind, name: string, categoriesInGroup = 0): string {
  const with_ = kind === 'group' && categoriesInGroup > 0 ? `, com ${categorias(categoriesInGroup)}` : ''
  if (kind === 'group') return name ? `Grupo «${name}» removido${with_}.` : `Grupo «sem nome» removido${with_}.`
  const fem = NOUN[kind]
  return name ? `${fem} «${name}» removida.` : `${fem} sem nome removida.`
}

/** «Categoria «Supermercado» reposta.» / «Grupo «Lazer» reposto.» */
export function restoredText(kind: UndoKind, name: string): string {
  if (kind === 'group') return name ? `Grupo «${name}» reposto.` : 'Grupo sem nome reposto.'
  return name ? `${NOUN[kind]} «${name}» reposta.` : `${NOUN[kind]} sem nome reposta.`
}

// ---------------------------------------------------------------- copies of a previous file
/** Screen 3a, before starting (§12.4, owner decision Q3). */
export const previousCopiesBefore = (n: number) => n === 1
  ? 'Esta pasta tem 1 cópia de segurança de um ficheiro anterior. Se começares do zero, fica guardada à parte.'
  : `Esta pasta tem ${n} cópias de segurança de um ficheiro anterior. Se começares do zero, ficam guardadas à parte.`

/** The «Pronto» screen (§4.9). */
export const previousCopiesAfter = (n: number) => n === 1
  ? 'Esta pasta tinha 1 cópia de segurança de um ficheiro anterior. Guardámo-la à parte, numa pasta chamada «anteriores», dentro da pasta das cópias de segurança. Não apagámos nada.'
  : `Esta pasta tinha ${n} cópias de segurança de um ficheiro anterior. Guardámo-las à parte, numa pasta chamada «anteriores», dentro da pasta das cópias de segurança. Não apagámos nada.`

/** «Option» on a Mac, «Alt» elsewhere (§5.3). */
export const altKey = (platform = typeof navigator === 'undefined' ? '' : navigator.platform) =>
  /mac|iphone|ipad/i.test(platform) ? 'Option' : 'Alt'
