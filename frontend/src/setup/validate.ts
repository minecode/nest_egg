/** The engine's rules (blank_workbook.clean), checked in the browser with the texts of assistente.md §6, so
 *  the engine rarely refuses. Pure: one list of errors per step, in the order of the fields on screen. */
import { ignoredAccount, type Answers, type Step } from './model'
import { isReserved, LIMITS, nameProblem, normalize, tidy } from './rules'

/** A field of the setup: 'household', 'person:<id>', 'net:<id>', 'group:<id>', 'cat:<id>', 'account:<id>',
 *  'balance:<id>', 'opening' (the main account's balance), 'groups' (the editor as a whole), 'start' (the first
 *  month). */
export type FieldKey = string

export type FieldError = {
  key: FieldKey
  step: Step
  /** the text next to the field */
  message: string
  /** what the summary calls the field: «Supermercado», «Categoria sem nome», «Nome da casa», «Vencimento de Ana» */
  label: string
  /** the field shows the message itself (NumberField's own format messages): no second copy under it */
  own?: boolean
}

export type NameKind = 'household' | 'person' | 'group' | 'category' | 'account'
const REQUIRED: Record<NameKind, string> = {
  household: 'Escreve o nome da casa.', person: 'Escreve o nome da pessoa.', group: 'Escreve o nome do grupo.',
  category: 'Escreve o nome da categoria.', account: 'Escreve o nome da conta.',
}
const NO_NAME: Record<NameKind, string> = {
  household: 'Nome da casa', person: 'Pessoa sem nome', group: 'Grupo sem nome', category: 'Categoria sem nome', account: 'Conta sem nome',
}
export const INVISIBLE = 'Este nome tem um carácter invisível que não se pode guardar. Apaga o nome e escreve-o outra vez.'
export const tooLong = (n: number) => `Usa até ${LIMITS.name} caracteres. Tens ${n}.`
export const leading = (c: string) => `O nome não pode começar por «${c}».`
export const reservedText = (name: string) => `A app já usa «${name}» para outra coisa. Escolhe outro nome.`
export const NUMBER_FORMAT = 'Escreve um número, por exemplo 12,50.'
export const NEGATIVE_NET = 'O vencimento não pode ser negativo.'
export const PARENTHESES = 'O nome não pode ter parênteses.'
export const DUP_PERSON = 'Já há uma pessoa com este nome.'
export const DUP_ACCOUNT = 'Já tens uma conta com este nome.'
export const EMPTY_GROUP = 'Acrescenta uma categoria ou remove o grupo.'
export const NO_GROUPS = 'Precisas de pelo menos um grupo com uma categoria.'

/** The text for one of the engine's name rules (also used for the engine's own errors, §4.7). */
export function nameRuleText(kind: NameKind, rule: string, extra: { length?: number; char?: string; max?: number } = {}): string | null {
  switch (rule) {
    case 'required': return REQUIRED[kind]
    case 'too_long': return extra.length ? tooLong(extra.length) : `Usa até ${extra.max ?? LIMITS.name} caracteres.`
    case 'leading_char': return leading(extra.char ?? '')
    case 'invalid_chars': return INVISIBLE
    default: return null
  }
}

/** The summary's name of a field: the name as written, or «Categoria sem nome». */
const labelOf = (kind: NameKind, name: string) => (kind === 'household' ? 'Nome da casa' : tidy(name) || NO_NAME[kind])

function nameError(kind: NameKind, key: FieldKey, step: Step, name: string): FieldError | null {
  const p = nameProblem(name)
  if (!p) return null
  return { key, step, label: labelOf(kind, name), message: nameRuleText(kind, p.rule, p)! }
}

/** The summary's label of the main account's opening balance. */
export const OPENING_LABEL = 'Saldo da conta principal'

/** «Vencimento de Ana» (the summary's label of a salary). */
export const netLabel = (name: string, i: number) => `Vencimento de ${tidy(name) || `pessoa ${i + 1}`}`

export function validateStep(step: Step, a: Answers): FieldError[] {
  switch (step) {
    case 1: return validatePeople(a)
    case 3: return validateGroups(a)
    case 4: return validateSalaries(a)
    case 5: return validateAccounts(a)
    default: return []  // step 2: two selects within the engine's range; step 6: all of them (validateAll)
  }
}

/** Every step's errors, in order (before «Criar ficheiro de dados»). */
export const validateAll = (a: Answers): FieldError[] => ([1, 3, 4, 5] as Step[]).flatMap((s) => validateStep(s, a))

function validatePeople(a: Answers): FieldError[] {
  const out: FieldError[] = []
  const h = nameError('household', 'household', 1, a.household)
  if (h) out.push(h)
  const seen = new Set<string>()
  for (const p of a.people) {
    const key = `person:${p.id}`
    const e = nameError('person', key, 1, p.name)
    if (e) { out.push(e); continue }
    const name = tidy(p.name)
    if (name.includes('(') || name.includes(')')) { out.push({ key, step: 1, label: name, message: PARENTHESES }); continue }
    const n = normalize(name)
    if (seen.has(n)) out.push({ key, step: 1, label: name, message: DUP_PERSON })
    seen.add(n)
  }
  return out
}

function validateGroups(a: Answers): FieldError[] {
  if (!a.groups.length) return [{ key: 'groups', step: 3, label: 'Despesas', message: NO_GROUPS }]
  const out: FieldError[] = []
  // where each normalized name is first used: «Já existe «Seguros» no grupo «Outras».» / «… como nome de grupo.»
  const first = new Map<string, { name: string; group: string | null }>()
  const check = (kind: 'group' | 'category', key: FieldKey, name: string, group: string | null) => {
    const e = nameError(kind, key, 3, name)
    if (e) { out.push(e); return }
    const t = tidy(name)
    const n = normalize(t)
    const prev = first.get(n)
    if (prev) {
      out.push({ key, step: 3, label: t, message: prev.group == null ? `Já existe «${prev.name}» como nome de grupo.` : `Já existe «${prev.name}» no grupo «${prev.group}».` })
      return
    }
    first.set(n, { name: t, group })
    if (isReserved(t)) out.push({ key, step: 3, label: t, message: reservedText(t) })
  }
  for (const g of a.groups) {
    check('group', `group:${g.id}`, g.name, null)
    if (!g.categories.length && !out.some((e) => e.key === `group:${g.id}`)) {
      out.push({ key: `group:${g.id}`, step: 3, label: labelOf('group', g.name), message: EMPTY_GROUP })
    }
    for (const c of g.categories) check('category', `cat:${c.id}`, c.name, tidy(g.name) || 'sem nome')
  }
  return out
}

function validateSalaries(a: Answers): FieldError[] {
  const out: FieldError[] = []
  a.people.forEach((p, i) => {
    const key = `net:${p.id}`
    if (p.netInvalid) out.push({ key, step: 4, label: netLabel(p.name, i), message: NUMBER_FORMAT, own: true })
    else if (p.net != null && p.net < 0) out.push({ key, step: 4, label: netLabel(p.name, i), message: NEGATIVE_NET })
  })
  return out
}

function validateAccounts(a: Answers): FieldError[] {
  const out: FieldError[] = []
  if (a.openingInvalid) out.push({ key: 'opening', step: 5, label: OPENING_LABEL, message: NUMBER_FORMAT, own: true })
  const seen = new Set<string>()
  for (const x of a.accounts) {
    if (ignoredAccount(x)) continue
    const key = `account:${x.id}`
    const e = nameError('account', key, 5, x.name)
    if (e) out.push(e)
    else {
      const n = normalize(x.name)
      if (seen.has(n)) out.push({ key, step: 5, label: tidy(x.name), message: DUP_ACCOUNT })
      seen.add(n)
    }
    if (x.balanceInvalid) out.push({ key: `balance:${x.id}`, step: 5, label: `Saldo de ${tidy(x.name) || 'conta sem nome'}`, message: NUMBER_FORMAT, own: true })
  }
  return out
}
