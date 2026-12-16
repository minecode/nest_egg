import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { AddEntryDialog, type Kind } from './AddEntry'
import { AlertsBanner } from './AlertsBanner'
import { api } from './api'
import { Icon } from './Brand'
import { ColorsProvider } from './colorsContext'
import { ErrorBoundary } from './ErrorBoundary'
import { PageBody } from './Pages'
import { qk } from './queryKeys'
import { ADD_KINDS, ADD_LABEL, isYearly, subsFor, TITLES, useRoute } from './routing'
import { Sidebar } from './Sidebar'
import { useTheme } from './themePref'
import { useUndo } from './useUndo'
import { useWorkspace } from './useWorkspace'
import { WorkspacesDialog } from './Workspaces'

const addParam = () => new URLSearchParams(location.search).get('add') as Kind | null

/** Layout and route switch. State lives in hooks (useWorkspace, useRoute, useUndo) and providers
 *  (main.tsx), so the Phase 2 Folder/Engine/Session providers slot in without growing this file. */
export default function App() {
  const qc = useQueryClient()
  const [theme, setTheme] = useTheme()
  const { workspaces, ws, setWs, meta, year, setYear } = useWorkspace()
  const [add] = useState(addParam)
  const { route, focus, go } = useRoute(add)
  const { page, sub } = route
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

      <main className="main">
        <header className="page-head">
          <div className="page-title">
            <h1>{title}{yearly && year != null && <span className="title-year"> {year}</span>}</h1>
            <p>{shownDesc}</p>
          </div>
          <div className="controls">
            {yearly && (
              <select className="year-select" value={year ?? ''} onChange={(e) => setYear(Number(e.target.value))} aria-label="Ano">
                {meta.data?.years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            )}
            <button className="icon-btn" onClick={undo} disabled={!ws || undoPending} title="Desfazer: repor o ficheiro como estava antes da última alteração" aria-label="Desfazer">
              <Icon name="undo" size={18} />
            </button>
            <button className={`icon-btn${refresh.isPending ? ' spinning' : ''}`} onClick={() => refresh.mutate()} disabled={!ws || refresh.isPending} title="Voltar a ler o ficheiro" aria-label="Atualizar">
              <Icon name="refresh" size={18} />
            </button>
            {addKinds && (
              <button className="primary with-icon" onClick={() => { setSalaryEdit(null); setDialog('add') }} disabled={!meta.data}
                title={`Adicionar: ${addKinds.map((k) => ADD_LABEL[k].toLowerCase()).join(', ')}`}>
                <Icon name="plus" size={16} />{addKinds.length === 1 ? ADD_LABEL[addKinds[0]] : 'Adicionar'}
              </button>
            )}
          </div>
        </header>

        {subs && (
          <nav className="subnav" aria-label={`Secções de ${title}`}>
            {subs.map(([k, l]) => (
              <button key={k} className={sub === k ? 'active' : ''} aria-current={sub === k ? 'page' : undefined} onClick={() => go(page, k)}>{l}</button>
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
        {ws && meta.data && (
          <ErrorBoundary key={`${page}|${ws}`}>
            <PageBody ws={ws} meta={meta.data} year={year} route={route} focus={focus} go={go} notify={notifyWrite}
              onEditSalary={(month, person) => { setSalaryEdit({ month, person }); setDialog('add') }}
              theme={theme} setTheme={setTheme} />
          </ErrorBoundary>
        )}
      </main>

      {dialog === 'workspaces' && list && (
        <WorkspacesDialog workspaces={list} current={ws} onSelect={setWs} onClose={() => setDialog(null)} />
      )}
      {dialog === 'add' && meta.data && ws && (salaryEdit || addKinds) && (
        <AddEntryDialog ws={ws} meta={meta.data} initialYear={salaryEdit ? year ?? undefined : undefined}
          kinds={salaryEdit ? ['salario'] : addKinds!} initialKind={salaryEdit ? 'salario' : add ?? undefined}
          initialMonth={salaryEdit?.month} initialPerson={salaryEdit?.person}
          onClose={() => setDialog(null)} onDone={notifyWrite} />
      )}
    </div>
    </ColorsProvider>
  )
}
