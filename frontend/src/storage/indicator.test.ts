import { describe, expect, it } from 'vitest'
import { indicatorView, savedLabel } from './indicator'

const at = new Date(2026, 11, 16, 14, 5).getTime()
const min = 60_000

describe('savedLabel', () => {
  it.each([
    [0, 'Guardado agora mesmo'],
    [59_000, 'Guardado agora mesmo'],
    [3 * min, 'Guardado há 3 min'],
    [59 * min, 'Guardado há 59 min'],
    [60 * min, 'Guardado às 14:05'],
  ])('%i ms later → %s', (dt, label) => expect(savedLabel(at, at + dt)).toBe(label))

  it('yesterday and older', () => {
    expect(savedLabel(new Date(2026, 11, 15, 18, 20).getTime(), at)).toBe('Guardado ontem às 18:20')
    expect(savedLabel(new Date(2026, 11, 12, 9, 5).getTime(), at)).toBe('Guardado a 12/12 às 09:05')
  })

  it('across the new year', () => {
    expect(savedLabel(new Date(2026, 11, 31, 23, 50).getTime(), new Date(2027, 0, 1, 1, 0).getTime())).toBe('Guardado ontem às 23:50')
  })
})

describe('indicatorView', () => {
  const base = { name: 'Casa Teste', ws: 'pasta' }
  it('ready, saving and failed', () => {
    expect(indicatorView({ ...base, status: 'ready', save: { state: 'saved', at }, backups: 0 }, at)).toMatchObject({ label: 'Guardado agora mesmo', tone: 'ok', icon: 'folder-check' })
    expect(indicatorView({ ...base, status: 'ready', save: { state: 'saving' }, backups: 0 }, at)).toMatchObject({ label: 'A guardar…', announce: 'none' })
    expect(indicatorView({ ...base, status: 'ready', save: { state: 'failed', reason: 'disk_full' }, backups: 0 }, at))
      .toMatchObject({ label: 'Erro ao guardar', tone: 'error', announce: 'alert', detail: 'O disco está cheio. As tuas alterações continuam aqui.' })
  })

  it('problems use the §7 labels and tones', () => {
    expect(indicatorView({ ...base, status: 'lost' }, at)).toMatchObject({ label: 'Sem acesso à pasta', tone: 'error', announce: 'alert' })
    expect(indicatorView({ ...base, status: 'external-change' }, at)).toMatchObject({ label: 'Alterado fora da app', tone: 'warning' })
    expect(indicatorView({ ...base, status: 'locked-elsewhere' }, at)).toMatchObject({ label: 'Aberto noutra janela', tone: 'warning' })
  })

  it('limited mode: neutral, then warning with a count, error when leaving; demo', () => {
    const lim = { ...base, status: 'limited' as const, demo: false, firstDirtyAt: null, leaving: false }
    expect(indicatorView({ ...lim, dirty: 0 }, at)).toMatchObject({ label: 'Modo limitado · tudo descarregado', tone: 'neutral' })
    expect(indicatorView({ ...lim, dirty: 1 }, at)).toMatchObject({ label: 'Modo limitado · 1 alteração por descarregar', tone: 'warning' })
    expect(indicatorView({ ...lim, dirty: 3, leaving: true }, at)).toMatchObject({ label: 'Modo limitado · 3 alterações por descarregar', tone: 'error', announce: 'alert' })
    expect(indicatorView({ ...lim, dirty: 0, demo: true }, at)).toMatchObject({ label: 'Dados de exemplo', tone: 'neutral' })
  })
})
