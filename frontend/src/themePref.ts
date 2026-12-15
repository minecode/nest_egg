import { useEffect, useState } from 'react'

export type ThemePref = 'light' | 'dark' | 'system'
const KEY = 'financial-tool:theme'
const media = () => window.matchMedia('(prefers-color-scheme: dark)')

/** The resolved theme goes on <html data-theme>; public/boot/theme.js sets it before the first paint. */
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
