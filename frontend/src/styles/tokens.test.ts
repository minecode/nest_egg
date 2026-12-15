/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { generate, parseTokens, resolveValue, toCss, toTs } from '../../scripts/tokens/lib.mjs'
import { contrastRatio } from './contrast'

// read from disk: Vitest replaces CSS imports (even ?raw) with an empty string
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const tokensJson = read('./tokens.json')
const tokensCss = read('./tokens.css')
const tokensTs = read('./tokens.ts')
const legacyCss = read('../index.css')
const motionCss = read('./motion.css')
const baseCss = read('./base.css')

const doc = JSON.parse(tokensJson) as { $checks: { contrast: { fg: string; bg: string; min: number }[] } }

/** A minimal valid document, extended per test. */
const mini = (over: Record<string, unknown> = {}) => ({
  primitive: { 'p-blue': { $type: 'color', $value: '#0000ff' }, 'p-white': { $type: 'color', $value: '#ffffff' } },
  semantic: { 'color-link': { $type: 'color', $value: { light: '{p-blue}', dark: '{p-white}' } } },
  component: {},
  ...over,
})

describe('token generator', () => {
  it('turns themed colours into light-dark() over var() references', () => {
    const css = toCss(parseTokens(mini()))
    expect(css).toContain('--p-blue: #0000ff;')
    expect(css).toContain('--color-link: light-dark(var(--p-blue), var(--p-white));')
    expect(css).toContain(':root { color-scheme: light dark; }')
    expect(css).toContain(":root[data-theme='dark'] { color-scheme: dark; }")
  })

  it('puts themed non-colours in dark blocks (forced and system)', () => {
    const css = toCss(parseTokens(mini({
      semantic: { 'shadow-1': { $type: 'shadow', $value: { light: '0 1px 2px {p-blue}', dark: 'none' } } },
    })))
    expect(css).toContain('--shadow-1: 0 1px 2px var(--p-blue);')
    expect(css).toMatch(/:root\[data-theme='dark'\] \{\n {2}--shadow-1: none;/)
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\) \{\n {2}:root:not\(\[data-theme='light'\]\) \{\n {4}--shadow-1: none;/)
  })

  it('resolves references per theme, through several layers', () => {
    const tokens = parseTokens(mini({ component: { 'button-fg': { $type: 'color', $value: '{color-link}' } } }))
    expect(resolveValue(tokens, 'button-fg', 'light')).toBe('#0000ff')
    expect(resolveValue(tokens, 'button-fg', 'dark')).toBe('#ffffff')
  })

  it('emits typed names, resolved values and durations in ms', () => {
    const ts = toTs(parseTokens(mini({ semantic: {
      'color-link': { $type: 'color', $value: { light: '{p-blue}', dark: '{p-white}' } },
      'motion-duration-fade': { $type: 'duration', $value: '140ms' },
    } })))
    expect(ts).toContain('"color-link": { light: "#0000ff", dark: "#ffffff" },')
    expect(ts).toContain('"motion-duration-fade": 140,')
    expect(ts).toContain('export type TokenName = (typeof tokenNames)[number]')
  })

  it.each([
    ['an unknown reference', mini({ semantic: { 'color-x': { $type: 'color', $value: '{p-nope}' } } }), /unknown token "p-nope"/],
    ['a reference to a higher layer', mini({ semantic: { 'color-x': { $type: 'color', $value: '{button-fg}' } }, component: { 'button-fg': { $type: 'color', $value: '#000000' } } }), /cannot reference "button-fg"/],
    ['a cycle', mini({ semantic: { 'color-a': { $type: 'color', $value: '{color-b}' }, 'color-b': { $type: 'color', $value: '{color-a}' } } }), /cycle/],
    ['a themed primitive', mini({ primitive: { 'p-x': { $type: 'color', $value: { light: '#000', dark: '#fff' } } } }), /cannot be themed/],
    ['a primitive without the p- prefix', mini({ primitive: { blue: { $type: 'color', $value: '#00f' } } }), /must start with "p-"/],
    ['a p- name outside primitives', mini({ semantic: { 'p-x': { $type: 'color', $value: '#00f' } } }), /is not a primitive/],
    ['a duplicate name across layers', mini({ component: { 'color-link': { $type: 'color', $value: '#000' } } }), /duplicate token "color-link"/],
    ['a colour that does not resolve to a colour', mini({ semantic: { 'color-x': { $type: 'color', $value: 'blue' } } }), /not a hex or rgb\(\) colour/],
    ['a duration not in ms', mini({ semantic: { 'motion-x': { $type: 'duration', $value: '0.2s' } } }), /duration in ms/],
    ['an unknown $type', mini({ semantic: { 'x-y': { $type: 'colour', $value: '#000' } } }), /unknown \$type/],
    ['a themed value with extra keys', mini({ semantic: { 'color-x': { $type: 'color', $value: { light: '#000', dark: '#fff', hc: '#000' } } } }), /exactly "light" and "dark"/],
    ['an unknown top-level key', { ...mini(), tokens: {} }, /unknown top-level key "tokens"/],
  ])('rejects %s', (_, bad, error) => {
    expect(() => parseTokens(bad)).toThrow(error)
  })
})

describe('tokens.json', () => {
  it('generated tokens.css and tokens.ts are up to date (run npm run tokens)', () => {
    const out = generate(JSON.parse(tokensJson))
    expect(tokensCss).toBe(out.css)
    expect(tokensTs).toBe(out.ts)
  })

  it('never redefines a custom property of the MVP stylesheet (that would change the current look)', () => {
    const legacy = new Set([...legacyCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]))
    expect(legacy.size).toBeGreaterThan(20)
    const tokens = [...parseTokens(JSON.parse(tokensJson)).keys()].map((n) => `--${n}`)
    expect(tokens.filter((t) => legacy.has(t))).toEqual([])
  })

  describe.each(['light', 'dark'] as const)('contrast in the %s theme (WCAG 2.2: 4.5:1 text, 3:1 non-text)', (theme) => {
    const tokens = parseTokens(JSON.parse(tokensJson))
    it.each(doc.$checks.contrast)('$fg on $bg ≥ $min', ({ fg, bg, min }) => {
      const ratio = contrastRatio(resolveValue(tokens, fg, theme), resolveValue(tokens, bg, theme))
      expect(Number(ratio.toFixed(2))).toBeGreaterThanOrEqual(min)
    })
  })

  // TODO(redesign M1): enable when the designer's final tokens-proposta.md for Direção B lands. Parse its
  // token tables and require the same set of non-primitive names as tokens.json (1:1, both directions).
  it.todo('has exactly the token names of docs/design/redesign/tokens-proposta.md')
})

describe('hand-written style files', () => {
  const files = { 'motion.css': motionCss, 'base.css': baseCss }
  it.each(Object.entries(files))('%s uses tokens, not literal colours or primitives', (_, css) => {
    const code = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(code).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i)
    expect(code).not.toMatch(/var\(--p-/)
  })
})
