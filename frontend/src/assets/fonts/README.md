# Fonts (self-hosted)

No font CDN (strict CSP, `font-src 'self'`): fonts live here and Vite serves them with a hashed name.

## Plus Jakarta Sans — `plus-jakarta-sans-pt-wght400-800.woff2` (18.5 kB)

- **Use:** Direção B (Aurora), the app font for text and numbers since M1 (`--font-body` on `:root`). Declared in `src/styles/fonts.css`; the production build preloads it (`vite.config.ts`, `preloadAppFont`). `e2e/tests/aurora-skin.spec.ts` checks that it loads and that digits are tabular.
- **Licence:** SIL Open Font License 1.1 (`OFL.txt`, copied from the source package). The copyright line declares **no Reserved Font Name**, so a subset may keep the name. Keep `OFL.txt` next to the font.
- **Source:** `@fontsource-variable/plus-jakarta-sans` 5.3.1, file `files/plus-jakarta-sans-latin-wght-normal.woff2` (Plus Jakarta Sans 2.071, 27.3 kB, sha256 `153fc85b…5e79`). Downloaded once. It is not an npm dependency.
- **Subset** (fonttools 4.69.1, run offline, output sha256 `080042bb…a71e`):
  ```sh
  pyftsubset plus-jakarta-sans-latin-wght-normal.woff2 \
    --unicodes="U+0020-007E,U+00A0-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+2009,U+200A,U+202F,U+2010-2015,U+2018-201E,U+2022,U+2026,U+2030,U+2039,U+203A,U+20AC,U+2122,U+2190-2193,U+2212,U+2215" \
    --layout-features="kern,liga,calt,ccmp,locl,mark,tnum,pnum,frac,numr,dnom" \
    --flavor=woff2 --output-file=full.woff2                             # 24.8 kB
  fonttools varLib.instancer full.woff2 wght=400:800 -o inst.ttf          # B uses weights 400–800
  pyftsubset inst.ttf --unicodes='*' --layout-features='*' --flavor=woff2 \
    --output-file=plus-jakarta-sans-pt-wght400-800.woff2                  # 18.5 kB
  ```
- **Coverage:** ASCII, Latin-1 (every Portuguese letter: á à â ã ç é ê í ó ô õ ú, º ª), € − – — … “ ” ‘ ’ • ← ↑ ↓. The font has **no `→`** (and no ★ ◎, which the current charts use). Those characters fall back to the next font in the stack.
- **Numbers:** the default digits are **proportional** (advance widths 371–732). With `tnum` every digit has advance 600, so amounts, tables and count-ups **must** set `font-variant-numeric: tabular-nums`.
- **Weights:** variable axis `wght` 400–800. Re-run the instancer step with a wider range if the design adds 200/300.
