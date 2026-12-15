# Styles

Foundation for the visual redesign (Direção B, Aurora). Plan: `docs/design/redesign/fundacao-frontend.md`. This is step M0: nothing here changes how the app looks yet.

| File | What it is |
|---|---|
| `index.css` | Entry (imported by `main.tsx`). Declares the cascade layers `reset, tokens, legacy, base, components, utilities` and imports the rest. |
| `tokens.json` | **Source of truth** for design tokens. Three layers: `primitive` (`p-*`, raw palette), `semantic` (meaning, themed light/dark), `component`. Values are **provisional** (copied from `direcao-b.html`) until the final `tokens-proposta.md` lands. |
| `tokens.css`, `tokens.ts` | **Generated**: `npm run tokens`. `npm test` fails if they are out of date. Themed colours use `light-dark()`. `tokens.ts` has `TokenName`, `cssVar()`, resolved values per theme and `durationMs`. |
| `motion.css` | `--motion-scale` (1 = full, 0 = reduced) from `<html data-motion>`, and View Transitions cancelled under reduced motion. |
| `base.css` | Global rules that must beat the MVP CSS (reduced motion for the refresh spinner). |
| `fonts.css` | `@font-face` for the self-hosted Plus Jakarta Sans (`src/assets/fonts/`). Not used yet, so not downloaded. |
| `contrast.ts` | WCAG contrast ratio. The token tests check every pair in `tokens.json › $checks.contrast` in both themes. |
| `../index.css` | The MVP stylesheet, unchanged, inside `@layer legacy`. It shrinks page by page (M4) and goes away (M5). |

Rules:
- New CSS always goes in a layer. Unlayered rules beat every layer.
- Components use semantic or component tokens (`var(--color-surface)`), never primitives (`--p-*`) or literal colours.
- New token names must not reuse a custom property of the MVP stylesheet (`--bg`, `--accent`, `--radius`…). A test checks this.
- Motion: JS animations ask `useMotionOK()` (`src/motion.ts`). CSS keys reduced variants on `html[data-motion='reduced']` and multiplies distances by `--motion-scale`. Count-ups use `useCountUp` (`src/useCountUp.ts`). Numbers need `font-variant-numeric: tabular-nums`.
