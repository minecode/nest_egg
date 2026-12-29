/** Steps 1, 2, 4, 5 and 6 of the setup (assistente.md §4.1–§4.6). Step 3 is the category editor. */
import { useId, useState, type KeyboardEvent } from 'react'
import { fmt } from '../api'
import { Button } from '../primitives/Button'
import { IconButton } from '../primitives/IconButton'
import { Field, Input, Select } from '../primitives/Field'
import { Icon } from '../primitives/Icon'
import { NumberField } from '../primitives/NumberField'
import { Segmented } from '../primitives/Segmented'
import { countCategories } from './editor'
import { ignoredAccount, MONTHS, newAccount, newPerson, yearOptions, type Account, type Person, type Step } from './model'
import { fieldId, type SetupCtl } from './ctl'
import { ListInput } from './parts'
import { UNDO_ID, UndoLine } from './UndoLine'
import { ACCOUNT_TYPES, LIMITS, tidy } from './rules'
import { categorias, emptyMonthsText, grupos, listText, monthYear, removedText, restoredText } from './text'

const PEOPLE_LIMIT = `Podes ter até ${LIMITS.people} pessoas.`
const ACCOUNTS_LIMIT = `Podes ter até ${LIMITS.accounts} contas.`

// ---------------------------------------------------------------- 1 · A casa
export function StepHousehold({ ctl, limited }: { ctl: SetupCtl; limited: boolean }) {
  const { answers: a } = ctl
  const [undo, setUndo] = useState<{ person: Person; index: number } | null>(null)
  const full = a.people.length >= LIMITS.people
  const limitId = useId()

  const add = (index = a.people.length) => {
    if (full) return
    const p = newPerson()
    ctl.update((x) => { const people = [...x.people]; people.splice(index, 0, p); return { ...x, people } })
    ctl.focusLater(fieldId(`person:${p.id}`))
  }
  const remove = (i: number) => {
    const person = a.people[i]
    ctl.update((x) => ({ ...x, people: x.people.filter((p) => p.id !== person.id) }))
    if (tidy(person.name) || person.net != null) {
      setUndo({ person, index: i })
      ctl.announce(removedText('person', tidy(person.name)))
      ctl.focusLater(UNDO_ID)
    } else {
      setUndo(null)
      ctl.focusLater(fieldId(`person:${a.people[i - 1]?.id ?? a.people[i + 1]?.id}`))
    }
  }
  const restore = () => {
    if (!undo || full) return
    // the salary written in step 4 comes back with the person (§4.1)
    ctl.update((x) => { const people = [...x.people]; people.splice(Math.min(undo.index, people.length), 0, undo.person); return { ...x, people } })
    ctl.announce(restoredText('person', tidy(undo.person.name)))
    ctl.focusLater(fieldId(`person:${undo.person.id}`))
    setUndo(null)
  }
  const onKey = (i: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()  // in a list, Enter adds the next item and does not submit (§10)
    if (tidy(e.currentTarget.value)) add(i + 1)
  }
  const undoLine = undo && <UndoLine text={removedText('person', tidy(undo.person.name))} onUndo={restore} blocked={full ? PEOPLE_LIMIT : null} />
  const setName = (id: string, name: string) => ctl.update((x) => ({ ...x, people: x.people.map((p) => (p.id === id ? { ...p, name } : p)) }), `person:${id}`)

  return (
    <>
      <Field label="Nome da casa" error={ctl.error('household')}
        hint={limited ? 'Por exemplo, o apelido da família. Aparece no topo da app.' : 'Sugerimos o nome da pasta. Podes mudá-lo. Aparece no topo da app.'}>
        <Input id={fieldId('household')} value={a.household} autoComplete="off"
          onChange={(e) => ctl.update((x) => ({ ...x, household: e.target.value, householdEdited: true }), 'household')}
          onBlur={() => { if (tidy(a.household) !== a.household) ctl.update((x) => ({ ...x, household: tidy(x.household) })); ctl.touch('household') }} />
      </Field>
      <fieldset className="setup-fieldset">
        <legend className="field-label">Quem vive nesta casa</legend>
        <p className="field-hint" id="setup-people-hint">Até 6 pessoas. Cada uma pode ter o seu vencimento.</p>
        <ul className="setup-list">
          {a.people.map((p, i) => (
            <li key={p.id} className="setup-list__item">
              {undo && Math.min(undo.index, a.people.length) === i && undoLine}
              <div className="setup-row">
                <ListInput fieldKey={`person:${p.id}`} error={ctl.error(`person:${p.id}`)} aria-label={`Nome da pessoa ${i + 1}`}
                  aria-describedby="setup-people-hint" value={p.name} onChange={(e) => setName(p.id, e.target.value)}
                  onBlur={() => { if (tidy(p.name) !== p.name) setName(p.id, tidy(p.name)); ctl.touch(`person:${p.id}`) }} onKeyDown={onKey(i)} />
                {a.people.length > 1 && (
                  <IconButton icon="trash" label={tidy(p.name) ? `Remover ${tidy(p.name)}` : `Remover pessoa ${i + 1}`} onClick={() => remove(i)} />
                )}
              </div>
            </li>
          ))}
          {undo && undo.index >= a.people.length && <li className="setup-list__item">{undoLine}</li>}
        </ul>
        <div className="setup-add">
          <Button variant="secondary" icon="plus" onClick={() => add()} aria-disabled={full || undefined} aria-describedby={full ? limitId : undefined}>Adicionar pessoa</Button>
          {full && <span className="setup-muted" id={limitId}>{PEOPLE_LIMIT}</span>}
        </div>
      </fieldset>
    </>
  )
}

// ---------------------------------------------------------------- 2 · Primeiro mês
export function StepStart({ ctl, today }: { ctl: SetupCtl; today: Date }) {
  const { answers: a } = ctl
  const future = a.year * 12 + a.month > today.getFullYear() * 12 + today.getMonth() + 1
  const empty = emptyMonthsText(a.month, a.year)
  return (
    <>
      <div className="setup-pair">
        <Field label="Mês">
          <Select id={fieldId('start')} value={a.month} onChange={(e) => ctl.update((x) => ({ ...x, month: Number(e.target.value) }), 'start')}>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </Select>
        </Field>
        <Field label="Ano">
          <Select value={a.year} onChange={(e) => ctl.update((x) => ({ ...x, year: Number(e.target.value) }), 'start')}>
            {yearOptions(today, LIMITS.firstYear).map((y) => <option key={y} value={y}>{y}</option>)}
          </Select>
        </Field>
      </div>
      <div className="setup-preview" aria-live="polite">
        <Icon name="clock" />
        <div>
          <p>Começas em {monthYear(a.month, a.year)}.</p>
          {empty && <p>{empty}</p>}
          <p>Os anos seguintes aparecem sozinhos quando lá chegares.</p>
          {future && <p>Este mês ainda não chegou.</p>}
        </div>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- 4 · Vencimentos
export function StepSalaries({ ctl }: { ctl: SetupCtl }) {
  const { answers: a } = ctl
  const hintId = useId()
  return (
    <>
      <div className="setup-stack">
        {a.people.map((p, i) => {
          const key = `net:${p.id}`
          const name = tidy(p.name) || `pessoa ${i + 1}`
          return (
            <Field key={p.id} label={`Vencimento líquido de ${name}`} error={ctl.error(key)}>
              <NumberField id={fieldId(key)} value={p.net} invalidText={p.netText} signButton={false} suffix="€" aria-describedby={hintId}
                onValueChange={(v, st) => ctl.update((x) => ({ ...x, people: x.people.map((q) => (q.id === p.id ? { ...q, net: v, netInvalid: st.invalid, netText: st.text } : q)) }), key)}
                onBlur={() => ctl.touch(key)} />
            </Field>
          )
        })}
      </div>
      <p className="field-hint" id={hintId}>
        O valor que chega à conta. Fica em cada mês a partir de {monthYear(a.month, a.year)}, como «Por receber». Quando o receberes, marca-o como recebido na app.
      </p>
    </>
  )
}

// ---------------------------------------------------------------- 5 · Contas
export function StepAccounts({ ctl }: { ctl: SetupCtl }) {
  const { answers: a } = ctl
  const [undo, setUndo] = useState<{ account: Account; index: number } | null>(null)
  const full = a.accounts.length >= LIMITS.accounts
  const limitId = useId()
  const hintId = useId()
  const othersId = useId()
  const start = monthYear(a.month, a.year)

  const add = () => {
    if (full) return
    const x = newAccount()
    ctl.update((s) => ({ ...s, accounts: [...s.accounts, x] }))
    ctl.focusLater(fieldId(`account:${x.id}`))
  }
  const set = (id: string, patch: Partial<Account>, key?: string) =>
    ctl.update((s) => ({ ...s, accounts: s.accounts.map((x) => (x.id === id ? { ...x, ...patch } : x)) }), key)
  const remove = (i: number) => {
    const account = a.accounts[i]
    ctl.update((s) => ({ ...s, accounts: s.accounts.filter((x) => x.id !== account.id) }))
    setUndo({ account, index: i })
    ctl.announce(removedText('account', tidy(account.name)))
    ctl.focusLater(UNDO_ID)
  }
  const restore = () => {
    if (!undo || full) return
    ctl.update((s) => { const accounts = [...s.accounts]; accounts.splice(Math.min(undo.index, accounts.length), 0, undo.account); return { ...s, accounts } })
    ctl.announce(restoredText('account', tidy(undo.account.name)))
    ctl.focusLater(fieldId(`account:${undo.account.id}`))
    setUndo(null)
  }
  const undoLine = undo && <UndoLine text={removedText('account', tidy(undo.account.name))} onUndo={restore} blocked={full ? ACCOUNTS_LIMIT : null} />

  return (
    <>
      {/* the main account: not one of the list below (the Disponível is its balance, #298) */}
      <Field label={`Saldo da conta principal no início de ${start}`} error={ctl.error('opening')}
        hint={<>
          <span className="setup-hint-line">A conta onde recebes o vencimento e de onde pagas o dia a dia. Se forem várias, soma os saldos.</span>
          <span className="setup-hint-line">Escreve o saldo antes do vencimento e das despesas desse mês. Se deixares vazio, fica 0,00 €. Podes mudar este valor depois na app.</span>
        </>}>
        <NumberField id={fieldId('opening')} value={a.opening} invalidText={a.openingText} suffix="€"
          onValueChange={(v, st) => ctl.update((s) => ({ ...s, opening: v, openingInvalid: st.invalid, openingText: st.text }), 'opening')}
          onBlur={() => ctl.touch('opening')} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
      </Field>
      <fieldset className="setup-fieldset" aria-describedby={othersId}>
        <legend className="field-label">Poupanças e outras contas</legend>
        <p className="field-hint" id={othersId}>Poupanças, investimentos ou outras contas à ordem. Não ponhas aqui o que já contaste na conta principal, para não contar duas vezes. Podes acrescentar mais depois na app.</p>
        {!a.accounts.length && !undo ? (
          <div className="setup-empty">
            <p>Ainda não acrescentaste contas.</p>
            <Button variant="primary" icon="plus" onClick={add}>Adicionar conta</Button>
          </div>
        ) : (
          <>
            <ul className="setup-list">
              {a.accounts.map((x, i) => {
                const key = `account:${x.id}`, bkey = `balance:${x.id}`
                const name = tidy(x.name)
                return (
                  <li key={x.id} className="setup-list__item">
                    {undo && Math.min(undo.index, a.accounts.length) === i && undoLine}
                    <div className="setup-account">
                      <div className="setup-account__name">
                        <Field label="Nome da conta" error={ctl.error(key)}>
                          <Input id={fieldId(key)} value={x.name} autoComplete="off" onChange={(e) => set(x.id, { name: e.target.value }, key)}
                            onBlur={() => { if (tidy(x.name) !== x.name) set(x.id, { name: tidy(x.name) }); ctl.touch(key) }}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
                        </Field>
                      </div>
                      <div className="setup-account__type">
                        <Field label="Tipo">
                          <Segmented value={x.type} onChange={(v) => set(x.id, { type: v }, `type:${x.id}`)}
                            options={ACCOUNT_TYPES.map((t) => [t, t] as const)} />
                        </Field>
                      </div>
                      <div className="setup-account__balance">
                        <Field label={`Saldo no início de ${start}`} error={ctl.error(bkey)}>
                          <NumberField id={fieldId(bkey)} value={x.balance} invalidText={x.balanceText} suffix="€" aria-describedby={hintId}
                            onValueChange={(v, st) => set(x.id, { balance: v, balanceInvalid: st.invalid, balanceText: st.text }, bkey)} onBlur={() => ctl.touch(bkey)}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
                        </Field>
                      </div>
                      <div className="setup-account__remove">
                        <IconButton icon="trash" label={name ? `Remover a conta ${name}` : `Remover a conta ${i + 1}`} onClick={() => remove(i)} />
                      </div>
                    </div>
                  </li>
                )
              })}
              {undo && undo.index >= a.accounts.length && <li className="setup-list__item">{undoLine}</li>}
            </ul>
            <p className="field-hint" id={hintId}>Quanto tinhas na conta nesse dia. Se deixares vazio, fica 0,00 €.</p>
            <div className="setup-add">
              <Button variant="secondary" icon="plus" onClick={add} aria-disabled={full || undefined} aria-describedby={full ? limitId : undefined}>Adicionar conta</Button>
              {full && <span className="setup-muted" id={limitId}>{ACCOUNTS_LIMIT}</span>}
            </div>
          </>
        )}
      </fieldset>
    </>
  )
}

// ---------------------------------------------------------------- 6 · Rever
const STEP_LINK: Record<number, string> = { 1: 'Alterar casa', 2: 'Alterar primeiro mês', 3: 'Alterar despesas', 4: 'Alterar vencimentos', 5: 'Alterar contas' }

/** An amount that is not a number: the step list can lead here without checking it («Criar» goes back to it). */
const TO_FIX = 'por corrigir'

export function StepReview({ ctl, onChange, busy }: { ctl: SetupCtl; onChange: (step: Step) => void; busy: boolean }) {
  const { answers: a } = ctl
  const people = a.people.map((p) => tidy(p.name))
  const accounts = a.accounts.filter((x) => !ignoredAccount(x))
  const anyNet = a.people.some((p) => p.net != null || p.netInvalid)
  const change = (step: Step) => (
    <Button variant="link" size="sm" aria-label={STEP_LINK[step]} aria-disabled={busy || undefined} onClick={() => onChange(step)}>Alterar</Button>
  )
  return (
    <dl className="setup-summary">
      <div className="setup-summary__row">
        <dt>Casa</dt>
        <dd>«{tidy(a.household)}» · {listText(people)}</dd>
        <dd className="setup-summary__act">{change(1)}</dd>
      </div>
      <div className="setup-summary__row">
        <dt>Primeiro mês</dt>
        <dd>{monthYear(a.month, a.year)}</dd>
        <dd className="setup-summary__act">{change(2)}</dd>
      </div>
      <div className="setup-summary__row">
        <dt>Despesas</dt>
        <dd>
          {grupos(a.groups.length)}, {categorias(countCategories(a.groups))}
          <ul className="setup-summary__groups">
            {a.groups.map((g) => (
              <li key={g.id}><b>{tidy(g.name)}</b>: {g.categories.map((c) => tidy(c.name)).join(', ')}</li>
            ))}
          </ul>
        </dd>
        <dd className="setup-summary__act">{change(3)}</dd>
      </div>
      <div className="setup-summary__row">
        <dt>Vencimentos</dt>
        <dd>
          {anyNet
            ? <ul className="setup-summary__lines">{a.people.map((p) => <li key={p.id}>{tidy(p.name)}: {p.net != null ? `${fmt.eur(p.net)} por mês` : p.netInvalid ? TO_FIX : 'por preencher'}</li>)}</ul>
            : 'Por preencher. Podes acrescentar na app.'}
        </dd>
        <dd className="setup-summary__act">{change(4)}</dd>
      </div>
      <div className="setup-summary__row">
        <dt>Contas</dt>
        <dd>
          {/* the month: changing it in step 2 changes what these amounts mean */}
          Saldos no início de {monthYear(a.month, a.year)}
          <ul className="setup-summary__lines">
            {/* always, even at 0: every month's Disponível starts from it */}
            <li>Conta principal <span className="setup-num">{a.openingInvalid ? TO_FIX : fmt.eur(a.opening ?? 0)}</span></li>
            {accounts.map((x) => <li key={x.id}>«{tidy(x.name)}» ({x.type}) <span className="setup-num">{x.balanceInvalid ? TO_FIX : fmt.eur(x.balance ?? 0)}</span></li>)}
            {!accounts.length && <li>Sem outras contas. Podes acrescentar na app.</li>}
          </ul>
        </dd>
        <dd className="setup-summary__act">{change(5)}</dd>
      </div>
    </dl>
  )
}
