import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { api, fmt, MONTH_SHORT, type ExpenseItem, type ExpensesDetail, type WriteResult } from './api'
import { ItemDateInput } from './ItemDateInput'
import { dateClearedNote, dayMonth, inMonth, splitByDate } from './itemDates'
import { qk } from './queryKeys'
import { useConfirm } from './primitives/confirmContext'
import { ErrorText } from './ui'

type Section = 'regular' | 'temporaria'
type Sel = { cat: string; section: Section; month: number }
type Item = ExpenseItem

function num(text: string): number | null {
  if (!text.trim()) return null
  const n = Number(text.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

const MARK_KEY = 'financial-tool:mark-unnamed'

export function ExpensesMatrix({ d, ws, onDone, highlight = false }: { d: ExpensesDetail; ws: string; onDone: (msg: string) => void; highlight?: boolean }) {
  const [sel, setSel] = useState<Sel | null>(null)
  // cells with values that have no note/reference: marked by default (the choice is remembered)
  const [mark, setMarkState] = useState(() => highlight || localStorage.getItem(MARK_KEY) !== '0')
  const setMark = (on: boolean) => { localStorage.setItem(MARK_KEY, on ? '1' : '0'); setMarkState(on) }
  const unnamed = (c?: { items: Item[] | null } | null) => (c?.items ?? []).filter((i) => !i.note && i.amount).length
  const unnamedTotal = d.rows.reduce((a, r) => a + Object.values(r.months).reduce((b, c) => b + unnamed(c), 0), 0)
  const unnamedCells = d.rows.reduce((a, r) => a + Object.values(r.months).filter((c) => unnamed(c)).length, 0)
  const months = Array.from({ length: 12 }, (_, i) => i + 1)
  const selRow = sel && d.rows.find((r) => r.category === sel.cat && r.section === sel.section)
  const selCell = sel && selRow ? selRow.months[String(sel.month)] : null
  const sum = (section: string, m?: number) =>
    d.rows.filter((r) => r.section === section)
      .reduce((a, r) => a + (m ? r.months[String(m)]?.amount ?? 0 : r.total), 0)

  const body: ReactNode[] = []
  let lastGroup: string | null | undefined
  for (const section of ['regular', 'temporaria'] as const) {
    for (const r of d.rows.filter((x) => x.section === section)) {
      if (r.group !== lastGroup) {
        body.push(<tr className="group" key={`g-${section}-${r.group}`}><td colSpan={14}>{r.group}</td></tr>)
        lastGroup = r.group
      }
      body.push(
        <tr key={`${section}-${r.category}`}>
          <td>{r.category}</td>
          {months.map((m) => {
            const c = r.months[String(m)]
            const isSel = sel?.cat === r.category && sel.section === section && sel.month === m
            return (
              <td key={m} className={`cell${!c ? ' zero' : ''}${c && c.amount < 0 ? ' neg' : ''}${isSel ? ' sel' : ''}${mark && unnamed(c) ? ` unnamed${unnamed(c) === c!.items!.length ? ' all' : ''}` : ''}`}>
                <button type="button" className="cell-btn" onClick={() => setSel({ cat: r.category, section, month: m })} aria-pressed={isSel}
                  aria-label={`${r.category}, ${MONTH_SHORT[m - 1]}: ${c ? fmt.num(c.amount) : 'sem valor'}`}
                  title={c?.items ? `${c.items.length} movimento(s)${unnamed(c) ? ` · ${unnamed(c)} sem nota/referência — clica para a juntar` : ''}` : 'Clica para adicionar'}>
                  {c ? fmt.num(c.amount) : '—'}
                </button>
              </td>
            )
          })}
          <td><b>{fmt.num(r.total)}</b></td>
        </tr>,
      )
    }
    body.push(
      <tr className="subtotal" key={`t-${section}`}>
        <td>{section === 'regular' ? 'Total regulares' : 'Total temporárias'}</td>
        {months.map((m) => <td key={m}>{fmt.num(sum(section, m))}</td>)}
        <td>{fmt.num(sum(section))}</td>
      </tr>,
    )
  }

  return (
    <>
      <section className="card detail">
        {sel && selRow ? (
          <CellPanel key={`${sel.section}|${sel.cat}|${sel.month}`} ws={ws} d={d} sel={sel} group={selRow.group}
            amount={selCell?.amount ?? 0} items={selCell ? selCell.items : []} onDone={onDone} onClose={() => setSel(null)} />
        ) : (
          <p className="hint" style={{ margin: 0 }}>Clica num valor para ver, editar, mover ou remover as compras que o compõem (os argumentos de <code>=SUM(…)</code> na folha), ou numa célula vazia para adicionar. Valores a verde são reembolsos.</p>
        )}
      </section>
      <section className="card">
        <div className="card-head">
          <div>
            <h2>Despesas {d.year}</h2>
            <p className="hint">Espelho do separador “{d.tab}”, valores em €.</p>
          </div>
          {unnamedTotal > 0 && (
            <label className="check-inline unnamed-toggle">
              <input type="checkbox" checked={mark} onChange={(e) => setMark(e.target.checked)} />
              <i className="unnamed-dot" aria-hidden /> Assinalar valores sem nota: {unnamedTotal} em {unnamedCells} célula(s)
            </label>
          )}
        </div>
        <div className="table-wrap">
          <table className="matrix">
            <thead>
              <tr><th>Categoria</th>{months.map((m) => <th key={m}>{MONTH_SHORT[m - 1]}</th>)}<th>Total</th></tr>
            </thead>
            <tbody>{body}</tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function CellPanel({ ws, d, sel, group, amount, items, onDone, onClose }: {
  ws: string; d: ExpensesDetail; sel: Sel; group: string | null; amount: number; items: Item[] | null
  onDone: (msg: string) => void; onClose: () => void
}) {
  const qc = useQueryClient()
  const ask = useConfirm()
  const [editing, setEditing] = useState<number | null>(null)
  const [copying, setCopying] = useState<number | null>(null)
  const [adding, setAdding] = useState(!items?.length)
  const where = `${sel.cat} · ${MONTH_SHORT[sel.month - 1]} ${d.year}`
  const finish = async (msg: string, r: WriteResult) => {
    await qc.invalidateQueries({ queryKey: qk.ws(ws) })
    setEditing(null)
    setCopying(null)
    onDone(`${msg} · ${r.recalculated} fórmulas recalculadas`)
  }
  const del = useMutation({
    mutationFn: (i: number) => api.editExpenseItem(ws, {
      year: d.year, month: sel.month, section: sel.section, category: sel.cat, index: i, expected: items![i].amount, delete: true,
    }),
    onSuccess: (r, i) => finish(`Compra de ${fmt.eur(items![i].amount)} apagada em ${where}`, r),
  })

  return (
    <>
      <div className="card-head">
        <div>
          <h2>{where} — {fmt.eur(amount)}</h2>
          <p className="hint">{group ?? (sel.section === 'temporaria' ? 'Despesas temporárias' : '')} · {items == null
            ? 'a célula tem uma fórmula que não é =SUM(valores) — edita-a na folha'
            : items.length ? `${items.length} movimento(s) lidos da fórmula da célula` : 'sem despesas neste mês'}</p>
        </div>
        <button className="icon" onClick={onClose} aria-label="Fechar detalhe">✕</button>
      </div>
      {items && items.length > 0 && <ItemList items={items} render={(it, i) => (
            <li key={`${i}-${it.expr}-${it.note}-${it.date}`} className={it.amount < 0 ? 'refund' : ''}>
              {editing === i ? (
                <ItemEditor ws={ws} d={d} sel={sel} index={i} item={it} onCancel={() => setEditing(null)} onSaved={finish} />
              ) : copying === i ? (
                <CopyItem ws={ws} d={d} sel={sel} item={it} onCancel={() => setCopying(null)} onSaved={finish} />
              ) : (
                <>
                  {it.date && <span className="item-date">{dayMonth(it.date)}</span>}
                  <span className="amt">{fmt.eur(it.amount)}</span>
                  {/[-+*/]/.test(it.expr.slice(1)) && <code className="expr">{it.expr}</code>}
                  <span className="note">{it.note ?? <span className="no-note"><i className="unnamed-dot" aria-hidden /> sem nota — usa Editar para juntar a referência</span>}</span>
                  <span className="actions">
                    <button className="link" onClick={() => { setCopying(null); setEditing(i) }}>Editar</button>
                    <button className="link" onClick={() => { setEditing(null); setCopying(i) }} title="Copiar esta despesa para outro mês">Copiar</button>
                    <button className="link danger" disabled={del.isPending}
                      onClick={async () => {
                        if (await ask({
                          title: 'Apagar esta compra?',
                          body: `${fmt.eur(it.amount)}${it.note ? ` («${it.note}»)` : ''} em ${where}.`,
                          confirmLabel: 'Apagar compra', tone: 'danger',
                        })) del.mutate(i)
                      }}>Apagar</button>
                  </span>
                </>
              )}
            </li>
          )} />}
      <ErrorText error={del.error} />
      {items != null && (adding
        ? <QuickAdd ws={ws} d={d} sel={sel} onSaved={finish} onCancel={items.length ? () => setAdding(false) : undefined} />
        : <button onClick={() => setAdding(true)}>+ Adicionar a {sel.cat}</button>)}
    </>
  )
}

function ItemEditor({ ws, d, sel, index, item, onCancel, onSaved }: {
  ws: string; d: ExpensesDetail; sel: Sel; index: number; item: Item
  onCancel: () => void; onSaved: (msg: string, r: WriteResult) => void
}) {
  const [amount, setAmount] = useState(String(item.amount).replace('.', ','))
  const [note, setNote] = useState(item.note ?? '')
  const [month, setMonth] = useState(sel.month)
  // the date goes with the request only when changed here: untouched, the engine keeps it, or takes it
  // away when the item moves to a month whose window does not hold it (owner decision 3, ADR-0006)
  const [date, setDate] = useState<string | null>(null)
  const shownDate = date ?? item.date ?? ''
  const [target, setTarget] = useState(`${sel.section}|${sel.cat}`)
  const [toSection, toCategory] = target.split('|') as [Section, string]
  const moving = month !== sel.month || target !== `${sel.section}|${sel.cat}`
  const m = useMutation({
    mutationFn: () => api.editExpenseItem(ws, {
      year: d.year, month: sel.month, section: sel.section, category: sel.cat, index, expected: item.amount,
      amount: num(amount) ?? undefined, note,
      ...(date != null ? { date: date || null } : {}),
      ...(moving ? { to_month: month, to_category: toCategory, to_section: toSection } : {}),
    }),
    onSuccess: (r) => onSaved((moving
      ? `Movido para ${toCategory} · ${MONTH_SHORT[month - 1]} ${d.year}`
      : `Atualizado em ${sel.cat} · ${MONTH_SHORT[sel.month - 1]}`) + dateClearedNote(r), r),
  })
  return (
    // noValidate: an untouched date may sit outside the new month's bounds; the engine decides (and says so)
    <form className="item-edit" noValidate onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
      <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Valor" autoFocus />
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota" aria-label="Nota" />
      <ItemDateInput year={d.year} month={month} value={shownDate} onChange={setDate} label="Data (opcional)" />
      <select value={month} onChange={(e) => { setMonth(Number(e.target.value)); if (date && !inMonth(date, d.year, Number(e.target.value))) setDate(null) }} aria-label="Mês">
        {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
      </select>
      <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Categoria">
        {(['regular', 'temporaria'] as const).map((s) => (
          <optgroup key={s} label={s === 'regular' ? 'Regulares' : 'Temporárias'}>
            {d.rows.filter((r) => r.section === s).map((r) => <option key={r.category} value={`${s}|${r.category}`}>{r.category}</option>)}
          </optgroup>
        ))}
      </select>
      <button type="submit" className="primary" disabled={!num(amount) || m.isPending}>{moving ? 'Mover' : 'Guardar'}</button>
      <button type="button" onClick={onCancel}>Cancelar</button>
      <ErrorText error={m.error} />
    </form>
  )
}

/** Copy one item to another month (same category), with or without its description. */
function CopyItem({ ws, d, sel, item, onCancel, onSaved }: {
  ws: string; d: ExpensesDetail; sel: Sel; item: Item; onCancel: () => void; onSaved: (msg: string, r: WriteResult) => void
}) {
  const [month, setMonth] = useState(sel.month === 12 ? 12 : sel.month + 1)
  const [year, setYear] = useState(sel.month === 12 ? d.year + 1 : d.year)
  const [withNote, setWithNote] = useState(!!item.note)
  const same = year === d.year && month === sel.month
  const m = useMutation({
    mutationFn: () => api.addExpense(ws, {
      year, month, category: sel.cat, section: sel.section, amount: item.amount, note: withNote && item.note ? item.note : undefined,
    }),
    onSuccess: (r) => onSaved(`Copiado ${fmt.eur(item.amount)}${withNote && item.note ? ` (${item.note})` : ''} para ${sel.cat} · ${MONTH_SHORT[month - 1]} ${year}`, r),
  })
  return (
    <form className="item-edit" onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
      <span className="amt">{fmt.eur(item.amount)}</span>
      <span className="muted">copiar para</span>
      <select value={month} onChange={(e) => setMonth(Number(e.target.value))} aria-label="Mês de destino">
        {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
      </select>
      <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Ano de destino">
        {[d.year - 1, d.year, d.year + 1].map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
      <label className="check-inline" title={item.note ?? 'Esta despesa não tem descritivo'}>
        <input type="checkbox" checked={withNote} disabled={!item.note} onChange={(e) => setWithNote(e.target.checked)} /> copiar descritivo
      </label>
      <button type="submit" className="primary" disabled={same || m.isPending}>Copiar</button>
      <button type="button" onClick={onCancel}>Cancelar</button>
      {same && <span className="hint">Escolhe outro mês.</span>}
      <ErrorText error={m.error} />
    </form>
  )
}

function QuickAdd({ ws, d, sel, onSaved, onCancel }: {
  ws: string; d: ExpensesDetail; sel: Sel; onSaved: (msg: string, r: WriteResult) => void; onCancel?: () => void
}) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState('')  // always empty to start with (owner decision 4, ADR-0006)
  const m = useMutation({
    mutationFn: () => api.addExpense(ws, { year: d.year, month: sel.month, category: sel.cat, section: sel.section, amount: num(amount)!, note: note || undefined, date: date || undefined }),
    onSuccess: (r) => { onSaved(`Adicionado ${fmt.eur(num(amount))} a ${sel.cat} · ${MONTH_SHORT[sel.month - 1]} ${d.year}`, r); setAmount(''); setNote(''); setDate('') },
  })
  return (
    <form className="item-edit add" onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
      <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Valor (€)" aria-label="Valor" autoFocus />
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (opcional)" aria-label="Nota" />
      <ItemDateInput year={d.year} month={sel.month} value={date} onChange={setDate} label="Data (opcional)" />
      <button type="submit" className="primary" disabled={!num(amount) || m.isPending}>Adicionar</button>
      {onCancel && <button type="button" onClick={onCancel}>Cancelar</button>}
      <ErrorText error={m.error} />
    </form>
  )
}

/** The items of a cell: the dated ones by day, then the undated ones apart, in the sheet's order (#189).
 *  `render` gets each item with its index in the sheet (the one edits and deletes use). */
export function ItemList({ items, render }: { items: Item[]; render: (it: Item, index: number) => ReactNode }) {
  const { dated, undated } = splitByDate(items.map((it, index) => ({ it, index, date: it.date })))
  return (
    <>
      {dated.length > 0 && <ul className="item-list">{dated.map((x) => render(x.it, x.index))}</ul>}
      {undated.length > 0 && <>
        {dated.length > 0 && <h3 className="item-list-head">Sem data</h3>}
        <ul className="item-list">{undated.map((x) => render(x.it, x.index))}</ul>
      </>}
    </>
  )
}
