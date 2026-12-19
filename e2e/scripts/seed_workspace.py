"""Prepare a throw-away, synthetic run directory for the e2e suite.

    cd backend && .venv/bin/python ../e2e/scripts/seed_workspace.py <run_dir>

Creates <run_dir>/fixture.xlsx (the synthetic workbook of backend/tests/fixture_workbook.py, current format),
<run_dir>/fixture-old.xlsx (the same in the old format, ADR-0007: the app must refuse it) and <run_dir>/ws/ with
one workspace "E2E sintético" built from the first. Never reads data/ or workspaces/.
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))

from app.workspaces import WorkspaceStore  # noqa: E402
from tests.fixture_workbook import build, build_old  # noqa: E402


def main(run_dir: Path) -> None:
    repo = Path(__file__).resolve().parents[2]
    run_dir = run_dir.resolve()
    for forbidden in (repo / "data", repo / "workspaces"):
        if run_dir == forbidden or forbidden in run_dir.parents:
            raise SystemExit(f"refusing to use {run_dir}: it is inside {forbidden.name}/ (real data)")
    if run_dir.exists():
        shutil.rmtree(run_dir)
    run_dir.mkdir(parents=True)
    fixture = build(run_dir / "fixture.xlsx")
    build_old(run_dir / "fixture-old.xlsx")
    WorkspaceStore(run_dir / "ws").create("E2E sintético", fixture, "fixture.xlsx")
    print(f"e2e run dir ready: {run_dir}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
