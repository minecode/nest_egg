import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, fmt, MONTH_SHORT, SERIES, type Accounts, type LiqKind, type Movement, type OtherIncomeItem } from './api'
import { AXIS, CHART, MONEY_AXIS, type ChartTable } from './chartKit'
import { ChartFrame } from './ChartFrame'
import { qk } from './queryKeys'
import { Legend } from './charts'
import { useColor } from './colorsContext'
import { useConfirm } from './primitives/confirmContext'
import { Choice } from './primitives/Choice'
import { ErrorText, Field, Segmented } from './ui'
import { PHONE, useMedia } from './useMedia'

const ixOf = (y: number, m: number) => y * 12 + m - 1
const lab = (y: number, m: number) => `${MONTH_SHORT[m - 1]} ${String(y).slice(2)}`

/** How each account grew: all accounts side by side, or one account with what was put in
 *  (initial + reforços − liquidações) against its balance, and its monthly flows. */
export function AccountsEvolution({ acc, year }: { acc: Accounts; year: number }) {
  const color = useColor()
  const today = new Date(acc.today)
  const nowIx = ixOf(today.getFullYear(), today.getMonth() + 1)
  const list = acc.accounts.filter((a) => a.active || (acc.balances[a.name] ?? []).some((p) => p.saldo))
  const [sel, setSel] = useState<string>('__all')
  const [span, setSpan] = useState<'tudo' | 'ano'>('tudo')
  const colorOf = (name: string) => color('accounts', name, SERIES[acc.accounts.findIndex((a) => a.name === name) % SERIES.length])
  const inRange = (y: number, m: number) => ixOf(y, m) <= nowIx && (span === 'tudo' || y === year)
  // start where the first account has money or a movement
  const firstIx = Math.min(...list.flatMap((a) => (acc.balances[a.name] ?? []).filter((p) => p.saldo || p.reforco || p.rendimento || p.liquidacao).map((p) => ixOf(p.year, p.month))), nowIx)
  const months = (acc.balances[list[0]?.name] ?? []).filter((p) => inRange(p.year, p.month) && ixOf(p.year, p.month) >= firstIx - 1)
  if (!list.length || !months.length) return null

  const options: [string, string][] = [['__all', 'Todas'], ...list.map((a) => [a.name, a.name] as [string, string])]
  let body
  if (sel === '__all' || !list.some((a) => a.name === sel)) {
    const data = months.map((p) => ({
      x: lab(p.year, p.month), name: `${MONTH_SHORT[p.month - 1]} ${p.year}`,
      ...Object.fromEntries(list.map((a) => [a.name, acc.balances[a.name]?.find((q) => q.year === p.year && q.month === p.month)?.saldo ?? 0])),
    }))
    const rows = list.map((a) => ({ key: a.name, label: a.name, color: colorOf(a.name) }))
    const table: ChartTable = {
      columns: ['Mês', ...rows.map((r) => r.label), 'Total'],
      rows: data.map((d) => {
        const values = rows.map((r) => Number((d as Record<string, number | string>)[r.key] ?? 0))
        return { label: d.name, values: [...values, values.reduce((a, v) => a + v, 0)] }
      }),
    }
    body = (
      <ChartFrame title="Saldo de cada conta" table={table} height={300} legend={<Legend rows={rows} />}>
        {(R, anim) => (
        <R.ResponsiveContainer width="100%" height={300}>
          <R.ComposedChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
            <R.CartesianGrid vertical={false} />
            <R.XAxis dataKey="x" {...AXIS} interval="preserveStartEnd" minTickGap={32} />
            <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={MONEY_AXIS} />
            <R.Tooltip cursor={{ stroke: CHART.muted, strokeDasharray: '3 3' }} content={({ active, payload }) => {
              const d = payload?.[0]?.payload as Record<string, number | string> | undefined
              if (!active || !d) return null
              const sorted = [...rows].sort((x, y) => Number(d[y.key]) - Number(d[x.key]))
              return (
                <div className="tooltip">
                  <div className="t">{d.name}</div>
                  {sorted.map((r) => <div className="row" key={r.key}><span className="k"><i className="swatch" style={{ background: r.color }} />{r.label}</span><span>{fmt.eur(Number(d[r.key]))}</span></div>)}
                  <div className="row" style={{ marginTop: 4, fontWeight: 600 }}><span>Total</span><span>{fmt.eur(rows.reduce((s, r) => s + Number(d[r.key]), 0))}</span></div>
                </div>
              )
            }} />
            {rows.map((r) => <R.Line key={r.key} dataKey={r.key} stroke={r.color} strokeWidth={2} dot={false} {...anim} />)}
          </R.ComposedChart>
        </R.ResponsiveContainer>
        )}
      </ChartFrame>
    )
  } else {
    const a = acc.accounts.find((x) => x.name === sel)!
    const pts = acc.balances[a.name] ?? []
    const all: (typeof pts[number] & { capital: number })[] = []
    for (const p of pts) all.push({ ...p, capital: (all.at(-1)?.capital ?? a.initial) + p.reforco + p.liquidacao })
    const own = Math.min(...pts.filter((p) => p.saldo || p.reforco || p.rendimento || p.liquidacao).map((p) => ixOf(p.year, p.month)), nowIx)
    const data = all.filter((p) => inRange(p.year, p.month) && ixOf(p.year, p.month) >= own - 1).map((p) => ({
      x: lab(p.year, p.month), name: `${MONTH_SHORT[p.month - 1]} ${p.year}`,
      saldo: p.saldo, capital: Math.round(p.capital * 100) / 100, reforco: p.reforco, rendimento: p.rendimento, liquidacao: p.liquidacao,
    }))
    const c = colorOf(a.name)
    const lines = [
      { key: 'saldo', label: 'Saldo', color: c },
      { key: 'capital', label: 'Capital aplicado (inicial + reforços − saídas)', color: CHART.muted },
    ]
    const bars = [
      { key: 'reforco', label: 'Reforço', color: SERIES[0] },
      { key: 'rendimento', label: 'Rendimento', color: SERIES[2] },
      { key: 'liquidacao', label: 'Saída', color: SERIES[3] },
    ]
    const tableOf = (cols: { key: string; label: string }[]): ChartTable => ({
      columns: ['Mês', ...cols.map((c) => c.label)],
      rows: data.map((d) => ({ label: d.name, values: cols.map((c) => d[c.key as 'saldo']) })),
    })
    const last = data.at(-1)
    const gain = last ? last.saldo - last.capital : 0
    const tip = (rows: { key: string; label: string; color: string }[]) => ({ active, payload }: { active?: boolean; payload?: readonly { payload?: unknown }[] }) => {
      const d = payload?.[0]?.payload as Record<string, number | string> | undefined
      if (!active || !d) return null
      return (
        <div className="tooltip">
          <div className="t">{d.name}</div>
          {rows.map((r) => <div className="row" key={r.key}><span className="k"><i className="swatch" style={{ background: r.color }} />{r.label}</span><span>{fmt.eur(Number(d[r.key]))}</span></div>)}
        </div>
      )
    }
    body = (
      <div className="acc-evo">
        <div>
          <h4>Saldo e capital aplicado</h4>
          <p className="hint">A distância entre as duas linhas é o rendimento acumulado: <b className={gain >= 0 ? 'up' : 'down'}>{gain >= 0 ? '+' : '−'}{fmt.eur(Math.abs(gain))}</b>{last ? ` em ${last.name}` : ''}.</p>
          <ChartFrame title={`Saldo e capital aplicado: ${a.name}`} table={tableOf(lines)} height={240} legend={<Legend rows={lines} />}>
            {(R, anim) => (
            <R.ResponsiveContainer width="100%" height={240}>
              <R.ComposedChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
                <R.CartesianGrid vertical={false} />
                <R.XAxis dataKey="x" {...AXIS} interval="preserveStartEnd" minTickGap={32} />
                <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={MONEY_AXIS} />
                <R.Tooltip cursor={{ stroke: CHART.muted, strokeDasharray: '3 3' }} content={tip(lines)} />
                <R.Line dataKey="capital" type="stepAfter" stroke={CHART.muted} strokeWidth={2} strokeDasharray="5 4" dot={false} {...anim} />
                <R.Line dataKey="saldo" stroke={c} strokeWidth={2.5} dot={false} {...anim} />
              </R.ComposedChart>
            </R.ResponsiveContainer>
            )}
          </ChartFrame>
        </div>
        <div>
          <h4>Movimentos de cada mês</h4>
          <p className="hint">Reforços e liquidações movem dinheiro; o rendimento é o que a conta ganhou ou perdeu.</p>
          <ChartFrame title={`Movimentos de cada mês: ${a.name}`} table={tableOf(bars)} height={240} legend={<Legend rows={bars} />}>
            {(R, anim) => (
            <R.ResponsiveContainer width="100%" height={240}>
              <R.ComposedChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }} barGap={1} barCategoryGap="18%">
                <R.CartesianGrid vertical={false} />
                <R.XAxis dataKey="x" {...AXIS} interval="preserveStartEnd" minTickGap={32} />
                <R.YAxis {...AXIS} tickFormatter={fmt.eurShort} width={MONEY_AXIS} />
                <R.ReferenceLine y={0} stroke={CHART.muted} strokeOpacity={0.5} />
                <R.Tooltip cursor={{ fill: CHART.grid, opacity: 0.6 }} content={tip(bars)} />
                {bars.map((b) => <R.Bar key={b.key} dataKey={b.key} fill={b.color} radius={[3, 3, 0, 0]} {...anim} />)}
              </R.ComposedChart>
            </R.ResponsiveContainer>
            )}
          </ChartFrame>
        </div>
      </div>
    )
  }
  return (
    <section className="card span-12">
      <div className="card-head">
        <div>
          <h2>Evolução das contas</h2>
          <p className="hint">Saldo no fim de cada mês até hoje, com os reforços, rendimentos e liquidações. Escolhe uma conta para ver o detalhe.</p>
        </div>
        <Segmented value={span} onChange={setSpan} label="Período" options={[['tudo', 'Desde o início'], ['ano', String(year)]]} />
      </div>
      <div className="acc-pick">
        <Choice value={sel} onChange={setSel} options={options} label="Conta" />
      </div>
      {body}
    </section>
  )
}

const KIND_OPTIONS: [LiqKind, string][] = [
  ['receita', 'Receita recebida'], ['transferencia', 'Reforço noutra conta'], ['levantamento', 'Levantamento direto'], ['principal', 'Conta principal'],
]
const KIND_HINT: Record<LiqKind, string> = {
  receita: 'O dinheiro entrou na conta principal e já está registado numa receita (ex.: “Outras receitas”). A conta desce e o Disponível não volta a subir, para não contar duas vezes.',
  transferencia: 'Passa para outra conta: reforço negativo nesta e positivo na outra. O Disponível não muda.',
  levantamento: 'Sai da conta diretamente (dinheiro levantado ou pago a partir daí). A conta e o património descem; o Disponível não muda.',
  principal: 'Volta para a conta principal sem ser receita: o Disponível sobe o mesmo valor (reforço negativo).',
}
const KIND_LABEL: Record<LiqKind, string> = { receita: 'Receita', transferencia: 'Transferência', levantamento: 'Levantamento', principal: 'Conta principal' }

function parseAmount(t: string): number | null {
  const n = Number(t.trim().replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

type LiqDraft = { row?: number; account: string; month: number; amount: string; kind: LiqKind; target: string; link: string; note: string }

/** Take money out of an account and say where it went; one row (two for a transfer) in "Movimentos contas". A table;
 *  on a phone a list, each one a block with its actions under it (telemovel.md §7). */
export function Liquidations({ acc, ws, year, onDone }: { acc: Accounts; ws: string; year: number; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const ask = useConfirm()
  const phone = useMedia(PHONE)
  const today = new Date(acc.today)
  const active = acc.accounts.filter((a) => a.active)
  const [draft, setDraft] = useState<LiqDraft | null>(null)
  const del = useMutation({
    mutationFn: (row: number) => api.deleteLiquidation(ws, row),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); onDone('Saída apagada') },
  })
  // a transfer is shown once, from its source (the row with the negative reforço)
  const list = acc.movements.filter((m) => m.kind && m.year === year && !(m.kind === 'transferencia' && m.reforco > 0))
    .sort((a, b) => a.month - b.month)
  const blank = (): LiqDraft => ({
    account: active[0]?.name ?? '', month: year === today.getFullYear() ? today.getMonth() + 1 : 12,
    amount: '', kind: 'receita', target: '', link: '', note: '',
  })
  const editOf = (m: Movement): LiqDraft => ({
    row: m.row, account: m.account, month: m.month, amount: String(-(m.reforco + m.rendimento)).replace('.', ','), kind: m.kind!,
    target: m.kind === 'transferencia' ? String(m.link ?? '').replace(/^→\s*/, '') : '',
    link: m.kind === 'receita' || m.kind === 'levantamento' ? m.link ?? '' : '', note: m.note ?? '',
  })
  const edit = (m: Movement) => draft?.row === m.row && (
    <LiqForm key={m.row} acc={acc} ws={ws} year={year} init={draft} onDone={onDone} onClose={() => setDraft(null)} />
  )
  const buttons = (m: Movement) => <>
    <button className="link" onClick={() => setDraft(editOf(m))}>Editar</button>
    <button className="link danger" disabled={del.isPending} onClick={async () => {
      if (await ask({ title: 'Apagar esta saída?', confirmLabel: 'Apagar saída', tone: 'danger' })) del.mutate(m.row)
    }}>Apagar</button>
  </>
  return (
    <section className="card span-12">
      <div className="card-head">
        <div>
          <h2>Liquidações de {year}</h2>
          <p className="hint">Tiraste dinheiro de uma conta? Diz para onde foi, para os totais ficarem certos.</p>
        </div>
        <button onClick={() => setDraft(draft && draft.row == null ? null : blank())}>{draft && draft.row == null ? 'Fechar' : '− Liquidar valor'}</button>
      </div>
      {draft && draft.row == null && <LiqForm key="new" acc={acc} ws={ws} year={year} init={draft} onDone={onDone} onClose={() => setDraft(null)} />}
      {list.length && phone ? (
        <ul className="phone-list" aria-label={`Liquidações de ${year}`}>
          {list.map((m) => (
            <li key={m.row} className="phone-list__row">
              {edit(m) || <>
                <div className="phone-list__line">
                  <span className="phone-list__name">{m.account}</span>
                  <b className="phone-list__value">{fmt.eur(-(m.reforco + m.rendimento))}</b>
                </div>
                <div className="phone-list__line phone-list__line--sub">
                  <span>{[MONTH_SHORT[m.month - 1], KIND_LABEL[m.kind!], m.link, m.note].filter(Boolean).join(' · ')}</span>
                </div>
                <div className="phone-list__actions">{buttons(m)}</div>
              </>}
            </li>
          ))}
        </ul>
      ) : list.length ? (
        <div className="table-wrap">
          <table className="liq-table">
            <thead><tr><th>Mês</th><th>Conta</th><th className="num">Valor</th><th>Destino</th><th>Ligado a</th><th>Nota</th><th aria-label="Ações" /></tr></thead>
            <tbody>
              {list.map((m) => draft?.row === m.row ? (
                <tr key={m.row} className="editing"><td colSpan={7}>{edit(m)}</td></tr>
              ) : (
                <tr key={m.row}>
                  <td>{MONTH_SHORT[m.month - 1]}</td>
                  <td>{m.account}</td>
                  <td className="num">{fmt.eur(-(m.reforco + m.rendimento))}</td>
                  <td><span className="badge">{KIND_LABEL[m.kind!]}</span></td>
                  <td className="muted">{m.link ?? '—'}</td>
                  <td className="muted">{m.note ?? ''}</td>
                  <td className="actions">{buttons(m)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !draft && <div className="empty">Sem liquidações em {year}.</div>}
      <ErrorText error={del.error} />
    </section>
  )
}

/** New liquidation, or an existing one (any field, the destination included). */
function LiqForm({ acc, ws, year, init, onDone, onClose }: {
  acc: Accounts; ws: string; year: number; init: LiqDraft; onDone: (msg: string) => void; onClose: () => void
}) {
  const qc = useQueryClient()
  const active = acc.accounts.filter((a) => a.active || a.name === init.account)
  const [account, setAccount] = useState(init.account)
  const [month, setMonth] = useState(init.month)
  const [amount, setAmount] = useState(init.amount)
  const [kind, setKind] = useState<LiqKind>(init.kind)
  const [target, setTarget] = useState(init.target)
  const [link, setLink] = useState(init.link)
  const [note, setNote] = useState(init.note)
  const hist = useQuery({ queryKey: qk.incomeHistory(ws), queryFn: () => api.incomeHistory(ws), enabled: kind === 'receita' })
  const items = (hist.data?.items ?? []).filter((i) => i.year === year && !i.is_future && i.amount > 0)
    .sort((a, b) => Math.abs(a.month - month) - Math.abs(b.month - month) || b.amount - a.amount)
  const itemText = (i: OtherIncomeItem) => `${MONTH_SHORT[i.month - 1]} · ${[i.category, i.description ?? i.note].filter(Boolean).join(' · ') || 'sem descrição'} · ${fmt.eur(i.amount)}`
  const linkOf = (i: OtherIncomeItem) => `Receitas ${String(year).slice(2)} · ${itemText(i)}`
  const known = items.some((i) => linkOf(i) === link)
  const value = parseAmount(amount)
  const saldo = acc.balances[account]?.find((p) => p.year === year && p.month === month)?.saldo ?? null
  const editing = init.row != null
  const save = useMutation({
    mutationFn: () => {
      const body = {
        year, month, account, amount: value!, kind, note: note || undefined,
        target: kind === 'transferencia' ? target : undefined,
        link: kind === 'receita' ? link : undefined,
      }
      return editing ? api.updateLiquidation(ws, init.row!, body) : api.addLiquidation(ws, body)
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(editing
        ? `Liquidação atualizada: ${fmt.eur(value)} de ${account} (${KIND_LABEL[kind].toLowerCase()}) em ${MONTH_SHORT[month - 1]} ${year}`
        : `${fmt.eur(value)} liquidados de ${account} (${KIND_LABEL[kind].toLowerCase()}) em ${MONTH_SHORT[month - 1]} ${year}`)
      onClose()
    },
  })
  const ready = !!account && value != null && (kind !== 'transferencia' || (!!target && target !== account)) && (kind !== 'receita' || !!link)
  return (
    <form className="form liq-form" onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate() }}>
      {editing && <b>Editar liquidação</b>}
      <div className="row-3">
        <Field label="Conta">
          <select value={account} onChange={(e) => setAccount(e.target.value)}>
            {active.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
          </select>
        </Field>
        <Field label={`Mês (${year})`}>
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
          </select>
        </Field>
        <Field label="Valor (€)">
          <input inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={saldo != null ? `saldo ${fmt.eur(saldo)}` : ''} required />
        </Field>
      </div>
      <Field label="Para onde foi">
        <Choice value={kind} onChange={setKind} options={KIND_OPTIONS} />
      </Field>
      <p className="hint">{KIND_HINT[kind]}</p>
      {kind === 'receita' && (
        <Field label={`Receita recebida em ${year} (as mais próximas do mês primeiro)`}>
          <select value={link} onChange={(e) => {
            setLink(e.target.value)
            const it = items.find((i) => linkOf(i) === e.target.value)
            if (it && !amount) setAmount(String(it.amount).replace('.', ','))
          }}>
            <option value="">{hist.isLoading ? 'A carregar…' : items.length ? 'Escolhe a receita…' : 'Sem outras receitas recebidas neste ano'}</option>
            {link && !known && <option value={link}>{link} (atual)</option>}
            {items.map((i) => <option key={`${i.month}|${i.index}`} value={linkOf(i)}>{itemText(i)}</option>)}
          </select>
        </Field>
      )}
      {kind === 'transferencia' && (
        <Field label="Conta de destino">
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Escolhe a conta…</option>
            {acc.accounts.filter((a) => (a.active || a.name === target) && a.name !== account).map((a) => <option key={a.name} value={a.name}>{a.name} · {a.type}</option>)}
          </select>
        </Field>
      )}
      <Field label="Nota (opcional)"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex.: venda de ETF" /></Field>
      {value != null && saldo != null && !editing && value > saldo + 0.005 && <p className="notice">O valor é maior do que o saldo da conta nesse mês ({fmt.eur(saldo)}).</p>}
      <ErrorText error={save.error} />
      <div className="form-actions">
        <button type="button" onClick={onClose}>Cancelar</button>
        <button type="submit" className="primary" disabled={!ready || save.isPending}>{save.isPending ? 'A gravar…' : editing ? 'Guardar alterações' : 'Liquidar'}</button>
      </div>
    </form>
  )
}
