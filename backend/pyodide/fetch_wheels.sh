#!/usr/bin/env bash
# Download the pure-Python wheels the engine and its tests need under Pyodide, at the exact
# versions pinned in ../requirements.lock. They go in ./wheels (git-ignored).
set -euo pipefail
cd "$(dirname "$0")"
pkgs=()
for name in openpyxl et_xmlfile pytest pluggy iniconfig packaging Pygments; do
  line=$(grep -iE "^${name}==" ../requirements.lock) || { echo "not pinned: $name" >&2; exit 1; }
  pkgs+=("$line")
done
rm -rf wheels && mkdir wheels
"${PYTHON:-python3}" -m pip download --quiet --only-binary=:all: --no-deps --python-version 3.14 --implementation py \
  --platform any -d wheels "${pkgs[@]}"

# PDF stack (bank statements), pinned and checked against PyPI's sha256. pdfplumber's pypdfium2
# is left out on purpose: it only renders page images (pdfplumber.display), which the engine
# never imports. fpdf2 is test-only (builds the synthetic statements in tests/test_statement.py).
#   runtime: pdfplumber, pdfminer.six, charset-normalizer (+ cryptography from Pyodide, below)
#   tests:   fpdf2 (+ pillow, fonttools from Pyodide, below)
cat > wheels/.pdf-requirements.txt <<'REQ'
pdfplumber==0.11.11 --hash=sha256:81fd7c493ac69a0645a68da49320e4e2cace05d99824439accc7b5b3d955f3bc
pdfminer.six==20260107 --hash=sha256:366585ba97e80dffa8f00cebe303d2f381884d8637af4ce422f1df3ef38111a9
charset-normalizer==3.5.3 --hash=sha256:96e268b0cbda016ac519513294fcd17032264085b600abaac58b93049477e132
fpdf2==2.9.0 --hash=sha256:e57f9eb183a61bbfc1a16ccb3eb68654f9ef3de0d9a78e37015a0df2eb29ab89
REQ
for name in pdfplumber pdfminer.six charset-normalizer fpdf2; do  # the pins must match the lock
  grep -qiF "$(grep -iF "${name}==" wheels/.pdf-requirements.txt | cut -d' ' -f1)" ../requirements.lock \
    || { echo "pin differs from requirements.lock: $name" >&2; exit 1; }
done
"${PYTHON:-python3}" -m pip download --quiet --only-binary=:all: --no-deps --require-hashes --python-version 3.14 \
  --implementation py --platform any -d wheels -r wheels/.pdf-requirements.txt
rm wheels/.pdf-requirements.txt

# pdfminer's CMaps (pdfminer/cmap/*.json.gz, ~6 MB) only serve CJK fonts: statements from
# Portuguese banks read the same without them. Rewrite the wheel without them (RECORD too).
"${PYTHON:-python3}" - <<'PY'
import pathlib, zipfile
src = next(pathlib.Path("wheels").glob("pdfminer_six-*.whl"))
tmp = src.with_suffix(".tmp")
drop = lambda n: n.startswith("pdfminer/cmap/") and n.endswith(".json.gz") and "/WP-Symbol" not in n
with zipfile.ZipFile(src) as zin, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
    for info in zin.infolist():
        if drop(info.filename):
            continue
        data = zin.read(info)
        if info.filename.endswith(".dist-info/RECORD"):
            data = b"".join(l for l in data.splitlines(keepends=True) if not drop(l.split(b",")[0].decode()))
        zout.writestr(info, data)
before, after = src.stat().st_size, tmp.stat().st_size
tmp.replace(src)
print(f"{src.name}: CJK CMaps stripped, {before // 1024} KB -> {after // 1024} KB")
PY
ls wheels

# pydantic needs a compiled core: take the WebAssembly builds from the Pyodide distribution,
# exactly the files its lock lists (served from our own origin in production, never a CDN at runtime).
# Same for cryptography (pdfminer imports it; runtime, load lazily with the PDF stack) and, for the
# tests only, pillow and fonttools (fpdf2). Their dependencies (cffi, pycparser, six) follow.
"${PYTHON:-python3}" - <<'PY'
import json, urllib.request, pathlib
base = pathlib.Path("node_modules/pyodide")
lock = json.loads((base / "pyodide-lock.json").read_text())
version = json.loads((base / "package.json").read_text())["version"]
want, todo = set(), ["pydantic", "cryptography", "pillow", "fonttools"]
while todo:
    name = todo.pop()
    if name not in want:
        want.add(name)
        todo += [d.lower().replace("_", "-") for d in lock["packages"][name]["depends"]]
for name in sorted(want):
    pkg = lock["packages"][name]
    dest = base / pkg["file_name"]
    if not dest.exists():
        url = f"https://cdn.jsdelivr.net/pyodide/v{version}/full/{pkg['file_name']}"
        urllib.request.urlretrieve(url, dest)
    import hashlib
    assert hashlib.sha256(dest.read_bytes()).hexdigest() == pkg["sha256"], f"checksum mismatch: {dest.name}"
    print(dest.name)
PY

