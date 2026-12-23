# Nest Egg: promotional site

Static landing page for the app, on its own origin (ADR-0004: the presentation page lives on another origin than the app).

- `index.html` (English, default) and `pt/index.html` (pt-PT). Shared `assets/site.css`, the self-hosted Plus Jakarta Sans subset (copied from `frontend/src/assets/fonts/`, OFL in `assets/OFL.txt`) and the favicon.
- No JavaScript, no third-party requests, no analytics. `vercel.json` serves it with a CSP that allows only same-origin styles, images and fonts.
- Colours follow Direction B «Aurora» (`docs/design/redesign/tokens-proposta.md`); the theme follows the system.
- The product preview in the hero is HTML with **synthetic numbers**. Never use real data here.
- Copy rules: `docs/design/voz.md` and `docs/design/privacidade.md`. The privacy sentence is the approved one, with the product name.

Preview locally: `python3 -m http.server 8090 --directory website` → http://localhost:8090/
