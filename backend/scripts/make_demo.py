"""Create a demo workbook with fictitious data and, optionally, a "Demo" workspace for it.

    cd backend && .venv/bin/python -m scripts.make_demo                 # → ../data/demo.xlsx
    cd backend && .venv/bin/python -m scripts.make_demo --workspace     # also add workspace "Demo"

The demo at the default path (data/demo.xlsx) is always rebuilt, so it follows TEMPLATE_VERSION
(#253: a stale demo in an old format is refused by the app). Any other existing --out file, and a
workspace with the same name, are left alone. The data is the synthetic workbook the tests use
(tests/fixture_workbook.py): people Ana and Bruno, years 2025–2027, actual months up to Dec 2026
and projection after that. The app's own demo is built by the engine build
(backend/pyodide/make_demo.mjs), not from this file.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from app.config import PROJECT_ROOT, load_settings
from app.workspaces import WorkspaceStore
from tests.fixture_workbook import build

DEFAULT_OUT = PROJECT_ROOT / "data" / "demo.xlsx"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=None, help="default: data/demo.xlsx, always rebuilt")
    ap.add_argument("--workspace", action="store_true", help="add it as a new workspace")
    ap.add_argument("--name", default="Demo", help="workspace name (default: Demo)")
    args = ap.parse_args(argv)

    out: Path = args.out or DEFAULT_OUT
    if out.exists() and out.resolve() != DEFAULT_OUT.resolve():
        print(f"Já existe, não foi alterado: {out}")
    else:
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_name(f".{out.stem}.tmp{out.suffix}")  # built aside, then swapped in: never a half-written demo
        try:
            build(tmp)
            os.replace(tmp, out)
        finally:
            tmp.unlink(missing_ok=True)
        print(f"Livro de demonstração criado: {out}")

    if args.workspace:
        store = WorkspaceStore(load_settings().workspaces_dir)
        existing = next((w for w in store.list() if w["name"].strip().lower() == args.name.strip().lower()), None)
        if existing:
            print(f"O workspace '{existing['name']}' já existe ({existing['id']}); não foi alterado.")
        else:
            ws = store.create(args.name, out, out.name)
            print(f"Workspace '{ws['name']}' criado ({ws['id']}).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
