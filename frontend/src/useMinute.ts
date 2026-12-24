import { useEffect, useState } from 'react'

/** «às 14:05» becomes «ontem às 14:05» after midnight without a new read. */
export function useMinute(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(t)
  }, [])
  return now
}
