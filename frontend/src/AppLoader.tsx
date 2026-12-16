import { lazy, Suspense, useState, type ComponentType } from 'react'
import type { EngineClient } from './engine/client'
import { Splash } from './Splash'

/** The splash screen until the app's second chunk (appBoot.ts) is in and booted, then the app. A
 *  failed download reaches the root error boundary, whose «Recarregar» reloads the tab. */
export function AppLoader({ engine, app }: { engine: EngineClient | null; app: Promise<ComponentType> }) {
  const [Root] = useState(() => lazy(async () => ({ default: await app })))
  return (
    <Suspense fallback={<Splash engine={engine} />}>
      <Root />
    </Suspense>
  )
}
