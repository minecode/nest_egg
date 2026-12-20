import { createElement, lazy, type ComponentProps, type ComponentType } from 'react'
import { ChunkLoadError } from './chunkError'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- React.lazy's own constraint
type AnyComponent = ComponentType<any>

/** A named export of a module as a lazy component (React.lazy wants a default export). Each page
 *  module becomes its own chunk, fetched on first use (FE-3).
 *  React.lazy keeps a failed import for good. A failure throws ChunkLoadError, which reaches the
 *  nearest error boundary; its «Recarregar» calls `retry()`, and only then does the next render start
 *  a new lazy (a new import). Swapping at the moment of failure instead would make React's re-render
 *  after the error suspend on the new import, so the boundary would never show and every failure would
 *  start yet another download. */
export function lazyNamed<M, K extends keyof M>(load: () => Promise<M>, key: K): ComponentType<ComponentProps<M[K] & AnyComponent>> {
  type C = M[K] & AnyComponent
  let failures = 0
  const make = () => lazy(async () => {
    try {
      const m = await load()
      failures = 0
      return { default: m[key] as C }
    } catch (e) {
      const failed = current
      throw new ChunkLoadError(e, () => { if (current === failed) current = make() }, ++failures)
    }
  })
  let current = make()
  function LazyNamed(props: ComponentProps<C>) {
    return createElement(current, props)
  }
  LazyNamed.displayName = `Lazy(${String(key)})`
  return LazyNamed
}

/** Fetch these chunks when the browser is idle after the first screen, so that the next navigation
 *  does not wait for the network. Same origin only (the app's own chunks). */
export function prefetchWhenIdle(loaders: (() => Promise<unknown>)[]) {
  const run = () => { for (const l of loaders) l().catch(() => { /* fetched again on use */ }) }
  const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback
  if (idle) idle(run, { timeout: 5000 })
  else setTimeout(run, 2000)
}

// Each page module is its own chunk (FE-3), fetched on the first visit (Pages.tsx) and prefetched when
// the browser is idle (App.tsx). The Suspense boundary is in App, above the page transition.
export const PAGE_MODULES = {
  accounts: () => import('./Accounts'),
  analysis: () => import('./Analysis'),
  autonomy: () => import('./AutonomyPage'),
  expenses: () => import('./Expenses'),
  expenseCategories: () => import('./ExpenseCategories'),
  goals: () => import('./Goals'),
  overview: () => import('./Overview'),
  income: () => import('./Income'),
  incomeSummary: () => import('./IncomeResumo'),
  payslips: () => import('./Payslips'),
  settings: () => import('./Settings'),
  statement: () => import('./Statement'),
  year: () => import('./Year'),
}

// The app shell (top bar with the storage indicator, page header, pages' frame, react-query): its own chunk, after the folder layer.
export const SHELL_MODULE = () => import('./AppShell')
