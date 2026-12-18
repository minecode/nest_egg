import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { api, fmt, MONTH_SHORT, periodFor, type Meta, type Situacao, type WriteResult } from './api'
import { qk } from './queryKeys'
import { situationAt } from './irsSituationText'
import { defaultEntryPeriod, entryYearOptions } from './period'
import { fromRows, toRows, type ExtraRow } from './salaryExtraRows'
import { ExtrasList } from './SalaryExtras'
import { ItemDateInput } from './ItemDateInput'
import { inMonth } from './itemDates'
import { StatementImport } from './Statement'
import { ErrorText, Field, Modal, Segmented } from './ui'

/** The statement import page (routing.ts) */
const STATEMENT_HREF = '#extrato'

export type Kind = 'despesa' | 'extrato' | 'salario' | 'outra' | 'evento'
const KIND_LABEL: Record<Kind, string> = { despesa: 'Despesa', extrato: 'Importar extrato', salario: 'Vencimento', outra: 'Outra receita', evento: 'Acontecimento' }
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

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
  /** Visão geral: «Importar extrato» next to the type choice; it opens the statement page (#extrato) */
  onImportStatement?: () => void
}) {
  const [start] = useState(() => defaultEntryPeriod(meta.today, meta.years, { year: initialYear, month: initialMonth }))
  const [kind, setKind] = useState<Kind>(initialKind && kinds.includes(initialKind) ? initialKind : kinds[0])
  const [year, setYear] = useState(start.year)
  const [month, setMonth] = useState(start.month)
  const yearExists = meta.years.includes(year)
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
      {kind !== 'extrato' && <div className="row-2" style={{ marginTop: 14 }}>
        <Field label="Ano">
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {entryYearOptions(meta.years, start.year).map((y) => (
              <option key={y} value={y}>{y}{meta.years.includes(y) ? '' : ' (não existe no ficheiro)'}</option>
            ))}
          </select>
        </Field>
        <Field label="Mês">
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </Field>
      </div>}
      {kind !== 'extrato' && !yearExists && <MissingYear year={year} lastYear={meta.years.at(-1)} />}
      {kind !== 'extrato' && yearExists && <>
      {kind === 'despesa' && <ExpenseForm ws={ws} year={year} month={month} onDone={done} />}
      {kind === 'salario' && <SalaryForm ws={ws} meta={meta} year={year} month={month} initialPerson={initialPerson} onDone={done} />}
      {kind === 'outra' && <OtherIncomeForm ws={ws} year={year} month={month} onDone={done} />}
      {kind === 'evento' && <EventForm ws={ws} year={year} month={month} onDone={done} />}
      </>}
    </Modal>
  )
}

/** Writing is blocked for a year the file has no tabs for: never redirected to another year (P0-12). */
function MissingYear({ year, lastYear }: { year: number; lastYear?: number }) {
  return (
    <div className="notice" role="alert" style={{ marginTop: 14 }}>
      <b>O ano {year} ainda não existe no ficheiro.</b> Para registar despesas e receitas de {year}, acrescenta ao ficheiro os
      separadores de {year}{lastYear ? ` (por exemplo, a partir dos de ${lastYear})` : ''} e carrega em «Ler o ficheiro outra vez».
      Para registar noutro ano, escolhe-o acima.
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
        <Field label="Valor (€)" hint="Negativo para reembolsos."><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" required autoFocus data-autofocus /></Field>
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


const SITUACOES: Record<Situacao, string> = {
  nao_casado: 'Não casado(a)',
  casado_dois_titulares: 'Casado(a), dois titulares',
  casado_unico_titular: 'Casado(a), único titular',
}

const situationOfTable = (t?: string): Situacao =>
  t === 'II' || t === 'V' ? 'nao_casado' : t === 'III' || t === 'VII' ? 'casado_unico_titular' : t === 'VI' ? 'casado_dois_titulares' : 'nao_casado'

/** Same rule as the backend's irs.resolve_table (Despacho tables I–VII). */
const resolveTable = (s: Situacao, dependentes: number, deficiencia: boolean) =>
  !deficiencia
    ? s === 'casado_unico_titular' ? 'III' : s === 'nao_casado' && dependentes > 0 ? 'II' : 'I'
    : s === 'casado_unico_titular' ? 'VII' : dependentes === 0 ? 'IV' : s === 'nao_casado' ? 'V' : 'VI'

function SalaryForm({ ws, meta, year, month, initialPerson, onDone }: { ws: string; meta: Meta; year: number; month: number; initialPerson?: number; onDone: Done }) {
  const [person, setPerson] = useState(initialPerson ?? 0)
  const personName = meta.people[person] ?? `Pessoa ${person + 1}`
  const profile = meta.workspace.settings.irs_profiles?.[personName]
  // net salary mode (Definições › Vencimento): only the net, no IRS fields at all
  const netOnly = meta.salary_mode === 'liquido'
  const [mode, setMode] = useState<'liquido' | 'bruto'>(netOnly ? 'liquido' : 'bruto')
  const [net, setNet] = useState('')
  const [gross, setGross] = useState(profile?.gross ? String(profile.gross) : '')
  const [situacao, setSituacao] = useState<Situacao>(profile?.situacao ?? situationOfTable(profile?.table))
  const [deficiencia, setDeficiencia] = useState(profile?.deficiencia ?? ['IV', 'V', 'VI', 'VII'].includes(profile?.table ?? ''))
  const [dependentes, setDependentes] = useState(profile?.dependentes ?? 0)
  const [depDef, setDepDef] = useState(profile?.dependentes_deficiencia ?? 0)
  const [conjDef, setConjDef] = useState(profile?.conjuge_deficiencia ?? false)
  const [duodecimos, setDuodecimos] = useState(profile?.duodecimos ?? false)
  const [extras, setExtras] = useState<ExtraRow[]>([])
  const [extrasAll, setExtrasAll] = useState(false)
  const [taxaSs, setTaxaSs] = useState(String((profile?.taxa_ss ?? 0.11) * 100))
  const [recebido, setRecebido] = useState(true)
  const [scope, setScope] = useState<'mes' | 'a_partir'>('mes')
  const [untilOn, setUntilOn] = useState(false)
  const [untilYear, setUntilYear] = useState(year)
  const [untilMonth, setUntilMonth] = useState(12)
  if (untilYear < year) setUntilYear(year)
  const incomeQ = useQuery({ queryKey: qk.income(ws, year), queryFn: () => api.income(ws, year) })
  const currentSlip = incomeQ.data?.payslips.find((p) => p.month === month && p.person === personName)
  const lastYear = Math.max(...meta.years)
  // State adjusted while rendering when its source changes (instead of effects: no extra render pass).
  // The blocks keep the order the effects had, so on the first render the profile wins over the slip.
  const slipKey = `${currentSlip?.month}|${currentSlip?.person}|${currentSlip?.liquido}|${currentSlip?.recebido}`
  const [slipSeen, setSlipSeen] = useState<string | null>(null)
  if (slipSeen !== slipKey) {  // start from what the sheet has for this person/month
    setSlipSeen(slipKey)
    if (currentSlip) {
      setRecebido(currentSlip.recebido !== false)
      setNet(currentSlip.liquido != null ? String(currentSlip.liquido).replace('.', ',') : '')
      if (currentSlip.base) setGross(String(currentSlip.base).replace('.', ','))
      if (currentSlip.duodecimos != null) setDuodecimos(currentSlip.duodecimos)
      if (currentSlip.taxa_ss != null) setTaxaSs(String(Math.round(currentSlip.taxa_ss * 10000) / 100))
      setExtras(toRows(currentSlip.extra_items ?? []))
    }
  }

  const profiles = meta.workspace.settings.irs_profiles
  const [profileSeen, setProfileSeen] = useState<{ person: string; profiles: typeof profiles } | null>(null)
  if (!profileSeen || profileSeen.person !== personName || profileSeen.profiles !== profiles) {  // load the saved profile when switching person
    setProfileSeen({ person: personName, profiles })
    const p = profiles?.[personName]
    if (p) {
      setGross(p.gross ? String(p.gross) : '')
      setSituacao(p.situacao ?? situationOfTable(p.table)); setDeficiencia(p.deficiencia ?? ['IV', 'V', 'VI', 'VII'].includes(p.table ?? ''))
      setDependentes(p.dependentes); setDepDef(p.dependentes_deficiencia ?? 0); setConjDef(p.conjuge_deficiencia ?? false)
      setDuodecimos(p.duodecimos); setTaxaSs(String(p.taxa_ss * 100))
    }
  }

  // the situation in force this month (tab "Situação IRS") wins over the saved profile
  const sitQ = useQuery({ queryKey: qk.irsSituation(ws), queryFn: () => api.irsSituation(ws) })
  const inForce = sitQ.data ? situationAt(sitQ.data.entries, personName, year, month) : null
  const inForceKey = `${inForce?.year}|${inForce?.month}|${inForce?.person}|${sitQ.dataUpdatedAt}`
  const [inForceSeen, setInForceSeen] = useState<string | null>(null)
  if (inForceSeen !== inForceKey) {
    setInForceSeen(inForceKey)
    if (inForce) {
      setSituacao(inForce.situacao); setDeficiencia(inForce.deficiencia); setDependentes(inForce.dependentes)
      setDepDef(inForce.dependentes_deficiencia); setConjDef(inForce.conjuge_deficiencia)
    }
  }
  const situationEdited = !!inForce && (inForce.situacao !== situacao || inForce.dependentes !== dependentes || inForce.deficiencia !== deficiencia
    || inForce.dependentes_deficiencia !== Math.min(depDef, dependentes) || (situacao === 'casado_unico_titular' && inForce.conjuge_deficiencia !== conjDef))

  const tables = useQuery({ queryKey: qk.irsTables(ws), queryFn: () => api.irsTables(ws) })
  const period = tables.data ? periodFor(tables.data, year, month) : null
  const extraItems = fromRows(extras)
  const extraTotal = extraItems.reduce((a, x) => a + x.amount, 0)
  const table = resolveTable(situacao, dependentes, deficiencia)
  const irsOpts = { situacao, deficiencia, dependentes, dependentes_deficiencia: Math.min(depDef, dependentes),
    conjuge_deficiencia: situacao === 'casado_unico_titular' && conjDef }
  const simInput = useDebounced({ gross: num(gross), year, month, ...irsOpts, duodecimos, taxa_ss: (num(taxaSs) ?? 11) / 100, outros: extraTotal, ws })
  const sim = useQuery({
    queryKey: qk.simulate(simInput),
    queryFn: () => api.simulate(simInput),
    enabled: mode === 'bruto' && !!simInput.gross && simInput.gross > 0,
  })

  const scopeBody = { scope, until_year: scope === 'a_partir' && untilOn ? untilYear : undefined, until_month: scope === 'a_partir' && untilOn ? untilMonth : undefined }
  const m = useMutation({
    mutationFn: () => api.setSalary(ws, mode === 'liquido'
      ? { year, month, person_index: person, mode, net: num(net), recebido, ...scopeBody }
      : { year, month, person_index: person, mode, gross: num(gross), ...scopeBody, ...irsOpts,
          duodecimos, taxa_ss: (num(taxaSs) ?? 11) / 100, recebido, profile_person: personName,
          extras: extraItems, extras_all_months: scope === 'a_partir' && extrasAll }),
    onSuccess: (r) => {
      const n = (r.months as unknown[] | undefined)?.length ?? 1
      const when = n > 1 ? `de ${MONTH_SHORT[month - 1]} ${year} em diante (${n} meses)` : `${MONTH_SHORT[month - 1]} ${year}`
      onDone(`Vencimento de ${personName} ${when} gravado: líquido ${fmt.eur(mode === 'liquido' ? num(net) : r.irs?.liquido)}`, r)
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
        {!netOnly && (
          <Field label="Introduzir">
            <Segmented value={mode} onChange={setMode} options={[['bruto', 'Bruto (IRS Portugal)'], ['liquido', 'Só o líquido']]} />
          </Field>
        )}
      </div>

      <div className="current-slip">
        {incomeQ.isLoading ? 'A carregar o valor atual…' : currentSlip ? (
          <>Atual em {MONTH_SHORT[month - 1]} {year}: líquido <b>{fmt.eur(currentSlip.liquido)}</b>
            {currentSlip.base && !netOnly ? <> · bruto {fmt.eur(currentSlip.base)}</> : null}
            {currentSlip.taxa_irs != null ? <> · IRS {fmt.pct2(currentSlip.taxa_irs)}</> : null}
            {currentSlip.recebido === false ? <> · <span className="badge pending">por receber</span></> : null}</>
        ) : <>Sem vencimento registado para {personName} em {MONTH_SHORT[month - 1]} {year}.</>}
      </div>

      <div className="row-2">
        <Field label="Aplicar a">
          <Segmented value={scope} onChange={setScope} options={[['mes', 'Só este mês'], ['a_partir', 'Deste mês em diante']]} />
        </Field>
        {scope === 'a_partir' && (
          <Field label="Até" hint={untilOn ? undefined : `Até dezembro de ${lastYear} (último separador de Receitas).`}>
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
      {scope === 'a_partir' && <p className="hint">Escreve o mesmo vencimento em cada mês do intervalo nos separadores “Receitas” (o IRS é calculado mês a mês). O “Já recebido” só se aplica ao primeiro mês. As colunas “Salário base” do Sumário não são alteradas.</p>}

      {mode === 'liquido' ? (
        <Field label="Vencimento líquido (€)" hint="Substitui o “Vencimento líquido” na folha.">
          <input inputMode="decimal" value={net} onChange={(e) => setNet(e.target.value)} required autoFocus data-autofocus />
        </Field>
      ) : (
        <>
          <div className="row-2">
            <Field label="Vencimento base bruto (€)"><input inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} required autoFocus data-autofocus /></Field>
            <Field label="Situação familiar" hint={`Tabela ${table}${period?.tables[table] ? ` — ${period.tables[table].name}` : ''}${period ? ` · ${period.name}${period.factor ? ` · fator ${period.factor}` : ''}` : ''}`}>
              <select value={situacao} onChange={(e) => setSituacao(e.target.value as Situacao)}>
                {(Object.keys(SITUACOES) as Situacao[]).map((k) => <option key={k} value={k}>{SITUACOES[k]}</option>)}
              </select>
            </Field>
          </div>
          <div className="row-3">
            <Field label="Dependentes" hint={situacao === 'casado_dois_titulares' ? 'Cada titular abate a parcela por dependente.' : 'Abate à retenção por cada dependente; 3 ou mais baixa a taxa 1 p.p.'}>
              <input type="number" min={0} value={dependentes} onChange={(e) => setDependentes(Math.max(0, Number(e.target.value)))} />
            </Field>
            {dependentes > 0 ? (
              <Field label="Dependentes com deficiência" hint="Incapacidade ≥ 60%.">
                <input type="number" min={0} max={dependentes} value={Math.min(depDef, dependentes)} onChange={(e) => setDepDef(Math.max(0, Number(e.target.value)))} />
              </Field>
            ) : <div />}
            <Field label="Taxa SS (%)"><input inputMode="decimal" value={taxaSs} onChange={(e) => setTaxaSs(e.target.value)} /></Field>
          </div>
          <div className="checks">
            <label><input type="checkbox" checked={deficiencia} onChange={(e) => setDeficiencia(e.target.checked)} /> Titular com deficiência (≥ 60%)</label>
            {situacao === 'casado_unico_titular' && <label><input type="checkbox" checked={conjDef} onChange={(e) => setConjDef(e.target.checked)} /> Cônjuge com deficiência (≥ 60%) sem rendimentos A/H</label>}
            <label><input type="checkbox" checked={duodecimos} onChange={(e) => setDuodecimos(e.target.checked)} /> Subsídios em duodécimos</label>
          </div>
          <p className={situationEdited ? 'hint warn' : 'hint'}>
            {inForce
              ? situationEdited
                ? <>Situação diferente da registada para {MONTH_SHORT[month - 1]} {year}: ao gravar fica registada uma alteração a partir deste mês (separador “Situação IRS”).</>
                : <>Situação em vigor desde {MONTH_SHORT[inForce.month - 1]} {inForce.year} (separador “Situação IRS”). Cada mês usa a situação registada para esse mês.</>
              : <>Sem situação registada para {personName}: ao gravar fica registada a partir deste mês.</>}
          </p>
          <Field label="Valores extra no vencimento" hint="Subsídio de refeição, prémios, acertos… (valores líquidos, negativo para descontos). Somam ao líquido e ficam com a descrição na fórmula da folha.">
            <ExtrasList rows={extras} onChange={setExtras} />
          </Field>
          {scope === 'a_partir' && extraItems.length > 0 && (
            <div className="checks"><label><input type="checkbox" checked={extrasAll} onChange={(e) => setExtrasAll(e.target.checked)} /> Repetir os valores extra em todos os meses do intervalo (senão só em {MONTH_SHORT[month - 1]}; os outros meses mantêm os seus)</label></div>
          )}
          {sim.data && (
            <div className="sim">
              <div><span>Taxa</span><b>{fmt.pct2(sim.data.taxa)}</b></div>
              <div><span>Retenção IRS</span><b>−{fmt.eur(sim.data.retencao)}</b></div>
              <div><span>Segurança Social</span><b>−{fmt.eur(sim.data.seguranca_social)}</b></div>
              {extraTotal !== 0 && <div><span>Extras</span><b>{extraTotal > 0 ? '+' : '−'}{fmt.eur(Math.abs(extraTotal))}</b></div>}
              <div className="net"><span>Líquido</span><b>{fmt.eur(sim.data.liquido)}</b></div>
              {sim.data.notes.map((n) => <p key={n} className="hint">{n}</p>)}
            </div>
          )}
          <ErrorText error={sim.error} />
          <p className="hint">Grava na folha o bruto, a taxa, a retenção, a SS e os duodécimos desse mês, e o líquido como fórmula. As opções ficam guardadas para {personName}.</p>
        </>
      )}
      <div className="checks"><label><input type="checkbox" checked={recebido} onChange={(e) => setRecebido(e.target.checked)} /> Já recebido{scope === 'a_partir' ? ` (${MONTH_SHORT[month - 1]} ${year})` : ''}</label></div>
      <ErrorText error={m.error} />
      <div className="form-actions">
        <button type="submit" className="primary" disabled={m.isPending || (mode === 'liquido' ? !num(net) : !sim.data)}>{m.isPending ? 'A gravar…' : 'Gravar vencimento'}</button>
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
        <Field label="Valor (€)" hint="Negativo para acertos."><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus data-autofocus /></Field>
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
