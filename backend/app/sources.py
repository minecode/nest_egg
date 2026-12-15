"""Where the raw sheet grid comes from.

A source returns tabs as lists of rows (each row a list of cell values). Two
implementations:
- CsvDirSource: Google Sheets "File > Download > CSV" exports in a folder
  (file names like "Balanço financeiro (new) - Receitas 26.csv").
- GoogleSheetsSource: live spreadsheet through the Sheets API (service account).
"""

from __future__ import annotations

import csv
import threading
import time
from pathlib import Path
from typing import Protocol


class SheetSource(Protocol):
    def tab_names(self) -> list[str]: ...
    def read_tab(self, name: str) -> list[list]: ...
    def read_formulas(self, name: str) -> list[list] | None: ...
    def invalidate(self) -> None: ...


class XlsxSource:
    """An .xlsx workbook (e.g. Google Sheets "Download > Microsoft Excel").

    read_tab returns the cached values stored in the file; read_formulas returns the
    formulas (used to recover individual purchases from cells like =SUM(23.75,0.65)).
    Grids are shared with the write path (app/workbook_cache.py) and reloaded whenever the
    file's modification time changes.
    """

    def __init__(self, path: Path):
        self.path = Path(path)

    def _grids(self):
        from .workbook_cache import workbook_grids

        return workbook_grids(self.path)

    def tab_names(self) -> list[str]:
        return list(self._grids()[0].keys())

    def read_tab(self, name: str) -> list[list]:
        return self._grids()[0][name]

    def read_formulas(self, name: str) -> list[list] | None:
        return self._grids()[1][name]

    def invalidate(self) -> None:
        from .workbook_cache import forget

        forget(self.path)


class CsvDirSource:
    def __init__(self, directory: Path, prefix: str = ""):
        self.directory = Path(directory)
        self.prefix = prefix

    def _files(self) -> dict[str, Path]:
        files = {}
        for path in sorted(self.directory.glob("*.csv")):
            stem = path.stem
            if self.prefix and stem.startswith(self.prefix):
                stem = stem[len(self.prefix):]
            elif " - " in stem:
                stem = stem.split(" - ", 1)[1]
            files[stem.strip()] = path
        return files

    def tab_names(self) -> list[str]:
        return list(self._files())

    def read_tab(self, name: str) -> list[list]:
        path = self._files()[name]
        with path.open(newline="", encoding="utf-8-sig") as fh:
            return [row for row in csv.reader(fh)]

    def read_formulas(self, name: str) -> list[list] | None:
        return None

    def invalidate(self) -> None:  # files are read on every call
        pass


class GoogleSheetsSource:
    """Reads a spreadsheet with gspread, caching each tab for `ttl` seconds."""

    def __init__(self, sheet_id: str, credentials_file: str, ttl: float = 60):
        import gspread

        self._client = gspread.service_account(filename=credentials_file)
        self._sheet = self._client.open_by_key(sheet_id)
        self._ttl = ttl
        self._cache: dict[str, tuple[float, list[list]]] = {}
        self._lock = threading.Lock()

    @property
    def spreadsheet(self):
        return self._sheet

    def tab_names(self) -> list[str]:
        return [ws.title for ws in self._sheet.worksheets()]

    def read_tab(self, name: str) -> list[list]:
        with self._lock:
            hit = self._cache.get(name)
            if hit and time.monotonic() - hit[0] < self._ttl:
                return hit[1]
        from gspread.utils import ValueRenderOption

        rows = self._sheet.worksheet(name).get_values(
            value_render_option=ValueRenderOption.unformatted
        )
        with self._lock:
            self._cache[name] = (time.monotonic(), rows)
        return rows

    def read_formulas(self, name: str) -> list[list] | None:
        from gspread.utils import ValueRenderOption

        return self._sheet.worksheet(name).get_values(value_render_option=ValueRenderOption.formula)

    def invalidate(self) -> None:
        with self._lock:
            self._cache.clear()
