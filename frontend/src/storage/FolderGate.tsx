import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { EngineClient, EngineLoad } from '../engine/client'
import { loadPercent, preparingText } from '../preparing'
import { Splash } from '../Splash'
import { useToast } from '../toastContext'
import { DEMO_UNAVAILABLE, hasData, type FolderState, type FolderStore } from './folderStore'
import { FolderContext, PRIVACY } from './folderContext'
import { hasUnsaved, indicatorView } from './indicator'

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

  // a change that is not in the folder yet: the indicator says so, and so does a toast that stays, with what to do
  // (mensagens.md §3, write_failed and permission_lost). The pages go on as after any change: it is made (QA-D11).
  const trouble = hasUnsaved(state) ? indicatorView(state, 0) : null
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

  // limited mode: the browser's own question when leaving with changes not downloaded (§5.4)
  const dirty = state.status === 'limited' && !state.demo && state.dirty > 0
  useEffect(() => {
    if (!dirty) return
    const onLeave = (e: BeforeUnloadEvent) => { e.preventDefault(); store.markLeaving() }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [dirty, store])

  // splash, phase 2: reading the remembered folder (a moment), same screen as before React
  if (state.status === 'checking') return <Splash engine={engine} />
  if (!hasData(state)) return <EntryScreen state={state} store={store} engine={engine} />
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
function EntryScreen({ state, store, engine }: { state: FolderState; store: FolderStore; engine: EngineClient }) {
  const load = useEngineLoad(engine)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [state.status])  // each screen announces itself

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
      body = <EmptyFolder state={state} store={store} headingRef={heading} />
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
          </>}
          <div className="entry-actions">
            <button type="button" className="primary" onClick={() => void store.choose()}>Escolher outra pasta</button>
          </div>
        </>
      )
      break
    case 'unsupported':
      body = (
        <>
          <h1 ref={heading} tabIndex={-1}>Modo limitado</h1>
          <p>Neste navegador, o Pé-de-meia funciona em modo limitado. Podes abrir o teu ficheiro e fazer alterações, mas no fim tens de o <b>descarregar</b> para não as perderes. As cópias de segurança automáticas não funcionam. Para guardar diretamente na tua pasta, usa o Chrome ou o Edge num computador.</p>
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
          <p>O ficheiro abre só nesta janela. Quando acabares, descarrega-o para guardar as alterações.</p>
          {state.error && <p className="entry-problem" role="alert">{state.error}</p>}
          <div className="entry-actions">
            <FilePickButton className="primary" label="Abrir ficheiro de dados" onFile={(f) => void store.openFile(f)} disabled={failed} />
            <button type="button" className="link" onClick={() => void store.openDemo()} disabled={failed}>Ver os dados de exemplo</button>
          </div>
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

function EmptyFolder({ state, store, headingRef }: { state: Extract<FolderState, { status: 'empty' }>; store: FolderStore; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  const [useAnyway, setUseAnyway] = useState(false)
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
  return (
    <>
      <h1 ref={headingRef} tabIndex={-1}>A pasta «{state.name}» ainda não tem um ficheiro de dados</h1>
      <p>Abre o teu ficheiro de dados (.xlsx) para o guardarmos nesta pasta, com as cópias de segurança ao lado. O ficheiro original fica como está.</p>
      {state.error && <p className="entry-problem" role="alert">{state.error}</p>}
      <div className="entry-actions">
        <FilePickButton className="primary" label="Abrir ficheiro de dados" onFile={(f) => void store.seed(f)} />
        <button type="button" onClick={() => void store.choose()}>Escolher outra pasta</button>
      </div>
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
