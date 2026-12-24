# Styles

Foundation for the visual redesign (Direção B, Aurora). Plan: `docs/design/redesign/fundacao-frontend.md`. Step M1 is in: the app wears the Aurora tokens through aliases of the MVP names. Step M2 is in: the UI primitives live in `src/primitives/` (styled by `components.css`, shown in the dev gallery); pages adopt them in M4. Step M3 is in: the shell (page head, section links), page transitions, the splash and the chart frame.

| File | What it is |
|---|---|
| `index.css` | Entry (imported by `main.tsx`). Declares the cascade layers `reset, tokens, legacy, base, components, utilities` and imports the rest. |
| `tokens.json` | **Source of truth** for design tokens. Three layers: `primitive` (`p-*`, raw palette), `semantic` (meaning, themed light/dark), `component`. Names and values are the designer's final `docs/design/redesign/tokens-proposta.md`; `tokens.test.ts` checks them 1:1 (names both ways, values in both themes), so a change goes into the proposal first. |
| `tokens.css`, `tokens.ts` | **Generated**: `npm run tokens`. `npm test` fails if they are out of date. Themed colours use `light-dark()`. `tokens.ts` has `TokenName`, `cssVar()`, resolved values per theme and `durationMs`. |
| `aliases.css` | The MVP names (`--bg`, `--surface-1`, `--accent`, `--series-n`…) as `var()` aliases of the Aurora tokens, in `@layer tokens`. Only aliases (tested). Removed in M5. |
| `motion.css` | `--motion-scale` (1 = full, 0 = reduced) from `<html data-motion>`, and View Transitions cancelled under reduced motion. |
| `touch.css` | `@layer tokens`: on a touch screen (`pointer: coarse`) the control sizes go up to `--size-target-touch` (44 px; telemovel.md §9). By pointer, never by width. |
| `base.css` | Global rules that must beat the MVP CSS. |
| `components.css` | `@layer components`: the styles of the primitives in `src/primitives/` (`ui-*` classes: button, card, dialog, toast, field, number field, money, skeleton, empty state, badge, notice, segmented, tabs, popover/tooltip, stack) and the focus ring. Tokens only (tested). |
| `shell.css` | `@layer components`: the shell (M3, top bar #173): skip link, sticky top bar with the page links (`aria-current`, sliding pill, icons only below `--breakpoint-compact`), the storage indicator's place and the settings gear, page head, controls, section links, loading skeletons, and the page View Transition classes (`page-enter`/`page-exit`, ≤ 250 ms). |
| `phone.css` | `@layer components`, after `shell.css` and `storage.css`: phones below `--breakpoint-min` (#282, telemovel.md §2–§3): the 56 px top bar, the bottom navigation (`App` renders it below 768 px, `useMedia(PHONE)`), the page header in rows, the sliding sections with their edge fade, room for the bottom bar and the safe areas. |
| `phone-dialogs.css` | `@layer components`, after `phone.css`: dialogs, side panels and forms on phones (#283, telemovel.md §4–§5): confirmations as a bottom sheet and other dialogs full screen below 768 px wide or 560 px high, side panels full screen under the compact top bar, one form column below 480 px, 16 px fields below 768 px or on touch. Heights use `--viewport-block` (`viewport.ts`). |
| `setup.css` | `@layer components`, after `phone-dialogs.css`: the setup wizard in an empty folder (`src/setup/`, #276, docs/design/assistente/assistente.md): its top bar, the step list, the sticky action bar, the category editor with drag and keyboard, the undo line and the summary. |
| `phone-pages.css` | `@layer components`, after `setup.css`: the pages on phones (#284, telemovel.md §6–§7, §9): cards as tall as their content, tables as lists of two-line rows (`phone-list`) or blocks (`data-blocks`), the year table two or three months at a time, Contas one month at a time, the pinned action bar (`phone-save`), charts with their legend under them, and the 44 px targets of the pages on touch. |
| `charts.css` | `@layer components`: `ChartFrame` (toggle, placeholder, the data table) and the Recharts theming (grid, ticks, labels through tokens). |
| `splash.css` | `@layer components`: the splash (`Splash.tsx` and its static copy in `index.html`) and its progress bar. |
| `fonts.css` | `@font-face` for the self-hosted Plus Jakarta Sans (`src/assets/fonts/`), the app font (`--font-body`). The build preloads it (`vite.config.ts`). |
| `contrast.ts` | WCAG contrast ratio (and `flatten` for translucent layers). The token tests check every pair in `tokens.json › $checks.contrast` in both themes (the pairs of the proposal §1.8, every chart series and the pairs the primitives add). |
| `proposal.ts` | Test-only parser of the token tables in `tokens-proposta.md`. |
| `../index.css` | The MVP stylesheet inside `@layer legacy`; since M1 it no longer defines colour values (it reads the aliases). It shrinks page by page (M4) and goes away (M5). |

Rules:
- New CSS always goes in a layer. Unlayered rules beat every layer.
- Components use semantic or component tokens (`var(--color-surface)`), never primitives (`--p-*`) or literal colours.
- New token names must not reuse an MVP name (`--bg`, `--accent`, `--radius`…). A test checks this, and that every `var(--x)` read anywhere in `src/` is defined.
- Motion: JS animations ask `useMotionOK()` (`src/motion.ts`). CSS keys reduced variants on `html[data-motion='reduced']` and multiplies distances by `--motion-scale`. Count-ups use `useCountUp` (`src/useCountUp.ts`). Numbers need `font-variant-numeric: tabular-nums`.
- Dev gallery: `npm run dev`, then open `/__galeria` (`src/gallery/`). Lazy and DEV-only; `npm run build` fails if it reaches the bundle (`scripts/bundle/check.mjs`). `e2e/tests/gallery.spec.ts` runs axe and keyboard checks on it.
