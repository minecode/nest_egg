"""In-memory grids of workbook files, shared by reads and writes.

values[sheet] / formulas[sheet] are lists of rows (1st row = sheet row 1, 1st cell = column A).
Sheets are parsed lazily by app/xlsx_reader.py (values and formulas in one pass). After the app writes a file it
stores the post-write grids here, so neither the next read nor the next write has to parse the file again. Each
entry is stamped with the file's mtime (ns), size and inode, which reads check, and with a hash of its content,
which writes also check: a write never mixes another program's bytes with grids from the old ones (#161). Values that depend on TODAY() are
recalculated in memory when the date changes (see _refresh).
"""

from __future__ import annotations

import hashlib
import logging
import threading
from pathlib import Path

log = logging.getLogger(__name__)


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
        """Nothing to release: the file's bytes live in memory, shared with the other view.
        Keeping them (rather than re-reading the file on the next access) is what keeps an old
        view on one snapshot after the file changes; memory goes when the view is dropped."""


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


_VOLATILE = ("TODAY(", "NOW(")


class _Entry:
    """One file's grids. `disk` are the cached values as saved in the file; `values` are the
    same values brought up to date for `day` (TODAY() recalculated in memory, never saved).
    Reads and edits use `values`; a save recalculates against `disk`, so whatever went stale in
    the file is written then (ADR-0008, S3)."""

    __slots__ = ("sig", "digest", "disk", "values", "formulas", "day")

    def __init__(self, sig: tuple, digest: str, values, formulas, day):
        self.sig, self.digest = sig, digest
        self.disk, self.values, self.formulas, self.day = values, values, formulas, day


_cache: dict[str, _Entry] = {}
_lock = threading.RLock()


def _today():
    from .formula import _today as today  # TODAY_OVERRIDE in tests, never the real clock there

    return today().date()


def _has_volatile(formulas) -> bool:
    for name in formulas.keys():
        for row in formulas[name] or []:
            for f in row:
                if isinstance(f, str) and f.startswith("=") and any(v in f.upper() for v in _VOLATILE):
                    return True
    return False


def _refresh(entry: _Entry) -> None:
    """Bring entry.values up to today when the day changed since they were computed: the app
    reads cached values, and a formula with TODAY() (the Receitas total with a salary "n")
    changes with the date even when nothing is written. So does the Sumário's forecast expense, which
    depends on the current month (forecast.py): a book without TODAY()/NOW() only has its Sumário
    recalculated, and without a forecast nothing. In memory only: no save, no backup, no Desfazer.
    Cells the calculator cannot evaluate keep their cached value, as in a save."""
    day = _today()
    if entry.day == day:
        return
    try:
        from .workbook_calc import AppCalc, forecast_columns

        forecast = forecast_columns(entry.values)
        sheets = list(entry.formulas.keys()) if _has_volatile(entry.formulas) else [forecast[0]] if forecast else []
        if sheets:
            changes = AppCalc(entry.values, entry.formulas).recalc(sheets)
            if changes:
                fresh = Overlay(entry.values)
                for (sheet, r, c), v in changes.items():
                    fresh.patch(sheet, r, c, v)
                entry.values = fresh.flatten()
    except Exception as exc:  # noqa: BLE001 - a failed refresh must not block every read: keep the saved values
        log.warning("in-memory recalculation failed: %s", type(exc).__name__)
        entry.values = entry.disk
    entry.day = day


def _sig(path: Path) -> tuple:
    """What a read checks to reuse the grids: mtime in ns, size and inode. A file another program rewrote with the
    old mtime (coarse clocks, folder copies) usually has another size or inode (an atomic replace)."""
    st = path.stat()
    return st.st_mtime_ns, st.st_size, st.st_ino


def _digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _entry(path: Path, verify: bool = False) -> _Entry:
    """The grids of the file as it is now. `verify` (a write) also compares the content's hash: grids from other
    bytes would make the save write the new file's cells with values computed from the old ones (#161, E3)."""
    key = str(path.resolve())
    sig = _sig(path)
    hit = _cache.get(key)
    if hit and hit.sig == sig and (not verify or hit.digest == _digest(path)):
        return hit
    from .xlsx_reader import XlsxGrids

    digest = _digest(path)  # before the grids: if the file changes while they load lazily, the next write reloads
    book = XlsxGrids(path)
    entry = _Entry(sig, digest, LazyGrids(path, True, book), LazyGrids(path, False, book), None)
    _cache[key] = entry
    return entry


def workbook_grids(path: Path, refresh: bool = True):
    """(values, formulas) for the file's current contents, with TODAY() as of today.
    refresh=False gives the values as saved in the file (cheap checks that read one sheet)."""
    path = Path(path)
    with _lock:
        entry = _entry(path)
        if not refresh:
            return entry.disk, entry.formulas
        _refresh(entry)
        return entry.values, entry.formulas


def write_grids(path: Path):
    """(values, disk values, formulas) for a write: edits read `values` (up to date), the save
    recalculates against `disk` so stale cached values in the file get written."""
    path = Path(path)
    with _lock:
        entry = _entry(path, verify=True)
        _refresh(entry)
        return entry.values, entry.disk, entry.formulas


def store_grids(path: Path, values, formulas, day=None) -> None:
    """After a save: the saved values were recalculated as of `day` (read before the recalculation,
    so a save that crosses midnight is refreshed on the next read)."""
    path = Path(path)
    with _lock:
        _cache[str(path.resolve())] = _Entry(_sig(path), _digest(path), values, formulas, day or _today())


def forget(path: Path) -> None:
    with _lock:
        _cache.pop(str(Path(path).resolve()), None)
