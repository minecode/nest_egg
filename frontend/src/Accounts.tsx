import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { api, fmt, MONTH_SHORT, SERIES, type Accounts, type Bucket } from './api'
import { qk } from './queryKeys'
import { Donut } from './charts'
import { ColorPick } from './colors'
import { useColor } from './colorsContext'
import { AccountEntries } from './AccountEntries'
import { yearMonth, type EntryFilter } from './entriesData'
import { AccountMonths } from './AccountMonths'
import { AccountsEvolution } from './AccountsExtra'
import { useConfirm } from './primitives/confirmContext'
import { ErrorText, Field } from './ui'
import { MainOpeningDialog } from './MainAccount'
import { MAIN } from './mainAccountText'
import { PHONE, useMedia } from './useMedia'
import { AmountInput } from './primitives/AmountInput'

function parse(text: string): number | null {
  const t = text.trim()
  if (!t) return 0
  const n = Number(t.replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

export function AccountsPage({ ws, year, onDone }: { ws: string; year: number; onDone: (msg: string) => void }) {
  const q = useQuery({ queryKey: qk.accounts(ws), queryFn: () => api.accounts(ws) })
  if (q.isLoading) return <div className="empty">A carregar…</div>
  if (q.error) return <div className="notice">{String((q.error as Error).message)}</div>
  return <AccountsBody acc={q.data as Accounts} ws={ws} year={year} onDone={onDone} />
}

function AccountsBody({ acc, ws, year, onDone }: { acc: Accounts; ws: string; year: number; onDone: (msg: string) => void }) {
  const phone = useMedia(PHONE)
  const heading = useRef<HTMLHeadingElement>(null)
  const [thisYear, thisMonth] = yearMonth(acc.today)
  // a phone starts in this month: the whole year is a long way down
  const [filter, setFilter] = useState<EntryFilter>({ month: phone && year === thisYear ? thisMonth : null, account: null })
  const pick = (f: EntryFilter) => { setFilter(f); heading.current?.focus() }
  const entries = <AccountEntries key="entries" acc={acc} ws={ws} year={year} filter={filter} onFilter={setFilter} heading={heading} onDone={onDone} />
  const months = <AccountMonths key="months" acc={acc} year={year} onPick={pick} />
  return (
    <div className="grid">
      <Balances acc={acc} ws={ws} onDone={onDone} />
      <AccountsEvolution acc={acc} year={year} />
      {/* the totals lead to the list; on a phone the list comes first, because adding a movement is what one does there */}
      {phone ? [entries, months] : [months, entries]}
    </div>
  )
}

const count = (n: number) => (n === 1 ? '1 conta' : `${n} contas`)

/** Settings: account types (with the Sumário bucket) and accounts. */
export function AccountsSettings({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: qk.accounts(ws), queryFn: () => api.accounts(ws) })
  const [typeForm, setTypeForm] = useState<{ old?: string; name: string; bucket: Bucket } | null>(null)
  const [mainForm, setMainForm] = useState(false)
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
            <Field label="Nome do tipo"><input value={typeForm.name} onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })} placeholder="ex.: PPR" autoFocus /></Field>
            <Field label="Agrega em">
              <select value={typeForm.bucket} onChange={(e) => setTypeForm({ ...typeForm, bucket: e.target.value as Bucket })}>
                {d.buckets.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </Field>
            <button type="submit" className="primary" disabled={!typeForm.name.trim() || run.isPending}>Guardar</button>
            <button type="button" onClick={() => setTypeForm(null)}>Cancelar</button>
          </form>
        )}
        <ul className="settings-list">
          {d.types.map((t) => (
            <li key={t.name}>
              <span className="settings-item"><ColorPick ws={ws} kind="types" name={t.name} fallback={SERIES[d.types.indexOf(t) % SERIES.length]} /><b>{t.name}</b> <span className="hint">→ {t.bucket || '?'} · {count(d.accounts.filter((a) => a.type === t.name).length)}</span></span>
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
            <p className="hint">A conta principal é onde recebes o vencimento; o saldo dela é o Disponível. Renomear outra conta atualiza os movimentos dela; apagar uma conta apaga também os movimentos.</p>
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
            <Field label="Nome da conta"><input value={accForm.name} onChange={(e) => setAccForm({ ...accForm, name: e.target.value })} placeholder="Nome (ex.: XTB)" autoFocus /></Field>
            <Field label="Tipo">
              <select value={accForm.type} onChange={(e) => setAccForm({ ...accForm, type: e.target.value })}>
                {d.types.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Saldo inicial"><AmountInput value={accForm.initial} onTextChange={(initial) => setAccForm({ ...accForm, initial })} placeholder="Saldo inicial" /></Field>
            <Field label="Nota"><input value={accForm.note} onChange={(e) => setAccForm({ ...accForm, note: e.target.value })} placeholder="Nota" /></Field>
            <button type="submit" className="primary" disabled={!accForm.name.trim() || !accForm.type || run.isPending}>Guardar</button>
            <button type="button" onClick={() => setAccForm(null)}>Cancelar</button>
          </form>
        )}
        <ul className="settings-list">
          {d.main_opening && (
            <li>
              <span className="settings-item">
                <b>{MAIN.name}</b> <span className="hint">{MAIN.field(d.main_opening)}: {fmt.eur(d.main_opening.value)}{!d.main_opening.editable && <> · {MAIN.locked}</>}</span>
              </span>
              {d.main_opening.editable && (
                <span className="actions">
                  <button className="link" aria-label="Editar o saldo inicial da conta principal" onClick={() => setMainForm(true)}>Editar</button>
                </span>
              )}
            </li>
          )}
          {d.accounts.map((a, i) => (
            <li key={a.name}>
              <span className="settings-item">
                <ColorPick ws={ws} kind="accounts" name={a.name} fallback={SERIES[i % SERIES.length]} />
                <b>{a.name}</b> <span className="hint">{a.type} → {a.bucket || '?'} · inicial {fmt.eur(a.initial)}{a.note ? ` · ${a.note}` : ''}</span>
                {!a.active && <span className="badge">inativa</span>}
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
      {mainForm && d.main_opening && <MainOpeningDialog ws={ws} opening={d.main_opening} onClose={() => setMainForm(false)} onDone={onDone} />}
    </>
  )
}

/** How much is in each account today (last month that is not in the future), and since when it grew. */
function Balances({ acc, ws, onDone }: { acc: Accounts; ws: string; onDone: (msg: string) => void }) {
  const color = useColor()
  const [editing, setEditing] = useState(false)
  const opening = acc.main_opening
  const today = new Date(acc.today)
  const ty = today.getFullYear(), tm = today.getMonth() + 1
  const at = <T extends { year: number; month: number }>(pts: T[]): T | undefined => [...pts].reverse().find((p) => p.year < ty || (p.year === ty && p.month <= tm))
  const main = at(acc.main)
  const cards = acc.accounts.filter((a) => a.active || (at(acc.balances[a.name] ?? [])?.saldo ?? 0) !== 0).map((a) => {
    const i = acc.accounts.indexOf(a)
    const pts = acc.balances[a.name] ?? []
    const now = at(pts)
    const mv = acc.movements.filter((m) => m.account === a.name && (m.year < ty || (m.year === ty && m.month <= tm)))
    // money that moved (a row with a kind has it in one of the two columns), and what the account earned
    const moved = (sign: 1 | -1, y?: number) => mv.filter((m) => y == null || m.year === y).map((m) => m.reforco + (m.kind ? m.rendimento : 0)).filter((v) => v * sign > 0).reduce((s, v) => s + v, 0)
    const earned = (y?: number) => mv.filter((m) => !m.kind && (y == null || m.year === y)).reduce((s, m) => s + m.rendimento, 0)
    return { a, color: color('accounts', a.name, SERIES[i % SERIES.length]), saldo: now?.saldo ?? a.initial, into: moved(1), out: moved(-1), ren: earned(), renYear: earned(ty), intoYear: moved(1, ty) }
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
          Saldo em {MONTH_SHORT[tm - 1]} {ty}: saldo inicial + entradas − saídas + rendimentos até hoje. Total em todas as contas: <b>{fmt.eur(total)}</b>.
          Para passar dinheiro entre contas ou registar um rendimento, usa «Movimentos», mais abaixo.
        </p>
        <div className="acc-cards">
          <div className="acc-card">
            <span className="name"><i className="swatch" style={{ background: 'var(--series-7)' }} />{MAIN.name}</span>
            <span className="bal">{fmt.eur(main?.saldo)}</span>
            <span className="hint">{MAIN.what}</span>
            {opening && <>
              <dl><dt>{MAIN.field(opening)}</dt><dd>{fmt.eur(opening.value)}</dd></dl>
              {opening.editable
                ? <button className="link" onClick={() => setEditing(true)}>{MAIN.change}</button>
                : <span className="hint">{MAIN.locked}</span>}
            </>}
          </div>
          {cards.map((c) => (
            <div className="acc-card" key={c.a.name}>
              <span className="name"><i className="swatch" style={{ background: c.color }} />{c.a.name}{!c.a.active && <span className="badge">inativa</span>}</span>
              <span className="bal">{fmt.eur(c.saldo)}</span>
              <span className="hint">{c.a.type} → {c.a.bucket}</span>
              <dl>
                <dt>Saldo inicial</dt><dd>{fmt.eur(c.a.initial)}</dd>
                <dt>Entradas (total)</dt><dd>{fmt.eur(c.into)}</dd>
                {c.out ? <><dt>Saídas (total)</dt><dd>{fmt.eur(c.out)}</dd></> : null}
                <dt>Rendimentos (total)</dt><dd>{fmt.eur(c.ren)}</dd>
                <dt>Entradas {ty}</dt><dd>{fmt.eur(c.intoYear)}</dd>
                <dt>Rendimentos {ty}</dt><dd>{fmt.eur(c.renYear)}</dd>
                {c.a.initial + c.into + c.out > 0 && <><dt>Rendimento / investido</dt><dd>{fmt.pct(c.ren / (c.a.initial + c.into + c.out))}</dd></>}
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
      {editing && opening && <MainOpeningDialog ws={ws} opening={opening} onClose={() => setEditing(false)} onDone={onDone} />}
    </>
  )
}
