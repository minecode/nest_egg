"""Inline src/harness.js + src/app.js into painel.html (self-contained, no network)."""
import pathlib
d = pathlib.Path(__file__).resolve().parent
out = d.parent / 'painel.html'
html = out.read_text()
app = (d / 'app.js').read_text()
harness = (d / 'harness.js').read_text()
marker = '/* ============================ DATA (synthetic)'
head, body = app.split(marker, 1)
script = (head + harness +
          "\nif (!IS_APP) harness(); else (function(){\n"
          "const theme = Q.get('theme') || 'light'; if (theme !== 'system') document.documentElement.dataset.theme = theme;\n"
          + marker + body + "\n})();\n")
start = html.index('<script')
end = html.index('</script>', start) + len('</script>')
html = html[:start] + '<script>\n' + script + '</script>' + html[end:]
out.write_text(html)
print('ok', len(html))
