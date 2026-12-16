import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { api } from '../api'
import { saveFile } from '../download'
import type { EngineClient, EngineLoad } from '../engine/client'
import { loadPercent, preparingText } from '../preparing'
import { Splash } from '../Splash'
import { useToast } from '../toastContext'
import { hasData, type FolderState, type FolderStore } from './folderStore'
import { StorageIndicator } from './StorageIndicator'

const PRIVACY = 'Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Pé-de-meia.'
const REMIND_AT_MIN = [3, 10]

function useFolderState(store: FolderStore): FolderState {
  return useSyncExternalStore(store.subscribe, store.getState)
}

function useEngineLoad(engine: EngineClient): EngineLoad {
  return useSyncExternalStore(engine.subscribeLoad, engine.getLoad)
}

/** Worker mode: the entry screens until a folder (or a file, in limited mode) is open, then the app with
 *  the storage bar on top. Renders at once: the engine loads in the background (FE-3). */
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
  return (
    <>
      <StorageBar state={state} store={store} />
      {children}
    </>
  )
}

// ---------------------------------------------------------------- the bar above the app
function StorageBar({ state, store }: { state: Extract<FolderState, { ws: string }>; store: FolderStore }) {
  const downloadCurrent = async () => {
    try { saveFile(await api.downloadWorkspaceFile(state.ws)) } catch { /* the indicator already says what is wrong */ }
  }
  return (
    <div className="storage-bar">
      <div className="storage-bar-row">
        {state.status === 'limited' && state.demo && (
          <p className="storage-banner" role="status">
            <span>Estás a ver dados de exemplo. Nada é guardado.</span>
            <button type="button" className="link" onClick={() => void store.leaveDemo()}>Começar com os meus dados</button>
          </p>
        )}
        {state.status === 'locked-elsewhere' && (
          <p className="storage-banner storage-banner-warning">
            <span>Esta pasta está aberta noutra janela. Só uma pode guardar de cada vez.</span>
            <button type="button" onClick={() => void store.useHere()}>Usar aqui</button>
          </p>
        )}
        {state.status === 'limited' && !state.demo && <LimitedReminder state={state} store={store} />}
        <span className="storage-bar-spacer" />
        {state.status === 'limited' && !state.demo && (
          <button type="button" className="primary" onClick={() => store.download()}>Descarregar ficheiro</button>
        )}
        <StorageIndicator state={state} store={store} onDownload={downloadCurrent} privacy={PRIVACY} />
      </div>
    </div>
  )
}

/** "Tens 3 alterações por descarregar" at 3 and 10 minutes after the first change not downloaded (§5.4). */
function LimitedReminder({ state, store }: { state: Extract<FolderState, { status: 'limited' }>; store: FolderStore }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (state.firstDirtyAt == null) return
    const timers = REMIND_AT_MIN.map((m) => setTimeout(() => setNow(Date.now()), Math.max(0, state.firstDirtyAt! + m * 60_000 - Date.now())))
    return () => timers.forEach(clearTimeout)
  }, [state.firstDirtyAt])
  if (state.firstDirtyAt == null || now - state.firstDirtyAt < REMIND_AT_MIN[0] * 60_000) return null
  const n = state.dirty
  return (
    <p className="storage-banner storage-banner-warning" role="status">
      <span>Tens {n} {n === 1 ? 'alteração' : 'alterações'} por descarregar.</span>
      <button type="button" onClick={() => store.download()}>Descarregar ficheiro</button>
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
          <h1 ref={heading} tabIndex={-1}>Não conseguimos ler o ficheiro de dados desta pasta</h1>
          <p>O ficheiro pode estar danificado ou ter sido criado por outro programa. Não alterámos nada.</p>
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
