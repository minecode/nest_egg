import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, fmt, MONTH_SHORT, SERIES } from './api'
import { qk } from './queryKeys'
import { ColorPick } from './colors'
import { usePalette } from './colorsContext'
import { useConfirm } from './primitives/confirmContext'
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
              <form className="inline-edit" style={{ flex: 1 }} onSubmit={(e) => { e.preventDefault(); go(() => api.renamePerson(ws, p, name), `«${p}» passou a «${name}»`) }}>
                <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Novo nome" autoFocus />
                <button type="submit" className="primary" disabled={!name.trim() || m.isPending}>Guardar</button>
                <button type="button" onClick={() => setEditing(null)}>Cancelar</button>
              </form>
            ) : (
              <>
                <span><ColorPick ws={ws} kind="people" name={p} fallback={SERIES[i]} /><b>{p}</b></span>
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
          {acc.data?.enabled ? <ul className="color-chips">{acc.data.types.map((t, i) => chip('types', t.name, SERIES[i % SERIES.length]))}</ul>
            : <p className="hint">Ativa as contas para configurar.</p>}
        </div>
        <div>
          <h3>Contas</h3>
          {acc.data?.enabled ? <ul className="color-chips">{acc.data.accounts.map((a, i) => chip('accounts', a.name, SERIES[i % SERIES.length]))}</ul>
            : <p className="hint">Ativa as contas para configurar.</p>}
        </div>
      </div>
    </section>
  )
}

/** Configurações A5/B5: the automatic transfer to savings, for the projection. */
export function SavingsRuleSettings({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: qk.savingsRule(ws), queryFn: () => api.savingsRule(ws) })
  const [form, setForm] = useState<{ threshold: string; amount: string; active: boolean } | null>(null)
  const [account, setAccount] = useState<string | null>(null)
  const after = async (msg: string) => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); setForm(null); onDone(msg) }
  const save = useMutation({
    mutationFn: (b: { threshold: number; amount: number; active: boolean }) => api.updateSavingsRule(ws, b),
    onSuccess: () => after('Regra da poupança atualizada (Configurações A5/B5/C5) — a projeção foi recalculada'),
  })
  const migrate = useMutation({
    mutationFn: (a: string) => api.savingsRuleFutureOnly(ws, a),
    onSuccess: (r, a) => after(`${r.moved.length} transferência(s) automática(s) passadas gravadas como reforços de “${a}”; a regra aplica-se agora só a meses futuros`),
  })
  if (q.isLoading) return <section className="card span-12"><div className="empty">A carregar…</div></section>
  const d = q.data
  if (!d) return <section className="card span-12"><ErrorText error={q.error} /></section>
  if (!d.present) return null
  const f = form ?? { threshold: String(d.threshold), amount: String(d.amount), active: d.active }
  const num = (t: string) => Number(t.replace(/\s|€/g, '').replace(',', '.'))
  const valid = Number.isFinite(num(f.threshold)) && Number.isFinite(num(f.amount)) && num(f.threshold) >= 0 && num(f.amount) >= 0
  const target = account ?? d.savings_accounts.find((a) => /poupan/i.test(a)) ?? d.savings_accounts[0] ?? ''
  const pastTotal = d.past_transfers.reduce((s, t) => s + t.amount, 0)
  const ym = (t: { year: number; month: number }) => `${MONTH_SHORT[t.month - 1]} ${t.year}`
  return (
    <section className="card span-12">
      <h2>Regra automática da poupança</h2>
      <p className="hint">
        Na projeção do Sumário, quando o Disponível do mês anterior chega ao limiar, o valor indicado passa para a Poupança nesse mês.
        Fica no separador “Configurações” (A5, B5 e C5 = ativa). {d.future_only ? 'Aplica-se só a meses futuros: o que já aconteceu está registado como reforços nas contas.' : ''}
      </p>
      <form className="inline-edit rule-form" onSubmit={(e) => { e.preventDefault(); save.mutate({ threshold: num(f.threshold), amount: num(f.amount), active: f.active }) }}>
        <label className="check-inline">Quando o Disponível ≥
          <input inputMode="decimal" value={f.threshold} onChange={(e) => setForm({ ...f, threshold: e.target.value })} aria-label="Limiar" style={{ width: 110 }} /> €
        </label>
        <label className="check-inline">transferir
          <input inputMode="decimal" value={f.amount} onChange={(e) => setForm({ ...f, amount: e.target.value })} aria-label="Valor a transferir" style={{ width: 110 }} /> € para a poupança
        </label>
        <label className="check-inline"><input type="checkbox" checked={f.active} onChange={(e) => setForm({ ...f, active: e.target.checked })} /> ativa</label>
        <button type="submit" className="primary" disabled={!form || !valid || save.isPending}>{save.isPending ? 'A gravar…' : 'Guardar'}</button>
      </form>
      <p className="hint" style={{ marginTop: 8 }}>
        {d.active
          ? d.future_count ? <>Próximas transferências previstas: {d.next_transfers.map(ym).join(', ')}{d.future_count > d.next_transfers.length ? ` … (${d.future_count} até ao fim do Sumário)` : ''}.</> : 'Nenhuma transferência prevista com estes valores.'
          : 'Regra desligada: a projeção não faz transferências automáticas.'}
      </p>
      {!d.future_only && d.past_transfers.length > 0 && (
        <div className="notice" style={{ marginTop: 12 }}>
          <p style={{ margin: '0 0 8px' }}>
            A regra também se aplica a meses que já passaram: {d.past_transfers.map((t) => `${fmt.eur(t.amount)} em ${ym(t)}`).join(', ')}.
            Essas transferências estão na Poupança do Sumário mas em nenhuma conta, por isso as contas somam {fmt.eur(pastTotal)} a menos.
            Grava-as como reforços de uma conta poupança e limita a regra ao futuro (o Sumário não muda).
          </p>
          {d.accounts_enabled ? (
            <div className="inline">
              <select value={target} onChange={(e) => setAccount(e.target.value)} aria-label="Conta poupança de destino">
                {d.savings_accounts.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
              <button className="primary" disabled={!target || migrate.isPending} onClick={() => migrate.mutate(target)}>
                {migrate.isPending ? 'A gravar…' : `Gravar em ${target} e aplicar só ao futuro`}
              </button>
            </div>
          ) : <span>Ativa as contas primeiro (secção Contas).</span>}
        </div>
      )}
      <ErrorText error={save.error || migrate.error} />
    </section>
  )
}
