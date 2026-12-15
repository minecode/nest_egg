"""Create a demo workbook with fictitious data and, optionally, a "Demo" workspace for it.

    cd backend && .venv/bin/python -m scripts.make_demo                 # → ../data/demo.xlsx
    cd backend && .venv/bin/python -m scripts.make_demo --workspace     # also add workspace "Demo"

Never overwrites: an existing demo file or workspace with the same name is left alone.
The data is the synthetic workbook the tests use (tests/fixture_workbook.py): people Ana and
Bruno, years 2025–2027, actual months up to Dec 2026 and projection after that.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from app.config import PROJECT_ROOT, load_settings
from app.workspaces import WorkspaceStore
from tests.fixture_workbook import build


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=PROJECT_ROOT / "data" / "demo.xlsx")
    ap.add_argument("--workspace", action="store_true", help="add it as a new workspace")
    ap.add_argument("--name", default="Demo", help="workspace name (default: Demo)")
    args = ap.parse_args(argv)

    out: Path = args.out
    if out.exists():
        print(f"Já existe, não foi alterado: {out}")
    else:
        out.parent.mkdir(parents=True, exist_ok=True)
        build(out)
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
