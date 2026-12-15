import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getTransport, isMonitored, type EngineStatus, type Transport } from './transport'

const NO_STATUS: EngineStatus = { crashes: 0, state: 'ready' }
const noSubscribe = () => () => {}

function useEngineStatus(transport: Transport): EngineStatus {
  const monitored = isMonitored(transport) ? transport : null
  return useSyncExternalStore(monitored?.subscribe ?? noSubscribe, monitored?.getStatus ?? (() => NO_STATUS))
}

/** Shown after the engine worker crashed and was restarted (mensagens.md §3, engine_crash). The data
 *  on screen is refetched from the restarted engine. Never shown with the HTTP transport. */
export function EngineBanner({ transport = getTransport() }: { transport?: Transport }) {
  const status = useEngineStatus(transport)
  const qc = useQueryClient()
  const [dismissedAt, setDismissedAt] = useState(0)
  const seen = useRef(status.crashes)

  useEffect(() => {
    if (status.crashes === seen.current) return
    seen.current = status.crashes
    if (status.state === 'ready') void qc.invalidateQueries()  // refetch from the new worker
  }, [status, qc])

  if (status.crashes <= dismissedAt) return null
  const failed = status.state === 'failed'
  return (
    <div className="notice engine-banner" role="alert">
      <span>
        <b>A app teve um problema{failed ? '.' : ' e foi reiniciada.'}</b>{' '}
        {failed
          ? 'Recarrega a página para continuar. O que já estava guardado está seguro.'
          : 'O que já estava guardado está seguro. Se a última alteração não aparecer, volta a fazê-la.'}
      </span>
      <button type="button" onClick={() => location.reload()}>Recarregar</button>
      {!failed && <button type="button" className="icon" aria-label="Fechar" onClick={() => setDismissedAt(status.crashes)}>✕</button>}
    </div>
  )
}
