import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { qk } from './queryKeys'

const pad = (n: number) => String(n).padStart(2, '0')
/** The device's calendar day, 'YYYY-MM-DD'. */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const MINUTE = 60_000
/** Until the next check: midnight, or a minute (a timer does not run while the computer sleeps). */
function untilCheck(now = new Date()): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
  return Math.min(MINUTE, midnight - now.getTime() + 50)
}

/**
 * A page left open across midnight (#120): «today» comes with the engine's answers, and a window that stays in view
 * asks for nothing, so «Adicionar» went on offering the month, and on 1 January the year, of the day before. When the
 * device's day changes, everything read from the file is asked for again. Not while someone is in a form: what they
 * are writing stays as it is, and the check comes back within a minute.
 */
export function useNewDay(ws: string | null) {
  const qc = useQueryClient()
  useEffect(() => {
    if (!ws) return
    let day = localDay()
    let timer: ReturnType<typeof setTimeout>
    const check = () => {
      if (localDay() !== day && !document.activeElement?.closest('form')) {
        day = localDay()
        void qc.invalidateQueries({ queryKey: qk.ws(ws) })
      }
      timer = setTimeout(check, untilCheck())
    }
    timer = setTimeout(check, untilCheck())
    return () => clearTimeout(timer)
  }, [qc, ws])
}
