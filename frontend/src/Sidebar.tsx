import type { Workspace } from './api'
import { Icon, Logo } from './Brand'
import { BRAND } from './branding'
import { NAV, type Go, type Page } from './routing'
import { ThemeSwitch } from './theme'
import type { ThemePref } from './themePref'

export function Sidebar({ workspaces, ws, onSelectWs, onManage, people, page, go, theme, setTheme }: {
  workspaces: Workspace[] | undefined; ws: string | null; onSelectWs: (id: string) => void; onManage: () => void
  people: string[] | undefined; page: Page; go: Go; theme: ThemePref; setTheme: (p: ThemePref) => void
}) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <Logo />
        <div>
          <div className="brand-name">{BRAND.name}</div>
          <div className="brand-tag">{BRAND.tagline}</div>
        </div>
      </div>

      <div className="ws-switch">
        <label className="sr-only" htmlFor="ws-select">Workspace</label>
        <select id="ws-select" value={ws ?? ''} onChange={(e) => onSelectWs(e.target.value)}>
          {workspaces?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <button className="icon-btn" onClick={onManage} title="Workspaces: criar, renomear, descarregar ou substituir ficheiros" aria-label="Gerir workspaces">
          <Icon name="folder" size={18} />
        </button>
      </div>
      {people?.length ? <div className="ws-people">{people.join(' & ')}</div> : null}

      <nav className="nav" aria-label="Páginas">
        {NAV.map((g, gi) => (
          <div className="nav-group" key={gi}>
            {g.title && <div className="nav-title">{g.title}</div>}
            {g.items.map((it) => (
              <button key={it.page} className={`nav-item${page === it.page ? ' active' : ''}`} aria-current={page === it.page ? 'page' : undefined} onClick={() => go(it.page)}>
                <Icon name={it.icon} size={18} /><span>{it.label}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        <button className={`nav-item${page === 'definicoes' ? ' active' : ''}`} aria-current={page === 'definicoes' ? 'page' : undefined} onClick={() => go('definicoes')}>
          <Icon name="definicoes" size={18} /><span>Definições</span>
        </button>
        <ThemeSwitch pref={theme} onChange={setTheme} />
      </div>
    </aside>
  )
}
