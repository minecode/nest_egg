import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { EngineClient, EngineLoad } from '../engine/client'
import { lazyNamed } from '../lazyPage'
import { loadPercent, preparingText } from '../preparing'
import { Notice } from '../primitives/Feedback'
import { followFolder, hasAnswers, newSession, type SetupSession } from '../setup/session'
import { previousCopiesBefore } from '../setup/text'
import { UNDO_ID, UndoLine } from '../setup/UndoLine'
import { Splash } from '../Splash'
import { useToast } from '../toastContext'
import { DEMO_UNAVAILABLE, hasData, notDownloaded, type FolderState, type FolderStore } from './folderStore'
import { FolderContext, PRIVACY, PRIVACY_LIMITED } from './folderContext'
import { hasUnsaved, indicatorView, onlyInWindow } from './indicator'

// the setup (P0-1) is its own chunk, fetched while the entry screen that offers it is up
const SETUP_MODULE = () => import('../setup/Setup')
const Setup = lazyNamed(SETUP_MODULE, 'Setup')
// so is what a window that is gone left behind (#294): most visits have nothing to recover
const RECOVER_MODULE = () => import('./Recover')
const Recover = lazyNamed(RECOVER_MODULE, 'Recover')
const KeptCopies = lazyNamed(RECOVER_MODULE, 'KeptCopies')

/** The setup's session and the one «Recomeçar» cleared (for its Desfazer), kept by the gate. */
type SetupState = {
  session: SetupSession | null
  setSession: Dispatch<SetStateAction<SetupSession | null>>
  cleared: SetupSession | null
  setCleared: (s: SetupSession | null) => void
}

function useFolderState(store: FolderStore): FolderState {
  return useSyncExternalStore(store.subscribe, store.getState)
}

function useEngineLoad(engine: EngineClient): EngineLoad {
  return useSyncExternalStore(engine.subscribeLoad, engine.getLoad)
}

/** Worker mode: the entry screens until a folder (or a file, in limited mode) is open, then the app (the
 *  top bar shows the storage indicator, from FolderContext). Renders at once: the engine loads in the background (FE-3). */
export function FolderGate({ store, engine, children }: { store: FolderStore; engine: EngineClient; children: ReactNode }) {
  const state = useFolderState(store)
  const toast = useToast()

  useEffect(() => {
    store.setOpenedListener((name) => toast.show({ tone: 'info', message: `Pasta «${name}» pronta. Os teus dados ficam guardados nesta pasta.` }))
    return () => store.setOpenedListener(undefined)
  }, [store, toast])

  // back on the tab: access still there? file changed in Excel?
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') void store.recheck() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [store])

  // limited mode's copy (#294): the last chance to write one that failed (iOS says nothing else before it discards a
  // page); back again, whether it is still this window's
  useEffect(() => {
    const onVisibility = () => (document.visibilityState === 'hidden' ? store.flushCopy() : store.restoreCopy(false))
    const onPageHide = () => store.flushCopy()
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) store.restoreCopy(true) }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [store])

  // a change that is not in the folder yet: the indicator says so, and so does a toast that stays, with what to do
  // (mensagens.md §3, write_failed and permission_lost). The pages go on as after any change: it is made (QA-D11).
  // Not with the folder in another window: the notice under the top bar says it, with «Usar aqui» (StorageNotices)
  const trouble = hasUnsaved(state) && state.status !== 'locked-elsewhere' ? indicatorView(state, 0) : null
  const problem = trouble && `${trouble.title} ${trouble.detail}`
  const { status } = state
  useEffect(() => {
    if (!problem) return
    toast.show({
      key: 'storage', tone: 'error', message: problem,
      action: status === 'lost' ? { label: 'Dar acesso outra vez', run: () => void store.grant() }
        : status === 'external-change' ? { label: 'Usar a versão do ficheiro', run: () => void store.useFileVersion() }
          : { label: 'Tentar outra vez', run: () => void store.retrySave() },
    })
    return () => toast.dismiss('storage')
  }, [problem, status, store, toast])

  // the browser's own question when leaving would lose a change: in limited mode, not downloaded (§5.4); with a
  // folder, not in it yet (QA-D14). Only while it is true: with everything saved, closing never asks
  const dirty = notDownloaded(state) || onlyInWindow(state)
  useEffect(() => {
    if (!dirty) return
    const onLeave = (e: BeforeUnloadEvent) => { e.preventDefault(); store.markLeaving() }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [dirty, store])

  // the setup (P0-1): its answers live here, in memory only, while the person moves between the entry screen,
  // the steps and other folders; the browser asks before the tab closes with answers not created yet (§2)
  const [session, setSession] = useState<SetupSession | null>(null)
  const [cleared, setCleared] = useState<SetupSession | null>(null)
  const setup: SetupState = { session, setSession, cleared, setCleared }
  const answering = hasAnswers(session)
  useEffect(() => {
    if (!answering) return
    const onLeave = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [answering])
  // another (empty) folder: the household's name follows its name unless the person changed it (§2)
  const emptyName = state.status === 'empty' ? state.name : null
  const [lastEmpty, setLastEmpty] = useState(emptyName)
  if (emptyName !== lastEmpty) {
    setLastEmpty(emptyName)
    if (emptyName != null && session) setSession(followFolder(session, emptyName))
  }
  // the answers end when data opens (another folder or file: there is nothing left to create), and «Pronto»
  // ends when its folder is left. Not with the demo: the person comes back from it to where they were
  const dataOpen = hasData(state) && !(state.status === 'limited' && state.demo)
  if (session && !session.creating && (session.done ? !dataOpen : dataOpen)) setSession(null)

  // splash, phase 2: reading the remembered folder (a moment), same screen as before React
  if (state.status === 'checking') return <Splash engine={engine} />
  const wizardHere = state.status === 'empty' || state.status === 'limited-pick' || state.status === 'unsupported'
  if (session && (session.done ? dataOpen : session.active && (wizardHere || session.creating))) {
    return (
      <Suspense fallback={<Splash engine={engine} />}>
        <Setup store={store} engine={engine} state={state} session={session} setSession={setSession}
          onExit={() => setSession((s) => (s ? { ...s, active: false } : s))}
          onFinish={() => setSession(null)}
          // the answers go only if the file does open (above); if it does not, they are still there
          onOpenExisting={() => { setSession((s) => (s ? { ...s, active: false } : s)); void store.reopen() }} />
      </Suspense>
    )
  }
  if (!hasData(state)) return <Suspense fallback={<Splash engine={engine} />}><EntryScreen state={state} store={store} engine={engine} setup={setup} /></Suspense>
  return <OpenFolder state={state} store={store}>{children}</OpenFolder>
}

/** A folder (or a file) is open: the app, with the folder's state in context for the top bar. */
function OpenFolder({ state, store, children }: { state: Extract<FolderState, { ws: string }>; store: FolderStore; children: ReactNode }) {
  const value = useMemo(() => ({ state, store }), [state, store])
  return (
    <FolderContext value={value}>
      {state.status === 'limited' && state.demo && <DemoStrip store={store} />}
      {children}
    </FolderContext>
  )
}

// ---------------------------------------------------------------- above the app
/** The demo strip sits above the top bar and scrolls away: the indicator already says «Dados de
 *  exemplo» (proposal #173 §3). The indicator itself is in the top bar (App, shell chunk). */
function DemoStrip({ store }: { store: FolderStore }) {
  return (
    <p className="storage-demo" role="status">
      <span>Estás a ver dados de exemplo. Nada é guardado.</span>
      <button type="button" className="link" onClick={() => void store.leaveDemo()}>Começar com os meus dados</button>
    </p>
  )
}

// ---------------------------------------------------------------- entry screens (ligar-pasta §2–§5)
function EntryScreen({ state, store, engine, setup }: { state: FolderState; store: FolderStore; engine: EngineClient; setup: SetupState }) {
  const load = useEngineLoad(engine)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [state.status])  // each screen announces itself
  const offersSetup = state.status === 'empty' || state.status === 'limited-pick'
  useEffect(() => { if (offersSetup) SETUP_MODULE().catch(() => { /* fetched again on use */ }) }, [offersSetup])

  // L1's list stays after its last copy is deleted: it has yet to say so
  const [hadCopies, setHadCopies] = useState(false)
  if (state.status === 'limited-pick' && state.copies && !hadCopies) setHadCopies(true)

  const progress = loadPercent(load)
  const preparing = progress != null ? preparingText(progress) : null
  const failed = load.state === 'failed'

  let body: ReactNode
  switch (state.status) {
    case 'no-folder':
      body = (
        <>
          <h1 ref={heading} tabIndex={-1}>Onde queres guardar os teus dados?</h1>
          <p>{PRIVACY}</p>
          {state.problem === 'denied' && <p className="entry-problem" role="alert">Sem acesso à pasta, não conseguimos guardar os teus dados.</p>}
          {state.problem === 'demo' && <p className="entry-problem" role="alert">{DEMO_UNAVAILABLE}</p>}
          <p className="entry-muted">Sugestão: Documentos › Pé-de-meia. O navegador vai perguntar qual é a pasta e se o Pé-de-meia pode ver e guardar ficheiros nela: escolhe <b>Permitir</b> ou <b>Permitir em todas as visitas</b>.</p>
          <div className="entry-actions">
            <button type="button" className="primary" onClick={() => void store.choose()}>{state.problem === 'denied' ? 'Tentar outra vez' : 'Escolher pasta'}</button>
            <button type="button" onClick={() => void store.choose()}>Abrir pasta existente</button>
            <button type="button" className="link" onClick={() => void store.openDemo()} disabled={failed}>Experimentar com dados de exemplo</button>
          </div>
          <p className="entry-muted">Se a pasta estiver no OneDrive, iCloud ou Google Drive, esse serviço também guarda uma cópia.</p>
        </>
      )
      break
    case 'needs-permission':
      body = (
        <>
          <h1 ref={heading} tabIndex={-1}>Continuar com «{state.name}»?</h1>
          <p>O navegador precisa da tua autorização para abrir a pasta outra vez.</p>
          {state.problem === 'demo' && <p className="entry-problem" role="alert">{DEMO_UNAVAILABLE}</p>}
          <div className="entry-actions">
            <button type="button" className="primary" onClick={() => void store.grant()}>Abrir pasta</button>
            <button type="button" onClick={() => void store.choose()}>Usar outra pasta</button>
            <button type="button" className="link" onClick={() => void store.forget()}>Esquecer esta pasta</button>
          </div>
          <p className="entry-muted">Para não teres de autorizar sempre, escolhe <b>Permitir em todas as visitas</b>.</p>
        </>
      )
      break
    case 'opening':
      body = (
        <>
          <h1 ref={heading} tabIndex={-1}>A abrir «{state.name}»</h1>
          {progress != null
            ? <progress className="splash__bar" max={100} value={progress} aria-label="A preparar a app" />
            : <progress className="splash__bar" aria-label="A ler o ficheiro de dados" />}
          <p role="status">{preparing ?? 'A ler o ficheiro de dados…'}</p>
        </>
      )
      break
    case 'empty':
      body = <EmptyFolder state={state} store={store} headingRef={heading} setup={setup} />
      break
    case 'unreadable':
      body = (
        <>
          {state.format === 'old' ? <>
            <h1 ref={heading} tabIndex={-1}>O ficheiro de dados desta pasta está num formato antigo</h1>
            <p>O Pé-de-meia já não abre este formato. Converte o ficheiro para o formato atual e volta a escolher a pasta. Não alterámos nada.</p>
          </> : state.format === 'newer' ? <>
            <h1 ref={heading} tabIndex={-1}>Este ficheiro precisa de uma versão mais recente da app</h1>
            <p>Recarrega a página para atualizar a app. Não alterámos nada.</p>
          </> : <>
            <h1 ref={heading} tabIndex={-1}>Não conseguimos ler o ficheiro de dados desta pasta</h1>
            <p>O ficheiro pode estar danificado ou ter sido criado por outro programa. Não alterámos nada.</p>
            {state.unsaved && <p>As alterações que ainda não foram guardadas continuam aqui.</p>}
          </>}
          <div className="entry-actions">
            {state.format ? <button type="button" className="primary" onClick={() => void store.choose()}>Escolher outra pasta</button> : <>
              {/* it may only be open or being written in another program: the same folder, once more (QA-D13) */}
              <button type="button" className="primary" onClick={() => void store.reopen()}>Tentar outra vez</button>
              {/* another folder would lose what is only here (QA-D15) */}
              {state.unsaved
                ? <button type="button" onClick={() => store.downloadUnsaved()}>Descarregar ficheiro</button>
                : <button type="button" className="link" onClick={() => void store.choose()}>Escolher outra pasta</button>}
            </>}
          </div>
        </>
      )
      break
    case 'recover':
      body = <Recover state={state} store={store} engineFailed={failed} headingRef={heading} />
      break
    case 'unsupported':
      body = (
        <>
          <h1 ref={heading} tabIndex={-1}>Modo limitado</h1>
          <p>Neste navegador, abres ou crias um ficheiro de dados e, no fim, <b>descarregas</b> esse ficheiro. Só conta o que descarregares.</p>
          <p>Entre visitas, pode ficar uma cópia neste navegador, que a pode apagar sem avisar. Não há cópias de segurança automáticas.</p>
          <p>{PRIVACY_LIMITED}</p>
          <p className="entry-desktop">Para guardar diretamente na tua pasta, usa o Chrome ou o Edge num computador.</p>
          <div className="entry-actions">
            <button type="button" className="primary" onClick={() => store.continueLimited()}>Continuar em modo limitado</button>
            <button type="button" className="link" onClick={() => void store.openDemo()} disabled={failed}>Ver os dados de exemplo</button>
          </div>
        </>
      )
      break
    case 'limited-pick':
      body = (
        <>
          <h1 ref={heading} tabIndex={-1}>Abrir o ficheiro de dados</h1>
          {hadCopies && <Suspense fallback={null}><KeptCopies copies={state.copies ?? []} store={store} headingRef={heading} /></Suspense>}
          <p>O ficheiro abre só neste navegador. Quando acabares, descarrega-o para guardares as alterações.</p>
          {state.error && <p className="entry-problem" role="alert">{state.error}</p>}
          <div className="entry-actions">
            <FilePickButton className="primary" label="Abrir ficheiro de dados" onFile={(f) => { setup.setCleared(null); void store.openFile(f) }} disabled={failed} />
            <StartButtons setup={setup} folderName={null} primary={false} />
            <button type="button" className="link" onClick={() => { setup.setCleared(null); void store.openDemo() }} disabled={failed}>Ver os dados de exemplo</button>
          </div>
          <ClearedLine setup={setup} />
          <p className="entry-muted">Se começares do zero, respondes a umas perguntas e criamos o ficheiro nesta janela. No fim, descarrega-o para o guardares.</p>
        </>
      )
      break
    default:
      body = null
  }

  return (
    <main className="entry" data-state={state.status}>
      <div className="entry-card">
        {body}
        {failed
          ? <div className="entry-problem" role="alert">
            {/* mensagens.md engine_load_failed */}
            <p>Não foi possível preparar a app. Recarrega a página para tentar outra vez.</p>
            <button type="button" className="ui-button ui-button--primary" onClick={() => window.location.reload()}>Recarregar</button>
          </div>
          : preparing && state.status !== 'opening' && <p className="entry-muted" role="status">{preparing}</p>}
      </div>
    </main>
  )
}

function EmptyFolder({ state, store, headingRef, setup }: {
  state: Extract<FolderState, { status: 'empty' }>; store: FolderStore; headingRef: React.RefObject<HTMLHeadingElement | null>; setup: SetupState
}) {
  // after «Usar esta pasta mesmo assim», or coming back from the setup, the 3a screen itself
  const [useAnyway, setUseAnyway] = useState(() => !!setup.session)
  if (state.otherFiles && !useAnyway) {
    return (
      <>
        <h1 ref={headingRef} tabIndex={-1}>Esta pasta já tem outros ficheiros</h1>
        <p>Podemos guardar aqui o ficheiro de dados. Não mexemos nos outros ficheiros. Para manter tudo arrumado, sugerimos uma pasta só para o Pé-de-meia.</p>
        <div className="entry-actions">
          <button type="button" className="primary" onClick={() => void store.choose()}>Escolher outra pasta</button>
          <button type="button" onClick={() => setUseAnyway(true)}>Usar esta pasta mesmo assim</button>
        </div>
        <p className="entry-muted">Dica: na janela do navegador, usa «Nova pasta».</p>
      </>
    )
  }
  // 3a «Pasta pronta para começar» (assistente.md §4.0, ligar-pasta §3)
  return (
    <>
      <h1 ref={headingRef} tabIndex={-1}>Pasta pronta para começar</h1>
      <p>A pasta «{state.name}» ainda não tem um ficheiro de dados. Podes começar do zero, respondendo a umas perguntas, ou abrir um ficheiro de dados que já tenhas.</p>
      {state.backups > 0 && <Notice tone="info">{previousCopiesBefore(state.backups)}</Notice>}
      {state.error && <p className="entry-problem" role="alert">{state.error}</p>}
      <div className="entry-actions">
        <StartButtons setup={setup} folderName={state.name} primary />
        <FilePickButton label="Abrir ficheiro de dados" onFile={(f) => { setup.setCleared(null); void store.seed(f) }} />
        <button type="button" className="link" onClick={() => { setup.setCleared(null); void store.choose() }}>Escolher outra pasta</button>
      </div>
      <ClearedLine setup={setup} />
      <p className="entry-muted">O ficheiro original fica como está.</p>
      <p className="entry-muted">Só criamos o ficheiro de dados no fim. Até lá, não mudamos nada na pasta.</p>
    </>
  )
}

/** «Começar do zero», or with answers in memory «Continuar onde ficaste» and «Recomeçar» (§4.0). */
function StartButtons({ setup, folderName, primary }: { setup: SetupState; folderName: string | null; primary: boolean }) {
  const { session, setSession, setCleared } = setup
  if (!session) {
    return (
      <button type="button" className={primary ? 'primary' : undefined}
        onClick={() => { setCleared(null); setSession(newSession(folderName)) }}>Começar do zero</button>
    )
  }
  return (
    <>
      <button type="button" className={primary ? 'primary' : undefined} data-setup="continue"
        onClick={() => { setCleared(null); setSession({ ...session, active: true }) }}>Continuar onde ficaste</button>
      {/* Q6 (owner, 2026-12-24): no question, an undo line instead */}
      <button type="button" className="link" onClick={() => {
        setCleared(session)
        setSession(null)
        requestAnimationFrame(() => document.getElementById(UNDO_ID)?.focus())
      }}>Recomeçar</button>
    </>
  )
}

/** «Respostas apagadas. [Desfazer]» after «Recomeçar»: Desfazer brings the answers and the step back (§4.0). */
function ClearedLine({ setup }: { setup: SetupState }) {
  const [restored, setRestored] = useState(false)
  const { cleared } = setup
  const live = cleared ? 'Respostas apagadas.' : restored ? 'Respostas repostas.' : ''
  return (
    <>
      {cleared && <UndoLine text="Respostas apagadas." onUndo={() => {
        setup.setSession({ ...cleared, active: false })
        setup.setCleared(null)
        setRestored(true)
        requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-setup="continue"]')?.focus())
      }} />}
      <span className="sr-only" aria-live="polite">{live}</span>
    </>
  )
}

function FilePickButton({ label, onFile, className, disabled }: { label: string; onFile: (f: File) => void; className?: string; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => input.current?.click()}>{label}</button>
      <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden
        aria-label={label} tabIndex={-1}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} />
    </>
  )
}
