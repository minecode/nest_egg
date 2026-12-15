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
