import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, SERIES } from './api'
import { qk } from './queryKeys'
import { ColorPick } from './colors'
import { usePalette } from './colorsContext'
import { useConfirm } from './primitives/confirmContext'
import { formatDecimal, parseDecimal } from './primitives/number'
import { ErrorText } from './ui'

/** People with income (one column per person in each 'Receitas AA' month). */
export function PeopleSettings({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const ask = useConfirm()
  const q = useQuery({ queryKey: qk.people(ws), queryFn: () => api.people(ws) })
  const [editing, setEditing] = useState<string | null>(null)  // '' = new
  const [name, setName] = useState('')
  const m = useMutation({
    mutationFn: async (f: () => Promise<unknown>) => f(),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); await qc.invalidateQueries({ queryKey: qk.workspaces() }); setEditing(null) },
  })
  const go = (f: () => Promise<unknown>, msg: string) => m.mutate(async () => { await f(); onDone(msg) })
  const people = q.data?.people ?? []
  return (
    <section className="card span-6">
      <div className="card-head">
        <div>
          <h2>Pessoas</h2>
          <p className="hint">Titulares de vencimento. Adicionar insere uma coluna em cada mês de todos os separadores “Receitas AA” (só nas linhas do recibo). Remover apaga essa coluna e os valores dessa pessoa.</p>
        </div>
        <button onClick={() => { setEditing(''); setName('') }}>+ Pessoa</button>
      </div>
      {editing === '' && (
        <form className="inline-edit" onSubmit={(e) => { e.preventDefault(); go(() => api.addPerson(ws, name), `“${name}” adicionada aos separadores de receitas`) }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome" aria-label="Nome da pessoa" autoFocus />
          <button type="submit" className="primary" disabled={!name.trim() || m.isPending}>{m.isPending ? 'A inserir…' : 'Adicionar'}</button>
          <button type="button" onClick={() => setEditing(null)}>Cancelar</button>
        </form>
      )}
      <ul className="settings-list">
        {people.map((p, i) => (
          <li key={p}>
            {editing === p ? (
              <form className="inline-edit" onSubmit={(e) => { e.preventDefault(); go(() => api.renamePerson(ws, p, name), `«${p}» passou a «${name}»`) }}>
                <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Novo nome" autoFocus />
                <button type="submit" className="primary" disabled={!name.trim() || m.isPending}>Guardar</button>
                <button type="button" onClick={() => setEditing(null)}>Cancelar</button>
              </form>
            ) : (
              <>
                <span className="settings-item"><ColorPick ws={ws} kind="people" name={p} fallback={SERIES[i]} /><b>{p}</b></span>
                <span className="actions">
                  <button className="link" onClick={() => { setEditing(p); setName(p) }}>Renomear</button>
                  <button className="link danger" disabled={people.length < 2 || m.isPending}
                    onClick={async () => {
                      if (await ask({
                        title: `Apagar «${p}»?`,
                        body: `Os vencimentos de ${p} em todos os anos deixam de contar.`,
                        confirmLabel: `Apagar ${p}`, tone: 'danger',
                      })) go(() => api.removePerson(ws, p), `Pessoa «${p}» apagada`)
                    }}>Apagar</button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      {m.isPending && <p className="hint">A reorganizar as colunas e a recalcular a folha…</p>}
      <ErrorText error={m.error || q.error} />
    </section>
  )
}

/** Every colour in one place. Saved per workspace (not in the xlsx). */
export function ColorsSettings({ ws, years, defaultYear }: { ws: string; years: number[]; defaultYear: number }) {
  const palette = usePalette()
  const cats = useQuery({ queryKey: qk.categories(ws), queryFn: () => api.categories(ws) })
  const people = useQuery({ queryKey: qk.people(ws), queryFn: () => api.people(ws) })
  const acc = useQuery({ queryKey: qk.accounts(ws), queryFn: () => api.accounts(ws) })
  const tempYears = years.filter((y) => String(y) in (cats.data?.temporary ?? {}))
  const [year, setYear] = useState(tempYears.includes(defaultYear) ? defaultYear : tempYears.at(-1) ?? defaultYear)
  const groups = (cats.data?.groups ?? []).filter((g) => g.name)
  const temps = cats.data?.temporary[String(year)] ?? []
  const chip = (kind: Parameters<typeof ColorPick>[0]['kind'], name: string, fallback: string, sub?: string) => (
    <li key={`${kind}-${name}`}><ColorPick ws={ws} kind={kind} name={name} fallback={fallback} />{name}{sub && <small> {sub}</small>}</li>
  )
  return (
    <section className="card span-12">
      <h2>Cores</h2>
      <p className="hint">Clica no quadrado para escolher a cor; ↺ volta à cor por omissão. As categorias de cada grupo usam a cor do grupo. Guardadas no workspace (não no ficheiro) e mantidas ao renomear.</p>
      <div className="colors-grid">
        <div>
          <h3>Grupos de despesa</h3>
          <ul className="color-chips">{groups.map((g) => chip('groups', g.name, palette.groupDefault(g.name), `· ${g.categories.length}`))}</ul>
        </div>
        <div>
          <h3>
            Despesas temporárias{' '}
            <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Ano das temporárias">
              {tempYears.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </h3>
          <ul className="color-chips">{temps.map((t) => chip('temporary', t, palette.tempDefault(year, t)))}</ul>
          {!temps.length && <p className="hint">Sem categorias temporárias em {year}.</p>}
        </div>
        <div>
          <h3>Pessoas</h3>
          <ul className="color-chips">{(people.data?.people ?? []).map((p, i) => chip('people', p, SERIES[i % SERIES.length]))}</ul>
        </div>
        <div>
          <h3>Tipos de conta</h3>
          <ul className="color-chips">{(acc.data?.types ?? []).map((t, i) => chip('types', t.name, SERIES[i % SERIES.length]))}</ul>
        </div>
        <div>
          <h3>Contas</h3>
          <ul className="color-chips">{(acc.data?.accounts ?? []).map((a, i) => chip('accounts', a.name, SERIES[i % SERIES.length]))}</ul>
        </div>
      </div>
    </section>
  )
}

/** Definições › Contas: the Disponível's limit (#216; Configurações A5). Above it, the overview's «Disponível agora»
 *  warns that the money can go to savings; the app never moves it. The current format has no automatic transfer
 *  (ADR-0007): an old workbook is converted once by the migration script, never here. */
export function AvailableLimitSettings({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: qk.savingsRule(ws), queryFn: () => api.savingsRule(ws) })
  const [text, setText] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: (limit: number | null) => api.setAvailableLimit(ws, limit),
    onSuccess: async (_, limit) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      setText(null)
      onDone(limit == null ? 'Limite do Disponível retirado.' : 'Limite do Disponível guardado.')
    },
  })
  if (q.isLoading) return <section className="card span-12"><div className="empty">A carregar…</div></section>
  const d = q.data
  if (!d) return <section className="card span-12"><ErrorText error={q.error} /></section>
  if (!d.configurable) return null
  // shown as «6 000,00»; typed as «1 234,50», «1.234,50» or «1234,5» (the shared pt-PT parser)
  const value = text ?? (d.limit == null ? '' : formatDecimal(d.limit))
  const read = parseDecimal(value, { allowNegative: false })
  const parsed = read.ok ? read.value : null
  const valid = read.ok && (parsed == null || parsed > 0)
  return (
    <section className="card span-12" aria-labelledby="available-limit-title">
      <h2 id="available-limit-title">Limite do Disponível</h2>
      <p className="hint">Quando o Disponível passar deste valor, a Visão geral avisa-te de que podes passar o resto para a poupança. Sem limite, não há aviso.</p>
      <form className="inline-edit rule-form" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(parsed) }}>
        <label className="check-inline">Limite
          <input inputMode="decimal" autoComplete="off" value={value} onChange={(e) => setText(e.target.value)} /> <span aria-hidden>€</span>
        </label>
        <button type="submit" className="primary" disabled={text == null || !valid || save.isPending}>{save.isPending ? 'A guardar…' : 'Guardar limite'}</button>
      </form>
      {!valid && <p className="hint" role="alert">Escreve um valor acima de 0, ou deixa vazio para não teres aviso.</p>}
      <ErrorText error={save.error} />
    </section>
  )
}

/** How many years after this one the app shows (P0-2, #49). A year is only added to the file when something is
 *  recorded in it; years of the file after the horizon are hidden, never deleted. */
export function YearHorizonSettings({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: qk.meta(ws), queryFn: () => api.meta(ws) })
  const [text, setText] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: (b: { years: number; until: number }) => api.setYearHorizon(ws, b.years),
    onSuccess: async (_, b) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      setText(null)
      onDone(`Passas a ver os anos até ${b.until}.`)
    },
  })
  if (q.isLoading) return <section className="card span-12"><div className="empty">A carregar…</div></section>
  const meta = q.data
  if (!meta) return <section className="card span-12"><ErrorText error={q.error} /></section>
  const thisYear = Number(meta.today.slice(0, 4))
  const value = text ?? String(meta.year_horizon)
  const years = /^\d{1,2}$/.test(value.trim()) ? Number(value.trim()) : NaN
  const valid = Number.isInteger(years) && years >= 0 && years <= 50
  return (
    <section className="card span-12" aria-labelledby="year-horizon-title">
      <h2 id="year-horizon-title">Anos futuros</h2>
      <p className="hint">Mostra os próximos anos para poderes planear e registar valores com antecedência. Um ano só passa a ocupar espaço no ficheiro quando registas alguma coisa nele ou num ano a seguir.</p>
      <form className="inline-edit rule-form" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate({ years, until: thisYear + years }) }}>
        <label className="check-inline">Anos depois de {thisYear}
          <input inputMode="numeric" value={value} onChange={(e) => setText(e.target.value)} aria-describedby="year-horizon-until" />
        </label>
        <button type="submit" className="primary" disabled={text == null || !valid || save.isPending}>{save.isPending ? 'A guardar…' : 'Guardar'}</button>
      </form>
      {valid
        ? <p className="hint" id="year-horizon-until">Vês os anos até {thisYear + years}.</p>
        : <p className="hint" id="year-horizon-until" role="alert">Escreve um número de 0 a 50.</p>}
      {meta.hidden_years.length > 0 && (
        <p className="hint">O ficheiro tem anos depois deste limite ({meta.hidden_years.join(', ')}). Ficam escondidos, mas não são apagados.</p>
      )}
      <ErrorText error={save.error} />
    </section>
  )
}
