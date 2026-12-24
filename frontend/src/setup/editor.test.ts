import { describe, expect, it } from 'vitest'
import type { Group } from './model'
import { addCategory, addGroup, countCategories, moveCategory, moveGroup, moveGroupTo, moveToGroup, removeCategory, removeGroup, renameCategory, restore } from './editor'

const groups = (): Group[] => [
  { id: 'g1', name: 'Casa', categories: [{ id: 'a', name: 'Renda' }, { id: 'b', name: 'Supermercado' }] },
  { id: 'g2', name: 'Lazer', categories: [{ id: 'c', name: 'Viagens' }] },
]
const names = (gs: Group[]) => gs.map((g) => `${g.name}: ${g.categories.map((c) => c.name).join(', ')}`)

describe('category moves (§5.3)', () => {
  it('one place down inside the group', () => {
    const m = moveCategory(groups(), 'a', 1)
    expect(names(m.groups)).toEqual(['Casa: Supermercado, Renda', 'Lazer: Viagens'])
    expect(m.announce).toBe('Renda: posição 2 de 2 em Casa.')
  })

  it('from the bottom of a group to the top of the next, and back to the end of the previous', () => {
    const down = moveCategory(groups(), 'b', 1)
    expect(names(down.groups)).toEqual(['Casa: Renda', 'Lazer: Supermercado, Viagens'])
    expect(down.announce).toBe('Supermercado passou para o grupo Lazer, posição 1 de 2.')
    const up = moveCategory(down.groups, 'b', -1)
    expect(names(up.groups)).toEqual(['Casa: Renda, Supermercado', 'Lazer: Viagens'])
  })

  it('at the very top or bottom nothing moves', () => {
    const g = groups()
    expect(moveCategory(g, 'a', -1)).toEqual({ groups: g, announce: 'Já é a primeira.', moved: false })
    expect(moveCategory(g, 'c', 1)).toEqual({ groups: g, announce: 'Já é a última.', moved: false })
  })

  it('«Mover para outro grupo» goes to the end; to the same place is no move', () => {
    const m = moveToGroup(groups(), 'a', 'g2')
    expect(names(m.groups)).toEqual(['Casa: Supermercado', 'Lazer: Viagens, Renda'])
    expect(m.announce).toBe('Renda passou para o grupo Lazer, posição 2 de 2.')
    expect(moveToGroup(groups(), 'a', 'g1', 0).moved).toBe(false)
  })

  it('an unnamed category is announced as such', () => {
    const g = renameCategory(groups(), 'a', '  ')
    expect(moveCategory(g, 'a', 1).announce).toBe('Categoria sem nome: posição 2 de 2 em Casa.')
  })
})

describe('group moves', () => {
  it('up, down and the edges', () => {
    expect(moveGroup(groups(), 'g2', -1).announce).toBe('Grupo Lazer: posição 1 de 2.')
    expect(moveGroup(groups(), 'g1', -1)).toMatchObject({ announce: 'Já é o primeiro grupo.', moved: false })
    expect(moveGroup(groups(), 'g2', 1)).toMatchObject({ announce: 'Já é o último grupo.', moved: false })
    expect(names(moveGroupTo(groups(), 'g1', 9).groups)).toEqual(['Lazer: Viagens', 'Casa: Renda, Supermercado'])
  })
})

describe('add, remove and Desfazer (§5.5)', () => {
  it('a new category at an index; a new group comes with one empty category', () => {
    const a = addCategory(groups(), 'g1', 1)
    expect(a.groups[0].categories.map((c) => c.id)).toEqual(['a', a.id, 'b'])
    const g = addGroup(groups())
    expect(g.groups[2]).toEqual({ id: g.id, name: '', categories: [{ id: g.categoryId, name: '' }] })
    expect(countCategories(g.groups)).toBe(4)
  })

  it('a removed category comes back to the same place', () => {
    const r = removeCategory(groups(), 'a')!
    expect(names(r.groups)).toEqual(['Casa: Supermercado', 'Lazer: Viagens'])
    expect(restore(r.groups, r.removed)).toEqual(groups())
  })

  it('a removed group comes back with its categories', () => {
    const r = removeGroup(groups(), 'g1')!
    expect(names(r.groups)).toEqual(['Lazer: Viagens'])
    expect(restore(r.groups, r.removed)).toEqual(groups())
    expect(removeGroup(groups(), 'nope')).toBeNull()
  })
})
