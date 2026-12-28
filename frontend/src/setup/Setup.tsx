/** The setup in an empty folder or in limited mode (P0-1, assistente.md): six steps, nothing written until
 *  «Criar ficheiro de dados», then the «Pronto» screen. Its own chunk (FE-3), loaded from the folder gate.
 *  The session (answers, step) belongs to the gate, so leaving to the entry screen or to another folder keeps it. */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { BRAND } from '../branding'
import type { EngineClient } from '../engine/client'
import { loadPercent, preparingText } from '../preparing'
import { Button } from '../primitives/Button'
import { Notice } from '../primitives/Feedback'
import { Icon } from '../primitives/Icon'
import { hasData, type FolderState, type FolderStore } from '../storage/folderStore'
import { isEngineError, type EngineError } from '../transport'
import { CategoryEditor } from './CategoryEditor'
import { engineFieldError, fieldLabel, GENERIC } from './engineErrors'
import { STEP_COUNT, STEPS, toBody, type Answers, type Step } from './model'
import { fieldId, type SetupCtl } from './ctl'
import { withAnswers, type SetupSession } from './session'
import { SetupBar } from './SetupBar'
import { StepAccounts, StepHousehold, StepReview, StepSalaries, StepStart } from './Steps'
import { previousCopiesAfter } from './text'
import { validateAll, validateStep, type FieldError, type FieldKey } from './validate'
import { tidy } from './rules'

type HistoryState = { pdmSetup?: number | 'done'; back?: number } | null
const historyState = (): HistoryState => (typeof history === 'undefined' ? null : history.state as HistoryState)

const TITLES: Record<Step, string> = {
  1: 'A tua casa', 2: 'Em que mês começas?', 3: 'As despesas da casa', 4: 'Vencimentos', 5: 'Contas', 6: 'Confirma antes de criar',
}

type CreateProblem =
  | { kind: 'conflict' }
  | { kind: 'permission' }
  | { kind: 'crash'; code: string }
  | { kind: 'write'; reason: string }
  | { kind: 'field'; step: Step | null; key: FieldKey | null; label: string; text: string | null; code: string; detail: string }

export function Setup({ store, engine, state, session, setSession, onExit, onFinish, onOpenExisting, today: fixedToday }: {
  store: FolderStore; engine: EngineClient; state: FolderState
  session: SetupSession; setSession: Dispatch<SetStateAction<SetupSession | null>>
  /** back to the entry screen (3a or L1), the answers kept */
  onExit: () => void
  /** «Começar a usar»: into the app */
  onFinish: () => void
  /** «Abrir o ficheiro desta pasta» after a conflict */
  onOpenExisting: () => void
  /** «today» for the first month's choices (tests fix it); the browser's clock otherwise */
  today?: Date
}) {
  const [today] = useState(() => fixedToday ?? new Date())
  const names = session.answers.people.map((p) => tidy(p.name)).filter(Boolean)
  return (
    <div className="setup-page">
      <SetupBar state={state} store={store} household={session.done ? tidy(session.answers.household) : ''} people={session.done ? names : []} busy={session.creating} />
      {session.done
        ? <Done state={state} store={store} session={session} onFinish={onFinish} />
        : <Wizard store={store} engine={engine} state={state} session={session} setSession={setSession} onExit={onExit}
          onOpenExisting={onOpenExisting} today={today} />}
    </div>
  )
}

// ---------------------------------------------------------------- the steps
function Wizard({ store, engine, state, session, setSession, onExit, onOpenExisting, today }: {
  store: FolderStore; engine: EngineClient; state: FolderState
  session: SetupSession; setSession: Dispatch<SetStateAction<SetupSession | null>>
  onExit: () => void; onOpenExisting: () => void; today: Date
}) {
  const { step, answers } = session
  const limited = state.status !== 'empty'
  const folderName = state.status === 'empty' ? state.name : ''
  const load = useSyncExternalStore(engine.subscribeLoad, engine.getLoad)
  const h1 = useRef<HTMLHeadingElement>(null)
  const summaryTitle = useRef<HTMLSpanElement>(null)
  const problemTitle = useRef<HTMLSpanElement>(null)
  const pendingFocus = useRef<{ id: string; caret?: number | null } | null>(null)
  /** a field took the focus in this commit (e.g. «Ir para …»): the new step's title does not take it back */
  const fieldFocused = useRef(false)
  const [shown, setShown] = useState<Set<FieldKey>>(() => new Set())
  const typed = useRef(new Set<FieldKey>())
  const [summary, setSummary] = useState(false)
  const [live, setLive] = useState('')
  const [creating, setCreating] = useState(false)
  const [slow, setSlow] = useState(false)
  const [problem, setProblem] = useState<CreateProblem | null>(null)

  // ------------------------------------------------------------ announcements (one polite region, §7)
  const liveTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const announce = (text: string) => {
    clearTimeout(liveTimer.current)
    setLive('')
    liveTimer.current = setTimeout(() => {
      setLive(text)
      liveTimer.current = setTimeout(() => setLive(''), 1000)
    }, 30)
  }
  useEffect(() => () => clearTimeout(liveTimer.current), [])

  // ------------------------------------------------------------ errors (§6)
  const errors = validateStep(step, answers)
  const byKey = new Map(errors.map((e) => [e.key, e]))

  const ctl: SetupCtl = {
    answers,
    update: (fn, key) => {
      if (key) {
        typed.current.add(key)
        // a fixed error goes at once; it shows again only after the next blur or «Continuar» (never while typing)
        if (shown.has(key) && !validateStep(step, fn(answers)).some((e) => e.key === key)) {
          setShown((prev) => { const next = new Set(prev); next.delete(key); return next })
        }
      }
      setSession((s) => (s ? withAnswers(s, fn(s.answers), key) : s))
    },
    error: (key) => session.engineErrors[key]?.message ?? (shown.has(key) && !byKey.get(key)?.own ? byKey.get(key)?.message ?? null : null),
    invalid: (key) => byKey.has(key),
    touch: (key) => {
      if (!typed.current.has(key) || !byKey.has(key)) return
      setShown((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
    },
    announce,
    focusLater: (id, caret) => { pendingFocus.current = { id, caret } },
  }
  useLayoutEffect(() => {
    const p = pendingFocus.current
    fieldFocused.current = false  // only for this commit: the step effect below runs right after it
    if (!p) return
    pendingFocus.current = null
    const el = document.getElementById(p.id) as HTMLInputElement | null
    el?.focus()
    fieldFocused.current = !!el
    if (p.caret != null && el && 'setSelectionRange' in el) { try { el.setSelectionRange(p.caret, p.caret) } catch { /* not a text field */ } }
  })

  // ------------------------------------------------------------ steps, history (§2), title and focus (§7)
  useEffect(() => {
    const st = historyState()
    if (st?.pdmSetup !== step) history.pushState({ pdmSetup: step, back: 0 } satisfies HistoryState, '')
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const was = document.title
    document.title = `Passo ${step} de ${STEP_COUNT}: ${STEPS[step - 1]} · ${BRAND.name}`
    return () => { document.title = was }
  }, [step])
  useEffect(() => {
    if (!fieldFocused.current) h1.current?.focus()
  }, [step])

  const show = (n: Step, fromReview = false) => {
    setShown(new Set())
    setSummary(false)
    setProblem(null)
    typed.current = new Set()
    setSession((s) => (s ? { ...s, step: n, reached: Math.max(s.reached, n) as Step, fromReview } : s))
  }
  const goTo = (n: Step, fromReview = false) => {
    history.pushState({ pdmSetup: n, back: step } satisfies HistoryState, '')
    show(n, fromReview)
  }
  const back = () => {
    if (creating) return
    const st = historyState()
    if (step === 1) {
      if (st?.pdmSetup === 1 && st.back === 0) history.back()
      else onExit()
      return
    }
    if (st?.pdmSetup === step && st.back === step - 1) history.back()
    else goTo((step - 1) as Step)
  }
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const st = e.state as HistoryState
      if (creating) return
      if (typeof st?.pdmSetup === 'number') show(st.pdmSetup as Step)
      else onExit()
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  })

  // ------------------------------------------------------------ leaving the step («Continuar», §6)
  const stepErrors = (): FieldError[] => {
    const own = errors
    const fromEngine = Object.entries(session.engineErrors).filter(([, v]) => v.step === step)
      .filter(([k]) => !own.some((e) => e.key === k))
      .map(([key, v]) => ({ key, step, message: v.message, label: fieldLabel(answers, key) }))
    return [...own, ...fromEngine]
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (step === 6) { void create(); return }
    const errs = stepErrors()
    if (!errs.length) { goTo(session.fromReview ? 6 : (step + 1) as Step); return }
    setShown(new Set(errs.map((x) => x.key)))
    if (errs.length === 1) {
      setSummary(false)
      ctl.focusLater(fieldId(errs[0].key))
      // the focus moves in the layout effect; with no render coming, move it now
      document.getElementById(fieldId(errs[0].key))?.focus()
    } else {
      setSummary(true)
      requestAnimationFrame(() => summaryTitle.current?.focus())
    }
  }

  // ------------------------------------------------------------ «Criar ficheiro de dados»
  const ready = load.state === 'ready'
  const busy = useRef(false)  // at once, before the render that disables the buttons (a double click)
  /** One creation at a time. The answers, the step and the folder stay as they are until it ends, the browser's
   *  question about the folder included: what is created is what is on screen. */
  const once = async (fn: () => Promise<void>) => {
    if (busy.current || !ready) return
    busy.current = true
    const running = (creating: boolean) => {
      setCreating(creating)
      setSession((s) => (s ? { ...s, creating } : s))
    }
    running(true)
    try {
      await fn()
    } finally {
      busy.current = false
      running(false)
    }
  }
  const create = () => once(createFile)
  const regrant = () => once(async () => { if (await store.regrant()) await createFile() })
  const createFile = async () => {
    const errs = validateAll(answers)
    if (errs.length) { goTo(errs[0].step, true); setShown(new Set(errs.filter((x) => x.step === errs[0].step).map((x) => x.key))); return }
    const { body, index } = toBody(answers)
    setProblem(null)
    announce('A criar o ficheiro de dados…')
    const slowTimer = setTimeout(() => setSlow(true), 5000)
    try {
      const r = await store.create(body)
      setSession((s) => (s ? { ...s, done: { previousBackups: r.previousBackups } } : s))
      history.replaceState({ pdmSetup: 'done' } satisfies HistoryState, '')
    } catch (err) {
      setProblem(problemOf(err, index, answers, today))
      requestAnimationFrame(() => problemTitle.current?.focus())
    } finally {
      clearTimeout(slowTimer)
      setSlow(false)
    }
  }
  const goToField = (p: Extract<CreateProblem, { kind: 'field' }>) => {
    if (!p.step) return
    const s = p.step
    if (p.key && p.text) setSession((x) => (x ? { ...x, engineErrors: { ...x.engineErrors, [p.key!]: { step: s, message: p.text! } } } : x))
    if (p.key) ctl.focusLater(fieldId(p.key))
    goTo(s, true)
  }

  // ------------------------------------------------------------ render
  const optional = step === 4 || step === 5
  const nothingNet = step === 4 && answers.people.every((p) => p.net == null && !p.netInvalid)
  const nothingAccount = step === 5 && answers.opening == null && !answers.openingInvalid
    && !toBody(answers).body.accounts.length && !answers.accounts.some((x) => x.balanceInvalid)
  const pct = loadPercent(load)
  const primary = step === 6
    ? (creating ? 'A criar…' : ready ? 'Criar ficheiro de dados' : preparingText(pct))
    : session.fromReview ? 'Voltar à revisão'
      : nothingNet ? 'Continuar sem vencimentos' : nothingAccount ? 'Continuar sem preencher' : 'Continuar'
  const errs = summary ? stepErrors() : []

  if (problem?.kind === 'conflict') {
    return <Conflict onOpen={onOpenExisting} onChoose={() => { setProblem(null); void store.choose() }} />
  }

  return (
    <main className="setup" id="setup-main">
      <div className="setup-col" data-wide={step === 3 || undefined}>
        <StepNav step={step} reached={session.reached} onGo={(n) => goTo(n)} disabled={creating} />
        <form key={step} className="ui-card setup-card" aria-labelledby="setup-h1" noValidate onSubmit={onSubmit} aria-busy={creating || undefined}>
          <h1 id="setup-h1" ref={h1} tabIndex={-1}>{TITLES[step]}</h1>
          <p className="setup-lead">{lead(step, limited, folderName)}</p>
          {errs.length > 1 && (
            <Notice tone="negative" title={<span ref={summaryTitle} tabIndex={-1}>Há {errs.length} campos por corrigir.</span>}>
              <ul className="setup-errors">
                {errs.map((x) => (
                  <li key={x.key}>
                    <button type="button" className="link" onClick={() => document.getElementById(fieldId(x.key))?.focus()}>{x.label}: {x.message}</button>
                  </li>
                ))}
              </ul>
            </Notice>
          )}
          {step === 6 && problem && <ProblemNotice problem={problem} limited={limited} folderName={folderName} titleRef={problemTitle}
            onRetry={() => void create()} onGoToField={goToField}
            onRegrant={() => void regrant()} onChoose={() => { setProblem(null); void store.choose() }} />}
          {step === 1 && <StepHousehold ctl={ctl} limited={limited} />}
          {step === 2 && <StepStart ctl={ctl} today={today} />}
          {step === 3 && <CategoryEditor ctl={ctl} />}
          {step === 3 && <p className="setup-muted">Não precisas de pôr aqui as despesas extraordinárias, como obras ou um casamento: acrescenta-as na app quando acontecerem.</p>}
          {step === 4 && <StepSalaries ctl={ctl} />}
          {step === 5 && <StepAccounts ctl={ctl} />}
          {step === 6 && <StepReview ctl={ctl} busy={creating} onChange={(n) => goTo(n, true)} />}
          {step === 6 && load.state === 'loading' && (
            <progress className="splash__bar" max={100} value={pct ?? 0} aria-label="A preparar a app" />
          )}
          {step === 6 && load.state === 'failed' && (
            <Notice tone="negative" role="alert" action={<Button variant="primary" onClick={() => window.location.reload()}>Recarregar</Button>}>
              <p>As tuas respostas perdem-se ao recarregar.</p>
              <p>Não foi possível preparar a app. Recarrega a página para tentar outra vez.</p>
            </Notice>
          )}
          {slow && <p className="setup-muted" role="status">Ainda a criar. Não feches esta janela.</p>}
          <div className="setup-actions">
            <Button variant="secondary" onClick={back} aria-disabled={creating || undefined}>Voltar</Button>
            {optional && !session.fromReview && <span className="setup-muted setup-actions__note">Este passo é opcional.</span>}
            <Button type="submit" variant="primary" loading={creating}
              aria-disabled={(step === 6 && !ready) || undefined}>{primary}</Button>
          </div>
        </form>
      </div>
      <div className="sr-only" aria-live="polite">{live}</div>
    </main>
  )
}

/** A data file appeared in the folder while the person answered (§4.8). */
function Conflict({ onOpen, onChoose }: { onOpen: () => void; onChoose: () => void }) {
  const h1 = useRef<HTMLHeadingElement>(null)
  useEffect(() => { h1.current?.focus() }, [])  // once: a later render never takes the focus from a button
  return (
    <main className="setup" id="setup-main">
      <div className="setup-col">
        <section className="ui-card setup-card" aria-labelledby="setup-h1">
          <h1 id="setup-h1" ref={h1} tabIndex={-1}>Esta pasta já tem um ficheiro de dados</h1>
          <p>Foi criado entretanto, talvez noutra janela. Não alterámos nada.</p>
          <div className="setup-inline-actions">
            <Button variant="primary" onClick={onOpen}>Abrir o ficheiro desta pasta</Button>
            <Button variant="secondary" onClick={onChoose}>Escolher outra pasta</Button>
          </div>
          <p className="setup-muted">Se escolheres outra pasta, as tuas respostas continuam aqui.</p>
        </section>
      </div>
    </main>
  )
}

function lead(step: Step, limited: boolean, folder: string): string {
  switch (step) {
    case 1: return 'Dá um nome a esta casa e diz quem vive nela.'
    case 2: return 'Escolhe o primeiro mês que queres registar na app.'
    case 3: return 'Sugerimos estes grupos e categorias. Muda os nomes, acrescenta, remove e põe tudo pela ordem que preferires.'
    case 4: return 'Quanto recebe cada pessoa por mês, já líquido? Podes preencher depois na app.'
    case 5: return 'Com quanto dinheiro começas e em que contas está.'
    case 6: return limited
      ? 'Vamos criar o ficheiro de dados nesta janela. No fim, descarrega-o para o guardares.'
      : `Vamos criar o ficheiro de dados na pasta «${folder}», com uma pasta lá dentro para as cópias de segurança.`
  }
}

/** What went wrong when creating (§4.7, §4.8), by the engine's code. */
function problemOf(err: unknown, index: ReturnType<typeof toBody>['index'], answers: Answers, today: Date): CreateProblem {
  if (!isEngineError(err)) return { kind: 'crash', code: 'unknown' }
  const e = err as EngineError
  const rule = (e.params as { rule?: unknown } | undefined)?.rule
  if (rule != null || e.code === 'validation') {
    const f = engineFieldError(e, index, answers, today.getFullYear())
    if (!f) return { kind: 'field', step: null, key: null, label: '', text: null, code: e.code, detail: e.message }
    return { kind: 'field', step: f.step, key: f.key, label: f.key ? fieldLabel(answers, f.key) : '', text: f.message === GENERIC ? null : f.message, code: e.code, detail: e.message }
  }
  if (e.code === 'conflict') return { kind: 'conflict' }
  if (e.code === 'permission_lost') return { kind: 'permission' }
  if (e.code === 'write_failed') return { kind: 'write', reason: String(e.params?.reason ?? 'io') }
  return { kind: 'crash', code: e.code }
}

function ProblemNotice({ problem: p, limited, folderName, titleRef, onRetry, onGoToField, onRegrant, onChoose }: {
  problem: Exclude<CreateProblem, { kind: 'conflict' }>; limited: boolean; folderName: string
  titleRef: React.RefObject<HTMLSpanElement | null>
  onRetry: () => void; onGoToField: (p: Extract<CreateProblem, { kind: 'field' }>) => void; onRegrant: () => void; onChoose: () => void
}) {
  const title = (t: string) => <span ref={titleRef} tabIndex={-1}>{t}</span>
  const support = (code: string, detail?: string) => (
    <details className="setup-support">
      <summary>Detalhes para o suporte</summary>
      <p>Código: {code}{detail ? ` · ${detail}` : ''}</p>
    </details>
  )
  switch (p.kind) {
    case 'field':
      return (
        <Notice tone="negative" role="alert" title={title(GENERIC.replace(/\.$/, ''))}>
          {p.key && p.text && <p>{fieldLabelText(p)}</p>}
          {p.step && p.text && <Button variant="link" size="sm" onClick={() => onGoToField(p)}>Ir para {STEPS[p.step - 1]}</Button>}
          {support(p.code, p.detail)}
        </Notice>
      )
    case 'permission':
      return (
        <Notice tone="negative" role="alert" title={title(`Sem acesso à pasta «${folderName}»`)}
          action={<span className="setup-inline-actions">
            <Button variant="primary" onClick={onRegrant}>Dar acesso outra vez</Button>
            <Button variant="secondary" onClick={onChoose}>Escolher outra pasta</Button>
          </span>}>
          Não criámos nada. As tuas respostas continuam aqui.
        </Notice>
      )
    case 'write':
      return (
        <Notice tone="negative" role="alert" title={title('Não foi possível criar o ficheiro de dados')}
          action={<Button variant="primary" onClick={onRetry}>Tentar outra vez</Button>}>
          {p.reason === 'disk_full' ? 'O disco está cheio. ' : ''}As tuas respostas continuam aqui.
        </Notice>
      )
    case 'crash':
      return (
        <Notice tone="negative" role="alert" title={title('Não foi possível criar o ficheiro de dados')}
          action={<Button variant="primary" onClick={onRetry}>Tentar outra vez</Button>}>
          <p>{limited ? 'As tuas respostas continuam aqui.' : 'Não ficou nada na pasta. As tuas respostas continuam aqui.'}</p>
          {support(p.code)}
        </Notice>
      )
  }
}

/** «Supermercado: Já existe «Supermercado» no grupo «Casa».» */
const fieldLabelText = (p: Extract<CreateProblem, { kind: 'field' }>) => (p.label ? `${p.label}: ${p.text}` : p.text)

// ---------------------------------------------------------------- step indicator (§3.2)
function StepNav({ step, reached, onGo, disabled }: { step: Step; reached: Step; onGo: (n: Step) => void; disabled: boolean }) {
  return (
    <nav className="setup-steps" aria-label="Passos para começar">
      <p className="setup-steps__now">Passo {step} de {STEP_COUNT} · {STEPS[step - 1]}{(step === 4 || step === 5) && <span className="setup-steps__now-opt"> (opcional)</span>}</p>
      <ol>
        {STEPS.map((name, i) => {
          const n = (i + 1) as Step
          const state = n === step ? 'current' : n <= reached ? 'done' : 'todo'
          const opt = n === 4 || n === 5
          const text = <>
            <span className="setup-steps__bar" aria-hidden />
            <span className="setup-steps__name">{name}{opt && <span className="setup-steps__opt" aria-hidden> opcional</span>}</span>
            {opt && <span className="sr-only"> (opcional)</span>}
          </>
          return (
            <li key={name} data-state={state}>
              {state === 'done'
                ? <button type="button" className="setup-steps__link" aria-disabled={disabled || undefined} onClick={() => { if (!disabled) onGo(n) }}>{text}</button>
                : <span className="setup-steps__item" aria-current={state === 'current' ? 'step' : undefined}>{text}</span>}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

// ---------------------------------------------------------------- «Pronto» (§4.9)
function Done({ state, store, session, onFinish }: { state: FolderState; store: FolderStore; session: SetupSession; onFinish: () => void }) {
  const h1 = useRef<HTMLHeadingElement>(null)
  const [downloaded, setDownloaded] = useState(false)
  const [live, setLive] = useState('')
  useEffect(() => { h1.current?.focus() }, [])
  useEffect(() => {
    const was = document.title
    document.title = `Está tudo pronto · ${BRAND.name}`
    return () => { document.title = was }
  }, [])
  const a = session.answers
  const limited = state.status === 'limited'
  const n = session.done?.previousBackups ?? 0
  const gaveNet = a.people.some((p) => p.net != null)
  const gaveAccounts = toBody(a).body.accounts.length > 0

  if (limited) {
    return (
      <main className="setup" id="setup-main">
        <div className="setup-col">
          <section className="ui-card setup-card setup-done" aria-labelledby="setup-h1">
            <span className="setup-done__icon" aria-hidden><Icon name="download" size={24} /></span>
            <h1 id="setup-h1" ref={h1} tabIndex={-1}>O ficheiro de dados está criado</h1>
            <p>Por agora, só existe {state.copy === 'failed' ? 'nesta janela' : 'neste navegador, que o pode apagar sem avisar'}. Descarrega-o e guarda-o numa pasta tua para não o perderes.</p>
            {downloaded && (
              <Notice tone="info">
                Ficheiro descarregado. Da próxima vez, escolhe «Abrir ficheiro de dados» e abre este ficheiro. Se o navegador lhe juntar «(1)» ao nome, é este o mais recente.
              </Notice>
            )}
            <div className="setup-inline-actions">
              {downloaded
                ? <Button variant="primary" onClick={onFinish}>Começar a usar</Button>
                : <>
                  <Button variant="primary" icon="download" onClick={() => { store.download(); setDownloaded(true); setLive('Ficheiro descarregado.') }}>Descarregar ficheiro</Button>
                  <Button variant="link" onClick={onFinish}>Continuar sem descarregar</Button>
                </>}
            </div>
          </section>
        </div>
        <div className="sr-only" aria-live="polite">{live}</div>
      </main>
    )
  }
  const folder = hasData(state) ? state.name : ''
  return (
    <main className="setup" id="setup-main">
      <div className="setup-col">
        <section className="ui-card setup-card setup-done" aria-labelledby="setup-h1">
          <span className="setup-done__icon setup-done__icon--ok" aria-hidden>
            <svg viewBox="0 0 24 24" width="28" height="28" className="setup-done__svg"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path className="setup-done__check" pathLength={1} d="m9 13 2 2 4-4" /></svg>
          </span>
          <h1 id="setup-h1" ref={h1} tabIndex={-1}>Está tudo pronto</h1>
          <p>O ficheiro de dados está na pasta «{folder}». A partir de agora, cada alteração fica guardada lá, com uma cópia de segurança.</p>
          {n > 0 && <Notice tone="info" title="Cópias de um ficheiro anterior">{previousCopiesAfter(n)}</Notice>}
          <h2 className="setup-done__h2">Para começar</h2>
          <ul className="setup-done__list">
            <li>Acrescenta a primeira despesa em Despesas.</li>
            <li>{gaveNet ? 'Quando o vencimento chegar, marca-o como recebido em Receitas.' : 'Acrescenta os vencimentos em Receitas.'}</li>
            {!gaveAccounts && <li>Acrescenta as tuas contas em Contas.</li>}
          </ul>
          <div className="setup-inline-actions">
            <Button variant="primary" onClick={onFinish}>Começar a usar</Button>
          </div>
        </section>
      </div>
    </main>
  )
}
