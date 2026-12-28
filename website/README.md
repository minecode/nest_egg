# Nest Egg: promotional site

Static landing page for the app, on its own origin (ADR-0004: the presentation page lives on another origin than the app).

- `index.html` (English, default) and `pt/index.html` (pt-PT). Shared `assets/site.css`, the self-hosted Plus Jakarta Sans subset (copied from `frontend/src/assets/fonts/`, OFL in `assets/OFL.txt`) and the favicon.
- No JavaScript, no third-party requests, no analytics. `vercel.json` serves it with a CSP that allows only same-origin styles, images and fonts.
- Tokens: same names **and values** as the app (`frontend/src/styles/tokens.css`, Direction B «Aurora»); values only the site needs are prefixed `--site-`. No loose hex or spacing outside the token block. The theme follows the system.
- Raster images (`assets/og-en.png`, `assets/og-pt.png`, `assets/apple-touch-icon.png`, `favicon.ico`) are generated: run `node scripts/website_images.mjs` from the repo root when the headline, the privacy sentence or the logo change.
- Until #48 (start from scratch) ships, the main call to action is the demo (`app.nestegg.minecode.io/?demo`): never promise starting from scratch.
- App screenshots (`assets/screens/`, the hero and the «Inside the app» section) come only from the in-browser demo (synthetic workbook): `node scripts/website_screenshots.mjs` builds the worker app, adds two sample goals, and saves each screen in light and dark, at 1x and 2x, in up to three crops: the app in a 1440px window (the hero, above 1024px), in a 1024px or 1280px window (the tour, and the hero up to 1024px) and one card for phones (up to 640px, so the text stays readable). Crops leave out app text that would mislead out of context (see the comments in the script). It then checks that both landing pages name every picture with its real `width`/`height`; fix the pages if it reports a difference. Never use real data here. Run it again when the app's look, its name (#179) or its language (#178, English screenshots for `index.html`) change: today the screens are in Portuguese and show the name Pé-de-meia.
- Responsive from 280px to 2560px wide, in both themes: no sideways scroll, nothing to tap smaller than 24px, at least 13px text. Below 360px the logo stands alone (the name stays for screen readers).
- Legal pages: `terms/` and `privacy/` (English), `pt/termos/` and `pt/privacidade/` (pt-PT). They state only what the code does (no cookies; folder reference in IndexedDB, and in limited mode a copy of the data file, deleted on the first visit 7 days after it is downloaded; theme and animations in `localStorage`; no third parties). If the app starts storing or sending anything new, update them in the same change.
- **Before publishing**, fill in every `<span class="fill">` (company name, NIPC, address, contact email, publication date, hosting log retention, Vercel transfer safeguards, courts and consumer dispute resolution) and remove the span. This must print nothing: `grep -rn 'class="fill"' website`
- Copy rules: `docs/design/voz.md` and `docs/design/privacidade.md`. The privacy sentence is the approved one, with the product name.

Preview locally: `python3 -m http.server 8090 --directory website` → http://localhost:8090/
