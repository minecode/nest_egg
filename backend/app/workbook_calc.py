"""Recalculate a workbook's formula cells with app/formula.py.

Values come from the cached values in the file, formulas from the file's formulas; the
calculator evaluates formulas lazily with memoisation. Cells whose formula cannot be
evaluated keep their cached value.

The template's Google Sheets-only formulas (exported as __xludf.DUMMYFUNCTION) are the
Sumário columns that look up the month in 'Receitas YY' / 'Despesas YY':
    receita do mês   = HLOOKUP(<mês>, 'Receitas YY'!B1:Z11, 11)
    despesa do mês   = IF(HLOOKUP(<mês>, 'Despesas YY'!B1:Z30, 30) = 0, <prevista>, …)
    temporárias      = SUM(FILTER('Despesas YY'!B32:Z, 'Despesas YY'!B1:Z1 = <mês>))
These are resolved here by meaning.
"""

from __future__ import annotations

import re
import sys
from datetime import date, datetime

from .formula import (
    Evaluator,
    Range,
    Unsupported,
    XlError,
    col_index,
    parse,
)
from .parsing import MONTHS_PT, month_number

sys.setrecursionlimit(max(sys.getrecursionlimit(), 20000))

_ERROR = object()


class WorkbookCalc:
    def __init__(self, values: dict[str, list[list]], formulas: dict[str, list[list]], overrides=None):
        self.values = values
        self.formulas = formulas
        self.overrides: dict[tuple[str, int, int], object] = dict(overrides or {})
        self.memo: dict[tuple[str, int, int], object] = {}
        self.unsupported: dict[tuple[str, int, int], str] = {}
        self._busy: set[tuple[str, int, int]] = set()

    # -- raw access (1-based row/col)
    @staticmethod
    def _at(grid: list[list] | None, row: int, col: int):
        if grid is None or row < 1 or row > len(grid):
            return None
        r = grid[row - 1]
        return r[col - 1] if 0 < col <= len(r) else None

    def cached(self, sheet: str, row: int, col: int):
        return self._at(self.values.get(sheet), row, col)

    def formula(self, sheet: str, row: int, col: int) -> str | None:
        f = self._at(self.formulas.get(sheet), row, col)
        return f if isinstance(f, str) and f.startswith("=") else None

    def max_row(self, sheet: str) -> int:
        cache = self.__dict__.setdefault("_max_rows", {})
        if sheet not in cache:
            cache[sheet] = max(len(self.values.get(sheet) or []), len(self.formulas.get(sheet) or []))
        return cache[sheet]

    # -- evaluation
    def value(self, sheet: str, row: int, col: int):
        key = (sheet, row, col)
        if key in self.overrides:
            return self.overrides[key]
        if key in self.memo:
            v = self.memo[key]
            return self.cached(sheet, row, col) if v is _ERROR else v
        f = self.formula(sheet, row, col)
        if f is None:
            return self.cached(sheet, row, col)
        if key in self._busy:
            raise Unsupported("circular reference")
        self._busy.add(key)
        try:
            v = Evaluator(_Resolver(self, sheet, row)).eval(parse(f))
            if isinstance(v, Range):
                v = v.rows[0][0] if v.rows and v.rows[0] else None
            if isinstance(v, float) and v.is_integer() and abs(v) < 1e15:
                v = float(v)
        except Unsupported as exc:
            self.unsupported[key] = str(exc)
            v = _ERROR
        except XlError:
            v = _ERROR
        finally:
            self._busy.discard(key)
        self.memo[key] = v
        return self.cached(sheet, row, col) if v is _ERROR else v

    def recalc(self, sheets: list[str]) -> dict[tuple[str, int, int], object]:
        """Evaluate every formula cell of `sheets`; return cells whose value differs from cache."""
        changes = {}
        for sheet in sheets:
            grid = self.formulas.get(sheet) or []
            for r, row in enumerate(grid, start=1):
                for c, f in enumerate(row, start=1):
                    if not (isinstance(f, str) and f.startswith("=")):
                        continue
                    new = self.value(sheet, r, c)
                    if self.memo.get((sheet, r, c)) is _ERROR:
                        continue
                    if not _same(new, self.cached(sheet, r, c)):
                        changes[(sheet, r, c)] = new
        for key, v in self.overrides.items():
            if not _same(v, self.cached(*key)):
                changes[key] = v
        return changes

    # -- template-specific Google Sheets formulas
    def dummy(self, sheet: str, row: int, original: str):
        m = re.search(r"SPLIT\(\$?([A-Z]+)\$?(\d+)", original)
        if not m:
            raise Unsupported("unknown Google Sheets formula")
        d = self.value(sheet, int(m.group(2)), col_index(m.group(1)))
        if isinstance(d, (int, float)) and not isinstance(d, bool):
            from .formula import from_serial

            d = from_serial(d)
        if not isinstance(d, (datetime, date)):
            raise Unsupported("month cell is not a date")
        month = MONTHS_PT[d.month - 1]
        yy = f"{d.year % 100:02d}"

        def month_col(target: str) -> int:
            header = (self.values.get(target) or [[]])[0]
            for c, v in enumerate(header, start=1):
                if month_number(v) == d.month:
                    return c
            raise Unsupported(f"{month} not in {target}")

        if "'Receitas " in original and "11,FALSE" in original:
            target = f"Receitas {yy}"
            if target not in self.values:
                raise Unsupported(f"no {target}")
            return self.value(target, 11, month_col(target))
        if "'Despesas " in original and "FILTER" in original:
            target = f"Despesas {yy}"
            if target not in self.values:
                raise Unsupported(f"no {target}")
            col = month_col(target)
            total = 0.0
            start = re.search(r"!\$?[A-Z]+\$?(\d+):\$?[A-Z]+\$?\D", original)  # 'Despesas YY'!$B$32:$Z
            for r in range(int(start.group(1)) if start else 32, self.max_row(target) + 1):
                v = self.value(target, r, col)
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    total += v
            return total
        idx = re.search(r",\s*(\d+)\s*,\s*FALSE", original)
        if "'Despesas " in original and idx:
            target = f"Despesas {yy}"
            if target not in self.values:
                raise Unsupported(f"no {target}")
            v = self.value(target, int(idx.group(1)), month_col(target))
            fb = re.search(r"=0,\$?([A-Z]+)\$?(\d+),", original)
            if fb and (v in (None, "") or v == 0):
                return self.value(sheet, int(fb.group(2)), col_index(fb.group(1)))
            return v
        raise Unsupported("unknown Google Sheets formula")


class _Resolver:
    def __init__(self, calc: WorkbookCalc, sheet: str, row: int):
        self.calc, self.sheet, self.row = calc, sheet, row

    def _sheet(self, sheet):
        sheet = sheet or self.sheet
        if sheet not in self.calc.values and sheet not in self.calc.formulas:
            raise XlError("#REF!")
        return sheet

    def cell(self, sheet, row, col):
        return self.calc.value(self._sheet(sheet), row, col)

    def range(self, sheet, r1, c1, r2, c2):
        sheet = self._sheet(sheet)
        last = self.calc.max_row(sheet)
        r2 = min(r2, last) if r2 else last  # $A$2:$A$5000 on a 80-row sheet reads 80 rows
        return [[self.calc.value(sheet, r, c) for c in range(c1, c2 + 1)] for r in range(r1, r2 + 1)]

    def dummy(self, original):
        return self.calc.dummy(self.sheet, self.row, original)


def _same(a, b) -> bool:
    if a is None or a == "":
        return b is None or b == "" or b == 0
    if isinstance(a, bool) or isinstance(b, bool):
        return a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) <= 1e-6 * max(1.0, abs(b))
    if isinstance(a, (datetime, date)) or isinstance(b, (datetime, date)):
        return str(a)[:10] == str(b)[:10]
    return str(a) == str(b)
