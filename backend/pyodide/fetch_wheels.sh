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
ls wheels

# pydantic needs a compiled core: take the WebAssembly builds from the Pyodide distribution,
# exactly the files its lock lists (served from our own origin in production, never a CDN at runtime).
"${PYTHON:-python3}" - <<'PY'
import json, urllib.request, pathlib
base = pathlib.Path("node_modules/pyodide")
lock = json.loads((base / "pyodide-lock.json").read_text())
version = json.loads((base / "package.json").read_text())["version"]
want, todo = set(), ["pydantic"]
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

