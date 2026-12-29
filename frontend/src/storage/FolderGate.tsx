import { Suspense, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { EngineClient } from '../engine/client'
import { lazyNamed } from '../lazyPage'
import { followFolder, hasAnswers } from '../setup/kept'
import type { SetupSession } from '../setup/session'
import { Splash } from '../Splash'
import { useToast } from '../toastContext'
import { openedText } from './copyText'
import type { SetupState } from './EntryScreens'
import { hasData, notDownloaded, type FolderState, type FolderStore } from './folderStore'
import { FolderContext } from './folderContext'
import { hasUnsaved, indicatorView, onlyInWindow } from './indicator'

// the screens where the user answers something are their own chunk (#351), fetched when one of them is needed; so is the
// setup (P0-1), fetched while the entry screen that offers it is up
const ENTRY_MODULE = () => import('./EntryScreens')
const EntryScreen = lazyNamed(ENTRY_MODULE, 'EntryScreen')
const Setup = lazyNamed(() => import('../setup/Setup'), 'Setup')

function useFolderState(store: FolderStore): FolderState {
  return useSyncExternalStore(store.subscribe, store.getState)
}

/** Worker mode: the entry screens until a folder (or a file, in limited mode) is open, then the app (the
 *  top bar shows the storage indicator, from FolderContext). Renders at once: the engine loads in the background (FE-3). */
export function FolderGate({ store, engine, children }: { store: FolderStore; engine: EngineClient; children: ReactNode }) {
  const state = useFolderState(store)
  const toast = useToast()

  useEffect(() => {
    store.setOpenedListener((name, copyAt) => toast.show({
      tone: 'info', message: copyAt ? openedText(copyAt, Date.now()) : `Pasta «${name}» pronta. Os teus dados ficam guardados nesta pasta.`,
    }))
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

  // with data open, the entry screens are fetched before they are needed: one of them gives the file with a change that
  // is only in this window (QA-D15), and it has to be there without a network too
  const open = hasData(state)
  useEffect(() => { if (open) ENTRY_MODULE().catch(() => { /* fetched again on use */ }) }, [open])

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
  // splash, phase 2: reading the remembered folder, then its file. The same screen as before React, never a card (#351)
  if (state.status === 'checking' || state.status === 'opening') return <Splash engine={engine} />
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
