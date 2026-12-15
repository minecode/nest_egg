import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api, fmt } from './api'
import { qk } from './queryKeys'

export type AlertTarget = 'despesas_sem_nota' | 'receitas_sem_categoria' | 'receitas_sem_descricao' | 'extras_sem_nota'

/** Items still to name or categorise in the selected year (months up to today only: future ones are
 *  projections). Each chip opens the place where they are fixed. */
export function AlertsBanner({ ws, year, today, onGo }: { ws: string; year: number; today: string; onGo: (t: AlertTarget) => void }) {
  const t = new Date(today)
  const past = (m: number) => year < t.getFullYear() || (year === t.getFullYear() && m <= t.getMonth() + 1)
  const exp = useQuery({ queryKey: qk.expenses(ws, year), queryFn: () => api.expenses(ws, year), retry: false })
  const hist = useQuery({ queryKey: qk.incomeHistory(ws), queryFn: () => api.incomeHistory(ws) })
  const inc = useQuery({ queryKey: qk.income(ws, year), queryFn: () => api.income(ws, year), retry: false })
  const [hidden, setHidden] = useState<string | null>(null)

  let expN = 0, expSum = 0
  for (const r of exp.data?.rows ?? []) {
    for (const [m, c] of Object.entries(r.months)) {
      if (!c?.items || !past(Number(m))) continue
      for (const i of c.items) if (!i.note && i.amount) { expN++; expSum += i.amount }
    }
  }
  const other = (hist.data?.items ?? []).filter((i) => i.year === year && past(i.month))
  const noCat = other.filter((i) => !i.category)
  const noDesc = other.filter((i) => !i.description)
  const extras = (inc.data?.payslips ?? []).filter((s) => past(s.month)).flatMap((s) => s.extra_items.filter((x) => !x.note))

  const chips: { key: AlertTarget; n: number; label: string; extra?: string }[] = [
    { key: 'despesas_sem_nota' as const, n: expN, label: 'despesa(s) sem descrição', extra: fmt.eur(expSum) },
    { key: 'receitas_sem_categoria' as const, n: noCat.length, label: 'outra(s) receita(s) sem categoria', extra: fmt.eur(noCat.reduce((a, i) => a + i.amount, 0)) },
    { key: 'receitas_sem_descricao' as const, n: noDesc.length, label: 'outra(s) receita(s) sem descrição' },
    { key: 'extras_sem_nota' as const, n: extras.length, label: 'valor(es) extra de vencimento sem descrição', extra: fmt.eur(extras.reduce((a, x) => a + x.amount, 0)) },
  ].filter((c) => c.n > 0)
  const signature = `${year}:${chips.map((c) => `${c.key}=${c.n}`).join(',')}`
  if (!chips.length || hidden === signature) return null
  return (
    <div className="alerts-banner" role="status">
      <span className="alerts-title">⚠ Por nomear em {year}</span>
      {chips.map((c) => (
        <button key={c.key} className="alert-chip" onClick={() => onGo(c.key)} title="Ver e corrigir">
          <b>{c.n}</b> {c.label}{c.extra ? <span className="muted"> · {c.extra}</span> : null}
        </button>
      ))}
      <span className="hint">Sugestão: importa o extrato do mês para preencher as descrições de uma vez.</span>
      <button className="link alerts-close" onClick={() => setHidden(signature)} aria-label="Esconder até haver alterações">✕</button>
    </div>
  )
}
