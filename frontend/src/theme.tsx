import { useEffect, useState } from 'react'

export type ThemePref = 'light' | 'dark' | 'system'
const KEY = 'financial-tool:theme'
const media = () => window.matchMedia('(prefers-color-scheme: dark)')

/** The resolved theme goes on <html data-theme>; index.html sets it before the first paint. */
function apply(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && media().matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(() => (localStorage.getItem(KEY) as ThemePref) || 'system')
  useEffect(() => {
    apply(pref)
    localStorage.setItem(KEY, pref)
    if (pref !== 'system') return
    const m = media()
    const on = () => apply('system')
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [pref])
  return [pref, setPref] as const
}

const OPTIONS: [ThemePref, string, string][] = [
  ['light', 'Claro', 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66 1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14-1.41-1.41M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z'],
  ['dark', 'Escuro', 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z'],
  ['system', 'Sistema', 'M4 5h16v11H4zM9 20h6m-3-4v4'],
]

export function ThemeSwitch({ pref, onChange, labels = false }: { pref: ThemePref; onChange: (p: ThemePref) => void; labels?: boolean }) {
  return (
    <div className={`theme-switch${labels ? ' with-labels' : ''}`} role="radiogroup" aria-label="Tema">
      {OPTIONS.map(([k, l, d]) => (
        <button key={k} type="button" role="radio" aria-checked={pref === k} className={pref === k ? 'on' : ''} onClick={() => onChange(k)} title={`Tema ${l.toLowerCase()}`}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
          {labels ? <span>{l}</span> : <span className="sr-only">{l}</span>}
        </button>
      ))}
    </div>
  )
}
