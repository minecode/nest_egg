/** Read the workbook's state through the dev API (dev/prod projects only): independent of the UI. */
import type { APIRequestContext } from '@playwright/test'
import { API_URL } from './paths'

type ExpenseRow = { category: string; section: string; months: Record<string, { amount: number; items?: unknown[] } | undefined> }

export async function expenseAmount(request: APIRequestContext, ws: string, year: number, month: number, category: string) {
  const res = await request.get(`${API_URL}/api/w/${ws}/expenses/${year}`)
  if (!res.ok()) throw new Error(`expenses: HTTP ${res.status()}`)
  const { rows } = (await res.json()) as { rows: ExpenseRow[] }
  const row = rows.find((r) => r.category === category && r.section === 'regular')
  if (!row) throw new Error('category not found in the synthetic workbook')
  return row.months[String(month)]?.amount ?? 0
}
