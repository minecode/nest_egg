import type { Goal, GoalMetric, TimelineRow } from './api'

const GOAL_FIELDS: Record<GoalMetric, keyof TimelineRow> = {
  total: 'total', poupanca: 'savings', investimento: 'investments', disponivel: 'available', outras_contas: 'other_accounts',
}
export const goalField = (m: GoalMetric) => GOAL_FIELDS[m]
export const mix = (i: number) => ({ y: Math.floor(i / 12), m: (i % 12) + 1 })

export type GoalPlan = {
  current: number | null; missing: number; monthsLeft: number; needed: number | null; pace: number | null
  nowIx: number; targetIx: number
  paceEta: { y: number; m: number } | null; paceEtaDiff: number | null
  sheetEta: { y: number; m: number } | null
}

/** Where a goal stands today, from the Sumário timeline: what is missing, the monthly amount that
 *  reaches it on time, the pace of the last 12 months and when each path gets there. */
export function goalPlan(g: Goal, rows: TimelineRow[], today: string): GoalPlan {
  const f = GOAL_FIELDS[g.metric]
  const num = (r?: TimelineRow) => (r ? (r[f] as number | null) : null)
  const past = rows.filter((r) => !r.is_future && num(r) != null)
  const last = past.at(-1)
  const t = new Date(today)
  const nowIx = last ? last.year * 12 + last.month - 1 : t.getFullYear() * 12 + t.getMonth()
  const d = new Date(g.target_date)
  const targetIx = d.getFullYear() * 12 + d.getMonth()
  const current = num(last)
  const back = past.length > 1 ? past[Math.max(0, past.length - 13)] : undefined
  const span = back && last ? (last.year * 12 + last.month) - (back.year * 12 + back.month) : 0
  const pace = span >= 3 && current != null ? (current - (num(back) ?? 0)) / span : null
  const missing = Math.max(0, g.value - (current ?? 0))
  const monthsLeft = targetIx - nowIx
  const needed = monthsLeft > 0 ? missing / monthsLeft : null
  let paceEtaIx: number | null = null
  if (current != null && current >= g.value) paceEtaIx = nowIx
  else if (pace && pace > 0) paceEtaIx = nowIx + Math.ceil(missing / pace)
  const hit = rows.find((r) => r.year * 12 + r.month - 1 >= nowIx && (num(r) ?? -Infinity) >= g.value)
  return {
    current, missing, monthsLeft, needed, pace, nowIx, targetIx,
    paceEta: paceEtaIx != null ? mix(paceEtaIx) : null, paceEtaDiff: paceEtaIx != null ? paceEtaIx - targetIx : null,
    sheetEta: hit ? { y: hit.year, m: hit.month } : null,
  }
}
