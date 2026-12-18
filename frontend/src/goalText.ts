import { fmt, MONTH_SHORT, type Goal } from './api'
import type { GoalPlan } from './goalPlan'
import type { Tone } from './primitives/Feedback'
import type { IconName } from './primitives/Icon'

export const months = (n: number) => `${n} ${n === 1 ? 'mês' : 'meses'}`
export const ymLabel = (y: number, m: number) => `${MONTH_SHORT[m - 1]} ${y}`

/** The state of a goal in words: one set for Visão geral › Geral and Planear › Objetivos (owner decision,
 *  2026-12-18), so the two pages cannot disagree. It follows the verdict (the pace of the last 12 months). */
export type GoalState = 'atrasado' | 'a tempo' | 'quase atingido' | 'sem prazo' | 'prazo passou' | 'atingido'

/** Late ones first, reached ones last (painel.md §4.1, decision 15). */
export const GOAL_STATE_ORDER: Record<GoalState, number> = {
  'prazo passou': 0, 'atrasado': 1, 'quase atingido': 2, 'a tempo': 3, 'sem prazo': 4, 'atingido': 5,
}

/** Tone and icon of each state's badge: never colour alone (the icon and the word carry it). */
export const GOAL_STATE_BADGE: Record<GoalState, { tone: Tone; icon: IconName }> = {
  'prazo passou': { tone: 'negative', icon: 'error' },
  'atrasado': { tone: 'warning', icon: 'warning' },
  'quase atingido': { tone: 'positive', icon: 'arrowUp' },
  'a tempo': { tone: 'positive', icon: 'check' },
  'sem prazo': { tone: 'neutral', icon: 'clock' },
  'atingido': { tone: 'positive', icon: 'check' },
}

/** Reached; no date; deadline gone; not on its way by the deadline at the pace of the last 12 months
 *  («atrasado»); on its way («a tempo», or «quase atingido» from 90 %). */
export function goalState(g: Goal, p: GoalPlan): GoalState {
  const current = p.current ?? g.current
  if (current != null && current >= g.value) return 'atingido'
  if (!g.target_date) return 'sem prazo'
  if (p.monthsLeft <= 0) return 'prazo passou'
  if (verdict(g, p).tone !== 'ok') return 'atrasado'
  return g.value > 0 && (current ?? 0) / g.value >= 0.9 ? 'quase atingido' : 'a tempo'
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
    return { tone: 'pending', text: `Ao ritmo atual só chegas lá em ${when}, ${months(p.paceEtaDiff)} depois do prazo. Faltam ${fmt.eur0((p.needed ?? 0) - p.pace)} por mês.` }
  }
  return { tone: 'pending', text: 'Ao ritmo atual não chegas lá.' }
}
