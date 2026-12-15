"""Where the raw sheet grid comes from.

A source returns tabs as lists of rows (each row a list of cell values). The only
implementation reads a local .xlsx file: the app never fetches data over the network
(the Google Sheets and CSV-export sources were removed, roadmap P2-5).
"""

from __future__ import annotations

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
