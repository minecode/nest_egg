"""The years of a workbook (P0-2, #49): which ones the app shows and how a missing one is created.

The user never prepares a year (owner decision, 2026-12-23). The app shows every year of the file up to
the horizon (this year + `year_horizon` years, a setting in '_app', 10 by default) and, after the file's
last year, the years still to come up to that horizon. Reading such a year never writes: it reads as empty
(repository: no tab, no rows). The first write into it creates it, inside that write's commit (one save,
one backup, one Desfazer), together with any year missing between the file's last year and it.

A new year is a copy of the file's last year:
- 'Despesas YY': the same rows and styles, every month of every regular category at 0 (a row without
  numbers reads as a group title), the Total row as it was, and the extraordinary categories left out
  (they belong to their year);
- 'Receitas YY': the same rows and styles; each person's net salary is December's without the extras of
  that month, «Recebido» is «n» (not received yet; future months still count in the projections), «Outras
  receitas» 0, the Total formula as it was, and the gross and IRS rows of an older workbook left empty
  (ADR-0009);
- twelve Sumário rows after the last one, each a copy of December's: references to the same sheet move
  down, references to the last year's tabs point to the new year's tabs, in the same month's column. The
  forecast expense averages the 12 months before each month, from the first one with expenses on, not as
  many as December's did (#367).

Never before the file's first year, nor between two years of the file (rows would have to move: the
Sumário's balance rows chain month to month), nor after the horizon: those stay `year_missing`.

Years of the file after the horizon (made by hand, or when the horizon is lowered) are hidden, never
deleted.
"""

from __future__ import annotations

import re
from datetime import date, datetime

from .legacy_reader import HOUSEHOLD_LABELS, PAYSLIP_LABELS, _match, find_month_header, year_from_tab
from .parsing import normalize, parse_number, split_net_extras
from .xlsx_writer import cell_ref

KEY = "year_horizon"
DEFAULT_HORIZON = 10
MAX_HORIZON = 50
_PREFIXES = ("Despesas", "Receitas")
_GROSS = {"base", "taxa_irs", "retencao_irs", "taxa_ss", "contribuicao_ss", "duodecimos"}


def _ops():
    from . import workbook_ops
    return workbook_ops


def _err(msg: str, code: str = "validation"):
    return _ops().OpError(msg, code)


# ------------------------------------------------------------------ which years

def clean_horizon(value) -> int:
    """The setting as the app uses it: a whole number of years, 0..MAX_HORIZON (anything else: the default)."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != int(value):
        return DEFAULT_HORIZON
    return int(value) if 0 <= value <= MAX_HORIZON else DEFAULT_HORIZON


def horizon(values) -> int:
    from . import app_settings
    return clean_horizon(app_settings.read(values).get(KEY, DEFAULT_HORIZON))


def file_years(names) -> list[int]:
    """Years that have a 'Despesas' or 'Receitas' tab."""
    years = set()
    for name in names:
        if normalize(name).startswith(("despesas", "receitas")):
            y = year_from_tab(name)
            if y:
                years.add(y)
    return sorted(years)


def visible(names, today: date, horizon_years: int) -> list[int]:
    """The years the app shows: the file's, up to this year + horizon, then the ones still to come."""
    have = file_years(names)
    if not have:
        return []
    end = today.year + horizon_years
    return [y for y in have if y <= end] + list(range(have[-1] + 1, end + 1))


# ------------------------------------------------------------------ creating a year

def _tab_of(names, prefix: str, year: int) -> str | None:
    want = normalize(f"{prefix} {year % 100:02d}")
    return next((n for n in names if normalize(n) == want or normalize(n) == normalize(f"{prefix} {year}")), None)


def _new_name(old: str, year: int) -> str:
    m = re.search(r"\d+$", old)
    digits = f"{year}" if m and len(m.group(0)) == 4 else f"{year % 100:02d}"
    return old[: m.start()] + digits


def _grids(ctx):
    """ctx's grids as copy-on-write overlays (never the cache's own lists), so a sheet or a row created in
    this commit is seen by the lookups that follow in it."""
    from .workbook_cache import Overlay
    if not isinstance(ctx.values, Overlay):
        ctx.values = Overlay(ctx.values)
    if not isinstance(ctx.formulas, Overlay):
        ctx.formulas = Overlay(ctx.formulas)
    return ctx.values, ctx.formulas


def _apply_pending(doc, ctx) -> None:
    """Edits made earlier in this commit (a December salary, an extra) written into ctx's grids and the sheets
    they touch recalculated, so the year copied is the year as it will be saved, not as it was read."""
    from .workbook_calc import WorkbookCalc
    from .xlsx_writer import split_cell

    touched = set()
    for sheet, ref, kind, payload in doc.edits:
        r, c = split_cell(ref)
        ctx.formulas.patch(sheet, r, c, payload)
        ctx.values.patch(sheet, r, c, None if kind == "formula" else payload)
        touched.add(sheet)
    if touched:
        calc = WorkbookCalc(ctx.values, ctx.formulas)
        for (sheet, r, c), v in calc.recalc(sorted(touched)).items():
            ctx.values.patch(sheet, r, c, v)


def _copy_grid(grid) -> list[list]:
    return [list(r) for r in grid or []]


def _full_header(ctx, sheet: str) -> tuple[int, dict[int, int]]:
    """(header row, {month: 1-based column}) of a year tab, which must name all twelve months."""
    header = find_month_header(ctx.values[sheet])
    months = dict((m, c + 1) for m, c in header[1]) if header else {}
    if sorted(months) != list(range(1, 13)):
        raise _err(f"O separador «{sheet}» não tem os doze meses: não dá para preparar o ano seguinte a partir dele",
                   "file_damaged")
    return header[0] + 1, months


def _set(doc, ctx, sheet: str, r: int, c: int, value) -> None:
    doc.set_value(sheet, cell_ref(r, c), value)
    ctx.values.patch(sheet, r, c, value)
    ctx.formulas.patch(sheet, r, c, value)


def _new_tab(doc, ctx, src: str, name: str) -> None:
    doc.copy_sheet(src, name)
    values, formulas = _copy_grid(ctx.values[src]), _copy_grid(ctx.formulas.get(src))
    ctx.values.sheets[name] = values
    ctx.formulas.sheets[name] = formulas
    doc.created_grids[name] = (values, formulas)


def _despesas(doc, ctx, src: str, name: str) -> None:
    _new_tab(doc, ctx, src, name)
    hrow, months = _full_header(ctx, name)
    rows = ctx.values[name]
    temp_from = None
    for r in range(hrow + 1, len(rows) + 1):
        label = normalize(str(ctx.cell(name, r, 1) or ""))
        if not label:
            continue
        if label == "total" or label.startswith("despesas temporarias"):
            if label.startswith("despesas temporarias"):
                temp_from = r + 1
                break
            continue
        if any(parse_number(ctx.cell(name, r, c)) is not None for c in months.values()):
            for c in months.values():
                _set(doc, ctx, name, r, c, 0)
    if temp_from:
        _drop_rows(doc, ctx, name, temp_from)


def _drop_rows(doc, ctx, sheet: str, first: int) -> None:
    """Remove every row from `first` down (the extraordinary categories of the year copied)."""
    part = doc.sheet_part(sheet)
    xml = doc.text(part)
    xml = re.sub(r'<row r="(\d+)"(?:\s[^>]*?)?(?:/>|>.*?</row>)',
                 lambda m: "" if int(m.group(1)) >= first else m.group(0), xml, flags=re.S)
    xml = re.sub(r'<mergeCell ref="[A-Z]+(\d+):[A-Z]+\d+"\s*/>',
                 lambda m: "" if int(m.group(1)) >= first else m.group(0), xml)
    xml = re.sub(r"<mergeCells[^>]*>\s*</mergeCells>", "", xml)
    doc.set_text(part, xml)
    for grid in (ctx.values.sheets[sheet], ctx.formulas.sheets[sheet]):
        del grid[first - 1:]


def _receitas(doc, ctx, src: str, name: str, year: int) -> None:
    _new_tab(doc, ctx, src, name)
    hrow, months = _full_header(ctx, name)
    cols = sorted(months.values())
    width = min(b - a for a, b in zip(cols, cols[1:]))
    rows = ctx.values[name]
    found: dict[str, int] = {}
    r = hrow + 1
    while r <= len(rows) and any(v not in (None, "") for v in rows[r - 1]):
        label = str(ctx.cell(name, r, 1) or "")
        hh = _match(label, HOUSEHOLD_LABELS)
        field = None if hh else _match(label, PAYSLIP_LABELS)
        found.setdefault(hh or field or "", r)
        for m, c0 in months.items():
            if hh == "total":
                continue  # the same formula, in the same place
            if hh == "outras_receitas":
                _set(doc, ctx, name, r, c0, 0)
                for p in range(1, width):
                    if ctx.cell(name, r, c0 + p, formulas=True) not in (None, ""):
                        _set(doc, ctx, name, r, c0 + p, None)
                continue
            for p in range(width):
                c = c0 + p
                if field == "liquido":
                    _set(doc, ctx, name, r, c, _december_net(ctx, src, r, months[12] + p))
                elif field == "recebido":
                    _set(doc, ctx, name, r, c, "n")
                elif ctx.cell(name, r, c, formulas=True) not in (None, ""):
                    _set(doc, ctx, name, r, c, None)  # gross and IRS rows (ADR-0009) and rows of the user's own
        r += 1
    if {"total", "liquido", "recebido"} <= set(found):
        # the Total counts a salary marked «n» only in the current and past months (future ones are projections):
        # the rule names the year, so it is written for this one
        from .people import _total_formula
        rows_at = {"recebido": found["recebido"], "liquido": found["liquido"]}
        if "outras_receitas" in found:
            rows_at["outras_receitas"] = found["outras_receitas"]
        for m, c0 in months.items():
            f = _total_formula(ctx, name, year, m, list(range(c0, c0 + width)), rows_at, upgraded=True)
            doc.set_formula(name, cell_ref(found["total"], c0), f)
            ctx.formulas.patch(name, found["total"], c0, f)


def _december_net(ctx, sheet: str, r: int, c: int) -> float:
    """December's net salary without the extras added to it that month (a subsídio, a prémio)."""
    grid = ctx.values[sheet]  # recalculated after this commit's edits (_apply_pending); ctx.cell is None for those
    value = parse_number(grid[r - 1][c - 1] if r <= len(grid) and c <= len(grid[r - 1]) else None) or 0.0
    split = split_net_extras(ctx.cell(sheet, r, c, formulas=True))
    extras = sum(i["amount"] for i in split[1]) if split and split[1] else 0.0
    return round(value - extras, 2)


_RANGE_CELL = re.compile(r"(\$?)([A-Z]{1,3})(\$?)(\d*)")


def _year_ref(ref: str, cols: dict[int, int]) -> str:
    """'L19:L77' → the same rows, each column moved by `cols` (old → new, 1-based); others kept."""
    from .formula import col_index, col_letters

    def one(m):
        if not m.group(2):
            return m.group(0)
        c = col_index(m.group(2))
        return f"{m.group(1)}{col_letters(cols.get(c, c))}{m.group(3)}{m.group(4)}"
    return ":".join(_RANGE_CELL.sub(one, part, count=1) for part in ref.split(":"))


def _summary_formula(formula: str, drow: int, tabs: dict[str, tuple[str, dict[int, int]]]) -> str:
    """Formula of December's Sumário row → the same for a month of the new year: references to the Sumário
    move `drow` rows, references to last year's tabs point to the new tabs ({normalized old: (new, cols)})."""
    from openpyxl.formula.tokenizer import Token, Tokenizer
    from openpyxl.formula.translate import Translator

    tok = Tokenizer(formula)
    out = []
    for t in tok.items:
        v = t.value
        if t.type == Token.OPERAND and t.subtype == Token.RANGE:
            if "!" in v:
                sheet, ref = v.rsplit("!", 1)
                key = normalize(sheet.strip("'").replace("''", "'"))
                if key in tabs:
                    new, cols = tabs[key]
                    v = "'" + new.replace("'", "''") + "'!" + _year_ref(ref, cols)
            else:
                v = Translator.translate_range(v, rdelta=drow, cdelta=0)
        out.append(v)
    return "=" + "".join(out)


_AVERAGE = re.compile(r"AVERAGE\(([A-Z]+)(\d+):\1(\d+)\)")


def _forecast_window(ctx, sheet: str, src: int):
    """(column of the forecast expense, first row its mean may count), when December's formula is the mean of the
    months before it; None for any other formula, which is copied as it is."""
    from .workbook_calc import forecast_columns

    found = forecast_columns(ctx.values)
    if not found:
        return None
    _, _, spent, col = found
    m = _AVERAGE.search(str(ctx.cell(sheet, src, col, formulas=True) or ""))
    if not m or _col(m.group(1)) != spent or int(m.group(3)) != src - 1:
        return None
    rows = range(int(m.group(2)), src + 1)
    return col, next((r for r in rows if abs(parse_number(ctx.cell(sheet, r, spent)) or 0) > 0.004), rows[0])


def _summary(doc, ctx, year: int, old: dict[str, str], new: dict[str, str]) -> None:
    from .structure import clone_row

    sheet = next((n for n in ctx.values if normalize(n) == "sumario"), None)
    if not sheet:
        raise _err("O ficheiro não tem o separador Sumário", "file_damaged")
    head = ctx.values[sheet][0] if ctx.values[sheet] else []
    date_col = next((i for i, v in enumerate(head, 1) if normalize(str(v or "")) == "mes"), None)
    event_col = next((i for i, v in enumerate(head, 1) if normalize(str(v or "")) == "eventos"), None)
    if not date_col:
        raise _err("O Sumário não tem a coluna 'Mês'", "file_damaged")
    dec = None
    for r, row in enumerate(ctx.values[sheet], 1):
        d = row[date_col - 1] if len(row) >= date_col else None
        if isinstance(d, (date, datetime)):
            dec = (r, d)
    if not dec or (dec[1].year, dec[1].month) != (year - 1, 12):
        raise _err(f"O Sumário não acaba em dezembro de {year - 1}", "file_damaged")
    src = dec[0]
    for r in range(src + 1, src + 13):
        if r <= len(ctx.values[sheet]) and any(v not in (None, "") for v in ctx.values[sheet][r - 1]):
            raise _err(f"O Sumário tem conteúdo depois de dezembro de {year - 1}", "file_damaged")

    tabs = {}  # normalized old tab -> (new tab, {month: first column} old, {month: first column} new)
    for prefix in _PREFIXES:
        if prefix in old:
            tabs[normalize(old[prefix])] = (new[prefix], _full_header(ctx, old[prefix])[1], _full_header(ctx, new[prefix])[1])
    forecast_col, forecast_from = _forecast_window(ctx, sheet, src) or (None, 0)
    for m in range(1, 13):
        dst = src + m
        per_month = {}
        for k, (n, scols, dcols) in tabs.items():
            w = _width(scols)
            per_month[k] = (n, {scols[12] + i: dcols[m] + i for i in range(w)})

        def cell(col, _translated, _xml, dst=dst, per_month=per_month):
            c = _col(col)
            if c == date_col:
                return ("date", datetime(year, m, 1))
            if c == event_col:
                return ("value", "-")
            f = ctx.cell(sheet, src, c, formulas=True)
            if isinstance(f, str) and f.startswith("="):
                f = _summary_formula(f, dst - src, per_month)
                if c == forecast_col:
                    f = _AVERAGE.sub(lambda x: f"AVERAGE({x[1]}{max(forecast_from, dst - 12)}:{x[1]}{dst - 1})", f)
                return ("formula", f)
            return None
        clone_row(doc, sheet, src, dst, cell)
    # the rows just written, for the lookups that follow in this commit
    for s, ref, kind, payload in doc.edits:
        if s == sheet:
            from .xlsx_writer import split_cell
            rr, cc = split_cell(ref)
            if rr > src:
                ctx.values.patch(sheet, rr, cc, None if kind == "formula" else payload)
                ctx.formulas.patch(sheet, rr, cc, payload)


def _width(cols: dict[int, int]) -> int:
    s = sorted(cols.values())
    return min(b - a for a, b in zip(s, s[1:])) if len(s) > 1 else 1


def _col(letters: str) -> int:
    from .formula import col_index
    return col_index(letters)


def ensure_year(doc, ctx, year: int, today: date | None = None) -> bool:
    """Inside a commit: make sure `year` exists, creating it (and the years missing before it) after the
    file's last year. False when it already existed. year_missing when it cannot be created."""
    names = list(ctx.values)
    have = file_years(names)
    if year in have:
        return False
    today = today or _ops()._today()
    end = today.year + horizon(ctx.values)
    if not have or year < have[-1] or year > end:
        raise _err(f"O ficheiro não tem o ano {year}", "year_missing")
    _grids(ctx)
    _apply_pending(doc, ctx)
    for y in range(have[-1] + 1, year + 1):
        _create(doc, ctx, y)
    return True


def _create(doc, ctx, year: int) -> None:
    names = list(ctx.values)
    old = {p: t for p in _PREFIXES if (t := _tab_of(names, p, year - 1))}
    if "Despesas" not in old:
        raise _err(f"O ficheiro não tem despesas de {year - 1}", "year_missing")
    new = {p: _new_name(t, year) for p, t in old.items()}
    _despesas(doc, ctx, old["Despesas"], new["Despesas"])
    if "Receitas" in old:
        _receitas(doc, ctx, old["Receitas"], new["Receitas"], year)
    _summary(doc, ctx, year, old, new)


# ------------------------------------------------------------------ reading a year still to come

def still_to_come(names, year: int, today: date, horizon_years: int) -> bool:
    """A year the app shows that the file does not have yet (after its last year, up to the horizon)."""
    have = file_years(names)
    return bool(have) and have[-1] < year <= today.year + horizon_years


def empty_expenses(repo, year: int):
    """The year as its first write would create it, read without writing: the regular categories of the file's
    last year, no amounts."""
    from .legacy_reader import ExpenseYear
    last = repo.expenses(file_years(repo.tab_names())[-1])
    if last is None:
        return None
    regular = [c for c in last.categories if c["section"] == "regular"]
    return ExpenseYear(year=year, tab=_new_name(last.tab, year), categories=regular, lines=[], sheet_totals={})


def empty_income(repo, year: int):
    """Like empty_expenses for the income: each person's December net salary without its extras, not received,
    no other income."""
    from .legacy_reader import HouseholdIncome, IncomeYear, Payslip
    last = repo.income(file_years(repo.tab_names())[-1])
    if last is None:
        return None
    december = {s.person: s for s in last.payslips if s.month == 12}
    slips = [Payslip(year, m, p, liquido=round((december[p].liquido or 0.0) - december[p].extra_total, 2)
                     if p in december else None, recebido=False)
             for m in range(1, 13) for p in last.people]
    return IncomeYear(year=year, tab=_new_name(last.tab, year), people=list(last.people), payslips=slips,
                      household=[HouseholdIncome(year, m) for m in range(1, 13)])


class WithYearsToCome:
    """A repository whose income(y) / expenses(y) read a year still to come as empty (as its first write would
    create it) instead of None: for the readers that only look (the year's pages, a bank statement's matching)."""

    def __init__(self, repo, today: date, horizon_years: int):
        self._repo, self._today, self._horizon = repo, today, horizon_years

    def __getattr__(self, name):
        return getattr(self._repo, name)

    def _to_come(self, year: int) -> bool:
        return still_to_come(self._repo.tab_names(), year, self._today, self._horizon)

    def income(self, year: int):
        got = self._repo.income(year)
        return got if got is not None or not self._to_come(year) else empty_income(self._repo, year)

    def expenses(self, year: int):
        got = self._repo.expenses(year)
        return got if got is not None or not self._to_come(year) else empty_expenses(self._repo, year)
