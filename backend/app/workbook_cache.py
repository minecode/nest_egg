"""In-memory grids of workbook files, shared by reads and writes.

values[sheet] / formulas[sheet] are lists of rows (1st row = sheet row 1, 1st cell = column A).
Sheets are parsed lazily by app/xlsx_reader.py (values and formulas in one pass). After the app writes a file it
stores the post-write grids here (stamped with the new modification time), so neither the
next read nor the next write has to parse the file again.
"""

from __future__ import annotations

import threading
from pathlib import Path


class LazyGrids:
    """values or formulas of one file, parsed sheet by sheet on first use. The two views of a
    file share one XlsxGrids, so each sheet is parsed once and both come from the same bytes."""

    def __init__(self, path: Path, data_only: bool, book=None):
        self._path = Path(path)
        self._data_only = data_only
        self._wb = book
        self._names: list[str] | None = None
        self._grids: dict[str, list[list]] = {}
        self._lock = threading.RLock()

    def _book(self):
        from .xlsx_reader import XlsxGrids

        if self._wb is None:
            self._wb = XlsxGrids(self._path)
        if self._names is None:
            self._names = self._wb.sheet_names()
        return self._wb

    def keys(self) -> list[str]:
        with self._lock:
            if self._names is None:
                self._book()
            return list(self._names) + [n for n in self._grids if n not in self._names]

    def __iter__(self):
        return iter(self.keys())

    def __len__(self):
        return len(self.keys())

    def __contains__(self, name) -> bool:
        if name in self._grids:
            return True
        return name in self.keys()

    def __getitem__(self, name: str) -> list[list]:
        grid = self._grids.get(name)
        if grid is not None:
            return grid
        with self._lock:
            if name not in self._grids:
                book = self._book()
                if name not in self._names:
                    raise KeyError(name)
                # every cell counts, whatever <dimension> the sheet declares: files written by
                # other tools can declare less than they hold (see test_xlsx_reader)
                self._grids[name] = book.values(name) if self._data_only else book.formulas(name)
            return self._grids[name]

    def get(self, name: str, default=None):
        grid = self._grids.get(name)
        if grid is not None:
            return grid
        return self[name] if name in self else default

    def load_all(self) -> None:
        for name in self.keys():
            self[name]

    def close(self) -> None:
        """Drop the parsed file. It lives in memory (no open file handle) and may be shared
        with the other view, so it is not closed: a later access simply reads the file again."""
        self._wb = None


class Overlay:
    """Copy-on-write view over grids: patched sheets are copied, others read through."""

    def __init__(self, base):
        self.base = base
        self.sheets: dict[str, list[list]] = {}

    def keys(self) -> list[str]:
        return list(self.base.keys()) + [n for n in self.sheets if n not in self.base]

    def __iter__(self):
        return iter(self.keys())

    def __len__(self):
        return len(self.keys())

    def __contains__(self, name) -> bool:
        return name in self.sheets or name in self.base

    def __getitem__(self, name):
        return self.sheets[name] if name in self.sheets else self.base[name]

    def get(self, name, default=None):
        return self[name] if name in self else default

    def patch(self, sheet: str, row: int, col: int, value) -> None:
        if sheet not in self.sheets:
            self.sheets[sheet] = [list(r) for r in self.base[sheet]] if sheet in self.base else []
        grid = self.sheets[sheet]
        while len(grid) < row:
            grid.append([])
        r = grid[row - 1]
        while len(r) < col:
            r.append(None)
        r[col - 1] = value

    def flatten(self) -> dict[str, list[list]]:
        """Plain {sheet: grid} snapshot. Unpatched grids are shared, not copied (a later Overlay
        copies before patching). Caching this instead of the Overlay keeps the chain one level
        deep: without it every commit wrapped the previous Overlay, so lookups and memory grew
        with each write of the session."""
        return {name: self[name] for name in self.keys()}


_cache: dict[str, tuple[float, object, object]] = {}
_lock = threading.Lock()


def workbook_grids(path: Path):
    """(values, formulas) for the file's current contents."""
    path = Path(path)
    key = str(path.resolve())
    mtime = path.stat().st_mtime
    with _lock:
        hit = _cache.get(key)
        if hit and hit[0] == mtime:
            return hit[1], hit[2]
        if hit:
            for g in hit[1:]:
                if isinstance(g, LazyGrids):
                    g.close()
        from .xlsx_reader import XlsxGrids

        book = XlsxGrids(path)
        values, formulas = LazyGrids(path, True, book), LazyGrids(path, False, book)
        _cache[key] = (mtime, values, formulas)
        return values, formulas


def store_grids(path: Path, values, formulas) -> None:
    path = Path(path)
    with _lock:
        _cache[str(path.resolve())] = (path.stat().st_mtime, values, formulas)


def forget(path: Path) -> None:
    with _lock:
        _cache.pop(str(Path(path).resolve()), None)
