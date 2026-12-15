export type Layer = 'primitive' | 'semantic' | 'component'
export type Theme = 'light' | 'dark'

export interface Token {
  name: string
  layer: Layer
  type: string
  themed: boolean
  light: string
  dark: string
  description?: string
}

export declare const LAYERS: readonly Layer[]
export declare const TYPES: string[]
export declare function parseTokens(doc: unknown): Map<string, Token>
export declare function resolveValue(tokens: Map<string, Token>, name: string, theme: Theme, seen?: string[]): string
export declare function toCss(tokens: Map<string, Token>): string
export declare function toTs(tokens: Map<string, Token>): string
export declare function generate(doc: unknown): { css: string; ts: string }
