import { describe, expect, it } from 'vitest'
import { altKey, countText, emptyMonthsText, previousCopiesAfter, previousCopiesBefore, removedText, restoredText } from './text'

describe('setup texts: singular and plural', () => {
  it('the copies of a previous file, before and after', () => {
    expect(previousCopiesBefore(1)).toBe('Esta pasta tem 1 cópia de segurança de um ficheiro anterior. Se começares do zero, fica guardada à parte.')
    expect(previousCopiesBefore(7)).toBe('Esta pasta tem 7 cópias de segurança de um ficheiro anterior. Se começares do zero, ficam guardadas à parte.')
    expect(previousCopiesAfter(1)).toContain('tinha 1 cópia de segurança de um ficheiro anterior. Guardámo-la à parte')
    expect(previousCopiesAfter(2)).toContain('tinha 2 cópias de segurança de um ficheiro anterior. Guardámo-las à parte')
  })
  it('the counter, with the maximum near the limits', () => {
    expect(countText(5, 16)).toBe('5 grupos · 16 categorias')
    expect(countText(1, 1)).toBe('1 grupo · 1 categoria')
    expect(countText(25, 30)).toBe('25 de 30 grupos · 30 de 200 categorias')
    expect(countText(3, 180)).toBe('3 de 30 grupos · 180 de 200 categorias')
  })
  it('the empty months before the start', () => {
    expect(emptyMonthsText(1, 2026)).toBeNull()
    expect(emptyMonthsText(2, 2026)).toBe('O mês de janeiro de 2026 fica vazio.')
    expect(emptyMonthsText(12, 2026)).toBe('Os meses de janeiro a novembro de 2026 ficam vazios.')
  })
  it('undo lines: the noun first, so the agreement never depends on the name', () => {
    expect(removedText('person', 'Bruno')).toBe('Pessoa «Bruno» removida.')
    expect(removedText('category', '')).toBe('Categoria sem nome removida.')
    expect(removedText('group', 'Lazer', 3)).toBe('Grupo «Lazer» removido, com 3 categorias.')
    expect(removedText('group', 'Lazer', 1)).toBe('Grupo «Lazer» removido, com 1 categoria.')
    expect(removedText('group', '', 2)).toBe('Grupo «sem nome» removido, com 2 categorias.')
    expect(removedText('group', 'Vazio', 0)).toBe('Grupo «Vazio» removido.')
    expect(removedText('account', 'Poupança')).toBe('Conta «Poupança» removida.')
    expect(restoredText('group', 'Lazer')).toBe('Grupo «Lazer» reposto.')
    expect(restoredText('category', 'Supermercado')).toBe('Categoria «Supermercado» reposta.')
  })
  it('Option on a Mac, Alt elsewhere', () => {
    expect(altKey('MacIntel')).toBe('Option')
    expect(altKey('Win32')).toBe('Alt')
  })
})
