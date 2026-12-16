import { useMotionPref, type MotionPref } from './motion'
import type { ThemePref } from './themePref'
import { Segmented } from './ui'

const OPTIONS: [ThemePref, string, string, string][] = [
  ['light', 'Claro', 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66 1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14-1.41-1.41M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z', 'Tema claro'],
  ['dark', 'Escuro', 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z', 'Tema escuro'],
  ['system', 'Sistema', 'M4 5h16v11H4zM9 20h6m-3-4v4', 'Tema do sistema'],
]

const themeIcon = (d: string) => (
  <svg viewBox="0 0 24 24" width="16" height="16" className="ui-icon" focusable="false" aria-hidden><path d={d} /></svg>
)
const THEME_OPTIONS = OPTIONS.map(([k, l, d, tip]) => [k, l, themeIcon(d), tip] as const)

/** Tema: Claro / Escuro / Sistema. A radio group with arrow keys (Segmented), only in Definições ›
 *  Aparência (#173: not in the top bar). With `labels={false}` only the icons show, with the name as
 *  a tooltip and for screen readers. */
export function ThemeSwitch({ pref, onChange, labels = false }: { pref: ThemePref; onChange: (p: ThemePref) => void; labels?: boolean }) {
  return <Segmented label="Tema" value={pref} onChange={onChange} options={THEME_OPTIONS} hideLabels={!labels} className="theme-switch" />
}

const MOTION_OPTIONS: [MotionPref, string][] = [['system', 'Sistema'], ['reduced', 'Reduzidas'], ['full', 'Completas']]

/** Definições › Aparência › Animações: per-device, stored in this browser (src/motion.ts). */
export function MotionSwitch() {
  const [pref, setPref] = useMotionPref()
  return <Segmented label="Animações" value={pref} onChange={setPref} options={MOTION_OPTIONS} />
}
