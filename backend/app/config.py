"""Settings from environment / .env at the project root.

WORKSPACES_DIR     where workspaces live (default: <project>/workspaces)
SEED_XLSX          workbook used to create the first workspace "Principal" when there is none
                   (default: <project>/data/data.xlsx; empty to disable)
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]

try:  # development only; not shipped to the browser (Pyodide)
    from dotenv import load_dotenv
except ImportError:
    pass
else:
    load_dotenv(PROJECT_ROOT / ".env")


@dataclass(frozen=True)
class Settings:
    workspaces_dir: Path
    seed_xlsx: Path | None


def load_settings() -> Settings:
    seed = os.getenv("SEED_XLSX", str(PROJECT_ROOT / "data" / "data.xlsx"))
    return Settings(
        workspaces_dir=Path(os.getenv("WORKSPACES_DIR", PROJECT_ROOT / "workspaces")),
        seed_xlsx=Path(seed) if seed else None,
    )
