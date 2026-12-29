import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { api, fmt, MONTH_SHORT, type Meta, type WriteResult } from './api'
import { qk } from './queryKeys'
import { defaultEntryPeriod, entryYear, entryYearOptions, lastYearText, noYearText } from './period'
import { ItemDateInput } from './ItemDateInput'
import { inMonth } from './itemDates'
import { StatementImport } from './Statement'
import { AmountInput } from './primitives/AmountInput'
import { ErrorText, Field, Modal, Segmented } from './ui'

/** The statement import page (routing.ts) */
const STATEMENT_HREF = '#extrato'

export type Kind = 'despesa' | 'extrato' | 'salario' | 'outra' | 'evento'
const KIND_LABEL: Record<Kind, string> = { despesa: 'Despesa', extrato: 'Importar extrato', salario: 'Vencimento', outra: 'Outra receita', evento: 'Acontecimento' }
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

function num(text: string): number | null {
  if (!text.trim()) return null
  const n = Number(text.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** `initialYear`/`initialMonth` are an explicit choice (editing a payslip of the year on screen);
 *  otherwise a new entry goes to the current month of the current year (defaultEntryPeriod). */
export function AddEntryDialog({ ws, meta, initialYear, kinds, initialKind, initialMonth, initialPerson, onClose, onDone, onImportStatement }: {
  ws: string; meta: Meta; initialYear?: number; kinds: Kind[]; initialKind?: Kind; initialMonth?: number; initialPerson?: number
  onClose: () => void; onDone: (message: string) => void
  /** «Importar extrato» next to the type choice (every «Adicionar»: on a phone it is the way to the import, D2); it opens the statement page (#extrato) */
  onImportStatement?: () => void
}) {
  // the day the form was opened: if it passes midnight, the form stays where it was
  const [today] = useState(meta.today)
  const [start] = useState(() => defaultEntryPeriod(today, meta.years, { year: initialYear, month: initialMonth }))
  const [kind, setKind] = useState<Kind>(initialKind && kinds.includes(initialKind) ? initialKind : kinds[0])
  const [yearPicked, setYearPicked] = useState<number | null>(initialYear ?? null)
  const [month, setMonth] = useState(start.month)
  const year = yearPicked ?? entryYear(today, meta.years, month)
  const lastYear = year < start.year && yearPicked == null
  const [monthPicked, setMonthPicked] = useState(initialMonth != null)
  const yearExists = meta.years.includes(year)
  // from a year without data (a file that starts after today) to one with data: January, never the month of today a
  // year later, unless the month was chosen too
  const pickYear = (y: number) => {
    setYearPicked(y)
    if (!yearExists && !monthPicked) setMonth(1)
  }
  const qc = useQueryClient()

  const done = async (msg: string, r?: WriteResult) => {
    await qc.invalidateQueries({ queryKey: qk.ws(ws) })
    onDone(msg + (r ? ` · ${r.recalculated} fórmulas recalculadas` : ''))
    onClose()
  }

  return (
    // with a kind selector (Visão geral), the dialog is anchored at the top with one height for every kind
    // and the form's button pinned to its bottom, so the selector and the button never move (#193); the
    // Vencimento form, taller, scrolls inside the body (owner, 2026-12-17)
    <Modal title={initialPerson != null ? 'Editar vencimento' : 'Adicionar'} onClose={onClose} size={kind === 'extrato' ? 'xl' : 'md'}
      className={kinds.length > 1 ? 'add-entry-dialog add-entry-dialog--kinds' : 'add-entry-dialog'}>
      {kinds.length > 1 && <Segmented<Kind> value={kind} onChange={setKind} options={kinds.map((k) => [k, KIND_LABEL[k]])} />}
      {onImportStatement && (
        <p className="add-entry-statement">
          <a href={STATEMENT_HREF} onClick={(e) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
            e.preventDefault()
            onClose()
            onImportStatement()
          }}>Importar extrato</a>
        </p>
      )}
      {kind === 'extrato' && <div style={{ marginTop: 14 }}><StatementImport ws={ws} onDone={(msg) => { onDone(msg); onClose() }} /></div>}
      {kind !== 'extrato' && <div className="row-2 row-pair" style={{ marginTop: 14 }}>
        <Field label="Ano">
          <select value={year} onChange={(e) => pickYear(Number(e.target.value))}>
            {entryYearOptions(meta.years, start.year).map((y) => (
              <option key={y} value={y}>{y}{meta.years.includes(y) ? '' : ' (sem dados)'}</option>
            ))}
          </select>
        </Field>
        <Field label="Mês">
          <select value={month} onChange={(e) => { setMonth(Number(e.target.value)); setMonthPicked(true) }}>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </Field>
      </div>}
      {/* always there, so that a screen reader says it when it fills in */}
      <div role="status">{kind !== 'extrato' && lastYear && <p className="add-entry-year">{lastYearText(MONTHS[month - 1], year)}</p>}</div>
      {kind !== 'extrato' && !yearExists && <MissingYear year={year} years={meta.years} onPick={pickYear} />}
      {kind !== 'extrato' && yearExists && <>
      {kind === 'despesa' && <ExpenseForm ws={ws} year={year} month={month} onDone={done} />}
      {kind === 'salario' && <SalaryForm ws={ws} meta={meta} year={year} month={month} initialPerson={initialPerson} onDone={done} />}
      {kind === 'outra' && <OtherIncomeForm ws={ws} year={year} month={month} onDone={done} />}
      {kind === 'evento' && <EventForm ws={ws} year={year} month={month} onDone={done} />}
      </>}
    </Modal>
  )
}

/** Writing is blocked for a year the app has no data of: never redirected to another year (P0-12). When the data
 *  starts later, one step takes the person to the first year. */
function MissingYear({ year, years, onPick }: { year: number; years: number[]; onPick: (year: number) => void }) {
  const first = years.length && year < years[0] ? years[0] : null
  return (
    <div className="notice" role="alert" style={{ marginTop: 14 }}>
      <b>{noYearText(year, years)}</b> {first != null ? `Não dá para registar em ${year}.` : 'Para registares noutro ano, escolhe-o acima.'}
      {first != null && <div className="notice__action"><button type="button" onClick={() => onPick(first)}>Registar em {first}</button></div>}
    </div>
  )
}

type Done = (msg: string, r?: WriteResult) => void

function ExpenseForm({ ws, year, month, onDone }: { ws: string; year: number; month: number; onDone: Done }) {
  const detail = useQuery({ queryKey: qk.expenses(ws, year), queryFn: () => api.expenses(ws, year) })
  const [section, setSection] = useState<'regular' | 'temporaria'>('regular')
  const [category, setCategory] = useState('')
  const [newCat, setNewCat] = useState('')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  // optional, always empty to start with (owner decision 4, ADR-0006); a date of another month goes away
  const [date, setDate] = useState('')
  if (date && !inMonth(date, year, month)) setDate('')
  const rows = useMemo(() => detail.data?.rows.filter((r) => r.section === section) ?? [], [detail.data, section])
  const groups = useMemo(() => [...new Set(rows.map((r) => r.group ?? ''))], [rows])
  const [rowsSeen, setRowsSeen] = useState<typeof rows | null>(null)
  if (rowsSeen !== rows) {  // the list changed (data loaded, other section): start at its first category
    setRowsSeen(rows)
    setCategory(rows[0]?.category ?? '')
  }
  const current = rows.find((r) => r.category === category)?.months[String(month)]

  const m = useMutation({
    mutationFn: () => api.addExpense(ws, {
      year, month, section, amount: num(amount)!, note: note || undefined, date: date || undefined,
      category: category === '__new__' ? newCat : category, new_category: category === '__new__',
    }),
    onSuccess: (r) => onDone(`Despesa de ${fmt.eur(num(amount))} adicionada a ${category === '__new__' ? newCat : category} (${MONTH_SHORT[month - 1]} ${year}) → ${r.cell}`, r),
  })

  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
      <Field label="Tipo">
        <Segmented value={section} onChange={setSection} options={[['regular', 'Regular'], ['temporaria', 'Temporária']]} />
      </Field>
      <Field label="Categoria" hint={current ? `Já registado neste mês: ${fmt.eur(current.amount)} (${current.items?.length ?? 1} movimento(s))` : undefined}>
        <select value={category} onChange={(e) => setCategory(e.target.value)} disabled={detail.isLoading}>
          {groups.map((g) => (
            <optgroup key={g} label={g || 'Sem grupo'}>
              {rows.filter((r) => (r.group ?? '') === g).map((r) => <option key={r.category} value={r.category}>{r.category}</option>)}
            </optgroup>
          ))}
          {section === 'temporaria' && <option value="__new__">+ Nova categoria temporária…</option>}
        </select>
      </Field>
      {category === '__new__' && <Field label="Nome da nova categoria"><input value={newCat} onChange={(e) => setNewCat(e.target.value)} required /></Field>}
      <div className="row-2">
        <Field label="Valor (€)" hint="Negativo para reembolsos."><AmountInput value={amount} onTextChange={setAmount} placeholder="0,00" required autoFocus data-autofocus /></Field>
        <Field label="Nota (opcional)" hint={<>Fica na folha como <code>+N("nota")</code>, sem mudar o total.</>}>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex.: Pingo Doce" />
        </Field>
      </div>
      <Field label="Data (opcional)" hint={`O dia da despesa, em ${MONTHS[month - 1]}.`}>
        <ItemDateInput year={year} month={month} value={date} onChange={setDate} />
      </Field>
      <ErrorText error={m.error || detail.error} />
      <div className="form-actions">
        <button type="submit" className="primary" disabled={!num(amount) || m.isPending || (category === '__new__' && !newCat)}>{m.isPending ? 'A gravar…' : 'Adicionar despesa'}</button>
      </div>
    </form>
  )
}


/** The salary: always the net amount (ADR-0009, #225). The other payslip values of the month are kept inside it;
 *  they are edited in the payslip's panel (Receitas › Vencimentos). */
function SalaryForm({ ws, meta, year, month, initialPerson, onDone }: { ws: string; meta: Meta; year: number; month: number; initialPerson?: number; onDone: Done }) {
  const [person, setPerson] = useState(initialPerson ?? 0)
  const personName = meta.people[person] ?? `Pessoa ${person + 1}`
  const [net, setNet] = useState('')
  const [recebido, setRecebido] = useState(true)
  const [scope, setScope] = useState<'mes' | 'a_partir'>('mes')
  const [untilOn, setUntilOn] = useState(false)
  const [untilYear, setUntilYear] = useState(year)
  const [untilMonth, setUntilMonth] = useState(12)
  if (untilYear < year) setUntilYear(year)
  const incomeQ = useQuery({ queryKey: qk.income(ws, year), queryFn: () => api.income(ws, year) })
  const currentSlip = incomeQ.data?.payslips.find((p) => p.month === month && p.person === personName)
  // State adjusted while rendering when its source changes (instead of an effect: no extra render pass).
  const slipKey = `${currentSlip?.month}|${currentSlip?.person}|${currentSlip?.liquido}|${currentSlip?.recebido}`
  const [slipSeen, setSlipSeen] = useState<string | null>(null)
  if (slipSeen !== slipKey) {  // start from what the workbook has for this person/month
    setSlipSeen(slipKey)
    if (currentSlip) {
      setRecebido(currentSlip.recebido !== false)
      setNet(currentSlip.liquido != null ? String(currentSlip.liquido).replace('.', ',') : '')
    }
  }

  const scopeBody = { scope, until_year: scope === 'a_partir' && untilOn ? untilYear : undefined, until_month: scope === 'a_partir' && untilOn ? untilMonth : undefined }
  const m = useMutation({
    mutationFn: () => api.setSalary(ws, { year, month, person_index: person, net: num(net), recebido, ...scopeBody }),
    onSuccess: (r) => {
      const n = (r.months as unknown[] | undefined)?.length ?? 1
      const when = n > 1 ? `de ${MONTH_SHORT[month - 1]} ${year} em diante (${n} meses)` : `${MONTH_SHORT[month - 1]} ${year}`
      onDone(`Vencimento de ${personName} ${when} gravado: líquido ${fmt.eur(num(net))}`, r)
    },
  })

  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
      <div className="row-2">
        <Field label="Pessoa">
          <select value={person} onChange={(e) => setPerson(Number(e.target.value))}>
            {meta.people.map((p, i) => <option key={p} value={i}>{p}</option>)}
          </select>
        </Field>
      </div>

      <div className="current-slip">
        {incomeQ.isLoading ? 'A carregar o valor atual…' : currentSlip ? (
          <>Atual em {MONTH_SHORT[month - 1]} {year}: líquido <b>{fmt.eur(currentSlip.liquido)}</b>
            {currentSlip.recebido === false ? <> · <span className="badge pending">por receber</span></> : null}</>
        ) : <>Sem vencimento registado para {personName} em {MONTH_SHORT[month - 1]} {year}.</>}
      </div>

      <div className="row-2">
        <Field label="Aplicar a">
          <Segmented value={scope} onChange={setScope} options={[['mes', 'Só este mês'], ['a_partir', 'Deste mês em diante']]} />
        </Field>
        {scope === 'a_partir' && (
          <Field label="Até" hint={untilOn ? undefined : 'Sem limite: até dezembro do último ano em que já registaste alguma coisa.'}>
            <div className="inline">
              <label className="check-inline"><input type="checkbox" checked={untilOn} onChange={(e) => setUntilOn(e.target.checked)} /> limite</label>
              {untilOn && (
                <>
                  <select value={untilMonth} onChange={(e) => setUntilMonth(Number(e.target.value))} aria-label="Mês final">
                    {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
                  </select>
                  <select value={untilYear} onChange={(e) => setUntilYear(Number(e.target.value))} aria-label="Ano final">
                    {meta.years.filter((y) => y >= year).map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </>
              )}
            </div>
          </Field>
        )}
      </div>
      {scope === 'a_partir' && <p className="hint">Grava o mesmo vencimento em cada mês do intervalo. Nos meses seguintes, os subsídios e outros valores do recibo que já lá estejam somam-se a ele. «Já recebido» só se aplica ao primeiro mês.</p>}

      <Field label="Vencimento líquido (€)" hint="O total do mês, com os subsídios e os outros valores do recibo.">
        <input inputMode="decimal" autoComplete="off" value={net} onChange={(e) => setNet(e.target.value)} required autoFocus data-autofocus />
      </Field>
      <div className="checks"><label><input type="checkbox" checked={recebido} onChange={(e) => setRecebido(e.target.checked)} /> Já recebido{scope === 'a_partir' ? ` (${MONTH_SHORT[month - 1]} ${year})` : ''}</label></div>
      <ErrorText error={m.error} />
      <div className="form-actions">
        <button type="submit" className="primary" disabled={m.isPending || !num(net)}>{m.isPending ? 'A gravar…' : 'Gravar vencimento'}</button>
      </div>
    </form>
  )
}

function OtherIncomeForm({ ws, year, month, onDone }: { ws: string; year: number; month: number; onDone: Done }) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [category, setCategory] = useState('')
  const [date, setDate] = useState('')  // always empty to start with (owner decision 4)
  if (date && !inMonth(date, year, month)) setDate('')
  const history = useQuery({ queryKey: qk.incomeHistory(ws), queryFn: () => api.incomeHistory(ws) })
  const m = useMutation({
    mutationFn: () => api.addOtherIncome(ws, { year, month, amount: num(amount)!, note: note || undefined, category: category || undefined, date: date || undefined }),
    onSuccess: (r) => onDone(`Receita de ${fmt.eur(num(amount))} adicionada (${MONTH_SHORT[month - 1]} ${year})`, r),
  })
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
      <div className="row-3">
        <Field label="Valor (€)" hint="Negativo para acertos."><AmountInput value={amount} onTextChange={setAmount} required autoFocus data-autofocus /></Field>
        <Field label="Categoria">
          <input list="income-cats" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="ex.: Reembolsos" />
          <datalist id="income-cats">{(history.data?.categories ?? []).map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label="Descrição (opcional)"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex.: venda OLX, MB WAY do João" /></Field>
      </div>
      <Field label="Data (opcional)" hint={`O dia em que a receita entrou, em ${MONTHS[month - 1]}.`}>
        <ItemDateInput year={year} month={month} value={date} onChange={setDate} />
      </Field>
      <p className="hint">Junta-se à linha “Outras receitas” do mês como <code>valor+N("[Categoria] descrição")</code>.</p>
      <ErrorText error={m.error} />
      <div className="form-actions"><button type="submit" className="primary" disabled={!num(amount) || m.isPending}>Adicionar receita</button></div>
    </form>
  )
}

function EventForm({ ws, year, month, onDone }: { ws: string; year: number; month: number; onDone: Done }) {
  const [text, setText] = useState('')
  const m = useMutation({
    mutationFn: () => api.setEvent(ws, { year, month, text }),
    onSuccess: (r) => onDone(text ? `Acontecimento «${text}» em ${MONTH_SHORT[month - 1]} ${year}` : `Acontecimento de ${MONTH_SHORT[month - 1]} ${year} removido`, r),
  })
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
      <Field label="Acontecimento" hint="Aparece nos gráficos. Deixa vazio para remover.">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="ex.: Casamento, Carro novo" autoFocus data-autofocus />
      </Field>
      <ErrorText error={m.error} />
      <div className="form-actions"><button type="submit" className="primary" disabled={m.isPending}>Gravar acontecimento</button></div>
    </form>
  )
}
