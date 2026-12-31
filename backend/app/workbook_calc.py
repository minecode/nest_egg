"""Recalculate a workbook's formula cells with app/formula.py.

Values come from the cached values in the file, formulas from the file's formulas; the
calculator evaluates formulas lazily with memoisation. Cells whose formula cannot be
evaluated keep their cached value. The Google Sheets-only formulas this module used to resolve
are replaced by plain ones in the migration script since TEMPLATE_VERSION 2 (#230, ADR-0008).

`AppCalc` is the calculation the app shows and saves: the formulas, except the Sumário's forecast of the current month
and the ones to come, and the balances that follow from it, by forecast.py (#371). `WorkbookCalc` is the formulas alone (the migration's check).
"""

from __future__ import annotations

import sys
from datetime import date, datetime

from .forecast import forecasts, month_index
from .formula import Evaluator, Range, Unsupported, XlError, _today, parse
from .parsing import normalize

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


_FORECAST, _SPENT, _MONTH = "despesa total (prevista mensal)", "despesa total (mensal)", "mes"  # Sumário headers
_BALANCE = "balanco (mensal)"


class AppCalc(WorkbookCalc):
    """The Sumário's forecast expense of the current month and the ones to come is worked out by the app's rule
    (forecast.py), whatever the formula in the cell: the books' AVERAGE counts the months still to come as 0 (#371).
    The balance of a month to come takes at least that forecast, also with a bill already registered in it (the
    formula takes the bill alone).
    Closed months and today's Disponível are the ones of the formulas, so a balance already checked against the bank
    does not move. A cell typed by hand stays, and a Sumário the rule cannot read (a column missing, months out of
    order) keeps its formulas."""

    _own: dict[tuple[str, int, int], float] | None = None

    def value(self, sheet: str, row: int, col: int):
        if self._own is None:
            self._own = {}
            self._use(self._work_out())
        key = (sheet, row, col)
        if key in self._own and key not in self.overrides:
            self.memo[key] = self._own[key]
            return self._own[key]
        return super().value(sheet, row, col)

    def _use(self, own: dict[tuple[str, int, int], float]) -> None:
        """Answer with these values from now on; what was worked out with others is forgotten."""
        self._own = own
        self.memo.clear()
        self.unsupported.clear()

    def _work_out(self) -> dict[tuple[str, int, int], float]:
        found = forecast_columns(self.values)
        if not found:
            return {}
        sheet, month_col, spent_col, forecast_col = found
        rows = []  # (row, month index)
        for r in range(2, self.max_row(sheet) + 1):
            d = self.value(sheet, r, month_col)
            if isinstance(d, (datetime, date)):
                rows.append((r, month_index(d.year, d.month)))
        if not rows or any(b[1] != a[1] + 1 for a, b in zip(rows, rows[1:])):
            return {}
        today = _today()
        now = month_index(today.year, today.month) - rows[0][1]
        ahead = [i for i, (r, _) in enumerate(rows) if i >= now and self.formula(sheet, r, forecast_col)]
        cell = lambda i, col: (sheet, rows[i][0], col)  # noqa: E731

        # what is registered: with no forecast, since in a converted book the spending of a month without any is its
        # forecast (migration.py, the Google Sheets formulas), and it would count as registered
        self._use({cell(i, forecast_col): 0.0 for i in ahead})
        months = [{"": v} if (v := _amount(self.value(sheet, r, spent_col))) else {} for r, _ in rows]
        self.memo.clear()  # it has the 0 above in the place of this month's forecast
        by_formula = super().value(*cell(now, forecast_col)) if now in ahead else None
        rule = forecasts(months, now)
        # a mean below 0 (only refunds so far) is no forecast, as in the pages: it would add money to the months to come
        own = {cell(i, forecast_col): max(0.0, rule[i]["by"].get("", 0.0)) for i in ahead if rule[i]}

        balance_col = _columns(self.values, sheet).get(_BALANCE)
        if not balance_col:
            return own
        balances = {}
        if now in ahead and self.formula(*cell(now, balance_col)):  # today's: the formula with its own forecast
            self._use({cell(now, forecast_col): _amount(by_formula)})
            balances[cell(now, balance_col)] = self.value(*cell(now, balance_col))
        self._use(own)
        least = {}  # the months to come with something registered: their own formula, on the higher of the two
        for i in range(max(now + 1, 0), len(rows)):
            if self.formula(*cell(i, balance_col)) and _amount(self.value(*cell(i, spent_col))):
                least[cell(i, spent_col)] = max(_amount(self.value(*cell(i, forecast_col))), sum(months[i].values()))
        self._use(own | least)
        balances |= {(sheet, r, balance_col): self.value(sheet, r, balance_col) for _, r, _ in least}
        return own | balances


def _amount(v) -> float:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else 0.0


def _columns(values, sheet: str) -> dict[str, int]:
    """{normalised header: column} of a sheet, 1-based; the first one of a repeated header."""
    grid = values.get(sheet)
    out: dict[str, int] = {}
    for c, v in enumerate(grid[0] if grid else [], start=1):
        if v not in (None, ""):
            out.setdefault(normalize(str(v)), c)
    return out


def forecast_columns(values) -> tuple[str, int, int, int] | None:
    """(Sumário, its columns «Mês», «Despesa total (mensal)» and «Despesa total (prevista mensal)»), 1-based; None
    when the book does not have them."""
    sheet = next((n for n in values.keys() if normalize(n) == "sumario"), None)
    head = _columns(values, sheet) if sheet else {}
    if any(h not in head for h in (_MONTH, _SPENT, _FORECAST)):
        return None
    return sheet, head[_MONTH], head[_SPENT], head[_FORECAST]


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


# Floating-point noise, never a cent. Absolute on purpose (#312): relative to the value, one millionth of a balance
# of 10 000 € is already a cent, and small expenses did not reach the Disponível.
_NOISE = 1e-6


def _same(a, b) -> bool:
    """Whether a recalculated value `a` is the cached value `b`, so the cell is left as it is."""
    if a is None or a == "":
        return b is None or b == "" or b == 0
    if isinstance(a, bool) or isinstance(b, bool):
        return a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) <= _NOISE
    if isinstance(a, (datetime, date)) or isinstance(b, (datetime, date)):
        return str(a)[:10] == str(b)[:10]
    return str(a) == str(b)
