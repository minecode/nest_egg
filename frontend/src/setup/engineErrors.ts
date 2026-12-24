/** An answer the engine refused although the browser accepted it (assistente.md §4.7, mensagens.md §3.1): the
 *  engine says the field (`params.field`, a dot path with 0-based indices into what was sent) and the rule
 *  (`params.rule`); the app finds the step and the field and words the message itself. The engine's `detail`
 *  is shown only under «Detalhes para o suporte». */
import type { EngineError } from '../transport'
import type { Answers, SentIndex, Step } from './model'
import { LIMITS } from './rules'
import { tidy } from './rules'
import { DUP_ACCOUNT, DUP_PERSON, EMPTY_GROUP, NEGATIVE_NET, NO_GROUPS, NUMBER_FORMAT, OPENING_LABEL, PARENTHESES, nameRuleText, netLabel, reservedText, validateStep, type FieldKey, type NameKind } from './validate'

export const GENERIC = 'Há um campo por corrigir.'

export type EngineFieldError = {
  step: Step
  /** the field to focus and mark, when the app knows which one */
  key: FieldKey | null
  message: string
}

type Params = { field?: unknown; rule?: unknown; max?: unknown; min?: unknown; char?: unknown; items?: unknown }

/** The field and the name kind for an engine path, or null when the path is unknown. */
function locate(field: string, index: SentIndex): { step: Step; key: FieldKey | null; kind: NameKind | 'net' | 'balance' | 'type' | 'list' | 'categories' | 'year' | 'month' } | null {
  const p = field.split('.')
  const n = (i: number) => (/^\d+$/.test(p[i] ?? '') ? Number(p[i]) : -1)
  switch (p[0]) {
    case 'household': return p.length === 1 ? { step: 1, key: 'household', kind: 'household' } : null
    case 'opening_available': return { step: 5, key: 'opening', kind: 'balance' }
    case 'start_year': return { step: 2, key: 'start', kind: 'year' }
    case 'start_month': return { step: 2, key: 'start', kind: 'month' }
    case 'people': {
      if (p.length === 1) return { step: 1, key: index.people[0] ? `person:${index.people[0]}` : null, kind: 'list' }
      const id = index.people[n(1)]
      if (!id) return null
      if (p[2] === 'net') return { step: 4, key: `net:${id}`, kind: 'net' }
      return { step: 1, key: `person:${id}`, kind: 'person' }
    }
    case 'groups': {
      if (p.length === 1) return { step: 3, key: 'groups', kind: 'list' }
      const gi = n(1)
      const id = index.groups[gi]
      if (!id) return null
      if (p[2] === 'categories' && p.length === 3) return { step: 3, key: `group:${id}`, kind: 'categories' }
      if (p[2] === 'categories') {
        const cid = index.categories[gi]?.[n(3)]
        return cid ? { step: 3, key: `cat:${cid}`, kind: 'category' } : null
      }
      return { step: 3, key: `group:${id}`, kind: 'group' }
    }
    case 'accounts': {
      if (p.length === 1) return { step: 5, key: null, kind: 'list' }
      const id = index.accounts[n(1)]
      if (!id) return null
      if (p[2] === 'balance') return { step: 5, key: `balance:${id}`, kind: 'balance' }
      if (p[2] === 'type') return { step: 5, key: `type:${id}`, kind: 'type' }
      return { step: 5, key: `account:${id}`, kind: 'account' }
    }
    default: return null
  }
}

/** The step, field and text for an engine refusal of the answers; null when it is not about a field (then
 *  only the generic text). The current answers give the names of the duplicate texts (never the `detail`). */
export function engineFieldError(e: EngineError, index: SentIndex, answers: Answers, thisYear: number): EngineFieldError | null {
  const params = (e.params ?? {}) as Params
  if (typeof params.field !== 'string') return null
  const at = locate(params.field, index)
  if (!at) return null
  const rule = String(params.rule ?? '')
  const { step, key, kind } = at
  // the browser's own text for that field, when it sees the same problem now (duplicates name the first one)
  const own = key ? validateStep(step, answers).find((x) => x.key === key) : undefined
  const text = (): string | null => {
    switch (rule) {
      case 'required':
        if (kind === 'list') return params.field === 'groups' ? NO_GROUPS : nameRuleText('person', 'required')
        if (kind === 'categories') return EMPTY_GROUP
        return kind === 'household' || kind === 'person' || kind === 'group' || kind === 'category' || kind === 'account' ? nameRuleText(kind, 'required') : null
      case 'too_long': case 'leading_char': case 'invalid_chars':
        if (kind === 'household' || kind === 'person' || kind === 'group' || kind === 'category' || kind === 'account') {
          return own?.message ?? nameRuleText(kind, rule, { max: Number(params.max) || undefined, char: typeof params.char === 'string' ? params.char : undefined })
        }
        return null
      case 'parentheses': return PARENTHESES
      case 'not_number': return NUMBER_FORMAT
      case 'negative': return NEGATIVE_NET
      case 'duplicate':
        if (kind === 'person') return DUP_PERSON
        if (kind === 'account') return DUP_ACCOUNT
        return own?.message ?? null
      case 'reserved': return own?.message ?? (key ? reservedText(nameAt(answers, key)) : null)
      case 'too_many':
        if (params.field === 'people') return `Podes ter até ${LIMITS.people} pessoas.`
        if (params.field === 'accounts') return `Podes ter até ${LIMITS.accounts} contas.`
        return params.items === 'categories' ? `Podes ter até ${LIMITS.categories} categorias.` : `Podes ter até ${LIMITS.groups} grupos.`
      case 'out_of_range':
        return kind === 'year' ? `Escolhe um ano entre ${LIMITS.firstYear} e ${thisYear + 1}.` : kind === 'month' ? 'Escolhe um mês de janeiro a dezembro.' : null
      case 'invalid':
        return kind === 'type' ? 'Escolhe o tipo da conta: Conta à ordem, Conta poupança ou Investimento.' : null
      default: return null
    }
  }
  return { step, key, message: text() ?? GENERIC }
}

function nameAt(a: Answers, key: FieldKey): string {
  const [kind, id] = key.split(':')
  if (kind === 'group') return a.groups.find((g) => g.id === id)?.name ?? ''
  if (kind === 'cat') for (const g of a.groups) { const c = g.categories.find((x) => x.id === id); if (c) return c.name }
  return ''
}

/** What the summary and the engine's notice call a field (§4.7: «{nome do campo}: {mensagem}»). */
export function fieldLabel(a: Answers, key: FieldKey): string {
  const [kind, id] = key.split(':')
  const person = a.people.findIndex((p) => p.id === id)
  const account = a.accounts.find((x) => x.id === id)
  switch (kind) {
    case 'household': return 'Nome da casa'
    case 'start': return 'Primeiro mês'
    case 'opening': return OPENING_LABEL
    case 'groups': return 'Despesas'
    case 'person': return tidy(a.people[person]?.name ?? '') || 'Pessoa sem nome'
    case 'net': return netLabel(a.people[person]?.name ?? '', Math.max(0, person))
    case 'group': return tidy(nameAt(a, key)) || 'Grupo sem nome'
    case 'cat': return tidy(nameAt(a, key)) || 'Categoria sem nome'
    case 'account': return tidy(account?.name ?? '') || 'Conta sem nome'
    case 'balance': return `Saldo de ${tidy(account?.name ?? '') || 'conta sem nome'}`
    case 'type': return `Tipo de ${tidy(account?.name ?? '') || 'conta sem nome'}`
    default: return ''
  }
}
