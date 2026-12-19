import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { AccountsSettings } from './Accounts'
import { api } from './api'
import { qk } from './queryKeys'
import { ColorPick } from './colors'
import { usePalette } from './colorsContext'
import { ColorsSettings, AvailableLimitSettings } from './SettingsMore'
import { ProjectionSettings } from './Projection'
import { PeopleSettings } from './SettingsMore'
import { IrsTablesSettings } from './IrsTables'
import { SalaryModeSettings } from './SalaryModeSettings'
import { ErrorText } from './ui'

export type SettingsSection = 'categorias' | 'contas' | 'pessoas' | 'vencimento' | 'irs' | 'projecao' | 'aparencia'

type Rename = { old: string; section: 'regular' | 'temporaria'; year?: number }

export function SettingsPage({ ws, years, defaultYear, onDone, section = 'categorias', appearance }: {
  ws: string; years: number[]; defaultYear: number; onDone: (msg: string) => void; section?: SettingsSection; appearance?: ReactNode
}) {
  const qc = useQueryClient()
  const palette = usePalette()
  const cats = useQuery({ queryKey: qk.categories(ws), queryFn: () => api.categories(ws) })
  const [renaming, setRenaming] = useState<Rename | null>(null)
  const [renameTo, setRenameTo] = useState('')
  const [adding, setAdding] = useState<string | null>(null)  // group name, '__group__' or '__temp__'
  const [newName, setNewName] = useState('')
  const [newGroup, setNewGroup] = useState('')
  const [tempYear, setTempYear] = useState(defaultYear)

  const after = async (msg: string) => {
    await qc.invalidateQueries({ queryKey: qk.ws(ws) })
    setRenaming(null); setAdding(null); setNewName(''); setNewGroup('')
    onDone(msg)
  }
  const rename = useMutation({
    mutationFn: (b: Rename & { new: string }) => api.renameCategory(ws, b),
    onSuccess: (r, b) => after(`“${b.old}” passou a “${b.new}” (${r.changed.length} célula(s))`),
  })
  const add = useMutation({
    mutationFn: (b: { name: string; section: 'regular' | 'temporaria'; group?: string; new_group?: string; year?: number }) => api.addCategory(ws, b),
    onSuccess: (_, b) => after(b.section === 'temporaria'
      ? `Categoria temporária “${b.name}” criada em ${b.year}`
      : b.new_group ? `Grupo “${b.new_group}” criado com “${b.name}” em todos os anos` : `“${b.name}” adicionada a ${b.group} em todos os anos`),
  })
  const busy = rename.isPending || add.isPending

  if (section === 'contas') return <div className="grid"><AccountsSettings ws={ws} onDone={onDone} /><AvailableLimitSettings ws={ws} onDone={onDone} /></div>
  if (section === 'pessoas') return <div className="grid"><PeopleSettings ws={ws} onDone={onDone} /></div>
  if (section === 'vencimento') return <div className="grid"><SalaryModeSettings ws={ws} onDone={onDone} /></div>
  if (section === 'irs') return <div className="grid"><IrsTablesSettings ws={ws} onDone={onDone} /></div>
  if (section === 'projecao') return <div className="grid"><ProjectionSettings ws={ws} onDone={onDone} /></div>
  if (section === 'aparencia') return <div className="grid">{appearance}<ColorsSettings ws={ws} years={years} defaultYear={defaultYear} /></div>

  const label = (text: string, r: Rename, cls = '') => renaming && renaming.old === text && renaming.section === r.section && renaming.year === r.year ? (
    <form className="inline-edit" onSubmit={(e) => { e.preventDefault(); rename.mutate({ ...r, new: renameTo }) }}>
      <input value={renameTo} onChange={(e) => setRenameTo(e.target.value)} autoFocus aria-label="Novo nome" />
      <button type="submit" className="primary" disabled={!renameTo.trim() || busy}>{rename.isPending ? 'A gravar…' : 'Guardar'}</button>
      <button type="button" onClick={() => setRenaming(null)}>Cancelar</button>
    </form>
  ) : (
    <span className={`cat-name ${cls}`}>
      {text}
      <button className="link" onClick={() => { setRenaming(r); setRenameTo(text); setAdding(null) }}>Renomear</button>
    </span>
  )

  if (cats.isLoading) return <div className="empty">A carregar…</div>
  if (cats.error) return <div className="notice">{String((cats.error as Error).message)}</div>
  const c = cats.data!
  const temps = c.temporary[String(tempYear)] ?? []

  return (
    <div className="grid">
      <section className="card span-8">
        <div className="card-head">
          <div>
            <h2>Categorias de despesa</h2>
            <p className="hint">Clica no quadrado de cor para a mudar do grupo; as categorias de cada grupo usam a cor do grupo. Definidas no separador “Template despesas” e usadas por todos os separadores “Despesas AA”. Renomear muda o nome em todos os anos. Adicionar insere uma linha no template e em cada ano (como “Inserir linha” no Excel): totais, gráficos e Sumário acompanham.</p>
          </div>
          <button onClick={() => { setAdding('__group__'); setRenaming(null) }} disabled={!c.managed}>+ Novo grupo</button>
        </div>
        {!c.managed && <div className="notice">{c.reason}</div>}
        {adding === '__group__' && (
          <form className="inline-edit add-group" onSubmit={(e) => { e.preventDefault(); add.mutate({ section: 'regular', name: newName, new_group: newGroup }) }}>
            <input value={newGroup} onChange={(e) => setNewGroup(e.target.value)} placeholder="Nome do grupo (ex.: Filhos)" aria-label="Nome do grupo" autoFocus />
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Primeira categoria (ex.: Creche)" aria-label="Primeira categoria" />
            <button type="submit" className="primary" disabled={!newGroup.trim() || !newName.trim() || busy}>{add.isPending ? 'A inserir…' : 'Criar grupo'}</button>
            <button type="button" onClick={() => setAdding(null)}>Cancelar</button>
          </form>
        )}
        <div className="cat-groups">
          {c.groups.map((g) => (
            <div className="cat-group" key={g.name || '—'}>
              <div className="cat-group-head">
                <span className="head-name">
                  {g.name && <ColorPick ws={ws} kind="groups" name={g.name} fallback={palette.groupDefault(g.name)} />}
                  {g.name ? label(g.name, { old: g.name, section: 'regular' }, 'group') : <span className="cat-name group">Sem grupo</span>}
                </span>
                <span className="hint">{g.categories.length} categoria(s)</span>
              </div>
              <ul>
                {g.categories.map((cat) => <li key={cat.name}><i className="swatch inherit" style={{ background: palette.group(g.name) }} title="Cor do grupo" />{label(cat.name, { old: cat.name, section: 'regular' })}</li>)}
              </ul>
              {g.name && (adding === g.name ? (
                <form className="inline-edit" onSubmit={(e) => { e.preventDefault(); add.mutate({ section: 'regular', name: newName, group: g.name }) }}>
                  <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nova categoria" aria-label="Nova categoria" autoFocus />
                  <button type="submit" className="primary" disabled={!newName.trim() || busy}>{add.isPending ? 'A inserir…' : 'Adicionar'}</button>
                  <button type="button" onClick={() => setAdding(null)}>Cancelar</button>
                </form>
              ) : (
                <button className="link" onClick={() => { setAdding(g.name); setNewName(''); setRenaming(null) }}>+ Categoria em {g.name}</button>
              ))}
            </div>
          ))}
        </div>
        <ErrorText error={rename.error || add.error} />
      </section>

      <section className="card span-4">
        <div className="card-head">
          <div>
            <h2>Despesas temporárias</h2>
            <p className="hint">Fora do “Total” da folha; cada ano tem as suas. Renomear aplica-se só a este ano.</p>
          </div>
          <select value={tempYear} onChange={(e) => setTempYear(Number(e.target.value))} aria-label="Ano">
            {years.filter((y) => String(y) in c.temporary).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <ul className="temp-list">
          {temps.map((t) => <li key={t}><ColorPick ws={ws} kind="temporary" name={t} fallback={palette.tempDefault(tempYear, t)} />{label(t, { old: t, section: 'temporaria', year: tempYear })}</li>)}
          {!temps.length && <li className="hint">Sem categorias temporárias em {tempYear}.</li>}
        </ul>
        {adding === '__temp__' ? (
          <form className="inline-edit" onSubmit={(e) => { e.preventDefault(); add.mutate({ section: 'temporaria', name: newName, year: tempYear }) }}>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="ex.: Obras, Férias" aria-label="Nova categoria temporária" autoFocus />
            <button type="submit" className="primary" disabled={!newName.trim() || busy}>Adicionar</button>
            <button type="button" onClick={() => setAdding(null)}>Cancelar</button>
          </form>
        ) : (
          <button className="link" onClick={() => { setAdding('__temp__'); setNewName(''); setRenaming(null) }}>+ Categoria temporária em {tempYear}</button>
        )}
      </section>
    </div>
  )
}
