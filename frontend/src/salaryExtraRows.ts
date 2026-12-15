import type { SalaryExtra } from './api'

export type ExtraRow = { amount: string; note: string }

export const toRows = (items: SalaryExtra[]): ExtraRow[] =>
  items.map((i) => ({ amount: String(i.amount).replace('.', ','), note: i.note ?? '' }))

const num = (s: string) => {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

export const fromRows = (rows: ExtraRow[]): SalaryExtra[] =>
  rows.map((r) => ({ amount: num(r.amount) ?? 0, note: r.note.trim() || null })).filter((r) => r.amount !== 0)
