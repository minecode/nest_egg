import { fmt, MONTH_SHORT, type Goal } from './api'
import type { GoalPlan } from './goalPlan'

export const months = (n: number) => `${n} ${n === 1 ? 'mês' : 'meses'}`
export const ymLabel = (y: number, m: number) => `${MONTH_SHORT[m - 1]} ${y}`

/** The badge follows the verdict (pace of the last 12 months), so the two never disagree. */
export function goalBadge(g: Goal, p: GoalPlan) {
  if (p.current != null && p.current >= g.value) return { label: 'Atingido', icon: '✓', cls: 'ok' }
  if (p.monthsLeft <= 0) return { label: 'Prazo passou', icon: '✕', cls: 'bad' }
  const v = verdict(g, p)
  return v.tone === 'ok' ? { label: 'No caminho', icon: '↗', cls: 'ok' }
    : v.tone === 'pending' ? { label: 'Atrasado', icon: '!', cls: 'pending' } : { label: 'Fora do caminho', icon: '✕', cls: 'bad' }
}

export function goalDateLabel(g: Pick<Goal, 'target_date' | 'precision'>) {
  const d = new Date(g.target_date)
  if (g.precision === 'ano') return String(d.getFullYear())
  if (g.precision === 'mes') return `${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}`
  return d.toLocaleDateString('pt-PT')
}

/** The verdict in one line, and its tone: are we getting there in time? */
export function verdict(g: Goal, p: GoalPlan): { tone: 'ok' | 'pending' | 'bad'; text: string } {
  if (p.current != null && p.current >= g.value) return { tone: 'ok', text: 'Objetivo atingido.' }
  if (p.monthsLeft <= 0) return { tone: 'bad', text: 'O prazo já passou.' }
  if (p.pace == null || p.pace <= 0) return { tone: 'bad', text: `Nos últimos 12 meses o valor não subiu: a este ritmo não chegas lá.` }
  if (p.paceEta && p.paceEtaDiff != null) {
    const when = ymLabel(p.paceEta.y, p.paceEta.m)
    if (p.paceEtaDiff <= 0) return { tone: 'ok', text: `Ao ritmo atual chegas lá em ${when}${p.paceEtaDiff < 0 ? `, ${months(-p.paceEtaDiff)} antes do prazo` : ', no prazo'}.` }
    return { tone: 'pending', text: `Ao ritmo atual só chegas lá em ${when}, ${months(p.paceEtaDiff)} depois do prazo. Faltam ${fmt.eur((p.needed ?? 0) - p.pace)}/mês.` }
  }
  return { tone: 'pending', text: 'Ao ritmo atual não chegas lá.' }
}
