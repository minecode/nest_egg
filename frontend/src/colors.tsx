import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { api, SERIES, type ColorKind, type ColorMap } from './api'

const Ctx = createContext<{ map: ColorMap; ws: string | null }>({ map: {}, ws: null })
export const ColorsProvider = Ctx.Provider

/** Temporary categories are many and must differ: the 8 series slots, then 4 more (index.css). */
export const TEMP_PALETTE = [...SERIES, ...[9, 10, 11, 12].map((i) => `var(--series-${i})`)]

/** colour of an entity: the user's choice (Definições) or the given default (a palette slot). */
export function useColor() {
  const { map } = useContext(Ctx)
  return (kind: ColorKind, name: string, fallback: string) => map[kind]?.[name] ?? fallback
}

/** Defaults that depend on the template order: groups take the series slots in order, a regular
 *  category wears its group's colour, temporary categories take distinct slots in the year's order. */
export function usePalette() {
  const { map, ws } = useContext(Ctx)
  const cats = useQuery({ queryKey: [ws, 'categories'], queryFn: () => api.categories(ws!), enabled: !!ws, staleTime: 60_000 })
  const groups = (cats.data?.groups ?? []).filter((g) => g.name).map((g) => g.name)
  const groupOf = new Map((cats.data?.groups ?? []).flatMap((g) => g.categories.map((c) => [c.name, g.name] as const)))
  const groupDefault = (name: string) => (groups.includes(name) ? SERIES[groups.indexOf(name) % SERIES.length] : SERIES[1])
  const group = (name: string) => map.groups?.[name] ?? groupDefault(name)
  const tempDefault = (year: number, name: string) => {
    const list = cats.data?.temporary[String(year)] ?? []
    const i = list.indexOf(name)
    return TEMP_PALETTE[(i < 0 ? 0 : i) % TEMP_PALETTE.length]
  }
  return {
    group, groupDefault, tempDefault,
    category: (name: string, groupName?: string | null) => group(groupName || groupOf.get(name) || ''),
    temporary: (year: number, name: string) => map.temporary?.[name] ?? tempDefault(year, name),
  }
}

/** '#rrggbb' for a CSS colour or `var(--x)` (the colour input only takes hex). */
function toHex(c: string): string {
  let v = c
  const m = /^var\((--[\w-]+)\)$/.exec(c)
  if (m) v = getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim()
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase()
  if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + [...v.slice(1)].map((x) => x + x).join('').toLowerCase()
  const rgb = /rgba?\((\d+)\D+(\d+)\D+(\d+)/.exec(v)
  return rgb ? '#' + rgb.slice(1, 4).map((x) => Number(x).toString(16).padStart(2, '0')).join('') : '#888888'
}

/** Swatch that opens the native colour picker; saved per workspace (not in the xlsx). */
export function ColorPick({ ws, kind, name, fallback }: { ws: string; kind: ColorKind; name: string; fallback: string }) {
  const custom = useContext(Ctx).map[kind]?.[name]
  const current = custom ?? fallback
  const [draft, setDraft] = useState<string | null>(null)
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: (color: string | null) => api.setColor(ws, { kind, name, color }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: [ws, 'meta'] }); setDraft(null) },
  })
  const timer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const onPick = (v: string) => {
    setDraft(v)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => save.mutate(v), 450)  // the picker fires while dragging
  }
  return (
    <span className="color-pick">
      <label title={`Cor de “${name}”${custom ? '' : ' (por omissão)'} — clica para mudar`}>
        <i className="swatch" style={{ background: draft ?? current }} />
        <input type="color" value={draft ?? toHex(current)} onChange={(e) => onPick(e.target.value)} aria-label={`Cor de ${name}`} />
      </label>
      {custom && <button type="button" className="link reset" title="Voltar à cor por omissão" onClick={() => save.mutate(null)}>↺</button>}
    </span>
  )
}
