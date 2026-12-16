/** WCAG 2.2 contrast ratio between CSS colours (hex or rgb()/rgba()). Pure; used by the token tests
 *  and reusable for validating user-picked colours (FE-5). */

export type Rgba = readonly [r: number, g: number, b: number, a: number]

const HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const RGB = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?:\s*[/,]\s*([\d.]+%?))?\s*\)$/i

const channel = (v: string) => (v.endsWith('%') ? (Number.parseFloat(v) / 100) * 255 : Number.parseFloat(v))
const alpha = (v: string | undefined) => (v === undefined ? 1 : v.endsWith('%') ? Number.parseFloat(v) / 100 : Number.parseFloat(v))

/** [r, g, b] in 0–255 and alpha in 0–1, or null if the syntax is not supported. */
export function parseColor(css: string): Rgba | null {
  const s = css.trim()
  const hex = HEX.exec(s)
  if (hex) {
    let h = hex[1]
    if (h.length <= 4) h = [...h].map((c) => c + c).join('')
    const n = (i: number) => Number.parseInt(h.slice(i, i + 2), 16)
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1]
  }
  const rgb = RGB.exec(s)
  if (rgb) return [channel(rgb[1]), channel(rgb[2]), channel(rgb[3]), alpha(rgb[4])]
  return null
}

/** A translucent colour painted over an opaque one. */
export function composite([r, g, b, a]: Rgba, [br, bg, bb]: Rgba): Rgba {
  return [r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a), 1]
}

/** WCAG relative luminance of an opaque colour. */
export function luminance([r, g, b]: Rgba): number {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** Contrast ratio (1–21) of `fg` on `bg`. A translucent bg is painted over `backdrop` first, then fg over it. */
export function contrastRatio(fg: string, bg: string, backdrop = '#ffffff'): number {
  const f = parseColor(fg)
  const b = parseColor(bg)
  const k = parseColor(backdrop)
  if (!f || !b || !k) throw new Error(`contrast: unsupported colour in ${fg} / ${bg} / ${backdrop}`)
  const base = composite(b, k)
  const L1 = luminance(composite(f, base))
  const L2 = luminance(base)
  return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)
}

/** The opaque colour seen through a stack of colours, nearest first; the last one must be opaque
 *  (e.g. a translucent glass card over a gradient end). Returned as rgb(), for contrastRatio. */
export function flatten(stack: readonly string[]): string {
  if (!stack.length) throw new Error('contrast: empty stack')
  const parsed = stack.map((c) => {
    const p = parseColor(c)
    if (!p) throw new Error(`contrast: unsupported colour ${c}`)
    return p
  })
  let out = parsed[parsed.length - 1]
  if (out[3] !== 1) throw new Error(`contrast: the bottom of the stack must be opaque, got ${stack[stack.length - 1]}`)
  for (let i = parsed.length - 2; i >= 0; i--) out = composite(parsed[i], out)
  return `rgb(${out[0]} ${out[1]} ${out[2]})`
}
