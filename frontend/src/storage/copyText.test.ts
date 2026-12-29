import { describe, expect, it } from 'vitest'
import { copyWhen, offerText, openedText, problemText } from './copyText'

const NOW = new Date(2026, 11, 28, 9, 30).getTime()
const copy = (over = {}) => ({ name: 'data-x.xlsx', at: '2026-12-12T09:05:41', skipped: 0, ...over })

describe('the copy that can be opened (#322)', () => {
  it.each([
    ['2026-12-28T00:00:00', 'hoje às 00:00'],
    ['2026-12-27T23:59:59', 'ontem às 23:59'],
    ['2026-12-12T09:05:41', '12 dez às 09:05'],
    ['2025-12-31T18:20:00', '31 dez 2025 às 18:20'],
  ])('%s is «%s»', (at, text) => expect(copyWhen(at, NOW)).toBe(text))

  it('on 1 January, yesterday is in the other year and still «ontem»; the day before has its year', () => {
    const now = new Date(2027, 0, 1, 8, 0).getTime()
    expect(copyWhen('2026-12-31T22:00:00', now)).toBe('ontem às 22:00')
    expect(copyWhen('2026-12-30T22:00:00', now)).toBe('30 dez 2026 às 22:00')
  })

  it('says how many copies there are, the date of the one that opens and what may be missing', () => {
    expect(offerText({ copies: 7, copy: copy() }, NOW)[0]).toBe('Encontrámos 7 cópias de segurança nesta pasta. A mais recente é de 12 dez às 09:05 e pode não ter a tua última alteração.')
    expect(offerText({ copies: 1, copy: copy() }, NOW)[0]).toBe('Encontrámos 1 cópia de segurança nesta pasta. É de 12 dez às 09:05 e pode não ter a tua última alteração.')
    expect(offerText({ copies: 7, copy: copy({ skipped: 2 }) }, NOW)[0]).toBe('Encontrámos 7 cópias de segurança nesta pasta. A mais recente que conseguimos abrir é de 12 dez às 09:05 e pode não ter as tuas últimas alterações.')
  })

  it('copies that do not open are counted, and nothing is offered', () => {
    expect(offerText({ copies: 7, copy: null }, NOW)).toEqual(['Encontrámos 7 cópias de segurança nesta pasta, mas não conseguimos abrir nenhuma.'])
    expect(offerText({ copies: 1, copy: null }, NOW)).toEqual(['Encontrámos 1 cópia de segurança nesta pasta, mas não a conseguimos abrir.'])
  })

  it('why it did not open, and what to do', () => {
    expect(problemText('changed', true)).toBe('O ficheiro ou as cópias mudaram entretanto. Confirma a data da cópia e tenta outra vez.')
    expect(problemText('changed', false)).toBe('O ficheiro ou as cópias mudaram entretanto.')
    expect(problemText('busy', true)).toContain('Fecha o ficheiro no Excel')
    expect(problemText('disk_full', true)).toContain('O disco está cheio.')
  })

  it('opened: which copy it is', () => {
    expect(openedText('2026-12-27T18:20:00', NOW)).toBe('Abrimos a cópia de segurança de ontem às 18:20. Confirma se falta a tua última alteração.')
  })
})
