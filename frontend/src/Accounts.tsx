import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useMemo, useState } from 'react'
import { api, fmt, MONTH_SHORT, SERIES, type Accounts, type Bucket } from './api'
import { qk } from './queryKeys'
import { Donut } from './charts'
import { ColorPick } from './colors'
import { useColor } from './colorsContext'
import { AccountsEvolution, Liquidations } from './AccountsExtra'
import { useConfirm } from './primitives/confirmContext'
import { ErrorText } from './ui'

const BUCKET_HINT: Record<Bucket, string> = {
  Investimento: 'coluna “Investimento” do Sumário',
  'Poupança': 'coluna “Poupança” do Sumário',
  'Outras contas': 'coluna “Outras contas” do Sumário',
}

function parse(text: string): number | null {
  const t = text.trim()
  if (!t) return 0
  const n = Number(t.replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Activate accounts: explains what changes in the file, then migrates. */
export function EnableAccounts({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const m = useMutation({
    mutationFn: () => api.enableAccounts(ws),
    onSuccess: async (r) => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); onDone(`Contas ativadas · ${r.recalculated} fórmulas recalculadas`) },
  })
  return (
    <div className="notice" style={{ display: 'flex', gap: 16, alignItems: 'center', justifyContent: 'space-between' }}>
      <span>
        Hoje tudo o que está fora da conta principal entra no Sumário como “Investimento” e “Poupança”. Ativar as contas cria os separadores
        “Tipos de conta”, “Contas” e “Movimentos contas”, passa os reforços/juros já escritos para movimentos (investimento → Trade Republic,
        poupança → conta “Poupança”) e põe o Sumário a somá-los. Os valores do Sumário não mudam. Dá para desfazer.
      </span>
      <button className="primary" onClick={() => m.mutate()} disabled={m.isPending}>{m.isPending ? 'A migrar…' : 'Ativar contas'}</button>
      <ErrorText error={m.error} />
    </div>
  )
}

type Edit = { reforco?: string; rendimento?: string }

export function AccountsPage({ ws, year, onDone }: { ws: string; year: number; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const color = useColor()
  const q = useQuery({ queryKey: qk.accounts(ws), queryFn: () => api.accounts(ws) })
  // the note on the old automatic transfer only while it is still on (#216 review)
  const rule = useQuery({ queryKey: qk.savingsRule(ws), queryFn: () => api.savingsRule(ws) })
  const [edits, setEdits] = useState<Record<string, Edit>>({})  // `${account}|${month}`
  const [showInactive, setShowInactive] = useState(false)
  const save = useMutation({
    mutationFn: (items: Parameters<typeof api.setMovements>[1]) => api.setMovements(ws, items),
    onSuccess: async (r, items) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      setEdits({})
      onDone(`${items.length} movimento(s) gravados em “Movimentos contas” · ${r.recalculated} fórmulas recalculadas`)
    },
  })
  const d = q.data
  const cells = useMemo(() => {
    const out: Record<string, { reforco: number; rendimento: number; liquidacao: number; saldo: number }> = {}
    if (!d) return out
    for (const [acc, pts] of Object.entries(d.balances)) for (const p of pts) if (p.year === year) out[`${acc}|${p.month}`] = p
    return out
  }, [d, year])
  if (q.isLoading) return <div className="empty">A carregar…</div>
  if (q.error) return <div className="notice">{String((q.error as Error).message)}</div>
  if (!d!.enabled) return (
    <div className="grid">
      <div className="span-12"><EnableAccounts ws={ws} onDone={onDone} /></div>
    </div>
  )
  const acc = d as Accounts
  const today = new Date(acc.today)
  const isFuture = (m: number) => year > today.getFullYear() || (year === today.getFullYear() && m > today.getMonth() + 1)
  const months = Array.from({ length: 12 }, (_, i) => i + 1)
  const list = acc.accounts.filter((a) => showInactive || a.active)
  const buckets = acc.buckets.filter((b) => list.some((a) => a.bucket === b))
  const dirty = Object.entries(edits).filter(([, e]) => e.reforco !== undefined || e.rendimento !== undefined)
  const invalid = dirty.some(([, e]) => (e.reforco !== undefined && parse(e.reforco) == null) || (e.rendimento !== undefined && parse(e.rendimento) == null))
  const main = acc.main.filter((p) => p.year === year)
  const setEdit = (key: string, field: keyof Edit, v: string) => setEdits((all) => ({ ...all, [key]: { ...all[key], [field]: v } }))
  const submit = () => save.mutate(dirty.map(([key, e]) => {
    const [account, month] = key.split('|')
    return {
      year, month: Number(month), account,
      ...(e.reforco !== undefined ? { reforco: parse(e.reforco)! } : {}),
      ...(e.rendimento !== undefined ? { rendimento: parse(e.rendimento)! } : {}),
    }
  }))

  const input = (a: string, m: number, field: keyof Edit) => {
    const key = `${a}|${m}`
    const cur = cells[key]?.[field] ?? 0
    const e = edits[key]?.[field]
    return (
      <td key={m} className={`${e !== undefined ? 'dirty' : ''} ${isFuture(m) ? 'future' : ''}`}>
        <input inputMode="decimal" aria-label={`${field === 'reforco' ? 'Reforço' : 'Rendimento'} ${a} ${MONTH_SHORT[m - 1]}`}
          value={e ?? (cur ? String(cur).replace('.', ',') : '')} placeholder="0"
          onChange={(ev) => setEdit(key, field, ev.target.value)} />
      </td>
    )
  }

  return (
    <div className="grid">
      <Balances acc={acc} />
      <AccountsEvolution acc={acc} year={year} />
      <Liquidations acc={acc} ws={ws} year={year} onDone={onDone} />
      <section className="card span-12">
        <div className="card-head">
          <div>
            <h2>Movimentos — {year}</h2>
            <p className="hint">
              Reforço = dinheiro que sai da conta principal para a conta (negativo para levantar). Rendimento = juros, dividendos ou valorização do mês
              (negativo para perdas). Cada célula é uma linha do separador “Movimentos contas”; o Sumário soma-as por tipo de conta.
              Tipos e contas configuram-se nas Definições.
            </p>
          </div>
          <div className="inline">
            <label className="check-inline"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> inativas</label>
            <button onClick={() => setEdits({})} disabled={!dirty.length || save.isPending}>Descartar</button>
            <button className="primary" onClick={submit} disabled={!dirty.length || invalid || save.isPending}>
              {save.isPending ? 'A gravar…' : `Gravar${dirty.length ? ` (${dirty.length})` : ''}`}
            </button>
          </div>
        </div>
        <ErrorText error={save.error || (invalid ? new Error('Há valores inválidos') : null)} />
        <div className="table-wrap">
          <table className="acc-grid">
            <thead>
              <tr><th>Conta</th><th />{months.map((m) => <th key={m} className={isFuture(m) ? 'future' : ''}>{MONTH_SHORT[m - 1]}</th>)}<th>Total</th></tr>
            </thead>
            <tbody>
              <tr className="bucket"><td colSpan={15}>Conta principal</td></tr>
              <tr>
                <td>Disponível</td><td className="sub">saldo</td>
                {months.map((m) => { const p = main.find((x) => x.month === m); return <td key={m} className={p?.is_future ? 'future' : ''}>{fmt.eur(p?.saldo)}</td> })}
                <td />
              </tr>
              {buckets.map((b) => (
                <Fragment key={b}>
                  <tr className="bucket"><td colSpan={15}>{b} <small style={{ textTransform: 'none', fontWeight: 400 }}>→ {BUCKET_HINT[b]}</small></td></tr>
                  {list.filter((a) => a.bucket === b).map((a) => {
                    const i = acc.accounts.indexOf(a)
                    const tot = (f: 'reforco' | 'rendimento' | 'liquidacao') => months.reduce((s, m) => s + (cells[`${a.name}|${m}`]?.[f] ?? 0), 0)
                    const liq = months.some((m) => cells[`${a.name}|${m}`]?.liquidacao)
                    return (
                      <Fragment key={a.name}>
                        <tr>
                          <td rowSpan={liq ? 4 : 3} style={{ verticalAlign: 'top' }}>
                            <i className="swatch" style={{ background: color('accounts', a.name, SERIES[i % SERIES.length]), marginRight: 6 }} />{a.name}
                            <div className="hint">{a.type}{a.active ? '' : ' · inativa'}</div>
                          </td>
                          <td className="sub">reforço</td>{months.map((m) => input(a.name, m, 'reforco'))}<td>{fmt.eur(tot('reforco'))}</td>
                        </tr>
                        <tr><td className="sub">rendimento</td>{months.map((m) => input(a.name, m, 'rendimento'))}<td>{fmt.eur(tot('rendimento'))}</td></tr>
                        {liq && (
                          <tr className="liq-row">
                            <td className="sub" title="Liquidações e transferências: geridas em “Liquidar valor”">liquidação</td>
                            {months.map((m) => { const v = cells[`${a.name}|${m}`]?.liquidacao ?? 0; return <td key={m} className={v < 0 ? 'neg' : ''}>{v ? fmt.eur(v) : ''}</td> })}
                            <td>{fmt.eur(tot('liquidacao'))}</td>
                          </tr>
                        )}
                        <tr>
                          <td className="sub">saldo</td>
                          {months.map((m) => <td key={m} className={isFuture(m) ? 'future' : ''}>{fmt.eur(cells[`${a.name}|${m}`]?.saldo)}</td>)}
                          <td />
                        </tr>
                      </Fragment>
                    )
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint" style={{ marginTop: 10 }}>
          O saldo de cada conta = saldo inicial + reforços + rendimentos − liquidações, acumulados.
          {rule.data?.legacy && <> Enquanto a passagem automática para a poupança estiver ligada (Definições › Contas), o que ela passa conta para a Poupança mas não aparece aqui.</>}
        </p>
      </section>
    </div>
  )
}

/** Settings: account types (with the Sumário bucket) and accounts. */
export function AccountsSettings({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: qk.accounts(ws), queryFn: () => api.accounts(ws) })
  const [typeForm, setTypeForm] = useState<{ old?: string; name: string; bucket: Bucket } | null>(null)
  const [accForm, setAccForm] = useState<{ old?: string; name: string; type: string; initial: string; note: string } | null>(null)
  const run = useMutation({
    mutationFn: async (f: () => Promise<unknown>) => f(),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); setTypeForm(null); setAccForm(null) },
  })
  const go = (f: () => Promise<unknown>, msg: string) => run.mutate(async () => { await f(); onDone(msg) })
  const ask = useConfirm()
  if (q.isLoading) return <section className="card span-12"><div className="empty">A carregar…</div></section>
  const d = q.data
  if (!d) return <section className="card span-12"><ErrorText error={q.error} /></section>
  if (!d.enabled) return <section className="card span-12"><h2>Contas</h2><EnableAccounts ws={ws} onDone={onDone} /></section>
  return (
    <>
      <section className="card span-5">
        <div className="card-head">
          <div>
            <h2>Tipos de conta</h2>
            <p className="hint">Cada tipo agrega numa coluna do Sumário: Investimento, Poupança ou Outras contas. Separador “Tipos de conta”.</p>
          </div>
          <button onClick={() => setTypeForm({ name: '', bucket: 'Investimento' })}>+ Tipo</button>
        </div>
        {typeForm && (
          <form className="inline-edit" onSubmit={(e) => {
            e.preventDefault()
            const f = typeForm
            go(() => f.old ? api.updateAccountType(ws, { old: f.old, name: f.name, bucket: f.bucket }) : api.addAccountType(ws, { name: f.name, bucket: f.bucket }),
              f.old ? `Tipo “${f.old}” atualizado` : `Tipo “${f.name}” criado`)
          }}>
            <input value={typeForm.name} onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })} placeholder="ex.: PPR" aria-label="Nome do tipo" autoFocus />
            <select value={typeForm.bucket} onChange={(e) => setTypeForm({ ...typeForm, bucket: e.target.value as Bucket })} aria-label="Agrega em">
              {d.buckets.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            <button type="submit" className="primary" disabled={!typeForm.name.trim() || run.isPending}>Guardar</button>
            <button type="button" onClick={() => setTypeForm(null)}>Cancelar</button>
          </form>
        )}
        <ul className="settings-list">
          {d.types.map((t) => (
            <li key={t.name}>
              <span><ColorPick ws={ws} kind="types" name={t.name} fallback={SERIES[d.types.indexOf(t) % SERIES.length]} /><b>{t.name}</b> <span className="hint">→ {t.bucket || '?'} · {d.accounts.filter((a) => a.type === t.name).length} conta(s)</span></span>
              <span className="actions">
                <button className="link" onClick={() => setTypeForm({ old: t.name, name: t.name, bucket: (t.bucket || 'Investimento') as Bucket })}>Editar</button>
                <button className="link danger" onClick={async () => {
                  if (await ask({ title: `Apagar o tipo «${t.name}»?`, confirmLabel: 'Apagar tipo', tone: 'danger' })) go(() => api.deleteAccountType(ws, t.name), `Tipo «${t.name}» apagado`)
                }}>Apagar</button>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className="card span-7">
        <div className="card-head">
          <div>
            <h2>Contas</h2>
            <p className="hint">A conta principal é o “Disponível” do Sumário e não aparece aqui. Renomear atualiza os movimentos; remover apaga os movimentos dessa conta.</p>
          </div>
          <button onClick={() => setAccForm({ name: '', type: d.types[0]?.name ?? '', initial: '', note: '' })} disabled={!d.types.length}>+ Conta</button>
        </div>
        {accForm && (
          <form className="inline-edit" onSubmit={(e) => {
            e.preventDefault()
            const f = accForm
            const initial = parse(f.initial) ?? 0
            go(() => f.old
              ? api.updateAccount(ws, { old: f.old, name: f.name, type: f.type, initial, note: f.note })
              : api.addAccount(ws, { name: f.name, type: f.type, initial, note: f.note || undefined }),
            f.old ? `Conta “${f.old}” atualizada` : `Conta “${f.name}” criada`)
          }}>
            <input value={accForm.name} onChange={(e) => setAccForm({ ...accForm, name: e.target.value })} placeholder="Nome (ex.: XTB)" aria-label="Nome da conta" autoFocus />
            <select value={accForm.type} onChange={(e) => setAccForm({ ...accForm, type: e.target.value })} aria-label="Tipo">
              {d.types.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
            </select>
            <input value={accForm.initial} onChange={(e) => setAccForm({ ...accForm, initial: e.target.value })} placeholder="Saldo inicial" aria-label="Saldo inicial" inputMode="decimal" style={{ width: 120 }} />
            <input value={accForm.note} onChange={(e) => setAccForm({ ...accForm, note: e.target.value })} placeholder="Nota" aria-label="Nota" />
            <button type="submit" className="primary" disabled={!accForm.name.trim() || !accForm.type || run.isPending}>Guardar</button>
            <button type="button" onClick={() => setAccForm(null)}>Cancelar</button>
          </form>
        )}
        <ul className="settings-list">
          {d.accounts.map((a, i) => (
            <li key={a.name}>
              <span>
                <ColorPick ws={ws} kind="accounts" name={a.name} fallback={SERIES[i % SERIES.length]} />
                <b>{a.name}</b> <span className="hint">{a.type} → {a.bucket || '?'} · inicial {fmt.eur(a.initial)}{a.note ? ` · ${a.note}` : ''}</span>
                {!a.active && <span className="badge" style={{ marginLeft: 6 }}>inativa</span>}
              </span>
              <span className="actions">
                <button className="link" onClick={() => setAccForm({ old: a.name, name: a.name, type: a.type, initial: String(a.initial).replace('.', ','), note: a.note ?? '' })}>Editar</button>
                <button className="link" onClick={() => go(() => api.updateAccount(ws, { old: a.name, active: !a.active }), `Conta «${a.name}» ${a.active ? 'desativada' : 'ativada'}`)}>{a.active ? 'Desativar' : 'Ativar'}</button>
                <button className="link danger" onClick={async () => {
                  if (await ask({ title: `Apagar a conta «${a.name}»?`, body: 'Os movimentos desta conta também são apagados e deixam de contar no património.', confirmLabel: 'Apagar conta', tone: 'danger' })) go(() => api.deleteAccount(ws, a.name), `Conta «${a.name}» apagada`)
                }}>Apagar</button>
              </span>
            </li>
          ))}
        </ul>
        <ErrorText error={run.error} />
      </section>
    </>
  )
}

/** How much is in each account today (last month that is not in the future), and since when it grew. */
function Balances({ acc }: { acc: Accounts }) {
  const color = useColor()
  const today = new Date(acc.today)
  const ty = today.getFullYear(), tm = today.getMonth() + 1
  const at = <T extends { year: number; month: number }>(pts: T[]): T | undefined => [...pts].reverse().find((p) => p.year < ty || (p.year === ty && p.month <= tm))
  const main = at(acc.main)
  const cards = acc.accounts.filter((a) => a.active || (at(acc.balances[a.name] ?? [])?.saldo ?? 0) !== 0).map((a) => {
    const i = acc.accounts.indexOf(a)
    const pts = acc.balances[a.name] ?? []
    const now = at(pts)
    const mv = acc.movements.filter((m) => m.account === a.name && (m.year < ty || (m.year === ty && m.month <= tm)))
    const sum = (f: 'reforco' | 'rendimento', y?: number) => mv.filter((m) => !m.kind && (y == null || m.year === y)).reduce((s, m) => s + m[f], 0)
    const ref = sum('reforco'), ren = sum('rendimento')
    const liq = mv.filter((m) => m.kind).reduce((s, m) => s + m.reforco + m.rendimento, 0)
    return { a, color: color('accounts', a.name, SERIES[i % SERIES.length]), saldo: now?.saldo ?? a.initial, ref, ren, liq, renYear: sum('rendimento', ty), refYear: sum('reforco', ty) }
  })
  const types = acc.types.map((t, i) => ({
    key: t.name, label: `${t.name} → ${t.bucket}`, color: color('types', t.name, SERIES[i % SERIES.length]),
    value: cards.filter((c) => c.a.type === t.name).reduce((s, c) => s + c.saldo, 0),
  }))
  const total = cards.reduce((s, c) => s + c.saldo, 0) + (main?.saldo ?? 0)
  return (
    <>
      <section className="card span-8">
        <h2>Quanto tenho em cada conta</h2>
        <p className="hint">
          Saldo em {MONTH_SHORT[tm - 1]} {ty}: saldo inicial + reforços + rendimentos − liquidações até hoje. Total em todas as contas: <b>{fmt.eur(total)}</b>.
          Para mudar valores usa a grelha “Movimentos” abaixo.
        </p>
        <div className="acc-cards">
          <div className="acc-card">
            <span className="name"><i className="swatch" style={{ background: 'var(--series-7)' }} />Conta principal</span>
            <span className="bal">{fmt.eur(main?.saldo)}</span>
            <span className="hint">“Disponível” do Sumário</span>
          </div>
          {cards.map((c) => (
            <div className="acc-card" key={c.a.name}>
              <span className="name"><i className="swatch" style={{ background: c.color }} />{c.a.name}{!c.a.active && <span className="badge">inativa</span>}</span>
              <span className="bal">{fmt.eur(c.saldo)}</span>
              <span className="hint">{c.a.type} → {c.a.bucket}</span>
              <dl>
                <dt>Saldo inicial</dt><dd>{fmt.eur(c.a.initial)}</dd>
                <dt>Reforços (total)</dt><dd>{fmt.eur(c.ref)}</dd>
                <dt>Rendimentos (total)</dt><dd>{fmt.eur(c.ren)}</dd>
                {c.liq ? <><dt>Liquidações / transf.</dt><dd>{fmt.eur(c.liq)}</dd></> : null}
                <dt>Reforços {ty}</dt><dd>{fmt.eur(c.refYear)}</dd>
                <dt>Rendimentos {ty}</dt><dd>{fmt.eur(c.renYear)}</dd>
                {c.a.initial + c.ref + c.liq > 0 && <><dt>Rendimento / investido</dt><dd>{fmt.pct(c.ren / (c.a.initial + c.ref + c.liq))}</dd></>}
              </dl>
            </div>
          ))}
        </div>
      </section>
      <section className="card span-4">
        <h2>Por tipo de conta</h2>
        <p className="hint">Sem a conta principal. Os tipos e as cores configuram-se nas Definições.</p>
        <Donut slices={types} center="em contas" title="Por tipo de conta" />
      </section>
    </>
  )
}
