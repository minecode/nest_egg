import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Suspense, useEffect, useRef, useState, ViewTransition, type ReactNode } from 'react'
import type { Kind } from './AddEntry'
import { AlertsBanner } from './AlertsBanner'
import { api } from './api'
import { ChartDefs } from './ChartFrame'
import { ColorsProvider } from './colorsContext'
import { ErrorBoundary } from './ErrorBoundary'
import { lazyNamed, PAGE_MODULES, prefetchWhenIdle } from './lazyPage'
import { useMotionOK } from './motion'
import { PageBody } from './Pages'
import { Button, IconButton } from './primitives/Button'
import { Skeleton } from './primitives/Feedback'
import { qk } from './queryKeys'
import { ADD_KINDS, ADD_LABEL, isYearly, subsFor, TITLES, useRoute } from './routing'
import { NavLink, Sidebar } from './Sidebar'
import { useTheme } from './themePref'
import { useUndo } from './useUndo'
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
  const [add] = useState(addParam)
  const { route, focus, go, pending, headingSeq } = useRoute(add)
  const { page, sub } = route
  const motionOK = useMotionOK()
  const heading = useRef<HTMLHeadingElement>(null)
  // after a navigation from the sidebar, the keyboard focus goes to the new page's heading
  useEffect(() => { if (headingSeq) heading.current?.focus() }, [headingSeq])
  // the other pages' chunks, once the first screen is up (FE-3)
  useEffect(() => { prefetchWhenIdle([...Object.values(PAGE_MODULES), ...Object.values(DIALOG_MODULES)]) }, [])
  const [dialog, setDialog] = useState<'workspaces' | 'add' | null>(add && add !== 'extrato' ? 'add' : null)
  const [salaryEdit, setSalaryEdit] = useState<{ month: number; person: number } | null>(null)
  const { undo, undoPending, notifyWrite } = useUndo(ws)

  // no workspace yet: open the dialog to create one (once per list received; it can be closed)
  const list = workspaces.data?.workspaces
  const [setupFor, setSetupFor] = useState<typeof list>(undefined)
  if (list && list !== setupFor) {
    setSetupFor(list)
    if (!list.length) setDialog('workspaces')
  }

  const refresh = useMutation({
    mutationFn: () => api.refresh(ws!),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.ws(ws) }),
  })

  const addKinds = ADD_KINDS[page]
  const [title, desc] = TITLES[page]
  const yearly = isYearly(page, sub)
  const salaryMode = meta.data?.salary_mode
  const subs = subsFor(page, salaryMode)
  // an IRS link while in net mode (old bookmark, mode just switched): go to the first tab
  const hidden = !!subs && !!meta.data && !subs.some(([k]) => k === sub)
  useEffect(() => { if (hidden && subs) go(page, subs[0][0]) }, [hidden, subs, go, page])
  const shownDesc = salaryMode === 'liquido' && page === 'receitas' ? 'Vencimentos e outras receitas de cada mês.' : desc

  return (
    <ColorsProvider value={{ map: meta.data?.workspace.settings.colors ?? {}, ws }}>
    <div className="shell">
      <Sidebar workspaces={list} ws={ws} onSelectWs={setWs} onManage={() => setDialog('workspaces')} people={meta.data?.people}
        page={page} go={go} theme={theme} setTheme={setTheme} />

      <main className="main" aria-busy={pending || undefined}>
        <ChartDefs />
        <header className="page-head">
          <div className="page-title">
            <h1 ref={heading} tabIndex={-1}>{title}{yearly && year != null && <span className="title-year"> {year}</span>}</h1>
            <p>{shownDesc}</p>
          </div>
          <div className="controls">
            {yearly && (
              <select className="ui-select ui-input--sm ui-input--auto year-select" value={year ?? ''} onChange={(e) => setYear(Number(e.target.value))} aria-label="Ano">
                {meta.data?.years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            )}
            <IconButton icon="undo" label="Desfazer" onClick={undo} disabled={!ws || undoPending} />
            <IconButton icon="refresh" label="Ler o ficheiro outra vez" className={refresh.isPending ? 'spinning' : undefined}
              onClick={() => refresh.mutate()} disabled={!ws || refresh.isPending} />
            {addKinds && (
              <Button variant="primary" icon="plus" onClick={() => { setSalaryEdit(null); setDialog('add') }} disabled={!meta.data}
                title={`Adicionar: ${addKinds.map((k) => ADD_LABEL[k].toLowerCase()).join(', ')}`}>
                {addKinds.length === 1 ? ADD_LABEL[addKinds[0]] : 'Adicionar'}
              </Button>
            )}
          </div>
        </header>

        {/* a dialog whose chunk fails to load shows its error here, under the page head; the shell keeps working.
            The dialogs themselves open in the top layer (showModal), wherever they sit in the DOM. */}
        <ErrorBoundary key={dialog ?? ''} title="Não foi possível abrir esta janela.">
          <Suspense fallback={null}>
          {dialog === 'workspaces' && list && (
            <WorkspacesDialog workspaces={list} current={ws} onSelect={setWs} onClose={() => setDialog(null)} />
          )}
          {dialog === 'add' && meta.data && ws && (salaryEdit || addKinds) && (
            <AddEntryDialog ws={ws} meta={meta.data} initialYear={salaryEdit ? year ?? undefined : undefined}
              kinds={salaryEdit ? ['salario'] : addKinds!} initialKind={salaryEdit ? 'salario' : add ?? undefined}
              initialMonth={salaryEdit?.month} initialPerson={salaryEdit?.person}
              onClose={() => setDialog(null)} onDone={notifyWrite} />
          )}
          </Suspense>
        </ErrorBoundary>

        {subs && (
          <nav className="subnav" aria-label={`Secções de ${title}`}>
            {subs.map(([k, l]) => (
              <NavLink key={k} page={page} sub={k} current={sub === k} go={go} className="subnav-item">{l}</NavLink>
            ))}
          </nav>
        )}

        {ws && year != null && meta.data && page !== 'definicoes' && page !== 'extrato' && (
          <AlertsBanner ws={ws} year={year} today={meta.data.today} onGo={(t) => {
            if (t === 'despesas_sem_nota') go('despesas', 'tabela', t)
            else if (t === 'extras_sem_nota') go('receitas', 'vencimentos', t)
            else go('receitas', 'outras', t)
          }} />
        )}
        {workspaces.error && <div className="notice">Não foi possível ligar ao backend: {String(workspaces.error.message)}</div>}
        {meta.error && <div className="notice">{String(meta.error.message)}</div>}
        {ws && meta.data ? (
          // Suspense above the transition: with full motion, React keeps the current page until the next
          // page's chunk is in, then swaps them inside one view transition (M3). Reduced motion: below.
          <Suspense fallback={<PageLoading />}>
            <PageTransition key={`${page}/${sub}`} motionOK={motionOK}>
              <div className="page-body">
                <ErrorBoundary key={`${page}|${ws}`}>
                  <PageBody ws={ws} meta={meta.data} year={year} route={route} focus={focus} go={go} notify={notifyWrite}
                    onEditSalary={(month, person) => { setSalaryEdit({ month, person }); setDialog('add') }}
                    theme={theme} setTheme={setTheme} />
                </ErrorBoundary>
              </div>
            </PageTransition>
          </Suspense>
        ) : !workspaces.error && !meta.error && (!workspaces.data || ws) && <PageLoading />}
      </main>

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
