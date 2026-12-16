// Design-token generator: src/styles/tokens.json → tokens.css + tokens.ts.
// Pure functions, no dependencies (unit-tested from src/styles/tokens.test.ts). The CLI is build.mjs.
//
// Format (W3C DTCG-inspired, with flat names so they match the designer's CSS names 1:1):
//   { "primitive": { "p-violet-600": { "$type": "color", "$value": "#5135D6" } },
//     "semantic":  { "color-primary": { "$type": "color", "$value": { "light": "{p-violet-600}", "dark": "{p-violet-300}" } } },
//     "component": { "radius-dialog": { "$type": "dimension", "$value": "{p-radius-32}" } } }
// - The key is the CSS custom property without "--". Primitives start with "p-"; nothing else may.
// - "{name}" references another token (becomes var(--name)). A token may reference its own layer or a
//   lower one (primitive < semantic < component), never a higher one.
// - "$value" is a string, or { light, dark } for a themed token (not allowed on primitives).
//   Themed colours become light-dark(); themed non-colours go in [data-theme='dark'] blocks.
// - Keys starting with "$" are metadata (e.g. "$checks") and are not tokens.

export const LAYERS = /** @type {const} */ (['primitive', 'semantic', 'component'])
export const TYPES = ['color', 'dimension', 'duration', 'cubicBezier', 'fontFamily', 'fontWeight', 'number', 'shadow', 'string']

const RANK = { primitive: 0, semantic: 1, component: 2 }
const NAME = /^[a-z][a-z0-9-]*$/
const REF = /\{([a-z0-9-]+)\}/g
const COLOR = /^(#[0-9a-f]{3}|#[0-9a-f]{4}|#[0-9a-f]{6}|#[0-9a-f]{8}|rgba?\([^()]*\))$/i
const DURATION = /^\d+(\.\d+)?ms$/

const fail = (msg) => { throw new Error(`tokens: ${msg}`) }

/** Validates the document and returns the tokens in source order. */
export function parseTokens(doc) {
  if (!doc || typeof doc !== 'object') fail('the document must be an object')
  /** @type {Map<string, import('./lib.mjs').Token>} */
  const tokens = new Map()
  for (const key of Object.keys(doc)) {
    if (!key.startsWith('$') && !LAYERS.includes(key)) fail(`unknown top-level key "${key}" (layers: ${LAYERS.join(', ')})`)
  }
  for (const layer of LAYERS) {
    const group = doc[layer]
    if (!group || typeof group !== 'object') fail(`missing layer "${layer}"`)
    for (const [name, t] of Object.entries(group)) {
      if (name.startsWith('$')) continue
      if (!NAME.test(name)) fail(`invalid name "${name}" (lowercase letters, digits and dashes)`)
      if ((layer === 'primitive') !== name.startsWith('p-')) {
        fail(layer === 'primitive' ? `primitive "${name}" must start with "p-"` : `"${name}" starts with "p-" but is not a primitive`)
      }
      if (tokens.has(name)) fail(`duplicate token "${name}"`)
      if (!t || typeof t !== 'object' || !('$value' in t)) fail(`"${name}" has no $value`)
      if (!TYPES.includes(t.$type)) fail(`"${name}" has an unknown $type "${t.$type}" (one of ${TYPES.join(', ')})`)
      const v = t.$value
      const themed = v !== null && typeof v === 'object'
      if (themed) {
        const keys = Object.keys(v).sort().join()
        if (keys !== 'dark,light' || typeof v.light !== 'string' || typeof v.dark !== 'string') fail(`"${name}": a themed $value has exactly "light" and "dark" strings`)
        if (layer === 'primitive') fail(`primitive "${name}" cannot be themed (theme the semantic token instead)`)
      } else if (typeof v !== 'string') {
        fail(`"${name}": $value must be a string or { light, dark }`)
      }
      tokens.set(name, {
        name, layer, type: t.$type, themed,
        light: themed ? v.light : v, dark: themed ? v.dark : v,
        description: typeof t.$description === 'string' ? t.$description : undefined,
      })
    }
  }
  for (const t of tokens.values()) {
    for (const raw of new Set([t.light, t.dark])) {
      for (const [, ref] of raw.matchAll(REF)) {
        const target = tokens.get(ref)
        if (!target) fail(`"${t.name}" references unknown token "${ref}"`)
        if (RANK[target.layer] > RANK[t.layer]) fail(`"${t.name}" (${t.layer}) cannot reference "${ref}" (${target.layer})`)
      }
    }
  }
  for (const t of tokens.values()) {
    for (const theme of /** @type {const} */ (['light', 'dark'])) {
      const value = resolveValue(tokens, t.name, theme)
      if (t.type === 'color' && !COLOR.test(value)) fail(`"${t.name}" (${theme}) resolves to "${value}", not a hex or rgb() colour`)
      if (t.type === 'duration' && !DURATION.test(value)) fail(`"${t.name}" (${theme}) must be a duration in ms, got "${value}"`)
    }
  }
  return tokens
}

/** The literal value of a token in a theme, with every reference resolved. */
export function resolveValue(tokens, name, theme, seen = []) {
  if (seen.includes(name)) fail(`reference cycle: ${[...seen, name].join(' → ')}`)
  const t = tokens.get(name)
  if (!t) fail(`unknown token "${name}"`)
  return t[theme].replace(REF, (_, ref) => resolveValue(tokens, ref, theme, [...seen, name]))
}

const toVars = (raw) => raw.replace(REF, (_, ref) => `var(--${ref})`)

const HEADER = 'GENERATED by scripts/tokens/build.mjs from src/styles/tokens.json. Do not edit: change tokens.json and run `npm run tokens`.'

/** tokens.css: custom properties on :root (to be imported into `@layer tokens`). */
export function toCss(tokens) {
  const root = []
  const dark = []
  for (const t of tokens.values()) {
    if (t.themed && t.type === 'color') root.push(`  --${t.name}: light-dark(${toVars(t.light)}, ${toVars(t.dark)});`)
    else root.push(`  --${t.name}: ${toVars(t.light)};`)
    if (t.themed && t.type !== 'color') dark.push(`--${t.name}: ${toVars(t.dark)};`)
  }
  const out = [
    `/* ${HEADER} */`,
    '',
    '/* light-dark() follows color-scheme: the system choice when <html> has no data-theme, else the forced one. */',
    ':root { color-scheme: light dark; }',
    ":root[data-theme='light'] { color-scheme: light; }",
    ":root[data-theme='dark'] { color-scheme: dark; }",
    '',
    ':root {',
    ...root,
    '}',
  ]
  if (dark.length) {
    out.push(
      '',
      '/* themed tokens that are not colours (light-dark() only takes colours) */',
      ":root[data-theme='dark'] {", ...dark.map((d) => `  ${d}`), '}',
      '@media (prefers-color-scheme: dark) {',
      "  :root:not([data-theme='light']) {", ...dark.map((d) => `    ${d}`), '  }',
      '}',
    )
  }
  return out.join('\n') + '\n'
}

/** tokens.ts: names, var() helper, resolved values per theme and durations in ms (for JS and Recharts). */
export function toTs(tokens) {
  const names = [...tokens.keys()]
  const q = (s) => JSON.stringify(s)
  const values = [...tokens.values()].map((t) => {
    const light = resolveValue(tokens, t.name, 'light')
    const dark = resolveValue(tokens, t.name, 'dark')
    return `  ${q(t.name)}: { light: ${q(light)}, dark: ${q(dark)} },`
  })
  const durations = [...tokens.values()].filter((t) => t.type === 'duration')
    .map((t) => `  ${q(t.name)}: ${Number.parseFloat(resolveValue(tokens, t.name, 'light'))},`)
  // small, unthemed maps for JS animations: importing them does not pull tokenValues into the
  // initial bundle (FE-3 budget)
  const easings = [...tokens.values()].filter((t) => t.type === 'cubicBezier')
    .map((t) => `  ${q(t.name)}: ${q(resolveValue(tokens, t.name, 'light'))},`)
  const spaces = [...tokens.values()].filter((t) => t.type === 'dimension' && /^space-\d+$/.test(t.name))
    .map((t) => `  ${q(t.name)}: ${q(resolveValue(tokens, t.name, 'light'))},`)
  return [
    `// ${HEADER}`,
    '',
    'export const tokenNames = [',
    ...names.map((n) => `  ${q(n)},`),
    '] as const',
    '',
    'export type TokenName = (typeof tokenNames)[number]',
    '',
    '/** `var(--name)`, for SVG attributes (Recharts) and style props. */',
    'export const cssVar = (name: TokenName): string => `var(--${name})`',
    '',
    '/** Fully resolved values per theme (tests, contrast checks, canvas). */',
    'export const tokenValues: Readonly<Record<TokenName, { readonly light: string; readonly dark: string }>> = {',
    ...values,
    '}',
    '',
    '/** Motion durations in milliseconds (JS animations, Recharts). */',
    'export const durationMs = {',
    ...durations,
    '} as const',
    '',
    '/** Motion easings (WAAPI `easing`). */',
    'export const easings = {',
    ...easings,
    '} as const',
    '',
    '/** The spacing scale (WAAPI keyframes, which cannot read var()). */',
    'export const spaces = {',
    ...spaces,
    '} as const',
    '',
  ].join('\n')
}

/** Both outputs from the raw tokens.json document. */
export function generate(doc) {
  const tokens = parseTokens(doc)
  return { css: toCss(tokens), ts: toTs(tokens) }
}
