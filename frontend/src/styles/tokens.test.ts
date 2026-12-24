/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { generate, parseTokens, resolveValue, toCss, toTs } from '../../scripts/tokens/lib.mjs'
import { contrastRatio, flatten } from './contrast'
import { comparableValue, parseProposal } from './proposal'

// read from disk: Vitest replaces CSS imports (even ?raw) with an empty string
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const tokensJson = read('./tokens.json')
const tokensCss = read('./tokens.css')
const tokensTs = read('./tokens.ts')
const legacyCss = read('../index.css')
const motionCss = read('./motion.css')
const baseCss = read('./base.css')
const aliasesCss = read('./aliases.css')
const componentsCss = read('./components.css')
const shellCss = read('./shell.css')
const chartsCss = read('./charts.css')
const splashCss = read('./splash.css')
const setupCss = read('./setup.css')
const galleryCss = read('../gallery/gallery.css')
const proposalMd = read('../../../docs/design/redesign/tokens-proposta.md')

type Check = { fg: string; bg: string; min: number; over?: string[] }
const doc = JSON.parse(tokensJson) as { $checks: { contrast: Check[] } }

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

  it('never reuses a name of the MVP stylesheet (old names live only as aliases until M5)', () => {
    const old = new Set([...`${legacyCss}\n${aliasesCss}`.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]))
    expect(old.size).toBeGreaterThan(20)
    const tokens = [...parseTokens(JSON.parse(tokensJson)).keys()].map((n) => `--${n}`)
    expect(tokens.filter((t) => old.has(t))).toEqual([])
  })

  describe.each(['light', 'dark'] as const)('contrast in the %s theme (WCAG 2.2: 4.5:1 text, 3:1 non-text)', (theme) => {
    const tokens = parseTokens(JSON.parse(tokensJson))
    const v = (name: string) => resolveValue(tokens, name, theme)
    it.each(doc.$checks.contrast)('$fg on $bg ≥ $min', ({ fg, bg, min, over }) => {
      const ratio = contrastRatio(v(fg), v(bg), flatten((over ?? ['color-bg']).map(v)))
      expect(Number(ratio.toFixed(2))).toBeGreaterThanOrEqual(min)
    })
  })

  it('checks every chart series against the card surface (WCAG 1.4.11)', () => {
    const series = [...parseTokens(JSON.parse(tokensJson)).keys()].filter((n) => n.startsWith('color-chart-series-'))
    expect(series.length).toBeGreaterThanOrEqual(6)
    for (const s of series) expect(doc.$checks.contrast).toContainEqual({ fg: s, bg: 'color-surface', min: 3 })
  })
})

describe('tokens.json matches docs/design/redesign/tokens-proposta.md (§2.5)', () => {
  const proposal = parseProposal(proposalMd)
  const tokens = parseTokens(JSON.parse(tokensJson))
  // Named in the proposal but deliberately not tokens: they mean "no z-index" (native top layer).
  const NOT_TOKENS = ['z-popover', 'z-dialog']
  const raw = (name: string) => tokens.get(name)!.light.replace(/\{([a-z0-9-]+)\}/g, 'var(--$1)')

  it('the proposal parses into a sensible number of tokens', () => {
    expect(proposal.size).toBeGreaterThan(140)
    expect(proposal.get('color-bg')).toEqual({ name: 'color-bg', light: '#F4F5FB', dark: '#0D0E19' })
  })

  it('has exactly the token names of the proposal (both directions; primitives excluded)', () => {
    const json = [...tokens.values()].filter((t) => t.layer !== 'primitive').map((t) => t.name).sort()
    const md = [...proposal.keys()].filter((n) => !NOT_TOKENS.includes(n)).sort()
    expect(json).toEqual(md)
  })

  it.each(['light', 'dark'] as const)('has the proposal values of every themed token (%s)', (theme) => {
    const diff = [...proposal.values()].filter((p) => p[theme] !== undefined && tokens.has(p.name))
      .map((p) => ({ name: p.name, json: resolveValue(tokens, p.name, theme), md: p[theme]! }))
      .filter((d) => d.json.toLowerCase().replace(/\s+/g, ' ') !== d.md.toLowerCase().replace(/\s+/g, ' '))
    expect(diff).toEqual([])
  })

  it('has the proposal value of every one-value token whose value is not prose', () => {
    const singles = [...proposal.values()].filter((p) => p.light === undefined && tokens.has(p.name))
    const compared = singles.filter((p) => comparableValue(p.value) !== undefined)
    expect(compared.length).toBeGreaterThan(60)
    const diff = compared.map((p) => ({ name: p.name, json: resolveValue(tokens, p.name, 'light'), md: comparableValue(p.value)! }))
      .filter((d) => d.json !== d.md && raw(d.name) !== d.md)
    expect(diff).toEqual([])
  })
})

describe('aliases.css (old MVP names → Aurora tokens, until M5)', () => {
  const tokens = parseTokens(JSON.parse(tokensJson))
  const code = aliasesCss.replace(/\/\*[\s\S]*?\*\//g, '')
  const decls = [...code.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => ({ name: m[1], value: m[2].trim() }))

  it('only aliases: every value is var() of a non-primitive token', () => {
    expect(decls.length).toBeGreaterThan(30)
    const bad = decls.filter(({ value }) => {
      const m = /^var\(--([a-z0-9-]+)\)$/.exec(value)
      return !m || !tokens.has(m[1]) || tokens.get(m[1])!.layer === 'primitive'
    })
    expect(bad).toEqual([])
  })

  it('series slots: no two consecutive slots share a colour (with the wraps 8 → 1 and 12 → 1), and slot 7 differs from 1, 3 and 4', () => {
    const slot = new Map(decls.filter((d) => /^--series-\d+$/.test(d.name)).map((d) => [Number(d.name.slice(9)), d.value]))
    expect([...slot.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    // SERIES (api.ts) cycles slots 1..8; TEMP_PALETTE (colorsContext.ts) and donuts run 1..12 and wrap
    const pairs = [...Array.from({ length: 11 }, (_, i) => [i + 1, i + 2]), [8, 1], [12, 1]]
    expect(pairs.filter(([a, b]) => slot.get(a) === slot.get(b))).toEqual([])
    expect([1, 3, 4].filter((n) => slot.get(n) === slot.get(7))).toEqual([])
  })

  it('the MVP stylesheet no longer defines its own colour values', () => {
    expect(legacyCss).not.toMatch(/^\s*--(bg|surface-1|text-primary|accent|series-1)\s*:/m)
  })

  it('every custom property the app reads is defined (tokens, aliases or a local definition)', () => {
    const src = join(dirname(fileURLToPath(import.meta.url)), '..')
    const sources = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => /\.(css|tsx?)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.startsWith('test'))
      .map((f) => readFileSync(join(src, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, ''))
    expect(sources.length).toBeGreaterThan(20)
    const all = sources.join('\n')
    const defined = new Set([...all.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]))
    // dynamic slots built in JS: `var(--series-${n})` (api.ts, colorsContext.ts)
    for (let n = 1; n <= 12; n++) expect(defined, `--series-${n}`).toContain(`--series-${n}`)
    const used = new Set([...all.matchAll(/var\((--[a-z0-9-]+)[,)]/g)].map((m) => m[1]))
    expect([...used].filter((u) => !defined.has(u))).toEqual([])
  })
})

describe('hand-written style files', () => {
  const files = {
    'motion.css': motionCss,
    'base.css': baseCss,
    'aliases.css': aliasesCss,
    'components.css': componentsCss,
    'shell.css': shellCss,
    'charts.css': chartsCss,
    'splash.css': splashCss,
    'setup.css': setupCss,
    'gallery.css': galleryCss,
  }
  it.each(Object.entries(files))('%s uses tokens, not literal colours or primitives', (_, css) => {
    const code = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(code).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i)
    expect(code).not.toMatch(/var\(--p-/)
  })
})
