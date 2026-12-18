"""Build the self-contained mockups from src/*.src.html: inline the generated tokens.css and the font (no network).
cartao-mes.src.html → cartao-mes.html (#200); cartoes-geral.src.html → cartoes-geral.html (#201); fundo-emergencia.src.html → fundo-emergencia.html (#182)."""
import base64
import pathlib

d = pathlib.Path(__file__).resolve().parent
root = d.parents[4]
tokens = (root / 'frontend/src/styles/tokens.css').read_text()
font = base64.b64encode((root / 'frontend/src/assets/fonts/plus-jakarta-sans-pt-wght400-800.woff2').read_bytes()).decode()
for src in [d / f'{n}.src.html' for n in ('cartao-mes', 'cartoes-geral', 'fundo-emergencia')]:
    name = src.name.removesuffix('.src.html')
    html = src.read_text().replace('/*TOKENS*/', tokens).replace('/*FONT*/', font)
    (d.parent / f'{name}.html').write_text(html)
    print('ok', name, len(html))
