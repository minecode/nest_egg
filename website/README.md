# Nest Egg: promotional site

Static landing page for the app, on its own origin (ADR-0004: the presentation page lives on another origin than the app).

- `index.html` (English, default) and `pt/index.html` (pt-PT). Shared `assets/site.css`, the self-hosted Plus Jakarta Sans subset (copied from `frontend/src/assets/fonts/`, OFL in `assets/OFL.txt`) and the favicon.
- No JavaScript, no third-party requests, no analytics. `vercel.json` serves it with a CSP that allows only same-origin styles, images and fonts.
- Colours follow Direction B «Aurora» (`docs/design/redesign/tokens-proposta.md`); the theme follows the system.
- The product preview in the hero is HTML with **synthetic numbers**. Never use real data here.
- Legal pages: `terms/` and `privacy/` (English), `pt/termos/` and `pt/privacidade/` (pt-PT). They state only what the code does (no cookies; folder reference in IndexedDB, theme and animations in `localStorage`; no third parties). If the app starts storing or sending anything new, update them in the same change.
- **Before publishing**, fill in every `<span class="fill">` (company name, NIPC, address, contact email, publication date, hosting log retention, Vercel transfer safeguards, courts and consumer dispute resolution) and remove the span. This must print nothing: `grep -rn 'class="fill"' website`
- Copy rules: `docs/design/voz.md` and `docs/design/privacidade.md`. The privacy sentence is the approved one, with the product name.

Preview locally: `python3 -m http.server 8090 --directory website` → http://localhost:8090/
