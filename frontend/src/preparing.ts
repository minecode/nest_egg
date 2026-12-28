import type { EngineLoad } from './engine/client'

// «60%», no space (owner decision 2026-12-16), from Intl: never assembled by hand
const percent = new Intl.NumberFormat('pt-PT', { style: 'percent', maximumFractionDigits: 0 })

/** How far the engine is (0–100, for a <progress>), or null when it is not loading. */
export const loadPercent = (load: EngineLoad): number | null =>
  load.state === 'loading' ? Math.round((load.done / load.total) * 100) : null

/** The engine is ready and what is left is the file and the shell: the bar waits here, after the engine's last step
 *  (4 of 5), and never goes back or empties (#351). */
export const ENGINE_READY_PERCENT = 90

/** «A preparar a app… 60%» while the engine loads (Splash, the entry screens). */
export const preparingText = (pct: number | null): string =>
  pct == null ? 'A preparar a app…' : `A preparar a app… ${percent.format(pct / 100)}`
