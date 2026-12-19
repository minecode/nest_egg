"""Build the self-contained mockups from src/*.src.html: inline the generated tokens.css and the font (no network).
cartao-mes.src.html → cartao-mes.html (#200); cartoes-geral.src.html → cartoes-geral.html (#201); fundo-emergencia.src.html → fundo-emergencia.html (#182); ../../contas/src/ativar-contas.src.html → contas/ativar-contas.html (#212)."""
import base64
import pathlib

d = pathlib.Path(__file__).resolve().parent
root = d.parents[4]
tokens = (root / 'frontend/src/styles/tokens.css').read_text()
font = base64.b64encode((root / 'frontend/src/assets/fonts/plus-jakarta-sans-pt-wght400-800.woff2').read_bytes()).decode()
PAGES = [(d / 'cartao-mes.src.html', d.parent / 'cartao-mes.html'), (d / 'cartoes-geral.src.html', d.parent / 'cartoes-geral.html'),
         (d / 'fundo-emergencia.src.html', d.parent / 'fundo-emergencia.html'),
         (root / 'docs/design/redesign/contas/src/ativar-contas.src.html', root / 'docs/design/redesign/contas/ativar-contas.html')]
for src, out in PAGES:
    html = src.read_text().replace('/*TOKENS*/', tokens).replace('/*FONT*/', font)
    out.write_text(html)
    print('ok', out.name, len(html))
