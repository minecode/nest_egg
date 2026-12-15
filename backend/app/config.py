"""Settings from environment / .env at the project root.

WORKSPACES_DIR     where workspaces live (default: <project>/workspaces)
SEED_XLSX          workbook used to create the first workspace "Principal" when there is none
                   (default: <project>/data/data.xlsx; empty to disable)
DATA_SOURCE        legacy single-file mode: xlsx | csv | gsheets (used by scripts/tests)
XLSX_PATH          workbook path (default: <project>/data/data.xlsx)
CSV_DIR            folder with CSV exports (default: <project>/data)
SHEET_ID           Google Sheets spreadsheet id (from its URL), for gsheets
GOOGLE_CREDENTIALS path to the service-account JSON key, for gsheets
PEOPLE             comma-separated names for the income columns, in sheet order
                   (default: taken from the Sumário "Salário base (<nome>)" headers)
CACHE_TTL          seconds to cache sheet reads (gsheets), default 60
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(PROJECT_ROOT / ".env")


@dataclass(frozen=True)
class Settings:
    workspaces_dir: Path
    seed_xlsx: Path | None
    data_source: str
    xlsx_path: Path
    csv_dir: Path
    sheet_id: str | None
    google_credentials: str | None
    people: list[str]
    cache_ttl: float


def load_settings() -> Settings:
    people = [p.strip() for p in os.getenv("PEOPLE", "").split(",") if p.strip()]
    seed = os.getenv("SEED_XLSX", str(PROJECT_ROOT / "data" / "data.xlsx"))
    return Settings(
        workspaces_dir=Path(os.getenv("WORKSPACES_DIR", PROJECT_ROOT / "workspaces")),
        seed_xlsx=Path(seed) if seed else None,
        data_source=os.getenv("DATA_SOURCE", "xlsx").lower(),
        xlsx_path=Path(os.getenv("XLSX_PATH", PROJECT_ROOT / "data" / "data.xlsx")),
        csv_dir=Path(os.getenv("CSV_DIR", PROJECT_ROOT / "data")),
        sheet_id=os.getenv("SHEET_ID"),
        google_credentials=os.getenv("GOOGLE_CREDENTIALS"),
        people=people,
        cache_ttl=float(os.getenv("CACHE_TTL", "60")),
    )
