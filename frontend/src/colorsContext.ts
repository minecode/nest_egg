import { useQuery } from '@tanstack/react-query'
import { createContext, useContext } from 'react'
import { api, SERIES, type ColorMap, type ColorKind } from './api'
import { qk } from './queryKeys'

export const ColorsContext = createContext<{ map: ColorMap; ws: string | null }>({ map: {}, ws: null })
export const ColorsProvider = ColorsContext.Provider

/** Temporary categories are many and must differ: the 8 series slots, then 4 more (index.css). */
export const TEMP_PALETTE = [...SERIES, ...[9, 10, 11, 12].map((i) => `var(--series-${i})`)]

/** colour of an entity: the user's choice (Definições) or the given default (a palette slot). */
export function useColor() {
  const { map } = useContext(ColorsContext)
  return (kind: ColorKind, name: string, fallback: string) => map[kind]?.[name] ?? fallback
}

/** Defaults that depend on the template order: groups take the series slots in order, a regular
 *  category wears its group's colour, temporary categories take distinct slots in the year's order. */
export function usePalette() {
  const { map, ws } = useContext(ColorsContext)
  const cats = useQuery({ queryKey: qk.categories(ws), queryFn: () => api.categories(ws!), enabled: !!ws, staleTime: 60_000 })
  const groups = (cats.data?.groups ?? []).filter((g) => g.name).map((g) => g.name)
  // a category can be in another group in an older year: the latest year's group is the one that counts
  const groupOf = new Map((cats.data?.groups ?? []).flatMap((g) => g.categories.map((c) => ({ name: c.name, group: g.name, last: c.years.at(-1) ?? 0 })))
    .sort((a, b) => a.last - b.last).map((c) => [c.name, c.group] as const))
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
