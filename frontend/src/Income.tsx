import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import type { AlertTarget } from './incomplete'
import { api, fmt, MONTH_SHORT, type IncomeHistory, type OtherIncomeItem } from './api'
import { qk } from './queryKeys'
import { CardWait, DashCard, DashGrid, PagedList } from './DashGrid'
import {
  filterName, noOtherText, otherByCategory, otherName, otherRowGroups, otherRows, otherTitle, otherTotal, UNCAT,
  withoutDescription, type OtherFilter,
} from './incomeData'
import { Button } from './primitives/Button'
import { useConfirm } from './primitives/confirmContext'
import { Icon } from './primitives/Icon'
import { SidePanel } from './primitives/SidePanel'
import { ErrorText } from './ui'
import { ItemDateInput } from './ItemDateInput'
import { convertedText, destKey, destOf, fromAccountText, salaryText, type Dest } from './statementData'
import { dateClearedNote, dayMonth, inMonth } from './itemDates'
import { monthName } from './expensesData'
import { AmountInput } from './primitives/AmountInput'

const num = (s: string) => {
  const n = Number(s.replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return s.trim() && Number.isFinite(n) ? n : null
}

const sameFilter = (a: OtherFilter, b: OtherFilter) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Receitas › Outras receitas (#223; painel.md §3.4 and §4.5), on the no-scroll 12 × 6 grid: the year's items 8×6, the
 * latest month first, with date, description, category and value, paginated by height with the month's name repeated;
 * the total of each category 4×6, which filters the list (and «Sem descrição»). An item opens its side panel to edit,
 * move or delete it (P2). Coming from «Por completar», the list opens filtered by «Sem categoria» or «Sem descrição».
 * Writes go through the same calls as before (one action = one commit).
 */
export function OtherIncomePage({ ws, year, onDone, focus }: { ws: string; year: number; onDone: (msg: string) => void; focus?: AlertTarget | null }) {
  const q = useQuery({ queryKey: qk.incomeHistory(ws), queryFn: () => api.incomeHistory(ws) })
  const [filter, setFilter] = useState<OtherFilter>(
    focus === 'receitas_sem_categoria' ? { kind: 'cat', name: UNCAT } : focus === 'receitas_sem_descricao' ? { kind: 'nodesc' } : { kind: 'all' })
  const [open, setOpen] = useState<string | null>(null)
  const h = q.data
  const wait = !h ? <CardWait error={q.error} retry={() => q.refetch()} /> : null
  const pick = (f: OtherFilter) => setFilter((cur) => (sameFilter(cur, f) ? { kind: 'all' } : f))
  const rows = h ? otherRows(h, year, filter) : []
  const item = h && open ? h.items.find((i) => i.year === year && `${i.month}-${i.index}` === open) ?? null : null
  const active = filterName(filter)

  return (
    <>
      <DashGrid className="dash--rec-outras">
        <DashCard className="dash-rec__other" title={otherTitle(year)} open={!!item}
          actions={active && <>
            <span className="dash-rec__filter">A mostrar: <b>{active}</b></span>
            <Button size="sm" variant="ghost" onClick={() => setFilter({ kind: 'all' })}>Mostrar todas</Button>
          </>}>
          {wait ?? (!rows.length ? <p className="dash-empty">{noOtherText(year, filter)}</p> : (
            <div className="dash-desp__list">
              <div className="dash-desp__cols dash-rec__ocols" aria-hidden>
                <span>Data</span><span>Descrição</span><span>Categoria</span><span>Valor</span>
              </div>
              <PagedList items={rows} keyOf={(r) => r.key} label={otherTitle(year)} groups={otherRowGroups}
                resetKey={JSON.stringify(filter)} className="dash-desp__rows" phoneRows={10}
                render={(r) => r.kind === 'month'
                  ? <span className="dash-desp__group">{r.name}</span>
                  : (
                    <button type="button" className="dash-desp__row dash-rec__ocols" aria-label={otherName(r.item)}
                      aria-expanded={open === r.key} onClick={() => setOpen((cur) => (cur === r.key ? null : r.key))}>
                      <span className="dash-desp__item-date">{r.item.date ? dayMonth(r.item.date) : ''}</span>
                      <span className="dash-desp__name">
                        {r.item.description ?? <span className="dash-muted">Sem descrição</span>}
                        {!r.item.description && <Icon name="edit" size={16} className="dash-desp__unnamed" />}
                      </span>
                      <span className={`dash-rec__cat${r.item.category ? '' : ' dash-muted'}`}>{r.item.category ?? UNCAT}</span>
                      <span className="dash-desp__num">{fmt.eur(r.item.amount)}</span>
                    </button>
                  )} />
            </div>
          ))}
        </DashCard>

        <DashCard className="dash-rec__bycat" title="Por categoria">
          {wait ?? <ByCategory h={h!} year={year} filter={filter} onPick={pick} />}
        </DashCard>
      </DashGrid>

      {item && h && (
        <OtherPanel key={open!} ws={ws} h={h} year={year} it={item} onDone={onDone} onClose={() => setOpen(null)} />
      )}
    </>
  )
}

/** The total of each category (the largest first, «Sem categoria» last), then «Sem descrição»: each is a toggle that
 *  filters the list (aria-pressed, never colour alone). The year's total at the bottom. */
function ByCategory({ h, year, filter, onPick }: { h: IncomeHistory; year: number; filter: OtherFilter; onPick: (f: OtherFilter) => void }) {
  const cats = otherByCategory(h, year)
  const nodesc = withoutDescription(h, year)
  type Entry = { key: string; label: string; value: string; f: OtherFilter }
  const entries: Entry[] = [
    ...cats.map((c) => ({ key: `c|${c.name}`, label: c.name, value: fmt.eur(c.total), f: { kind: 'cat', name: c.name } as OtherFilter })),
    ...(nodesc ? [{ key: 'nodesc', label: 'Sem descrição', value: nodesc === 1 ? '1 receita' : `${nodesc} receitas`, f: { kind: 'nodesc' } as OtherFilter }] : []),
  ]
  if (!cats.length) return <p className="dash-empty">{noOtherText(year, { kind: 'all' })}</p>
  return (
    <>
      <PagedList items={entries} keyOf={(e) => e.key} label={`Outras receitas de ${year} por categoria`} className="dash-rec__cats"
        render={(e) => (
          <button type="button" className="dash-desp__row dash-rec__catrow" aria-pressed={sameFilter(filter, e.f)} onClick={() => onPick(e.f)}>
            <span className={`dash-desp__name${e.f.kind === 'cat' && e.f.name !== UNCAT ? '' : ' dash-muted'}`}>{e.label}</span>
            <span className="dash-desp__num">{e.value}</span>
          </button>
        )} />
      <p className="dash-foot">Total de {year}: <b>{fmt.eur(otherTotal(h, year))}</b></p>
    </>
  )
}

/** An item (P2): its value, category, description, date and month, to edit, move to another month, or delete. It can also
 *  become what it really was: money of another account, or somebody's salary (#348). */
function OtherPanel({ ws, h, year, it, onDone, onClose }: {
  ws: string; h: IncomeHistory; year: number; it: OtherIncomeItem; onDone: (msg: string) => void; onClose: () => void
}) {
  const qc = useQueryClient()
  const ask = useConfirm()
  const [amount, setAmount] = useState(String(it.amount).replace('.', ','))
  const amountId = useId()
  const [category, setCategory] = useState(it.category ?? '')
  const [note, setNote] = useState(it.description ?? '')
  const [month, setMonth] = useState(it.month)
  // the date goes with the request only when changed here: untouched, the engine keeps it, or takes it away when the
  // item moves to a month whose window does not hold it (ADR-0006)
  const [date, setDate] = useState<string | null>(null)
  const [dest, setDest] = useState<Dest | null>(null)
  const accounts = useQuery({ queryKey: qk.accounts(ws), queryFn: () => api.accounts(ws) }).data?.accounts.filter((a) => a.active) ?? []
  const detail = useQuery({ queryKey: qk.income(ws, year), queryFn: () => api.income(ws, year) }).data
  const people = it.amount > 0 ? detail?.people ?? [] : []
  const salary = dest?.kind === 'salary'
  const effect = (): string | null => {
    const value = num(amount) ?? it.amount
    if (!dest) return null
    if (!salary) return value < 0 ? `Da conta principal para «${dest.name}». Não conta como receita.` : fromAccountText(dest.name)
    const now = detail?.payslips.find((p) => p.month === month && p.person === dest.name)
    return salaryText(dest.name, { year, month }, value, now?.liquido ? { amount: now.liquido, extras: now.extra_total, received: now.recebido !== false } : undefined,
      it.date ? it.date <= h.today : !it.is_future)  // as the engine: the day of the money, or its month
  }
  const cats = [...new Set([...h.categories, ...h.items.filter((i) => i.year === year).map((i) => i.category).filter((c): c is string => !!c)])]
  const done = async (msg: string) => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); onDone(msg); onClose() }
  const save = useMutation({
    mutationFn: () => {
      const value = num(amount)
      if (value == null || value === 0) throw new Error('Indica um valor diferente de 0.')
      if (dest) return api.convertOtherIncome(ws, {
        year, month: it.month, index: it.index, expected: it.amount, amount: value,
        ...(salary ? { person_index: people.indexOf(dest.name) } : { account: dest.name, note, ...(date != null ? { date: date || null } : {}) }),
        ...(month !== it.month ? { to_year: year, to_month: month } : {}),
      })
      return api.editOtherIncome(ws, {
        year, month: it.month, index: it.index, expected: it.amount, amount: value, note, category,
        ...(date != null ? { date: date || null } : {}),
        ...(month !== it.month ? { to_year: year, to_month: month } : {}),
      })
    },
    onSuccess: (r) => done(dest ? convertedText(dest, { year, month }, r) : (month !== it.month ? `Receita movida para ${MONTH_SHORT[month - 1]} ${year}` : 'Receita atualizada') + dateClearedNote(r)),
  })
  const del = useMutation({
    mutationFn: () => api.editOtherIncome(ws, { year, month: it.month, index: it.index, expected: it.amount, delete: true }),
    onSuccess: () => done(`Receita de ${fmt.eur(it.amount)} apagada (${MONTH_SHORT[it.month - 1]} ${year})`),
  })
  const formula = it.expr !== String(it.amount) && /[-+*/]/.test(it.expr.slice(1))
  return (
    <SidePanel title={it.description ?? 'Outra receita sem descrição'} onClose={onClose} className="rec-panel"
      description={<><b className="desp-panel__amount">{fmt.eur(it.amount)}</b> · {it.category ?? UNCAT} · {it.date ? dayMonth(it.date) : monthName(it.month, year)}</>}>
      {it.amount < 0 && <p className="dash-foot">Um valor negativo é um acerto, por exemplo a parte de uma transferência que foi para outra pessoa.</p>}
      {formula && <p className="dash-foot">Este valor é uma conta ({it.expr.replace(/^=/, '')}). Ao guardar, fica só o resultado.</p>}
      {/* noValidate: an untouched date may sit outside the new month's bounds; the engine decides (and says so) */}
      <form className="rec-panel__form" noValidate onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <div className="rec-panel__field">
          <label htmlFor={amountId}>Valor</label>
          <AmountInput id={amountId} value={amount} onTextChange={setAmount} data-autofocus />
        </div>
        {(accounts.length > 0 || people.length > 0) && <div className="rec-panel__kind">
          <label>O que é
            <select value={dest ? destKey(dest) : ''} onChange={(e) => setDest(destOf(e.target.value))}>
              <option value="">Receita</option>
              {accounts.length > 0 && (
                <optgroup label={it.amount < 0 ? 'Passou para a conta' : 'Veio da conta'}>
                  {accounts.map((a) => <option key={a.name} value={destKey({ kind: 'account', name: a.name })}>{a.name}</option>)}
                </optgroup>
              )}
              {people.length > 0 && (
                <optgroup label="Vencimentos">
                  {people.map((p) => <option key={p} value={destKey({ kind: 'salary', name: p })}>Vencimento de {p}</option>)}
                </optgroup>
              )}
            </select>
          </label>
          <div role="status">{dest && <p className="dash-foot">{effect()}</p>}</div>
        </div>}
        {!dest && (
          <label>Categoria
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Sem categoria</option>
              {cats.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        )}
        {!salary && <label>Descrição<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Por exemplo: MB WAY do João" maxLength={120} /></label>}
        <label>Mês
          <select value={month} onChange={(e) => {
            const m = Number(e.target.value)
            setMonth(m)
            if (date && !inMonth(date, year, m)) setDate(null)
          }}>
            {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
          </select>
        </label>
        {!salary && <ItemDateInput year={year} month={month} value={date ?? it.date ?? ''} onChange={setDate} label="Data (opcional)" />}
        <ErrorText error={save.error || del.error} />
        <div className="form-actions">
          <Button variant="danger" icon="trash" className="rec-panel__delete" disabled={del.isPending} onClick={async () => {
            if (await ask({ title: 'Apagar esta receita?', body: `${fmt.eur(it.amount)} em ${monthName(it.month, year)}.`, confirmLabel: 'Apagar receita', tone: 'danger' })) del.mutate()
          }}>Apagar</Button>
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>{save.isPending ? 'A guardar…' : !dest && month !== it.month ? 'Mover' : 'Guardar'}</Button>
        </div>
      </form>
    </SidePanel>
  )
}
