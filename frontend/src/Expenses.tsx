import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { api, fmt, MONTH_SHORT, type Analytics, type ExpenseItem, type ExpensesDetail } from './api'
import { DashCard, DashGrid, PagedList, Pager } from './DashGrid'
import { pageRange, paginate } from './paging'
import {
  defaultMonth, forecastLine, largest, largestTitle, monthForecast, monthName, monthRowGroups, monthRows, monthTableTitle,
  monthTotal, monthTotalTitle, monthWindow, NO_LARGEST, rowName, totalFoot, yearRowGroups, yearRows, yearTotals,
  type Forecast, type LargeItem, type MonthRow, uncategorisedCell,
} from './expensesData'
import { ItemDateInput } from './ItemDateInput'
import { dateClearedNote, dayMonth, inMonth, splitByDate } from './itemDates'
import { dayOf, MONTHS_LONG, paceText, type PaceState } from './overviewData'
import { Button } from './primitives/Button'
import { IconButton } from './primitives/IconButton'
import { useConfirm } from './primitives/confirmContext'
import { Badge } from './primitives/Feedback'
import { Icon, type IconName } from './primitives/Icon'
import { MoneyDisplay } from './primitives/MoneyDisplay'
import { Segmented } from './primitives/Segmented'
import { SidePanel } from './primitives/SidePanel'
import { qk } from './queryKeys'
import { spaces } from './styles/tokens'
import { ErrorText } from './ui'
import { NARROW, PHONE, useMedia } from './useMedia'

type Section = 'regular' | 'temporaria'
type Sel = { cat: string; section: Section; month: number }
type Item = ExpenseItem
type View = 'mes' | 'ano'

function num(text: string): number | null {
  if (!text.trim()) return null
  const n = Number(text.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/**
 * Despesas › Mês a mês (#221; painel.md §3.4, §4.3, §5.3; owner decisions 43 and 44), on the 12 × 6 no-scroll grid:
 * - «Um mês» (by default; the current month): the month's categories by group, each with its value, its forecast and
 *   the difference (decision 43: never «o habitual»), paginated by height with the group's name repeated; the month's
 *   total against its forecast; the month's largest expenses;
 * - «Ano inteiro»: the categories × months grid, with the months that fit and its rows paginated.
 * A category in a month (a row, a cell, an expense) opens the cell's side panel: its expenses with date and
 * description, add, edit, move, copy and delete. The weekly work stays on the main page (§5.3). Writes go through the
 * same calls as before (one action = one commit).
 */
export function ExpensesMonthPage({ d, ws, todayIso, onDone, missing = null, missingMonth = null }: {
  d: ExpensesDetail; ws: string; todayIso: string; onDone: (msg: string) => void
  /** coming from «Por completar»: the latest month with expenses without a description, or the open panel of the
   *  ones without a category (#327) */
  missing?: 'nota' | 'categoria' | null
  /** the month of the entry chosen there */
  missingMonth?: number | null
}) {
  const analytics = useQuery({ queryKey: qk.analytics(ws), queryFn: () => api.analytics(ws) })
  const timeline = useQuery({ queryKey: qk.timeline(ws), queryFn: () => api.timeline(ws) })
  const [view, setView] = useState<View>('mes')
  const [sel, setSel] = useState<Sel | null>(() => (missing === 'categoria' ? uncategorisedCell(d, todayIso, missingMonth) : null))
  const [month, setMonth] = useState(() => sel?.month ?? defaultMonth(d, todayIso, missing === 'nota'))
  const open = (next: Sel) => setSel((cur) => (cur && cur.cat === next.cat && cur.section === next.section && cur.month === next.month ? null : next))
  const a = analytics.data
  const f: Forecast = a ? monthForecast(a, timeline.data?.rows, todayIso, d.year, month) : { byCategory: {}, total: null }
  const viewSwitch = (
    <Segmented value={view} onChange={setView} label="Vista" className="dash-desp__view"
      options={[['mes', 'Um mês'], ['ano', 'Ano inteiro']]} />
  )
  const selRow = sel && d.rows.find((r) => r.category === sel.cat && r.section === sel.section)
  const selCell = sel && selRow ? selRow.months[String(sel.month)] : null

  return (
    <>
      {view === 'mes' ? (
        <DashGrid className="dash--desp-mes">
          <DashCard className="dash-desp__table" title={monthTableTitle(month)} open={!!sel && sel.month === month}
            actions={<>
              <span className="dash-desp__step" role="group" aria-label="Mês">
                <IconButton icon="chevronLeft" size="sm" label="Mês anterior" aria-disabled={month === 1 || undefined}
                  onClick={() => setMonth((m) => Math.max(1, m - 1))} />
                <span className="dash-desp__step-name" aria-live="polite">{monthName(month, d.year)}</span>
                <IconButton icon="chevronRight" size="sm" label="Mês seguinte" aria-disabled={month === 12 || undefined}
                  onClick={() => setMonth((m) => Math.min(12, m + 1))} />
              </span>
              {viewSwitch}
            </>}>
            <MonthTable rows={monthRows(d, month, f)} month={month} sel={sel} waiting={!a} onOpen={open} />
          </DashCard>
          <MonthTotalCard d={d} month={month} f={f} a={a} todayIso={todayIso} />
          <DashCard className="dash-desp__largest" title={largestTitle(month)}>
            <LargestList items={largest(d, month)} month={month} sel={sel} onOpen={open} />
          </DashCard>
        </DashGrid>
      ) : (
        <DashGrid className="dash--desp-ano">
          <YearGrid d={d} month={month} sel={sel} onOpen={open} viewSwitch={viewSwitch} />
        </DashGrid>
      )}
      {sel && selRow && (
        <CellPanel key={`${sel.section}|${sel.cat}|${sel.month}`} ws={ws} d={d} sel={sel} group={selRow.group}
          amount={selCell?.amount ?? 0} items={selCell ? selCell.items : []} onDone={onDone} onClose={() => setSel(null)} />
      )}
    </>
  )
}

const isOn = (sel: Sel | null, section: Section, cat: string, month: number) => !!sel && sel.cat === cat && sel.section === section && sel.month === month

/** The month's categories: a column header, then the rows paginated by height (the group's name repeated). Each row
 *  is a button that opens the cell's panel. On a phone each row takes two lines (name and value, then forecast and
 *  difference, telemovel.md §7.1) and every row shows: the forecast says what it is, there is no column header. */
function MonthTable({ rows, month, sel, waiting, onOpen }: {
  rows: MonthRow[]; month: number; sel: Sel | null; waiting: boolean; onOpen: (s: Sel) => void
}) {
  return (
    <div className="dash-desp__list">
      <div className="dash-desp__cols dash-desp__cols--month" aria-hidden>
        <span>Categoria</span><span>Valor</span><span>Previsto</span><span>Diferença</span>
      </div>
      <PagedList items={rows} keyOf={(r) => r.key} label={`Categorias de ${MONTHS_LONG[month - 1]}`} groups={monthRowGroups}
        resetKey={String(month)} className="dash-desp__rows" phoneRows="all"
        render={(r) => r.kind === 'group'
          ? <span className="dash-desp__group">{r.name}</span>
          : (
            <button type="button" className="dash-desp__row dash-desp__row--month" aria-label={rowName(r, month)}
              aria-expanded={isOn(sel, r.section, r.category, month)}
              onClick={() => onOpen({ cat: r.category, section: r.section, month })}>
              <span className="dash-desp__name">
                {r.category}{r.unnamed > 0 && <Icon name="edit" size={16} className="dash-desp__unnamed" />}
              </span>
              <span className={`dash-desp__num${r.value ? '' : ' dash-muted'}`}>{fmt.eur(r.value)}</span>
              <span className="dash-desp__num dash-muted"><span className="phone-tag">Previsto </span>{waiting ? '…' : r.forecast == null ? '—' : fmt.eur(r.forecast)}</span>
              <span className="dash-desp__num dash-desp__gap">
                {r.diff == null || Math.abs(r.diff) < 0.005 ? '—'
                  : <><Icon name={r.diff > 0 ? 'arrowUp' : 'arrowDown'} size={16} className="phone-arrow" />{fmt.eurSigned(r.diff)}</>}
              </span>
            </button>
          )} />
    </div>
  )
}

const STATE_ICON: Record<PaceState, IconName> = { dentro: 'check', acima: 'arrowUp', abaixo: 'arrowDown' }

/** «Total de {mês}»: the month's total (regular + extraordinary) and its state against the forecast, in words with an
 *  icon (never colour alone). A month still running is not «good news» below its forecast: neutral. */
function MonthTotalCard({ d, month, f, a, todayIso }: { d: ExpensesDetail; month: number; f: Forecast; a: Analytics | undefined; todayIso: string }) {
  const t = monthTotal(d, month, f)
  const now = dayOf(todayIso)
  const running = d.year === now.year && month === now.month
  const tone = t.state === 'acima' ? 'negative' : t.state === 'abaixo' && !running ? 'positive' : 'neutral'
  return (
    <DashCard className="dash-desp__total" label title={monthTotalTitle(month)}>
      <MoneyDisplay value={t.total} animate countChanges={false} resetKey={`${d.year}|${month}`} className="dash-num dash-num--kpi" />
      {!a ? <p className="dash-line dash-muted">A carregar a previsão…</p>
        : t.state ? <p className="dash-line"><Badge tone={tone} icon={STATE_ICON[t.state]}>{paceText(t.state, t.diff)}</Badge></p>
          : <p className="dash-line dash-muted"><Icon name="info" size={16} />{forecastLine(t)}</p>}
      <p className="dash-foot dash-y1">{t.state ? `${forecastLine(t)} · ${totalFoot(t)}` : totalFoot(t)}</p>
    </DashCard>
  )
}

/** «Maiores de {mês}»: the month's expenses, the largest first; each opens its cell's panel. */
function LargestList({ items, month, sel, onOpen }: { items: LargeItem[]; month: number; sel: Sel | null; onOpen: (s: Sel) => void }) {
  if (!items.length) return <p className="dash-empty">{NO_LARGEST}</p>
  const dated = items.some((i) => i.date)
  return (
    <PagedList items={items} keyOf={(i) => i.key} label={`Maiores despesas de ${MONTHS_LONG[month - 1]}`} resetKey={String(month)}
      render={(i) => (
        <button type="button" className={dated ? 'dash-desp__item' : 'dash-desp__item dash-desp__item--nodate'} aria-expanded={isOn(sel, i.section, i.category, month)}
          aria-label={`${i.note ?? i.category}${i.note ? `, ${i.category}` : ''}: ${fmt.eur(i.amount)}${i.date ? `, ${dayMonth(i.date)}` : ''}`}
          onClick={() => onOpen({ cat: i.category, section: i.section, month })}>
          {dated && <span className="dash-desp__item-date">{i.date ? dayMonth(i.date) : ''}</span>}
          <span className="dash-desp__name">{i.note ?? i.category}{i.note && <span className="dash-muted"> · {i.category}</span>}</span>
          <span className="dash-row__value">{fmt.eur(i.amount)}</span>
        </button>
      )} />
  )
}

/** The width of a month column (a token): the window shows as many months as fit beside the names and the total. */
const MONTH_COL = parseInt(spaces['space-10'], 10)
const NAME_COL = MONTH_COL * 2.5

/**
 * «Ano inteiro» (painel.md §4.3): the categories × months grid on the whole page. It shows the months that fit (12 from
 * about 1440 px, fewer below, ‹ › to move the window) and pages its rows by the measured height, the group's name
 * repeated. The months' totals stay in the table's foot. Each cell opens its panel. On a phone: 2 months and the year
 * below 480 px, 3 up to 767, and every row (telemovel.md §7.2).
 */
function YearGrid({ d, month, sel, onOpen, viewSwitch }: { d: ExpensesDetail; month: number; sel: Sel | null; onOpen: (s: Sel) => void; viewSwitch: ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null)
  const phone = useMedia(PHONE), narrow = useMedia(NARROW)
  const [fit, setFit] = useState<{ months: number; rows: number } | null>(null)
  const [start, setStart] = useState<number | null>(null)
  const [page, setPage] = useState(0)
  const rows = yearRows(d)
  const totals = yearTotals(d)
  const count = rows.length
  useLayoutEffect(() => {
    const el = wrap.current
    if (!el || phone) return
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight
      const row = el.querySelector('tbody tr')?.getBoundingClientRect().height ?? 0
      const head = el.querySelector('thead tr')?.getBoundingClientRect().height ?? 0
      const foot = el.querySelector('tfoot tr')?.getBoundingClientRect().height ?? 0
      if (!w || !h || !row) { setFit(null); return }
      const months = Math.max(1, Math.min(12, Math.floor((w - NAME_COL - MONTH_COL) / MONTH_COL)))
      const room = h - head - foot
      // everything fits, or as many rows as fit above the pager (one row high)
      const rowsFit = Math.floor((room + 0.5) / row) >= count ? count : Math.max(1, Math.floor((room - row + 0.5) / row))
      setFit((cur) => (cur && cur.months === months && cur.rows === rowsFit ? cur : { months, rows: rowsFit }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [count, phone])
  const size = phone ? (narrow ? 2 : 3) : fit?.months ?? 12
  // by default the window ends with the chosen month (the months before it are the ones to look back at)
  const shown = monthWindow(start ?? month - size + 1, size)
  const pages = paginate(rows, phone ? count : fit?.rows ?? count, yearRowGroups)
  const current = Math.min(page, pages.length - 1)
  const range = pageRange(pages, current, yearRowGroups.isHead)
  const step = (dir: -1 | 1) => setStart(Math.max(1, Math.min(13 - size, shown[0] + dir * size)))
  return (
    <DashCard className="dash-desp__year" title={`Despesas de ${d.year}`} open={!!sel}
      actions={<>
        <span className="dash-desp__step" role="group" aria-label="Meses">
          <IconButton icon="chevronLeft" size="sm" label="Meses anteriores" aria-disabled={shown[0] === 1 || undefined} onClick={() => step(-1)} />
          <span className="dash-desp__step-name" aria-live="polite">
            {shown.length === 12 ? 'Os 12 meses' : `${MONTH_SHORT[shown[0] - 1]} a ${MONTH_SHORT[shown.at(-1)! - 1]}`}
          </span>
          <IconButton icon="chevronRight" size="sm" label="Meses seguintes" aria-disabled={shown.at(-1) === 12 || undefined} onClick={() => step(1)} />
        </span>
        {viewSwitch}
      </>}>
      <div ref={wrap} className="dash-desp__grid">
        <table className="dash-desp__matrix">
          <caption className="sr-only">{`Despesas de ${d.year} por categoria e por mês`}</caption>
          <thead>
            <tr>
              <th scope="col">Categoria</th>
              {shown.map((m) => <th key={m} scope="col" className="num">{MONTH_SHORT[m - 1]}</th>)}
              <th scope="col" className="num">Ano</th>
            </tr>
          </thead>
          <tbody>
            {(pages[current] ?? []).map((r, i) => r.kind === 'group' ? (
              <tr key={`${r.key}|${i}`} className="dash-desp__grouprow"><td colSpan={shown.length + 2}>{r.name}</td></tr>
            ) : (
              <tr key={r.key}>
                <th scope="row">{r.category}</th>
                {shown.map((m) => {
                  const v = r.months[m - 1]
                  const unnamed = r.unnamed[m - 1]
                  return (
                    <td key={m} className="num">
                      <button type="button" className={`dash-desp__cell${v == null ? ' dash-muted' : ''}`} aria-expanded={isOn(sel, r.section, r.category, m)}
                        aria-label={`${r.category}, ${MONTH_SHORT[m - 1]}: ${v == null ? 'sem valor' : fmt.eur(v)}${unnamed ? `, ${unnamed} sem descrição` : ''}`}
                        onClick={() => onOpen({ cat: r.category, section: r.section, month: m })}>
                        {unnamed > 0 && <Icon name="edit" size={16} className="dash-desp__unnamed" />}
                        {v == null ? '—' : fmt.num(v)}
                      </button>
                    </td>
                  )
                })}
                <td className="num dash-desp__rowtotal">{fmt.num(r.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              {shown.map((m) => <td key={m} className="num">{fmt.num(totals.months[m - 1])}</td>)}
              <td className="num">{fmt.num(totals.total)}</td>
            </tr>
          </tfoot>
        </table>
        {pages.length > 1 && <Pager page={current} pages={pages.length} {...range} onPage={setPage} />}
      </div>
    </DashCard>
  )
}

/** The cell's side panel (category × month; painel.md §4.3 P2): its expenses with date and description, then add, edit,
 *  move, copy and delete. The page behind is blurred and inert (SidePanel). */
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
  const finish = async (msg: string) => {
    await qc.invalidateQueries({ queryKey: qk.ws(ws) })
    setEditing(null)
    setCopying(null)
    onDone(msg)
  }
  const del = useMutation({
    mutationFn: (i: number) => api.editExpenseItem(ws, {
      year: d.year, month: sel.month, section: sel.section, category: sel.cat, index: i, expected: items![i].amount, delete: true,
    }),
    onSuccess: (_r, i) => finish(`Despesa de ${fmt.eur(items![i].amount)} apagada em ${where}`),
  })
  // S4 of ADR-0008 (#229): a value written by hand that the app cannot split becomes one expense, same amount
  const toItem = useMutation({
    mutationFn: () => api.replaceExpenseCellWithValue(ws, {
      year: d.year, month: sel.month, section: sel.section, category: sel.cat, expected: amount,
    }),
    onSuccess: () => finish(`Valor de ${fmt.eur(amount)} transformado numa despesa em ${where}.`),
  })
  const count = items == null ? null : items.length
  const what = sel.section === 'temporaria' ? 'Extraordinária' : group
  return (
    <SidePanel title={`${sel.cat} · ${monthName(sel.month, d.year)}`} onClose={onClose} className="desp-panel"
      description={<>
        <b className="desp-panel__amount">{fmt.eur(amount)}</b>
        {what && <> · {what}</>}
        {' · '}{count == null ? 'valor sem despesas separadas' : count === 0 ? 'sem despesas' : `${count} ${count === 1 ? 'despesa' : 'despesas'}`}
      </>}>
      {items == null && <>
        <p className="dash-foot">Este valor foi escrito à mão no ficheiro e a app não o consegue alterar. Transforma-o numa despesa para o poderes editar, mover ou apagar.</p>
        <Button variant="secondary" disabled={toItem.isPending}
          onClick={async () => {
            if (await ask({
              title: 'Transformar este valor numa despesa?',
              body: `O valor fica igual, ${fmt.eur(amount)}, mas passa a ser uma despesa sem descrição. O cálculo escrito à mão perde-se. Podes desfazer logo a seguir.`,
              confirmLabel: 'Transformar em despesa',
            })) toItem.mutate()
          }}>Transformar em despesa</Button>
        <ErrorText error={toItem.error} />
      </>}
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
              <span className="note">{it.note ?? <span className="no-note"><Icon name="edit" size={16} /> sem descrição: usa «Editar» para a juntar</span>}</span>
              <span className="actions">
                <button className="link" onClick={() => { setCopying(null); setEditing(i) }}>Editar</button>
                <button className="link" onClick={() => { setEditing(null); setCopying(i) }} title="Copiar esta despesa para outro mês">Copiar</button>
                <button className="link danger" disabled={del.isPending}
                  onClick={async () => {
                    if (await ask({
                      title: 'Apagar esta despesa?',
                      body: `${fmt.eur(it.amount)}${it.note ? ` («${it.note}»)` : ''} em ${where}.`,
                      confirmLabel: 'Apagar despesa', tone: 'danger',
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
        : <Button variant="secondary" icon="plus" onClick={() => setAdding(true)}>Adicionar despesa</Button>)}
    </SidePanel>
  )
}

function ItemEditor({ ws, d, sel, index, item, onCancel, onSaved }: {
  ws: string; d: ExpensesDetail; sel: Sel; index: number; item: Item
  onCancel: () => void; onSaved: (msg: string) => void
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
      : `Atualizado em ${sel.cat} · ${MONTH_SHORT[sel.month - 1]}`) + dateClearedNote(r)),
  })
  return (
    // noValidate: an untouched date may sit outside the new month's bounds; the engine decides (and says so)
    <form className="item-edit" noValidate onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
      <input inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Valor" autoFocus />
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota" aria-label="Nota" />
      <ItemDateInput year={d.year} month={month} value={shownDate} onChange={setDate} label="Data (opcional)" />
      <select value={month} onChange={(e) => { setMonth(Number(e.target.value)); if (date && !inMonth(date, d.year, Number(e.target.value))) setDate(null) }} aria-label="Mês">
        {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
      </select>
      <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Categoria">
        {(['regular', 'temporaria'] as const).map((s) => (
          <optgroup key={s} label={s === 'regular' ? 'Regulares' : 'Extraordinárias'}>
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
  ws: string; d: ExpensesDetail; sel: Sel; item: Item; onCancel: () => void; onSaved: (msg: string) => void
}) {
  const [month, setMonth] = useState(sel.month === 12 ? 12 : sel.month + 1)
  const [year, setYear] = useState(sel.month === 12 ? d.year + 1 : d.year)
  const [withNote, setWithNote] = useState(!!item.note)
  const same = year === d.year && month === sel.month
  const m = useMutation({
    mutationFn: () => api.addExpense(ws, {
      year, month, category: sel.cat, section: sel.section, amount: item.amount, note: withNote && item.note ? item.note : undefined,
    }),
    onSuccess: () => onSaved(`Copiado ${fmt.eur(item.amount)}${withNote && item.note ? ` (${item.note})` : ''} para ${sel.cat} · ${MONTH_SHORT[month - 1]} ${year}`),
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
  ws: string; d: ExpensesDetail; sel: Sel; onSaved: (msg: string) => void; onCancel?: () => void
}) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState('')  // always empty to start with (owner decision 4, ADR-0006)
  const m = useMutation({
    mutationFn: () => api.addExpense(ws, { year: d.year, month: sel.month, category: sel.cat, section: sel.section, amount: num(amount)!, note: note || undefined, date: date || undefined }),
    onSuccess: () => { onSaved(`Adicionado ${fmt.eur(num(amount))} a ${sel.cat} · ${MONTH_SHORT[sel.month - 1]} ${d.year}`); setAmount(''); setNote(''); setDate('') },
  })
  return (
    <form className="item-edit add" onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
      <input inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Valor (€)" aria-label="Valor" autoFocus />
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
