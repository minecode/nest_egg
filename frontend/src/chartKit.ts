/** What every chart shares, without importing Recharts (redesign M3 + FE-3, fundacao-frontend.md §2.3
 *  and §4.1): the lazy loader of the Recharts chunk, the theme as design tokens, the shared SVG patterns
 *  and the model of the alternative data table. The charts draw through <ChartFrame> (ChartFrame.tsx). */
import type * as Recharts from 'recharts'
import { SERIES } from './api'
import { cssVar, durationMs } from './styles/tokens'
import { NARROW, useMedia } from './useMedia'

export type RechartsModule = typeof Recharts

type Tracked<T> = Promise<T> & { status?: 'pending' | 'fulfilled' | 'rejected'; value?: T }
let recharts: Tracked<RechartsModule> | null = null

/** Recharts lives in its own chunk, fetched the first time a chart is drawn. A failed fetch (offline,
 *  a new version deployed) is forgotten, so the next attempt fetches again. Once loaded, the promise
 *  carries its value (`status`/`value`, which React's `use` reads), so later charts draw at once
 *  instead of suspending for a tick. */
export function loadRecharts(): Promise<RechartsModule> {
  if (!recharts) {
    const p: Tracked<RechartsModule> = import('recharts')
    p.status = 'pending'
    p.then((v) => { p.status = 'fulfilled'; p.value = v }, () => { p.status = 'rejected'; recharts = null })
    recharts = p
  }
  return recharts
}

/** Colours of the chart chrome, as design tokens (both themes come from light-dark(), so no re-render
 *  on a theme change). Axis text, tick size and grid lines are set by CSS on Recharts' classes
 *  (styles/charts.css); these are for the presentation attributes Recharts needs per element. */
export const CHART = {
  grid: cssVar('color-chart-grid'),
  text: cssVar('color-text'),
  muted: cssVar('color-text-muted'),
  surface: cssVar('color-surface'),
  primary: cssVar('color-primary'),
  /** Categorical series (fixed slot order; the MVP's 12 slots map onto Aurora's 6, styles/aliases.css). */
  series: SERIES,
} as const

/** Axis props shared by every cartesian chart; colour and font size come from CSS (styles/charts.css). */
export const AXIS = { tickLine: false, axisLine: false } as const
/** Width of an axis of amounts, in px: «22,5 mil €» in full (64 cut its first digit). */
export const MONEY_AXIS = 72

/** Which months a monthly x axis names (Recharts' `interval`): one in three on a narrow phone (telemovel.md §6.2),
 *  where 12 names do not fit; as many as fit elsewhere. */
export function useMonthTicks(): number | 'preserveEnd' {
  return useMedia(NARROW) ? 2 : 'preserveEnd'
}

/** Fill of a hatched (projected / still to receive) mark: the shared pattern in the series' colour,
 *  or in the muted text colour. Defined once per document by <ChartDefs>. */
export const hatch = (seriesIndex?: number) => `url(#${seriesIndex == null ? 'pdm-hatch-muted' : `pdm-hatch-s${seriesIndex}`})`

/** Entrance of a chart: only on its first mount, in `motion-duration-chart` (400ms), never with reduced
 *  motion (fundacao-frontend.md §3.3 and §3.7; movimento.md #1). Spread onto every series. */
export type ChartAnim = { isAnimationActive: boolean; animationDuration: number; animationEasing: 'ease-out' }
export const CHART_ENTER_MS = durationMs['motion-duration-chart']

/** The data behind a chart, as a table (FE-7): the first column holds the row labels (months, years,
 *  slices). Numbers are money (formatted with fmt.eur); text is shown as given; null is "—". */
export type ChartTable = {
  columns: string[]
  rows: { label: string; values: (number | string | null)[] }[]
}
