import { useSyncExternalStore } from 'react'
import { Logo } from './Brand'
import { BRAND } from './branding'
import type { EngineClient, EngineLoad } from './engine/client'
import { ENGINE_READY_PERCENT, loadPercent, preparingText } from './preparing'

const READY: EngineLoad = { state: 'ready', ms: 0 }
const noSubscribe = () => () => {}

/**
 * The splash screen while the app starts (FE-3; movimento.md #21). Phases:
 *  0. index.html shows the same markup before any JS runs (no script: strict CSP);
 *  1. the entry is running and the rest of the app is on its way (main.tsx Suspense);
 *  2. worker mode, the folder layer is checking the remembered folder, or its file is opening (FolderGate);
 *  3. the shell is on its way (AppRoot.tsx).
 * It is the only loading screen of the start (owner, 2026-12-28, #351): one bar and one text, in the same place.
 * In worker mode the bar follows the engine («A preparar a app… 60%»); otherwise it has no value.
 * Copy from ligar-pasta.md §1 (no new text).
 */
export function Splash({ engine }: { engine: EngineClient | null }) {
  const load = useSyncExternalStore(engine?.subscribeLoad ?? noSubscribe, engine?.getLoad ?? (() => READY))
  const pct = engine && load.state === 'ready' ? ENGINE_READY_PERCENT : loadPercent(load)
  const failed = load.state === 'failed'
  return (
    <main className="splash" aria-busy={!failed || undefined}>
      <div className="splash__brand">
        <Logo size={48} />
        <p className="splash__name">{BRAND.name}</p>
      </div>
      {failed
        ? <div className="splash__problem" role="alert">
          {/* mensagens.md engine_load_failed */}
          <p className="splash__text splash__text--problem">Não foi possível preparar a app. Recarrega a página para tentar outra vez.</p>
          <button type="button" className="ui-button ui-button--primary" onClick={() => window.location.reload()}>Recarregar</button>
        </div>
        : <>
          {pct != null
            ? <progress className="splash__bar" max={100} value={pct} aria-label="A preparar a app" />
            : <progress className="splash__bar" aria-label="A preparar a app" />}
          <p className="splash__text" role="status">{preparingText(pct)}</p>
        </>}
    </main>
  )
}
