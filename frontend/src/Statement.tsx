import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { api, fmt, MONTH_SHORT, type StatementExcluded, type StatementPeriod, type StatementResult, type StatementTx } from './api'
import { qk } from './queryKeys'
import { StatementMonthEnd } from './Reconciliation'
import { ddmm, freed, initialChoices, plural, shortDate, type Choice, type Choices, type Placed } from './statementData'
import { StatementReview } from './StatementReview'
import { ErrorText, Field } from './ui'
import { PHONE, useMedia } from './useMedia'

type Kind = 'mensal' | 'anual'
type Missing = 'kind' | 'year' | 'month' | 'file'
type ReadVars = {
  file: File; password?: string; period: StatementPeriod
  /** the one the statement is of; absent, the main account (#344) */
  account?: string
  /** the same PDF again, after a save: the choices not saved yet stay */
  again?: boolean
  /** which read this is: an answer that arrives after «Mudar conta ou período» is ignored */
  n: number
  /** the statement on screen, the same in every read of it */
  session: number
  /** what the user recorded from this list: in the save just made (`now`) and since it was read */
  now?: Placed; placed?: Placed
  /** the probable matches the user said are another movement: they stay open */
  free?: number[]
}

const MONTH_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
/** «março de 2026» for a monthly statement, «2026» for a yearly one */
const periodLabel = (p: StatementPeriod) => (p.month ? `${MONTH_LONG[p.month - 1]} de ${p.year}` : String(p.year))
const periodTitle = (p: StatementPeriod, account?: string | null) => (p.month ? `Extrato de ${periodLabel(p)}` : `Extrato anual de ${p.year}`) + (account ? ` · ${account}` : '')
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
  const [picked, setPicked] = useState('')  // the account of the statement; '' = the main one
  const [kind, setKind] = useState<Kind | null>(null)
  const [pickedYear, setYear] = useState<number | null>(null)
  const [month, setMonth] = useState<number | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)  // a read was attempted with the period incomplete
  const [locked, setLocked] = useState(false)  // the period of the list on screen: change it with «Mudar conta ou período»
  const [dirty, setDirty] = useState(false)  // the user changed a choice in the list
  const [choices, setChoices] = useState<Choices>({})
  const [res, setRes] = useState<StatementResult | null>(null)  // the list on screen: it stays while the PDF is read again
  const history = useQuery({ queryKey: qk.incomeHistory(ws), queryFn: () => api.incomeHistory(ws) })
  const meta = useQuery({ queryKey: qk.meta(ws), queryFn: () => api.meta(ws) })
  const accounts = useQuery({ queryKey: qk.accounts(ws), queryFn: () => api.accounts(ws) })
  const incomeCats = history.data?.categories ?? []
  const active = (accounts.data?.accounts ?? []).filter((a) => a.active)
  const account = active.some((a) => a.name === picked) ? picked : ''  // one deleted meanwhile counts as not chosen

  const id = useId()
  const ids = { kindErr: `${id}-kind-err`, reason: `${id}-reason`, changeNote: `${id}-change-note`, excluded: `${id}-excluded` }
  const periodRef = useRef<HTMLFieldSetElement>(null)
  const yearRef = useRef<HTMLSelectElement>(null)
  const monthRef = useRef<HTMLSelectElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const excludedRef = useRef<HTMLDetailsElement>(null)
  const focusPeriod = useRef(false)
  const [placed, setPlaced] = useState<Placed>({})
  const [free, setFree] = useState<number[]>([])  // the ones whose probable match the user refused
  const reads = useRef(0)
  const session = useRef(0)  // the statement on screen: a save that ends after «Mudar conta ou período» does not read the old one again

  // the years the app shows: the file's and the ones still to come, which the import creates (P0-2)
  const years = useMemo(() => [...(meta.data?.years ?? [])].sort((a, b) => a - b), [meta.data])
  // a year that is no longer offered (a shorter limit in Definições, another file) counts as not chosen
  const year = pickedYear != null && years.includes(pickedYear) ? pickedYear : null
  const missing: Missing | null = !kind ? 'kind' : year == null ? 'year'
    : kind === 'mensal' && month == null ? 'month' : !file ? 'file' : null
  const reason: Record<Missing, string> = {
    kind: 'Escolhe se o extrato é mensal ou anual para continuar.',
    year: 'Escolhe o ano do extrato para continuar.',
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
    mutationFn: (v: ReadVars) => api.readStatement(ws, v.file, v.period, v.password, v.account),
    onMutate: (v) => { if (!v.again) setRes(null) },
    onSuccess: (answer, v) => {
      if (v.n !== reads.current) return
      const r = freed(answer, v.free ?? [])
      setChoices((old) => initialChoices(r, v.again ? old : {}, v.now))
      setPlaced(v.placed ?? {})
      setRes(r)
      if (!v.again) { setDirty(false); setFree([]) }
      setLocked(true)
    },
    // a list that was not compared again would offer what was just added: better none
    onError: (_e, v) => { if (v.n === reads.current) { setRes(null); setLocked(false) } },
  })
  const reread = (now: Placed = {}) => {
    const v = read.variables
    if (v?.session === session.current) read.mutate({ ...v, again: true, n: ++reads.current, now, placed: { ...v.placed, ...now }, free: free.filter((i) => !now[i] && !v.placed?.[i]) })
  }
  /** «Não é este movimento»: the probable match of a movement goes away, and it can be recorded. */
  const release = (i: number) => {
    if (!res) return
    const next = freed(res, [i])
    setDirty(true)
    setFree((f) => [...f, i])
    setRes(next)
    setChoices((c) => initialChoices(next, c))
  }

  const onRead = (e: FormEvent) => {
    e.preventDefault()
    if (read.isPending) return
    if (missing || !chosen || !file) {
      setTried(true)
      const target = missing === 'kind' ? periodRef.current?.querySelector<HTMLInputElement>('input[type=radio]')
        : missing === 'year' ? yearRef.current
          : missing === 'month' ? monthRef.current : fileRef.current
      target?.focus()
      return
    }
    setTried(false)
    read.mutate({ file, password: password || undefined, period: chosen, account: account || undefined, n: ++reads.current, session: ++session.current })
  }

  const changePeriod = () => {
    reads.current++
    session.current++
    read.reset()
    setRes(null)
    setChoices({})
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

  const choose = (ids: number[], patch: Partial<Choice>) => {
    setDirty(true)
    setChoices((c) => ({ ...c, ...Object.fromEntries(ids.map((i) => [i, { ...c[i], ...patch }])) }))
  }

  const effect = !kind ? null
    : kind === 'mensal'
      ? (chosen ? `Só entram os movimentos com data em ${periodLabel(chosen)}. Os outros não são registados.`
        : 'Só entram os movimentos com data no mês que escolheres. Os outros não são registados.')
      : (year != null ? `Só entram os movimentos com data em ${year}, cada um no mês da sua data. Os outros não são registados.`
        : 'Só entram os movimentos com data no ano que escolheres, cada um no mês da sua data. Os outros não são registados.')
  const err = (m: Missing, text: string) => (tried && missing === m ? <span className="form-error">{text}</span> : undefined)

  const changeButton = (
    <button type="button" onClick={changePeriod} aria-label="Mudar conta ou período do extrato"
      aria-describedby={dirty ? ids.changeNote : undefined}>Mudar conta ou período</button>
  )

  return (
    <div className="grid">
      <section className="card span-12">
        <h2>Importar extrato</h2>
        <p className="hint">Escolhe a conta, o período e o PDF do extrato. Mostramos o que já está registado e o que falta. O PDF é lido no teu navegador e não é guardado nem enviado para os servidores do Pé-de-meia.</p>
        <form className="form statement-form" noValidate onSubmit={onRead}>
          <fieldset className="stmt-period" ref={periodRef} disabled={locked || read.isPending}>
            <div className="row-3">
              <Field label="Conta do extrato">
                <select value={account} onChange={(e) => setPicked(e.target.value)}>
                  <option value="">Conta principal</option>
                  {active.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
                </select>
              </Field>
            </div>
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
                    aria-invalid={tried && missing === 'year' ? true : undefined}>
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
            {effect && (
              <div>
                <p className="hint">{effect}</p>
                <p className="hint">Na lista, podes mudar o mês de cada movimento.</p>
              </div>
            )}
          </fieldset>
          <ErrorText error={meta.error ?? accounts.error} />
          <div className="row-3">
            <Field label="Extrato do banco (PDF)"><input ref={fileRef} type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
            <Field label="Palavra-passe (se tiver)"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" /></Field>
            <div className="form-actions bottom">
              <button type="submit" className="primary" aria-disabled={!!missing || read.isPending}
                aria-describedby={missing ? ids.reason : undefined}>{read.isPending ? 'A ler o extrato…' : 'Ler extrato'}</button>
            </div>
          </div>
          <p className="stmt-summary" aria-live="polite">{chosen ? periodTitle(chosen, account) : ''}</p>
          {missing && <p className="hint" id={ids.reason}>{reason[missing]}</p>}
          <ErrorText error={read.error} />
        </form>
      </section>

      {res && <IncomeMoves key={res.transactions.filter((t) => t.income_move).map((t) => t.id).join(',')} ws={ws} res={res} cats={incomeCats} busy={read.isPending} onDone={(msg) => { onDone(msg); reread() }} />}
      {res && <StatementMonthEnd ws={ws} account={res.account} monthEnd={res.month_end ?? []} onDone={onDone} />}
      {res && (
        <section className="card span-12">
          <div className="card-head">
            <div>
              <h2>{periodTitle(res.assigned_period, res.account)}</h2>
              <p className="hint">{reviewMeta(res)}</p>
            </div>
            {res.transactions.length > 0 && <div className="stmt-review-actions">{changeButton}</div>}
          </div>
          {dirty && <p className="hint" id={ids.changeNote}>Ao mudar a conta ou o período, voltamos a ler o PDF e as escolhas feitas na lista perdem-se.</p>}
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
            <StatementReview ws={ws} res={res} choices={choices} placed={placed} onChoose={choose} onFree={release} incomeCats={incomeCats} busy={read.isPending}
              excluded={res.excluded.length ? excludedText(res, 'toast') : ''} onDone={onDone} onSaved={reread} />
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
              <td className="stmt-desc">{t.description}</td>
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
function IncomeMoves({ ws, res, cats, busy, onDone }: { ws: string; res: StatementResult; cats: string[]; busy: boolean; onDone: (msg: string) => void }) {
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
                  <td><label className="stmt-tick"><input type="checkbox" checked={c.on} onChange={(e) => set(t.id, { on: e.target.checked })} aria-label="Mover para receitas" /></label></td>
                  <td className="nowrap">{ddmm(t.date)}</td>
                  <td className="stmt-desc">{t.description}</td>
                  <td className="num">{fmt.eur(t.amount)}</td>
                  <td><small>{inSheet(t)}</small></td>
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
        <button className="primary" disabled={!pick.length || move.isPending || busy} onClick={() => move.mutate()}>
          {move.isPending ? 'A mover…' : `Mover ${pick.length} para receitas · ${fmt.eur(pick.reduce((a, t) => a + t.amount, 0))}`}
        </button>
      </div>
    </section>
  )
}
