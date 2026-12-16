import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, type Workspace } from './api'
import { saveFile } from './download'
import { qk } from './queryKeys'
import { useConfirm } from './primitives/confirmContext'
import { ErrorText, Field, Modal } from './ui'

export function WorkspacesDialog({ workspaces, current, onSelect, onClose }: {
  workspaces: Workspace[]; current: string | null; onSelect: (id: string) => void; onClose: () => void
}) {
  const qc = useQueryClient()
  const ask = useConfirm()
  const [name, setName] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [info, setInfo] = useState<string | null>(null)

  // Every query key starts with 'workspaces', a workspace id or 'simulate' (queryKeys.ts): refetch the
  // list, everything of the workspace whose file changed, and simulations (they read its IRS tables).
  const refresh = (id?: string) => Promise.all([
    qc.invalidateQueries({ queryKey: qk.workspaces() }),
    qc.invalidateQueries({ queryKey: qk.simulateAll() }),
    ...(id ? [qc.invalidateQueries({ queryKey: qk.ws(id) })] : []),
  ])
  const create = useMutation({
    mutationFn: () => api.createWorkspace(name, file!),
    onSuccess: async (ws) => {
      await refresh()
      setName(''); setFile(null)
      setInfo(`Criado “${ws.name}”: anos ${ws.validation.years.join(', ')}; pessoas ${ws.validation.people.join(', ') || '—'}.` +
        (ws.validation.warnings.length ? ` Avisos: ${ws.validation.warnings.join('; ')}` : ''))
      onSelect(ws.id)
    },
  })
  const rename = useMutation({
    mutationFn: ({ id, n }: { id: string; n: string }) => api.renameWorkspace(id, n),
    onSuccess: (_, { id }) => { setEditing(null); refresh(id) },
  })
  const replace = useMutation({
    mutationFn: ({ id, f }: { id: string; f: File }) => api.replaceWorkspaceFile(id, f),
    onSuccess: (ws, { id }) => { setInfo(`Ficheiro de “${ws.name}” substituído (o anterior ficou numa cópia de segurança).`); refresh(id) },
  })
  const download = useMutation({
    mutationFn: (id: string) => api.downloadWorkspaceFile(id),
    onSuccess: saveFile,
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteWorkspace(id),
    onSuccess: async (_, id) => {
      await refresh(id)
      if (id === current) {
        const next = workspaces.find((w) => w.id !== id)
        if (next) onSelect(next.id)
      }
    },
  })

  return (
    <Modal title="Pastas" onClose={onClose} size="lg">
      <p className="hint">Cada workspace é um ficheiro .xlsx com o template do “Balanço financeiro”. A app lê e escreve nesse ficheiro; descarrega-o para o abrires no Excel ou importares no Google Sheets.</p>
      <ul className="ws-list">
        {workspaces.map((w) => (
          <li key={w.id} className={w.id === current ? 'current' : ''}>
            {editing === w.id ? (
              <form className="ws-rename" onSubmit={(e) => { e.preventDefault(); rename.mutate({ id: w.id, n: editName }) }}>
                <input value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus aria-label="Novo nome" />
                <button type="submit">Guardar</button>
                <button type="button" onClick={() => setEditing(null)}>Cancelar</button>
              </form>
            ) : (
              <div className="ws-main">
                <button className="link" onClick={() => { onSelect(w.id); onClose() }}>
                  <b>{w.name}</b>{w.id === current && <span className="badge ok">ativo</span>}
                </button>
                <span className="hint">{w.original_filename ?? 'xlsx'} · atualizado {new Date(w.updated_at).toLocaleString('pt-PT')}</span>
              </div>
            )}
            <div className="ws-actions">
              <button onClick={() => { setEditing(w.id); setEditName(w.name) }}>Renomear</button>
              <button type="button" onClick={() => download.mutate(w.id)} disabled={download.isPending && download.variables === w.id}>Descarregar</button>
              <label className="button">
                Substituir ficheiro
                <input type="file" accept=".xlsx" hidden onChange={async (e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f && await ask({
                    title: `Substituir o ficheiro de dados de «${w.name}»?`,
                    body: `O Pé-de-meia passa a usar «${f.name}». O que mudaste na app e não está nesse ficheiro deixa de aparecer. Antes, guardamos uma cópia de segurança.`,
                    confirmLabel: 'Substituir ficheiro',
                  })) replace.mutate({ id: w.id, f })
                }} />
              </label>
              <button onClick={async () => {
                if (await ask({
                  title: `Esquecer «${w.name}»?`,
                  body: 'A pasta deixa de aparecer no Pé-de-meia. O ficheiro de dados não é apagado.',
                  confirmLabel: 'Esquecer pasta',
                })) remove.mutate(w.id)
              }}>Esquecer pasta</button>
            </div>
          </li>
        ))}
      </ul>
      <ErrorText error={rename.error || replace.error || remove.error || download.error} />
      {info && <div className="notice ok-notice">{info}</div>}

      <form className="form" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
        <h3>Novo workspace</h3>
        <div className="row-2">
          <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="ex.: Casa, Empresa, Simulação 2027" required /></Field>
          <Field label="Ficheiro .xlsx" hint="Tem de seguir o template (Sumário, Receitas AA, Despesas AA).">
            <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
          </Field>
        </div>
        <ErrorText error={create.error} />
        <div className="form-actions">
          <button type="submit" className="primary" disabled={!name || !file || create.isPending}>{create.isPending ? 'A validar…' : 'Criar workspace'}</button>
        </div>
      </form>
    </Modal>
  )
}
