import type { MouseEvent } from 'react'
import type { Workspace } from './api'
import { Icon, Logo } from './Brand'
import { BRAND } from './branding'
import { IconButton } from './primitives/Button'
import { fromKeyboard, hrefOf, NAV, type Go, type Page } from './routing'
import { ThemeSwitch } from './theme'
import type { ThemePref } from './themePref'

/** A click that the browser should handle itself (new tab or window: modifier keys, middle button). */
const opensElsewhere = (e: MouseEvent) => e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey

/** A navigation link: a real <a href="#page">, so it can open in a new tab; a plain click navigates
 *  inside the app (page transition with the mouse, instant from the keyboard). */
export function NavLink({ page, sub, current, go, className, focusHeading, children }: {
  page: Page; sub?: string; current: boolean; go: Go; className: string; focusHeading?: boolean; children: React.ReactNode
}) {
  return (
    <a href={hrefOf(page, sub)} className={className} aria-current={current ? 'page' : undefined}
      onClick={(e) => {
        if (opensElsewhere(e)) return
        e.preventDefault()
        go(page, sub, null, { instant: fromKeyboard(e), focusHeading })
      }}>
      {children}
    </a>
  )
}

/** The sidebar: an interim shell (M3). The owner chose a top bar with a reorganised set of pages,
 *  tracked in #173 (designer proposal first); this stays until then. */
export function Sidebar({ workspaces, ws, onSelectWs, onManage, people, page, go, theme, setTheme }: {
  workspaces: Workspace[] | undefined; ws: string | null; onSelectWs: (id: string) => void; onManage: () => void
  people: string[] | undefined; page: Page; go: Go; theme: ThemePref; setTheme: (p: ThemePref) => void
}) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <Logo size={36} />
        <div>
          <div className="brand-name">{BRAND.name}</div>
          <div className="brand-tag">{BRAND.tagline}</div>
        </div>
      </div>

      <div className="ws-switch">
        <label className="sr-only" htmlFor="ws-select">Pasta</label>
        <select id="ws-select" className="ui-select ui-input--sm" value={ws ?? ''} onChange={(e) => onSelectWs(e.target.value)}>
          {workspaces?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <IconButton icon="folder" size="sm" label="Mudar de pasta" onClick={onManage} />
      </div>
      {people?.length ? <div className="ws-people">{people.join(' & ')}</div> : null}

      <nav className="nav" aria-label="Páginas">
        {NAV.map((g, gi) => (
          <div className="nav-group" key={gi} role={g.title ? 'group' : undefined} aria-labelledby={g.title ? `nav-title-${gi}` : undefined}>
            {g.title && <div className="nav-title" id={`nav-title-${gi}`}>{g.title}</div>}
            {g.items.map((it) => (
              <NavLink key={it.page} page={it.page} current={page === it.page} go={go} className="nav-item" focusHeading>
                <Icon name={it.icon} size={18} /><span>{it.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
        <div className="nav-group nav-group--foot">
          <NavLink page="definicoes" current={page === 'definicoes'} go={go} className="nav-item" focusHeading>
            <Icon name="definicoes" size={18} /><span>Definições</span>
          </NavLink>
        </div>
      </nav>

      <div className="sidebar-foot">
        <ThemeSwitch pref={theme} onChange={setTheme} />
      </div>
    </aside>
  )
}
