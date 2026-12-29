import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Suspense, useEffect, useId, useRef, useState, ViewTransition, type ReactNode } from 'react'
import type { Kind } from './AddEntry'
import { api } from './api'
import { ChartDefs } from './ChartFrame'
import { ColorsProvider } from './colorsContext'
import { ErrorBoundary } from './ErrorBoundary'
import { lazyNamed, PAGE_MODULES, prefetchWhenIdle } from './lazyPage'
import { useMotionOK } from './motion'
import { TARGET_ROUTE, useIncomplete } from './incomplete'
import { IncompletePanel } from './IncompletePanel'
import { lastExpenseDate } from './itemDates'
import { PageHead, SectionNav } from './PageHead'
import { UNDO_NOTHING } from './pageHeadText'
import { PageBody } from './Pages'
import { ymOf } from './period'
import { Skeleton } from './primitives/Feedback'
import { qk } from './queryKeys'
import { addActionFor, BACK_LABEL, BACK_NAME, detailParent, detailTitle, isYearly, SUBS, TITLES, useRoute, type Route } from './routing'
import { useFolder } from './storage/folderContext'
import { StorageNotices } from './storage/StorageNotices'
import { useTheme } from './themePref'
import { BottomNav, MAIN_ID, NavLink, SkipLink, TopBar } from './TopBar'
import { PHONE, useMedia } from './useMedia'
import { useUndo } from './useUndo'
import { useNewDay } from './newDay'
import { useWorkspace } from './useWorkspace'

// the dialogs are their own chunks too (FE-3), prefetched with the pages
const DIALOG_MODULES = { addEntry: () => import('./AddEntry'), workspaces: () => import('./Workspaces') }
const AddEntryDialog = lazyNamed(DIALOG_MODULES.addEntry, 'AddEntryDialog')
const WorkspacesDialog = lazyNamed(DIALOG_MODULES.workspaces, 'WorkspacesDialog')

const addParam = () => new URLSearchParams(location.search).get('add') as Kind | null

/** Layout and route switch. State lives in hooks (useWorkspace, useRoute, useUndo) and providers
 *  (main.tsx), so the Phase 2 Folder/Engine/Session providers slot in without growing this file. */
export default function App() {
  const qc = useQueryClient()
  const [theme, setTheme] = useTheme()
  const { workspaces, ws, setWs, meta, year, setYear } = useWorkspace()
  useNewDay(ws)
  const [add] = useState(addParam)
  const { route, focus, focusAt, go, pending, headingSeq } = useRoute(add)
  const { page, sub } = route
  const motionOK = useMotionOK()
  const heading = useRef<HTMLHeadingElement>(null)
  // after a navigation from the top bar, the keyboard focus goes to the new page's heading
  useEffect(() => { if (headingSeq) heading.current?.focus() }, [headingSeq])
  // the other pages' chunks, once the first screen is up (FE-3)
  useEffect(() => { prefetchWhenIdle([...Object.values(PAGE_MODULES), ...Object.values(DIALOG_MODULES)]) }, [])
  // ?add=<kind> opens the add dialog only where that kind is offered (not ?add=despesa#contas, which
  // would otherwise open it later, on the first page that has an add button)
  const [dialog, setDialog] = useState<'workspaces' | 'add' | null>(() =>
    add && addActionFor(page, sub)?.kinds.includes(add) ? 'add' : null)
  // the page the statement import was opened from, for its «Voltar a …» link (none when opened directly)
  const [prevRoute, setPrevRoute] = useState<Route>(route)
  const [backTo, setBackTo] = useState<Route | null>(null)
  if (prevRoute !== route) {
    setPrevRoute(route)
    if (page === 'extrato' && prevRoute.page !== 'extrato') setBackTo(prevRoute)
  }
  const [salaryEdit, setSalaryEdit] = useState<{ month: number; person: number } | null>(null)
  const { undo, undoPending, notifyWrite } = useUndo(ws)

  // the open folder (worker mode), or null in the dev harness
  const folder = useFolder()
  // dev harness, no workspace yet: open the dialog to create one (once per list received; it can be closed).
  // Never in folder mode (#139): the folder is chosen at the gate, and an empty list there means its file went away
  const list = workspaces.data?.workspaces
  const [setupFor, setSetupFor] = useState<typeof list>(undefined)
  if (list && list !== setupFor) {
    setSetupFor(list)
    if (!list.length && !folder) setDialog('workspaces')
  }

  const refresh = useMutation({
    mutationFn: () => api.refresh(ws!),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.ws(ws) }),
  })

  const addAction = addActionFor(page, sub)
  const addKinds = addAction?.kinds
  // a detail page (#dashboard/patrimonio): its own title, «‹ Visão geral» to its page, no sections
  const detail = detailTitle(page, sub)
  const [pageTitle] = TITLES[page]
  const title = detail ?? pageTitle
  const yearly = isYearly(page, sub)
  const subs = SUBS[page]

  // «Por completar» (top bar counter and its non-modal side panel, #193)
  const incomplete = useIncomplete(ws, year, meta.data?.today)
  const [panelOpen, setPanelOpen] = useState(false)
  const panelId = useId()
  const counter = useRef<HTMLButtonElement>(null)

  // the header's persistent controls (painel.md §3.7): Desfazer is always there, with the reason when it
  // cannot undo (a folder with no backups yet has nothing to undo)
  const fs = folder?.state
  const limited = fs?.status === 'limited'
  // (limited mode and the demo keep their backups in memory: undo works there too, checked in #193)
  const undoBlocked = (fs?.status === 'ready' && fs.backups === 0) || !ws ? UNDO_NOTHING : null
  const demo = fs?.status === 'limited' && fs.demo
  // «ficheiro lido às …»: the last time the app asked the engine for the file's data (each answer re-reads
  // the file when it changed); limited mode: when the file was opened (the first answer for it)
  const readAt = meta.dataUpdatedAt
  const [opened, setOpened] = useState<{ ws: string | null; at: number } | null>(null)
  if (readAt && (!opened || opened.ws !== ws)) setOpened({ ws, at: readAt })
  // «Despesas até …» (#189): the most recent date of the current month's expenses (the same query as the pages')
  const todayIso = meta.data?.today
  const now = todayIso ? ymOf(todayIso) : null
  const thisYear = useQuery({
    queryKey: qk.expenses(ws, now?.year ?? null), queryFn: () => api.expenses(ws!, now!.year),
    enabled: !!ws && !!now && !!meta.data?.years.includes(now.year),
  })
  const lastExpense = now && todayIso ? lastExpenseDate(thisYear.data, now.year, now.month, todayIso) : null
  const fresh = meta.data && readAt ? { today: meta.data.today, readAt, openedAt: opened?.at ?? readAt, limited, demo, lastExpense } : null
  const refreshProps = { onClick: () => refresh.mutate(), busy: refresh.isPending, disabled: !ws }
  // a phone (telemovel.md §3): the pages in a bar at the bottom, the freshness and «Ler o ficheiro outra vez» in
  // the indicator's popover (D3)
  const phone = useMedia(PHONE)

  return (
    <ColorsProvider value={{ map: meta.data?.workspace.settings.colors ?? {}, ws }}>
    {/* while the side panel is open, the page reserves its width (shell.css), so nothing focusable hides under it (WCAG 2.4.11) */}
    <div className="shell">
      <SkipLink />
      <TopBar page={page} go={go} people={meta.data?.people} household={meta.data?.household}
        workspaces={list} ws={ws} onSelectWs={setWs} onManage={() => setDialog('workspaces')}
        incomplete={incomplete} panelId={panelId} panelOpen={panelOpen} onTogglePanel={() => setPanelOpen((o) => !o)} counterRef={counter}
        fresh={fresh} refresh={refreshProps} />
      {/* Keyboard path: the panel comes right after the top bar in the DOM, before <main>. Tab goes
          «Por completar» → «Importar extrato» → folder → Definições → the panel («Fechar», its rows) → the page
          header and content; Shift+Tab goes back the same way. Esc closes it from anywhere. */}
      {panelOpen && incomplete && (
        <IncompletePanel id={panelId} data={incomplete} onClose={() => setPanelOpen(false)}
          // back to the counter; once it is gone (everything complete), to «Importar extrato», else <main>
          returnFocus={() => counter.current ?? document.querySelector<HTMLElement>('.topbar-rec-import') ?? document.getElementById(MAIN_ID)}
          onGo={(t, instant, month) => { setPanelOpen(false); const [p, sb] = TARGET_ROUTE[t]; go(p, sb, t, { focusHeading: true, instant, month }) }} />
      )}

      <main className="main" id={MAIN_ID} tabIndex={-1} aria-busy={pending || undefined}>
        <ChartDefs />
        <PageHead
          title={title} headingRef={heading}
          back={page === 'extrato' ? (
            <NavLink page={backTo?.page ?? 'dashboard'} sub={backTo?.sub} current={false} go={go} className="page-back" focusHeading
              aria-label={BACK_NAME[backTo?.page ?? 'dashboard']}>
              <span aria-hidden="true">‹ </span>{BACK_LABEL[backTo?.page ?? 'dashboard']}
            </NavLink>
          ) : detail && (
            <NavLink page={page} sub={detailParent(sub)} current={false} go={go} className="page-back" focusHeading aria-label={BACK_NAME[page]}>
              <span aria-hidden="true">‹ </span>{BACK_LABEL[page]}
            </NavLink>
          )}
          sections={subs && page !== 'definicoes' && !detail ? <SectionNav page={page} sub={sub} title={title} subs={subs} go={go} /> : undefined}
          year={yearly && year != null && meta.data ? { value: year, years: meta.data.years, set: setYear } : undefined}
          action={addAction && { label: addAction.label, onClick: () => { setSalaryEdit(null); setDialog('add') }, disabled: !meta.data }}
          fresh={phone ? null : fresh}
          undo={{ onClick: undo, busy: undoPending, blocked: undoBlocked }}
          refresh={phone ? undefined : refreshProps} />
        {/* notices about the folder go under the header, never above it (painel.md §3.5) */}
        <StorageNotices />

        {/* a dialog whose chunk fails to load shows its error here, under the page head; the shell keeps working.
            The dialogs themselves open in the top layer (showModal), wherever they sit in the DOM. */}
        <ErrorBoundary key={dialog ?? ''} title="Não foi possível abrir esta janela.">
          <Suspense fallback={null}>
          {/* the legacy workspaces dialog belongs to the dev harness only (#139) */}
          {dialog === 'workspaces' && list && !folder && (
            <WorkspacesDialog workspaces={list} current={ws} onSelect={setWs} onClose={() => setDialog(null)} />
          )}
          {dialog === 'add' && meta.data && ws && (salaryEdit || addKinds) && (
            <AddEntryDialog ws={ws} meta={meta.data} initialYear={salaryEdit ? year ?? undefined : undefined}
              kinds={salaryEdit ? ['salario'] : addKinds!} initialKind={salaryEdit ? 'salario' : add ?? undefined}
              initialMonth={salaryEdit?.month} initialPerson={salaryEdit?.person}
              onClose={() => setDialog(null)} onDone={notifyWrite}
              // in every «Adicionar» (D2): on a phone it is the way to the statement import, which leaves the top bar
              onImportStatement={!salaryEdit ? () => go('extrato', undefined, null, { focusHeading: true }) : undefined} />
          )}
          </Suspense>
        </ErrorBoundary>

        {/* Definições: the sections are a vertical list on the left from --breakpoint-compact (shell.css) */}
        <div className="page-sections" data-layout={page === 'definicoes' ? 'side' : undefined}>
        {subs && page === 'definicoes' && <SectionNav page={page} sub={sub} title={title} subs={subs} go={go} />}
        <div className="page-sections__body">

        {workspaces.error && <div className="notice">Não foi possível ligar ao backend: {String(workspaces.error.message)}</div>}
        {meta.error && <div className="notice">{String(meta.error.message)}</div>}
        {ws && meta.data ? (
          // Suspense above the transition: with full motion, React keeps the current page until the next
          // page's chunk is in, then swaps them inside one view transition (M3). Reduced motion: below.
          <Suspense fallback={<PageLoading />}>
            <PageTransition key={`${page}/${sub}`} motionOK={motionOK}>
              <div className="page-body">
                <ErrorBoundary key={`${page}|${ws}`}>
                  <PageBody ws={ws} meta={meta.data} year={year} route={route} focus={focus} focusAt={focusAt} go={go} notify={notifyWrite}
                    onEditSalary={(month, person) => { setSalaryEdit({ month, person }); setDialog('add') }}
                    theme={theme} setTheme={setTheme} />
                </ErrorBoundary>
              </div>
            </PageTransition>
          </Suspense>
        ) : !workspaces.error && !meta.error && (!workspaces.data || ws) && <PageLoading />}
        </div>
        </div>
      </main>
      {phone && <BottomNav page={page} go={go} />}

    </div>
    </ColorsProvider>
  )
}

/**
 * One page (keyed by route) inside a view transition, or none under reduced motion. React starts a
 * view transition for any transition that touches a <ViewTransition>, even with every class 'none',
 * so under reduced motion:
 *  - navigation is a plain update (routing.ts reads the preference at each navigation);
 *  - the page has no <ViewTransition> and its own Suspense: a page whose chunk is still on its way
 *    suspends here, not in App's Suspense above. Otherwise React would hide the previous page instead
 *    of removing it, and remove it later in the reveal commit, which counts as a transition and
 *    animates the exit of a page mounted with full motion.
 * The choice is made when the page mounts (at its navigation), so switching «Animações» in
 * Definições does not remount the page being edited; it applies from the next navigation.
 */
function PageTransition({ motionOK, children }: { motionOK: boolean; children: ReactNode }) {
  const [animate] = useState(motionOK)
  if (!animate) return <Suspense fallback={<PageLoading />}>{children}</Suspense>
  return <ViewTransition enter="page-enter" exit="page-exit" update="none" default="none">{children}</ViewTransition>
}

/** While the page (its chunk or the workbook's first answer) is on its way. */
function PageLoading() {
  return (
    <div className="page-loading" aria-busy="true">
      <Skeleton variant="block" />
    </div>
  )
}
