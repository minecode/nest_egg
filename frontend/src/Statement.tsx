import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { api, fmt, MONTH_SHORT, type StatementExcluded, type StatementItem, type StatementPeriod, type StatementResult, type StatementStatus, type StatementTx } from './api'
import { qk } from './queryKeys'
import { StatementMonthEnd } from './Reconciliation'
import { Choice as Options } from './primitives/Choice'
import { ErrorText, Field } from './ui'
import { PHONE, useMedia } from './useMedia'

type Filter = 'em_falta' | 'registada' | 'diferencas' | 'receitas' | 'todas'
const DIFF: StatementStatus[] = ['valor_diferente', 'dividida', 'com_devolucao', 'devolucao', 'devolucao_registada']
type Choice = { on: boolean; cat: string; month: number; note: string }
type NoteChoice = { on: boolean; note: string }
type IncomeChoice = { on: boolean; cat: string; note: string; month: number }

const STATUS: Record<StatementStatus, { label: string; cls: string }> = {
  em_falta: { label: 'Em falta', cls: 'pending' },
  registada: { label: 'Já registada', cls: 'ok' },
  receita: { label: 'Receita', cls: '' },
  receita_registada: { label: 'Receita registada', cls: 'ok' },
  sem_separador: { label: 'Ano sem separador', cls: 'bad' },
  valor_diferente: { label: 'Valor diferente', cls: 'pending' },
  dividida: { label: 'Dividida na folha', cls: 'ok' },
  com_devolucao: { label: 'Com devolução', cls: 'ok' },
  devolucao: { label: 'Devolução', cls: 'ok' },
  devolucao_registada: { label: 'Devolução registada', cls: 'ok' },
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

type Kind = 'mensal' | 'anual'
type Missing = 'kind' | 'year' | 'yearNotReady' | 'month' | 'file'
type ReadVars = { file: File; password?: string; period: StatementPeriod }

const MONTH_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)
/** «março de 2026» for a monthly statement, «2026» for a yearly one */
const periodLabel = (p: StatementPeriod) => (p.month ? `${MONTH_LONG[p.month - 1]} de ${p.year}` : String(p.year))
const periodTitle = (p: StatementPeriod) => (p.month ? `Extrato de ${periodLabel(p)}` : `Extrato anual de ${p.year}`)
/** «3 mar 2026», read from the ISO text (never through Date, which shifts the day west of Greenwich) */
const shortDate = (iso: string, withYear = true) => {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${Number(d)} ${MONTH_SHORT[Number(m) - 1]}${withYear ? ` ${y}` : ''}`
}
const dateRange = (a: string, b: string) => a.slice(0, 10) === b.slice(0, 10)
  ? `a ${shortDate(a)}`
  : `de ${shortDate(a, a.slice(0, 4) !== b.slice(0, 4))} a ${shortDate(b)}`

function reviewMeta(res: StatementResult): string {
  const kept = res.transactions.length
  const [first, last] = res.period
  const range = first && last ? `, ${dateRange(first, last)}` : ''  // null when no date in the PDF is valid
  if (!res.excluded.length) return `${kept} ${plural(kept, 'movimento', 'movimentos')}${range}.`
  const total = kept + res.excluded.length
  const all = `${total} ${plural(total, 'movimento', 'movimentos')} no PDF${range}.`
  return kept ? `${all} ${kept} ${plural(kept, 'é', 'são')} de ${periodLabel(res.assigned_period)}.` : all
}

/** The movements left out, by reason: a = dated outside the period, b = with a date that does not exist. */
const splitExcluded = (res: StatementResult) => ({
  outside: res.excluded.filter((t) => t.reason === 'outside_period'),
  invalid: res.excluded.filter((t) => t.reason === 'invalid_date'),
})

/** «29 de fevereiro» when the PDF's date («dd.mm», «dd mmm», no year) is a day that exists in some year
 *  (so it only fails in the chosen one: 29 Feb in a non-leap year); null when it exists in no year (31.04),
 *  carries its own year, or can't be read. */
function dayInWords(dateText: string | null | undefined): string | null {
  // Only a day and month with no year of their own («29.02», «29 fev») can exist in another year;
  // a printed year («29-02-2025», «31 abr 2026») makes the date impossible in the PDF itself.
  const text = (dateText ?? '').trim().toLowerCase()
  const num = /^(\d{1,2})\s*[./-]\s*(\d{1,2})$/.exec(text)
  const word = /^(\d{1,2})\s+([a-zç]{3})\.?$/.exec(text)
  const day = Number((num ?? word)?.[1])
  const month = num ? Number(num[2]) : word ? MONTH_SHORT.indexOf(word[2]) + 1 : 0
  if (!day || !month) return null
  const maxDay = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  return maxDay && day >= 1 && day <= maxDay ? `${day} de ${MONTH_LONG[month - 1]}` : null
}

/** Status of an invalid_date row: the day does not exist in the chosen year, or (rare) in any year. */
const invalidRowText = (dateText: string | null | undefined, year: number) => {
  const day = dayInWords(dateText)
  return day ? `${day} não existe em ${year}` : `A data «${dateText ?? ''}» do PDF não existe. Confirma-a no extrato do banco.`
}

/** Notice (before writing, «não vão ser registados») or toast (after, «não foram registados», no advice). */
function excludedText(res: StatementResult, when: 'notice' | 'toast'): string {
  const { outside, invalid } = splitExcluded(res)
  const a = outside.length, b = invalid.length, label = periodLabel(res.assigned_period), year = res.assigned_period.year
  const [one, many] = when === 'notice' ? ['não vai ser registado', 'não vão ser registados'] : ['não foi registado', 'não foram registados']
  const advice = when === 'notice' ? ' Confirma se escolheste o ano certo.' : ''
  if (a && b) return `${a + b} movimentos ${many}: ${a} com data fora de ${label} e ${b} com data que não existe em ${year}.${advice}`
  if (a) return a === 1 ? `1 movimento ${one} porque a data não é de ${label}.` : `${a} movimentos ${many} porque as datas não são de ${label}.`
  if (b === 1) {
    const day = invalid[0].reason === 'invalid_date' ? dayInWords(invalid[0].date_text) : null
    return `1 movimento ${one} porque ${day ?? 'a data'} não existe em ${year}.${advice}`
  }
  if (b) return `${b} movimentos ${many} porque as datas não existem em ${year}.${advice}`
  return ''
}

const monthList = new Intl.ListFormat('pt-PT', { style: 'long', type: 'conjunction' })

/** Yearly statement whose late-year movements come before January: they stay (ticked) in the chosen
 *  year, but may belong to the previous one. */
function prevYearNotice(res: StatementResult): string | null {
  const p = res.assigned_period
  const flagged = res.transactions.filter((t) => t.maybe_previous_year)
  if (p.month || !flagged.length) return null
  const months = monthList.format([...new Set(flagged.map((t) => t.month))].sort((x, y) => x - y).map((m) => MONTH_LONG[m - 1]))
  return flagged.length === 1
    ? `Este extrato parece começar em ${p.year - 1}: há 1 movimento de ${months} antes dos de janeiro. Fica em ${months} de ${p.year}; confirma-o antes de o registar.`
    : `Este extrato parece começar em ${p.year - 1}: há movimentos de ${months} antes dos de janeiro. Ficam em ${months} de ${p.year}; confirma-os antes de os registar.`
}

const KINDS: { kind: Kind; label: string; hint: string }[] = [
  { kind: 'mensal', label: 'Mensal', hint: 'Escolhes o mês e o ano.' },
  { kind: 'anual', label: 'Anual', hint: 'Escolhes só o ano.' },
]

export function StatementImport({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const [kind, setKind] = useState<Kind | null>(null)
  const [year, setYear] = useState<number | null>(null)
  const [month, setMonth] = useState<number | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)  // a read was attempted with the period incomplete
  const [locked, setLocked] = useState(false)  // the period of the list on screen: change it with «Mudar período»
  const [dirty, setDirty] = useState(false)  // the user changed a choice in the list
  const [filter, setFilter] = useState<Filter>('em_falta')
  const [choices, setChoices] = useState<Record<number, Choice>>({})
  const [notes, setNotes] = useState<Record<number, NoteChoice>>({})
  const [incomes, setIncomes] = useState<Record<number, IncomeChoice>>({})
  const history = useQuery({ queryKey: qk.incomeHistory(ws), queryFn: () => api.incomeHistory(ws) })
  const meta = useQuery({ queryKey: qk.meta(ws), queryFn: () => api.meta(ws) })
  const incomeCats = history.data?.categories ?? []
  const phone = useMedia(PHONE)

  const id = useId()
  const ids = { kindErr: `${id}-kind-err`, yearNote: `${id}-year-note`, reason: `${id}-reason`, changeNote: `${id}-change-note`, excluded: `${id}-excluded` }
  const periodRef = useRef<HTMLFieldSetElement>(null)
  const yearRef = useRef<HTMLSelectElement>(null)
  const monthRef = useRef<HTMLSelectElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const excludedRef = useRef<HTMLDetailsElement>(null)
  const focusPeriod = useRef(false)

  // the years the app shows: the file's and the ones still to come, which the import creates (P0-2)
  const years = useMemo(() => [...(meta.data?.years ?? [])].sort((a, b) => a - b), [meta.data])
  const yearReady = year != null && years.includes(year)
  const missing: Missing | null = !kind ? 'kind' : year == null ? 'year' : !yearReady ? 'yearNotReady'
    : kind === 'mensal' && month == null ? 'month' : !file ? 'file' : null
  const reason: Record<Missing, string> = {
    kind: 'Escolhe se o extrato é mensal ou anual para continuar.',
    year: 'Escolhe o ano do extrato para continuar.',
    yearNotReady: `Prepara ${year} para continuar.`,
    month: 'Escolhe o mês do extrato para continuar.',
    file: 'Escolhe o PDF do extrato para continuar.',
  }
  const chosen: StatementPeriod | null = kind && year != null && (kind === 'anual' || month != null)
    ? { year, month: kind === 'mensal' ? month : null } : null

  useEffect(() => {
    if (locked || !focusPeriod.current) return
    focusPeriod.current = false
    const radios = periodRef.current?.querySelectorAll<HTMLInputElement>('input[type=radio]')
    ;(periodRef.current?.querySelector<HTMLInputElement>('input[type=radio]:checked') ?? radios?.[0])?.focus()
  }, [locked])

  const read = useMutation({
    mutationFn: (v: ReadVars) => api.readStatement(ws, v.file, v.period, v.password),
    onSuccess: (r) => {
      const c: Record<number, Choice> = {}
      const n: Record<number, NoteChoice> = {}
      const inc: Record<number, IncomeChoice> = {}
      for (const t of r.transactions) {
        if (t.status === 'receita') inc[t.id] = { on: !!t.learned, cat: t.income_suggestion ?? '', note: t.note_suggestion ?? '', month: t.month }
        if (t.status === 'receita_registada' && t.match?.kind === 'outras receitas' && t.note_suggestion != null)
          inc[t.id] = { on: !!t.match.category || !!t.income_suggestion, cat: t.match.category ?? t.income_suggestion ?? '', note: t.note_suggestion, month: t.match.month }
        if (t.status === 'registada' && t.note_suggestion) n[t.id] = { on: t.confidence !== 'baixa', note: t.note_suggestion }
        if (t.status !== 'em_falta') continue
        const s = t.suggestion
        c[t.id] = { on: !!s && !t.hint, cat: s ? `${s.section}|${s.category}` : '', month: t.month, note: t.description.replace(/\s+/g, ' ').slice(0, 60) }
      }
      setChoices(c)
      setNotes(n)
      setIncomes(inc)
      setDirty(false)
      setLocked(true)
    },
    onError: () => setLocked(false),
  })
  const reread = () => { if (read.variables) read.mutate(read.variables) }
  const res = read.data
  const selected = res ? res.transactions.filter((t) => choices[t.id]?.on && choices[t.id].cat) : []

  const onRead = (e: FormEvent) => {
    e.preventDefault()
    if (read.isPending) return
    if (missing || !chosen || !file) {
      setTried(true)
      const target = missing === 'kind' ? periodRef.current?.querySelector<HTMLInputElement>('input[type=radio]')
        : missing === 'year' || missing === 'yearNotReady' ? yearRef.current
          : missing === 'month' ? monthRef.current : fileRef.current
      target?.focus()
      return
    }
    setTried(false)
    read.mutate({ file, password: password || undefined, period: chosen })
  }

  const changePeriod = () => {
    read.reset()
    setChoices({})
    setNotes({})
    setIncomes({})
    setDirty(false)
    focusPeriod.current = true
    setLocked(false)
  }

  const showExcluded = () => {
    const d = excludedRef.current
    if (!d) return
    d.open = true
    d.querySelector('summary')?.focus()
  }

  const apply = useMutation({
    mutationFn: () => api.applyStatement(ws, selected.map((t) => {
      const c = choices[t.id]
      const [section, category] = c.cat.split('|') as ['regular' | 'temporaria', string]
      return { date: t.date, description: t.description, amount: t.amount, year: t.year, month: c.month, category, section, note: c.note }
    })),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      const n = r.added.length
      const added = n === 1 ? '1 despesa do extrato adicionada.' : `${n} despesas do extrato adicionadas.`
      const out = res?.excluded.length ? ` ${excludedText(res, 'toast')}` : ''
      onDone(added + out)
      reread()  // re-reconcile: the added ones now show as registered
    },
  })

  const toNote = res ? res.transactions.filter((t) => notes[t.id]?.on && notes[t.id].note.trim() && t.match?.index != null) : []
  const saveNotes = useMutation({
    mutationFn: () => api.statementNotes(ws, toNote.map((t) => ({
      year: t.match!.year, month: t.match!.month, section: (t.match!.section ?? 'regular') as 'regular' | 'temporaria',
      category: t.match!.category!, index: t.match!.index!, expected: t.match!.amount, note: notes[t.id].note.trim(),
      date: t.date,  // the movement's day goes apart from the description (#189)
    }))),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`Descrição adicionada a ${r.updated} despesa(s)${r.skipped.length ? ` · ${r.skipped.length} ignorada(s) porque mudaram na folha` : ''}`)
      reread()
    },
  })

  const incomeSel = res ? res.transactions.filter((t) => incomes[t.id]?.on) : []
  const saveIncome = useMutation({
    mutationFn: () => api.statementIncome(ws, {
      add: incomeSel.filter((t) => t.status === 'receita').map((t) => {
        const c = incomes[t.id]
        return { year: t.year, month: c.month, amount: t.amount, note: c.note.trim() || undefined, category: c.cat || undefined, merchant: t.merchant, date: t.date }
      }),
      notes: incomeSel.filter((t) => t.status === 'receita_registada' && t.match?.index != null).map((t) => {
        const c = incomes[t.id]
        return { year: t.match!.year, month: t.match!.month, index: t.match!.index!, expected: t.match!.amount, note: c.note.trim(), category: c.cat, merchant: t.merchant, date: t.date }
      }),
    }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`${r.added?.length ?? 0} receita(s) adicionada(s) a “Outras receitas”${r.updated ? ` · ${r.updated} categorizada(s)` : ''}`)
      reread()
    },
  })
  const setIncome = (id: number, patch: Partial<IncomeChoice>) => { setDirty(true); setIncomes((c) => ({ ...c, [id]: { ...c[id], ...patch } })) }

  const shown = useMemo(() => (res?.transactions ?? []).filter((t) =>
    filter === 'todas' ? true
      : filter === 'receitas' ? t.amount > 0
        : filter === 'registada' ? t.status === 'registada'
          : filter === 'diferencas' ? DIFF.includes(t.status)
          : t.status === 'em_falta' || t.status === 'sem_separador'), [res, filter])

  const fix = useMutation({
    mutationFn: (t: StatementTx) => api.editExpenseItem(ws, {
      year: t.match!.year, month: t.match!.month, section: (t.match!.section ?? 'regular') as 'regular' | 'temporaria',
      category: t.match!.category!, index: t.match!.index!, expected: t.match!.amount, amount: Math.abs(t.amount),
    }),
    onSuccess: async (_r, t) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`${t.match!.category} de ${MONTH_SHORT[t.match!.month - 1]}: ${fmt.eur(t.match!.amount)} → ${fmt.eur(Math.abs(t.amount))}`)
      reread()
    },
  })
  const diffCount = res ? res.transactions.filter((t) => DIFF.includes(t.status)).length + (res.unmatched_items?.length ?? 0) : 0

  const set = (id: number, patch: Partial<Choice>) => { setDirty(true); setChoices((c) => ({ ...c, [id]: { ...c[id], ...patch } })) }
  const setNote = (id: number, patch: Partial<NoteChoice>) => { setDirty(true); setNotes((c) => ({ ...c, [id]: { ...c[id], ...patch } })) }
  const noteable = Object.keys(notes).length
  const withCheck = filter === 'em_falta' || filter === 'registada' || filter === 'receitas'
  const rowProps = (t: StatementTx): RowProps => ({
    t, res: res!, choice: choices[t.id], noteChoice: notes[t.id], withCheck,
    set: (p) => set(t.id, p), setNote: (p) => setNote(t.id, p),
    income: filter === 'receitas' ? incomes[t.id] : undefined, setIncome: (p) => setIncome(t.id, p), incomeCats,
    onFix: () => fix.mutate(t), fixing: fix.isPending && fix.variables?.id === t.id,
  })

  const effect = !kind ? null
    : kind === 'mensal'
      ? (chosen ? `Só entram os movimentos com data em ${periodLabel(chosen)}. Os outros não são registados.`
        : 'Só entram os movimentos com data no mês que escolheres. Os outros não são registados.')
      : (year != null ? `Só entram os movimentos com data em ${year}, cada um no mês da sua data. Os outros não são registados.`
        : 'Só entram os movimentos com data no ano que escolheres, cada um no mês da sua data. Os outros não são registados.')
  const err = (m: Missing, text: string) => (tried && missing === m ? <span className="form-error">{text}</span> : undefined)

  const changeButton = (
    <button type="button" onClick={changePeriod} aria-label="Mudar período do extrato"
      aria-describedby={dirty ? ids.changeNote : undefined}>Mudar período</button>
  )

  return (
    <div className="grid">
      <section className="card span-12">
        <h2>Importar extrato</h2>
        <p className="hint">Escolhe o período e o PDF do extrato. Mostramos o que já está registado e o que falta. O PDF é lido no teu navegador e não é guardado nem enviado para os servidores do Pé-de-meia.</p>
        <form className="form statement-form" noValidate onSubmit={onRead}>
          <fieldset className="stmt-period" ref={periodRef} disabled={locked || read.isPending}>
            <fieldset className="stmt-kind">
              <legend>Período do extrato</legend>
              <div className="stmt-kind-opts">
                {KINDS.map((k) => (
                  <div key={k.kind} className="stmt-kind-opt">
                    <label>
                      <input type="radio" name={`${id}-kind`} value={k.kind} checked={kind === k.kind}
                        onChange={() => setKind(k.kind)} aria-invalid={tried && missing === 'kind' ? true : undefined}
                        aria-describedby={[`${id}-${k.kind}-hint`, tried && missing === 'kind' ? ids.kindErr : ''].filter(Boolean).join(' ')} />
                      {k.label}
                    </label>
                    <p className="hint" id={`${id}-${k.kind}-hint`}>{k.hint}</p>
                  </div>
                ))}
              </div>
              {tried && missing === 'kind' && <p className="form-error" id={ids.kindErr}>Escolhe se o extrato é mensal ou anual.</p>}
            </fieldset>
            {kind && (
              <div className="row-3">
                <Field label="Ano" hint={err('year', 'Escolhe o ano do extrato.')}>
                  <select ref={yearRef} value={year ?? ''} aria-label="Ano do extrato" disabled={!meta.data}
                    onChange={(e) => setYear(e.target.value ? Number(e.target.value) : null)}
                    aria-invalid={tried && (missing === 'year' || missing === 'yearNotReady') ? true : undefined}
                    aria-describedby={year != null && !yearReady ? ids.yearNote : undefined}>
                    <option value="">Escolher ano</option>
                    {years.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </Field>
                {kind === 'mensal' && (
                  <Field label="Mês" hint={err('month', 'Escolhe o mês do extrato.')}>
                    <select ref={monthRef} value={month ?? ''} aria-label="Mês do extrato"
                      onChange={(e) => setMonth(e.target.value ? Number(e.target.value) : null)}
                      aria-invalid={tried && missing === 'month' ? true : undefined}>
                      <option value="">Escolher mês</option>
                      {MONTH_LONG.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
                    </select>
                  </Field>
                )}
              </div>
            )}
            {year != null && !yearReady && (
              <div className="notice" role="status" id={ids.yearNote}>
                <strong>{year} ainda não está preparado.</strong> Antes de registar despesas de {year}, prepara o ano novo.
              </div>
            )}
            {effect && (
              <div>
                <p className="hint">{effect}</p>
                <p className="hint">Na lista, podes mudar o mês de cada movimento.</p>
              </div>
            )}
          </fieldset>
          <ErrorText error={meta.error} />
          <div className="row-3">
            <Field label="Extrato do banco (PDF)"><input ref={fileRef} type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
            <Field label="Palavra-passe (se tiver)"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" /></Field>
            <div className="form-actions bottom">
              <button type="submit" className="primary" aria-disabled={!!missing || read.isPending}
                aria-describedby={missing ? ids.reason : undefined}>{read.isPending ? 'A ler o extrato…' : 'Ler extrato'}</button>
            </div>
          </div>
          <p className="stmt-summary" aria-live="polite">{chosen ? periodTitle(chosen) : ''}</p>
          {missing && <p className="hint" id={ids.reason}>{reason[missing]}</p>}
          <ErrorText error={read.error} />
        </form>
      </section>

      {res && <IncomeMoves key={res.transactions.filter((t) => t.income_move).map((t) => t.id).join(',')} ws={ws} res={res} cats={incomeCats} onDone={(msg) => { onDone(msg); reread() }} />}
      {res && <StatementMonthEnd ws={ws} monthEnd={res.month_end ?? []} onDone={onDone} />}
      {res && (
        <section className="card span-12">
          <div className="card-head">
            <div>
              <h2>{periodTitle(res.assigned_period)}</h2>
              <p className="hint">{reviewMeta(res)}</p>
              {res.transactions.length > 0 && (
                <p className="hint">
                  {(['em_falta', 'registada', 'receita', 'receita_registada', 'sem_separador', ...DIFF] as const)
                    .filter((k) => res.counts[k]).map((k) => `${STATUS[k].label}: ${res.counts[k]}`).join(' · ')}
                </p>
              )}
            </div>
            {res.transactions.length > 0 && (
              <div className="stmt-review-actions">
                {changeButton}
                <Options value={filter} onChange={setFilter} label="Mostrar"
                  options={[['em_falta', 'Em falta'], ['registada', 'Já registadas'], ['diferencas', `Diferenças${diffCount ? ` (${diffCount})` : ''}`], ['receitas', 'Receitas'], ['todas', 'Todas']]} />
              </div>
            )}
          </div>
          {dirty && <p className="hint" id={ids.changeNote}>Ao mudar o período, voltamos a ler o PDF e as escolhas feitas na lista perdem-se.</p>}
          {res.excluded.length > 0 && (
            <div className="notice" role="status">
              {excludedText(res, 'notice')}{' '}
              <button type="button" className="link" onClick={showExcluded} aria-controls={ids.excluded}>Ver quais</button>
            </div>
          )}
          {prevYearNotice(res) && <div className="notice" role="status">{prevYearNotice(res)}</div>}
          {res.warnings.map((w) => <div key={w} className="notice">{w}</div>)}
          {res.transactions.length === 0 ? (
            <div className="notice" role="status">
              {res.assigned_period.month
                ? `Nenhum movimento tem data em ${periodLabel(res.assigned_period)}. Confirma se escolheste o mês certo.`
                : `Nenhum movimento tem data em ${res.assigned_period.year}. Confirma se escolheste o ano certo.`}{' '}
              {changeButton}
            </div>
          ) : (
            <>
              {filter !== 'registada' && noteable > 0 && (
                <div className="notice">
                  {noteable} {plural(noteable, 'despesa já registada não tem', 'despesas já registadas não têm')} descrição.{' '}
                  <button className="link" onClick={() => setFilter('registada')}>Ver em «Já registadas»</button> para {plural(noteable, 'lhe', 'lhes')} juntar a descrição do extrato.
                </div>
              )}
              {phone ? (
                <ul className="phone-list" aria-label="Movimentos do extrato">
                  {shown.map((t) => <MoveBlock key={t.id} {...rowProps(t)} />)}
                  {!shown.length && <li className="empty">Nada nesta vista.</li>}
                </ul>
              ) : (
              <div className="table-wrap">
                <table className="statement">
                  <thead>
                    <tr>
                      {withCheck && <th aria-label={filter === 'registada' ? 'Adicionar descrição' : 'Adicionar'} />}
                      <th>Data</th><th>Descrição</th><th className="num">Valor</th><th>Estado / destino</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((t) => <Row key={t.id} {...rowProps(t)} />)}
                    {!shown.length && <tr><td colSpan={5} className="empty">Nada nesta vista.</td></tr>}
                  </tbody>
                </table>
              </div>
              )}
              <ErrorText error={fix.error} />
              {filter === 'diferencas' && <Unmatched items={res.unmatched_items ?? []} />}
              {filter === 'diferencas' ? (
                <p className="hint">Movimentos que só batem com a folha de outra forma: dividido por várias despesas do mês, compra com a devolução descontada, devolução registada como despesa negativa, ou valor próximo mas diferente (≤ 1 € ou 3%). Só combina despesas do mesmo mês.</p>
              ) : filter === 'receitas' ? (
                <ReviewActions error={saveIncome.error}
                  hint={<>Os créditos em falta entram em «Outras receitas» do mês como <code>valor+N("[Categoria] dd/mm descrição")</code>; os já registados recebem a categoria e a descrição. Vencimentos ficam como estão. A categoria fica memorizada para este ordenante.</>}>
                  <button className="primary" disabled={!incomeSel.length || saveIncome.isPending} onClick={() => saveIncome.mutate()}>
                    {saveIncome.isPending ? 'A guardar…' : `Guardar ${incomeSel.length} ${plural(incomeSel.length, 'receita', 'receitas')}`}
                  </button>
                </ReviewActions>
              ) : filter === 'registada' ? (
                <ReviewActions error={saveNotes.error}
                  hint={<>A descrição fica na própria despesa (<code>valor+N("dd/mm descrição")</code>), sem mudar valores nem totais. Confirma as de confiança baixa: com valores iguais, a associação pode não ser a certa.</>}>
                  <button className="primary" disabled={!toNote.length || saveNotes.isPending} onClick={() => saveNotes.mutate()}>
                    {saveNotes.isPending ? 'A guardar…' : `Adicionar descrição a ${toNote.length} ${plural(toNote.length, 'despesa', 'despesas')}`}
                  </button>
                </ReviewActions>
              ) : (
                <ReviewActions error={apply.error}
                  hint={<>Cada despesa fica na folha como <code>valor+N("dd/mm descrição")</code>; a categoria escolhida é memorizada para este comerciante.</>}>
                  <button className="primary" disabled={!selected.length || apply.isPending} onClick={() => apply.mutate()}>
                    {apply.isPending ? 'A guardar…' : `Adicionar ${selected.length} ${plural(selected.length, 'despesa', 'despesas')} · ${fmt.eur(selected.reduce((a, t) => a - t.amount, 0))}`}
                  </button>
                </ReviewActions>
              )}
            </>
          )}
          {res.excluded.length > 0 && <Excluded res={res} id={ids.excluded} detailsRef={excludedRef} changeButton={changeButton} />}
        </section>
      )}
    </div>
  )
}

/** Movements read from the PDF but left out (dated outside the chosen period, or with a date that does
 *  not exist): listed so the user sees why they are missing, never recorded (no checkbox, not counted). */
function Excluded({ res, id, detailsRef, changeButton }: {
  res: StatementResult; id: string; detailsRef: RefObject<HTMLDetailsElement | null>; changeButton: ReactNode
}) {
  const p = res.assigned_period
  const label = periodLabel(p)
  const { outside, invalid } = splitExcluded(res)
  const phone = useMedia(PHONE)
  const when = (t: StatementExcluded) => (t.reason === 'invalid_date' ? (t.date_text || '—') : shortDate(t.date))
  const why = (t: StatementExcluded) => (t.reason === 'outside_period' ? `Data fora de ${label}` : invalidRowText(t.date_text, p.year))
  const table = (rows: StatementExcluded[]) => phone ? (
    <ul className="phone-list">
      {rows.map((t, i) => (
        <li key={`${t.date ?? 'x'}-${i}`} className="phone-list__row">
          <div className="phone-list__line">
            <span className="phone-list__name">{t.description}</span>
            <span className={`phone-list__value ${t.amount > 0 ? 'pos' : ''}`}>{fmt.eur(t.amount)}</span>
          </div>
          <div className="phone-list__line phone-list__line--sub"><span>{when(t)}</span><span>{why(t)}</span></div>
        </li>
      ))}
    </ul>
  ) : (
    <div className="table-wrap">
      <table className="statement">
        <thead><tr><th>Data</th><th>Descrição</th><th className="num">Valor</th><th>Estado</th></tr></thead>
        <tbody>
          {rows.map((t, i) => (
            <tr key={`${t.date ?? 'x'}-${i}`}>
              <td className="nowrap">{when(t)}</td>
              <td>{t.description}</td>
              <td className={`num ${t.amount > 0 ? 'pos' : ''}`}>{fmt.eur(t.amount)}</td>
              <td><span className="badge">{why(t)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
  return (
    <details className="stmt-excluded" id={id} ref={detailsRef}>
      <summary>Não registados ({res.excluded.length})</summary>
      {outside.length > 0 && (
        <>
          <h3>Fora de {label} ({outside.length})</h3>
          <p className="hint">{p.month
            ? 'Se pertencem a outro mês, importa este PDF outra vez com esse mês.'
            : 'Se pertencem a outro ano, importa este PDF outra vez com esse ano.'}</p>
          {table(outside)}
        </>
      )}
      {invalid.length > 0 && (
        <>
          <h3>{invalid.length === 1 ? `Data que não existe em ${p.year} (1)` : `Datas que não existem em ${p.year} (${invalid.length})`}</h3>
          <p className="hint">Confirma se escolheste o ano certo. Se for preciso, muda o período e o PDF é lido outra vez.{' '}{changeButton}</p>
          {table(invalid)}
        </>
      )}
    </details>
  )
}

type MoveChoice = { on: boolean; cat: string; note: string }

/** Credits registered in the sheet as a negative expense (−X in a category) that don't look like a
 *  shop refund: an MB Way from a friend, a reimbursement, a sale… Suggest moving them to income. */
function IncomeMoves({ ws, res, cats, onDone }: { ws: string; res: StatementResult; cats: string[]; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const rows = res.transactions.filter((t) => t.income_move && t.match?.index != null)
  const [sel, setSel] = useState<Record<number, MoveChoice>>(() =>
    Object.fromEntries(rows.map((t) => [t.id, { on: true, cat: t.income_move!.income_category ?? '', note: t.income_move!.note }])))
  const pick = rows.filter((t) => sel[t.id]?.on)
  const move = useMutation({
    mutationFn: () => api.statementToIncome(ws, pick.map((t) => ({
      year: t.match!.year, month: t.match!.month, section: t.match!.section ?? 'regular', category: t.match!.category!,
      index: t.match!.index!, expected: t.match!.amount, note: sel[t.id].note.trim() || undefined,
      income_category: sel[t.id].cat || undefined, merchant: t.merchant, date: t.date,
    }))),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`${r.moved.length} valor(es) passaram de despesa negativa para “Outras receitas” · total de despesas e de receitas sobem o mesmo, a poupança não muda`)
    },
  })
  const phone = useMedia(PHONE)
  if (!rows.length) return null
  const set = (id: number, p: Partial<MoveChoice>) => setSel((c) => ({ ...c, [id]: { ...c[id], ...p } }))
  const inSheet = (t: StatementTx) => `${t.match!.category} · ${MONTH_SHORT[t.match!.month - 1]} ${t.match!.year}: ${fmt.eur(t.match!.amount)}`
  return (
    <section className="card span-12 income-moves">
      <div className="card-head">
        <div>
          <h3>Despesas negativas que parecem receitas</h3>
          <p className="hint">
            Estes créditos estão na folha como despesa negativa, mas não são a devolução de uma compra no mesmo sítio (transferências de
            amigos, reembolsos do seguro, vendas…). Passá-los para “Outras receitas” mantém a poupança igual e deixa as despesas e as
            receitas com os valores reais.
          </p>
        </div>
      </div>
      {phone ? (
        <ul className="phone-list">
          {rows.map((t) => {
            const c = sel[t.id] ?? { on: false, cat: '', note: '' }
            return (
              <li key={t.id} className="phone-list__row stmt-move">
                <div className="phone-list__line">
                  <span className="phone-list__name">{t.description}</span>
                  <span className="phone-list__value">{fmt.eur(t.amount)}</span>
                </div>
                <div className="phone-list__line phone-list__line--sub"><span>{ddmm(t.date)}</span><span>Na folha: {inSheet(t)}</span></div>
                <Field label="Categoria de receita">
                  <input list="income-move-cats" value={c.cat} onChange={(e) => set(t.id, { cat: e.target.value })} placeholder="ex.: Transferências" />
                </Field>
                <Field label="Descrição na receita">
                  <input value={c.note} onChange={(e) => set(t.id, { note: e.target.value })} maxLength={120} />
                </Field>
                <label className="check-inline">
                  <input type="checkbox" checked={c.on} onChange={(e) => set(t.id, { on: e.target.checked })} aria-label={`Mover para receitas: ${t.description}`} />Mover para receitas
                </label>
              </li>
            )
          })}
        </ul>
      ) : (
      <div className="table-wrap">
        <table className="statement">
          <thead><tr><th aria-label="Mover" /><th>Data</th><th>Descrição</th><th className="num">Valor</th><th>Na folha</th><th>Categoria de receita</th><th>Descrição na receita</th></tr></thead>
          <tbody>
            {rows.map((t) => {
              const c = sel[t.id] ?? { on: false, cat: '', note: '' }
              return (
                <tr key={t.id} className={c.on ? '' : 'muted'}>
                  <td><input type="checkbox" checked={c.on} onChange={(e) => set(t.id, { on: e.target.checked })} aria-label="Mover para receitas" /></td>
                  <td className="nowrap">{ddmm(t.date)}</td>
                  <td>{t.description}</td>
                  <td className="num">{fmt.eur(t.amount)}</td>
                  <td className="nowrap"><small>{inSheet(t)}</small></td>
                  <td>
                    <input list="income-move-cats" value={c.cat} onChange={(e) => set(t.id, { cat: e.target.value })} placeholder="ex.: Transferências" aria-label="Categoria de receita" />
                  </td>
                  <td><input value={c.note} onChange={(e) => set(t.id, { note: e.target.value })} maxLength={120} aria-label="Descrição" /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      )}
      <datalist id="income-move-cats">{[...new Set([...cats, 'Transferências', 'Reembolsos', 'Vendas'])].map((c) => <option key={c} value={c} />)}</datalist>
      <ErrorText error={move.error} />
      <div className="form-actions">
        <span className="hint">Tira o <code>−X</code> da despesa e junta <code>X+N("[Categoria] descrição")</code> às «Outras receitas» do mesmo mês. Dá para desfazer.</span>
        <button className="primary" disabled={!pick.length || move.isPending} onClick={() => move.mutate()}>
          {move.isPending ? 'A mover…' : `Mover ${pick.length} para receitas · ${fmt.eur(pick.reduce((a, t) => a + t.amount, 0))}`}
        </button>
      </div>
    </section>
  )
}

const itemLabel = (i: { category?: string | null; amount: number }) => `${i.category} ${fmt.eur(i.amount)}`

function Unmatched({ items }: { items: StatementItem[] }) {
  if (!items.length) return <p className="hint">Todas as despesas da folha nestes meses têm um movimento no extrato.</p>
  return (
    <div className="unmatched">
      <h3>Na folha sem movimento neste extrato ({items.length})</h3>
      <p className="hint">Podem ter sido pagas por outra conta ou cartão, em dinheiro, ou ser parte de um movimento registado de outra forma.</p>
      <ul>
        {items.map((i) => (
          <li key={`${i.year}-${i.month}-${i.section}-${i.category}-${i.index}`}>
            <span className="muted">{MONTH_SHORT[i.month - 1]} {i.year}</span> · {i.category}{' '}
            <strong className="num">{fmt.eur(i.amount)}</strong>{i.note ? <small className="muted"> · {i.note}</small> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

interface RowProps {
  t: StatementTx; res: StatementResult; choice?: Choice; noteChoice?: NoteChoice; withCheck: boolean
  set: (p: Partial<Choice>) => void; setNote: (p: Partial<NoteChoice>) => void; onFix: () => void; fixing: boolean
  income?: IncomeChoice; setIncome: (p: Partial<IncomeChoice>) => void; incomeCats: string[]
}

/** What to tick on a movement: add it, record it as income, or give its description to the expense. */
function check({ t, choice, income, noteChoice, set, setIncome, setNote }: RowProps) {
  if (choice) return { on: choice.on, toggle: (on: boolean) => set({ on }), name: `Adicionar ${t.description}`, short: 'Incluir' }
  if (income) return { on: income.on, toggle: (on: boolean) => setIncome({ on }), name: `Gravar receita ${t.description}`, short: 'Incluir' }
  if (noteChoice) return { on: noteChoice.on, toggle: (on: boolean) => setNote({ on }), name: `Adicionar descrição a ${t.description}`, short: 'Adicionar descrição' }
  return null
}

function Row(p: RowProps) {
  const { t, withCheck } = p
  const c = check(p)
  return (
    <tr className={t.amount > 0 ? 'credit' : ''}>
      {withCheck && <td>{c && <input type="checkbox" checked={c.on} onChange={(e) => c.toggle(e.target.checked)} aria-label={c.name} />}</td>}
      <td className="nowrap">{ddmm(t.date)}<small className="muted"> {t.year}</small></td>
      <td>
        <div className="desc">{t.description}</div>
        {t.hint && <div className="hint warn">{t.hint}</div>}
      </td>
      <td className={`num ${t.amount > 0 ? 'pos' : ''}`}>{fmt.eur(t.amount)}</td>
      <td><Destination {...p} /></td>
    </tr>
  )
}

/** One movement on a phone (telemovel.md §7.10): what it is, where it goes, and «Incluir». */
function MoveBlock(p: RowProps) {
  const { t, withCheck } = p
  const c = check(p)
  return (
    <li className="phone-list__row stmt-move">
      <div className="phone-list__line">
        <span className="phone-list__name">{t.description}</span>
        <span className={`phone-list__value ${t.amount > 0 ? 'pos' : ''}`}><b>{fmt.eur(t.amount)}</b></span>
      </div>
      <div className="phone-list__line phone-list__line--sub"><span>{shortDate(t.date)}</span></div>
      {t.hint && <div className="hint warn">{t.hint}</div>}
      <Destination {...p} />
      {withCheck && c && (
        <label className="check-inline">
          <input type="checkbox" checked={c.on} onChange={(e) => c.toggle(e.target.checked)} aria-label={`${c.short}: ${t.description}`} />{c.short}
        </label>
      )}
    </li>
  )
}

/** Under the list: what the action writes, and the action. On a phone it stays above the bottom navigation, with
 *  its error, while the list scrolls (§7.10). */
function ReviewActions({ hint, error, children }: { hint: ReactNode; error: unknown; children: ReactNode }) {
  const phone = useMedia(PHONE)
  if (!phone) return <><ErrorText error={error} /><div className="form-actions"><span className="hint">{hint}</span>{children}</div></>
  return (
    <>
      <p className="hint">{hint}</p>
      <div className="phone-save"><ErrorText error={error} />{children}</div>
    </>
  )
}

/** The state of a movement, or where it is going to be recorded. */
function Destination({ t, res, choice, noteChoice, withCheck, set, setNote, onFix, fixing, income, setIncome, incomeCats }: RowProps) {
  const st = STATUS[t.status]
  const cats = res.categories[String(t.year)] ?? []
  return (
    <>
      {t.maybe_previous_year && <span className="badge pending stmt-prev-year">Pode ser de {t.year - 1}</span>}
      {income ? (
        <div className="dest">
          {t.status === 'receita_registada' && t.match && (
            <span><span className={`badge ${st.cls}`}>{st.label}</span> {MONTH_SHORT[t.match.month - 1]} {t.match.year}</span>
          )}
          <select value={income.cat} onChange={(e) => setIncome({ cat: e.target.value, on: true })} aria-label="Categoria da receita">
            <option value="">— sem categoria —</option>
            {[...new Set([...incomeCats, ...(income.cat ? [income.cat] : [])])].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {t.status === 'receita' && (
            <select value={income.month} onChange={(e) => setIncome({ month: Number(e.target.value) })} aria-label={`Mês de ${t.description}`}>
              {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
            </select>
          )}
          <input value={income.note} onChange={(e) => setIncome({ note: e.target.value, on: true })} aria-label="Descrição" maxLength={120} />
          {t.status === 'receita' && <small className="muted">{t.learned ? 'categoria memorizada' : 'não está nas receitas — marca para juntar às “Outras receitas”'}</small>}
        </div>
      ) : t.status === 'em_falta' && choice ? (
        <div className="dest">
          <select value={choice.cat} onChange={(e) => set({ cat: e.target.value, on: !!e.target.value })} aria-label="Categoria">
            <option value="">— escolher categoria —</option>
            {(['regular', 'temporaria'] as const).map((s) => (
              <optgroup key={s} label={s === 'regular' ? 'Regulares' : 'Temporárias'}>
                {cats.filter((c) => c.section === s).map((c) => <option key={c.category} value={`${s}|${c.category}`}>{c.category}</option>)}
              </optgroup>
            ))}
          </select>
          <select value={choice.month} onChange={(e) => set({ month: Number(e.target.value) })} aria-label={`Mês de ${t.description}`}>
            {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
          </select>
          <input value={choice.note} onChange={(e) => set({ note: e.target.value })} aria-label="Nota" />
          {t.suggestion && <small className="muted">sugestão: {t.suggestion.source}</small>}
        </div>
      ) : DIFF.includes(t.status) ? (
        <span>
          <span className={`badge ${st.cls}`}>{st.label}</span>{' '}
          {t.status === 'dividida' && t.matches
            ? <>{t.matches.map(itemLabel).join(' + ')} · {MONTH_SHORT[t.matches[0].month - 1]}</>
            : t.match && <>{itemLabel(t.match)} · {MONTH_SHORT[t.match.month - 1]} {t.match.year}</>}
          {t.status === 'com_devolucao' && t.refund && <small className="muted"> · menos a devolução de {fmt.eur(t.refund.amount)} a {ddmm(t.refund.date)}</small>}
          {t.status === 'devolucao' && t.refund_of && <small className="muted"> · da compra de {fmt.eur(Math.abs(t.refund_of.amount))} a {ddmm(t.refund_of.date)}</small>}
          {t.status === 'devolucao_registada' && <small className="muted"> · registada como despesa negativa{t.income_move ? ' — parece uma receita (ver acima)' : ''}</small>}
          {t.status === 'valor_diferente' && t.diff != null && (
            <>
              <small className="warn"> · na folha {t.diff > 0 ? '+' : ''}{fmt.eur(t.diff)}</small>{' '}
              <button className="link" disabled={fixing} onClick={onFix}>{fixing ? 'A corrigir…' : `Corrigir para ${fmt.eur(Math.abs(t.amount))}`}</button>
            </>
          )}
        </span>
      ) : t.match ? (
        <span>
          <span className={`badge ${st.cls}`}>{st.label}</span>{' '}
          {t.match.category ?? t.match.kind}{t.match.who ? ` (${t.match.who})` : ''} · {MONTH_SHORT[t.match.month - 1]} {t.match.year}
          {t.match.note ? <small className="muted"> · {t.match.note}</small> : null}
          {t.confidence && t.confidence !== 'alta' && <small className={t.confidence === 'baixa' ? 'warn' : 'muted'}> · confiança {t.confidence}</small>}
          {noteChoice && withCheck && (
            <input className="note-input" value={noteChoice.note} onChange={(e) => setNote({ note: e.target.value, on: true })}
              aria-label="Descrição a adicionar" maxLength={120} />
          )}
        </span>
      ) : (
        <span>
          <span className={`badge ${st.cls}`}>{st.label}</span>{' '}
          {t.status === 'receita' && <small className="muted">não encontrada nas receitas — vê em “Receitas” para a juntar</small>}
          {t.status === 'sem_separador' && <small className="muted">não há “Despesas {String(t.year).slice(2)}” na folha</small>}
        </span>
      )}
    </>
  )
}
