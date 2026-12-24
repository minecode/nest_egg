/** The category editor's operations (assistente.md §5), pure: each takes the groups and returns the new ones,
 *  plus what to announce (§7). Moves keep ids, so the focus can follow the item. */
import { newId, type Category, type Group } from './model'
import { tidy } from './rules'

export type Moved = { groups: Group[]; announce: string; moved: boolean }

const nameOf = (c: { name: string }, fallback: string) => tidy(c.name) || fallback
const catName = (c: Category) => nameOf(c, 'Categoria sem nome')
const groupName = (g: Group) => nameOf(g, 'sem nome')

export function findCategory(groups: Group[], id: string): { gi: number; ci: number } | null {
  for (let gi = 0; gi < groups.length; gi++) {
    const ci = groups[gi].categories.findIndex((c) => c.id === id)
    if (ci >= 0) return { gi, ci }
  }
  return null
}

const withCats = (g: Group, categories: Category[]): Group => ({ ...g, categories })

export const renameGroup = (groups: Group[], id: string, name: string): Group[] =>
  groups.map((g) => (g.id === id ? { ...g, name } : g))

export const renameCategory = (groups: Group[], id: string, name: string): Group[] =>
  groups.map((g) => (g.categories.some((c) => c.id === id) ? withCats(g, g.categories.map((c) => (c.id === id ? { ...c, name } : c))) : g))

/** A new, empty category in the group at `index` (default: the end). Returns its id. */
export function addCategory(groups: Group[], groupId: string, index?: number): { groups: Group[]; id: string } {
  const id = newId('c')
  return {
    id,
    groups: groups.map((g) => {
      if (g.id !== groupId) return g
      const cats = [...g.categories]
      cats.splice(index ?? cats.length, 0, { id, name: '' })
      return withCats(g, cats)
    }),
  }
}

/** A new group at the end, with one empty category (a group needs one, §5.6). */
export function addGroup(groups: Group[]): { groups: Group[]; id: string; categoryId: string } {
  const id = newId('g'), categoryId = newId('c')
  return { id, categoryId, groups: [...groups, { id, name: '', categories: [{ id: categoryId, name: '' }] }] }
}

export type RemovedCategory = { kind: 'category'; item: Category; groupId: string; index: number }
export type RemovedGroup = { kind: 'group'; item: Group; index: number }

export function removeCategory(groups: Group[], id: string): { groups: Group[]; removed: RemovedCategory } | null {
  const at = findCategory(groups, id)
  if (!at) return null
  const g = groups[at.gi]
  return {
    removed: { kind: 'category', item: g.categories[at.ci], groupId: g.id, index: at.ci },
    groups: groups.map((x, i) => (i === at.gi ? withCats(x, x.categories.filter((c) => c.id !== id)) : x)),
  }
}

export function removeGroup(groups: Group[], id: string): { groups: Group[]; removed: RemovedGroup } | null {
  const index = groups.findIndex((g) => g.id === id)
  if (index < 0) return null
  return { removed: { kind: 'group', item: groups[index], index }, groups: groups.filter((g) => g.id !== id) }
}

/** Desfazer: the item back in the same place (same group and position). If the category's group is gone,
 *  nothing changes (a new removal replaces the undo line, §5.5, so this does not happen in the editor). */
export function restore(groups: Group[], r: RemovedCategory | RemovedGroup): Group[] {
  if (r.kind === 'group') {
    const out = [...groups]
    out.splice(Math.min(r.index, out.length), 0, r.item)
    return out
  }
  return groups.map((g) => {
    if (g.id !== r.groupId) return g
    const cats = [...g.categories]
    cats.splice(Math.min(r.index, cats.length), 0, r.item)
    return withCats(g, cats)
  })
}

const posText = (c: Category, i: number, g: Group) => `${catName(c)}: posição ${i + 1} de ${g.categories.length} em ${groupName(g)}.`
const crossText = (c: Category, i: number, g: Group) => `${catName(c)} passou para o grupo ${groupName(g)}, posição ${i + 1} de ${g.categories.length}.`

/** Alt+↑ / Alt+↓ (§5.3): one place up or down; at the top of a group, to the end of the previous one; at the
 *  bottom, to the start of the next one. */
export function moveCategory(groups: Group[], id: string, delta: -1 | 1): Moved {
  const at = findCategory(groups, id)
  if (!at) return { groups, announce: '', moved: false }
  const g = groups[at.gi]
  const c = g.categories[at.ci]
  const target = at.ci + delta
  if (target >= 0 && target < g.categories.length) {
    const cats = [...g.categories]
    cats.splice(at.ci, 1)
    cats.splice(target, 0, c)
    const ng = withCats(g, cats)
    return { groups: groups.map((x, i) => (i === at.gi ? ng : x)), announce: posText(c, target, ng), moved: true }
  }
  const gi = at.gi + delta
  if (gi < 0 || gi >= groups.length) return { groups, announce: delta < 0 ? 'Já é a primeira.' : 'Já é a última.', moved: false }
  return moveToGroup(groups, id, groups[gi].id, delta < 0 ? undefined : 0)
}

/** «Mover para outro grupo» (§5.2): to the end of that group (or `index`, when dropped there). */
export function moveToGroup(groups: Group[], id: string, groupId: string, index?: number): Moved {
  const at = findCategory(groups, id)
  const gi = groups.findIndex((g) => g.id === groupId)
  if (!at || gi < 0) return { groups, announce: '', moved: false }
  const c = groups[at.gi].categories[at.ci]
  const removed = groups.map((g, i) => (i === at.gi ? withCats(g, g.categories.filter((x) => x.id !== id)) : g))
  const dest = removed[gi]
  const cats = [...dest.categories]
  const pos = Math.max(0, Math.min(index ?? cats.length, cats.length))
  const same = at.gi === gi
  if (same && pos === at.ci) return { groups, announce: '', moved: false }
  cats.splice(pos, 0, c)
  const ng = withCats(dest, cats)
  return { groups: removed.map((g, i) => (i === gi ? ng : g)), announce: same ? posText(c, pos, ng) : crossText(c, pos, ng), moved: true }
}

export function moveGroup(groups: Group[], id: string, delta: -1 | 1): Moved {
  const i = groups.findIndex((g) => g.id === id)
  if (i < 0) return { groups, announce: '', moved: false }
  const t = i + delta
  if (t < 0 || t >= groups.length) return { groups, announce: delta < 0 ? 'Já é o primeiro grupo.' : 'Já é o último grupo.', moved: false }
  return moveGroupTo(groups, id, t)
}

/** A group to position `index` (0-based, among the others): by the keyboard, the menu or a drop. */
export function moveGroupTo(groups: Group[], id: string, index: number): Moved {
  const i = groups.findIndex((g) => g.id === id)
  if (i < 0) return { groups, announce: '', moved: false }
  const t = Math.max(0, Math.min(index, groups.length - 1))
  if (t === i) return { groups, announce: '', moved: false }
  const out = [...groups]
  const [g] = out.splice(i, 1)
  out.splice(t, 0, g)
  return { groups: out, announce: `Grupo ${groupName(g)}: posição ${t + 1} de ${out.length}.`, moved: true }
}

export const countCategories = (groups: Group[]) => groups.reduce((n, g) => n + g.categories.length, 0)
