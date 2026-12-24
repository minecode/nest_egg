import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api } from './api'
import { defaultViewYear } from './period'
import { qk } from './queryKeys'

const WS_KEY = 'financial-tool:workspace'

/** The selected workspace and the year on screen. The workspace comes from `?ws=`, then the last one
 *  used; if it no longer exists, the first one. A year picked by the user belongs to its workspace;
 *  otherwise the year shown is defaultViewYear. (In Phase 2 a FolderProvider takes this role.) */
export function useWorkspace() {
  const workspaces = useQuery({ queryKey: qk.workspaces(), queryFn: api.workspaces })
  const list = workspaces.data?.workspaces
  const [chosen, setChosen] = useState<string | null>(() => new URLSearchParams(location.search).get('ws') ?? localStorage.getItem(WS_KEY))
  const ws = !list ? chosen : chosen && list.some((w) => w.id === chosen) ? chosen : list[0]?.id ?? null
  useEffect(() => {  // remember the fallback, as choosing it would
    if (ws && ws !== chosen) localStorage.setItem(WS_KEY, ws)
  }, [ws, chosen])
  const setWs = (id: string) => { localStorage.setItem(WS_KEY, id); setChosen(id); setPicked(null) }

  const meta = useQuery({ queryKey: qk.meta(ws), queryFn: () => api.meta(ws!), enabled: !!ws })
  const [picked, setPicked] = useState<{ ws: string | null; year: number } | null>(null)
  // a year picked that the app no longer shows (the horizon was lowered in Definições) falls back to the default
  const year = picked && picked.ws === ws && (!meta.data || meta.data.years.includes(picked.year))
    ? picked.year : meta.data ? defaultViewYear(meta.data.today, meta.data.years) : null
  const setYear = (y: number) => setPicked({ ws, year: y })

  return { workspaces, ws, setWs, meta, year, setYear }
}
