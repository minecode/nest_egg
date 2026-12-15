import { describe, expect, it } from 'vitest'
import { contrastRatio, parseColor } from './contrast'

describe('parseColor', () => {
  it.each([
    ['#fff', [255, 255, 255, 1]],
    ['#5135D6', [81, 53, 214, 1]],
    ['#00000080', [0, 0, 0, 128 / 255]],
    ['rgb(21 21 43 / .5)', [21, 21, 43, 0.5]],
    ['rgba(127,127,127,.07)', [127, 127, 127, 0.07]],
    ['rgb(100% 0% 0%)', [255, 0, 0, 1]],
  ])('%s', (css, rgba) => {
    expect(parseColor(css)).toEqual(rgba)
  })

  it('returns null for unsupported syntax', () => {
    expect(parseColor('blue')).toBeNull()
    expect(parseColor('oklch(60% .2 280)')).toBeNull()
  })
})

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000', '#fff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#fff', '#fff')).toBeCloseTo(1, 5)
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2)  // the classic "just fails AA" grey
  })

  it('is symmetric', () => {
    expect(contrastRatio('#5135D6', '#F4F5FB')).toBeCloseTo(contrastRatio('#F4F5FB', '#5135D6'), 10)
  })

  it('paints a translucent foreground over the background', () => {
    // 50% black over white is #808080 (3.95:1 against white)
    expect(contrastRatio('rgb(0 0 0 / .5)', '#ffffff')).toBeCloseTo(contrastRatio('#808080', '#ffffff'), 1)
  })

  it('throws on colours it cannot parse', () => {
    expect(() => contrastRatio('blue', '#fff')).toThrow(/unsupported colour/)
  })
})
