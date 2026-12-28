"""The main account's opening balance (#311): the Disponível the file starts with.

The main account is not one of 'Contas'. Its opening balance is what is left of the total in 'Configurações' A2 in the
Sumário's opening row (the month before the first one):

    Disponível = A2 − B2 (savings) − C2 (investments) − Outras contas

so the app shows that Disponível, and changing it changes the last term of A2. A blank workbook has the amount there
(blank_workbook.py: `=B2+C2+SUMIFS(…)+1234.50`); a converted one has whatever the owner wrote (`=B2+C2+2000`, a plain
number). Which contents can be changed is not decided by their shape: the new A2 is tried on a copy of the grids
first, and it is only written when the opening row then has exactly the balance asked for and every month's Disponível
and total move by the same amount, with the other accounts as they were. Anything else is left alone
(`cell_not_editable`).
"""

from __future__ import annotations

import math
import re
from pathlib import Path

from . import accounts as acc
from .legacy_reader import _to_date
from .savings_rule import CONF
from .xlsx_writer import split_cell

TOTAL = "A2"
# the amount at the end of a sum: a sign after an operand (not `*-5`, nor the exponent of `1E+5`), then a number.
# Nothing closes after it, so it is never inside parentheses or a text.
_LAST_TERM = re.compile(r"(?<=[\w)\"%])(?<![\d.][eE])\s*[+-]\s*\d+(?:\.\d+)?\s*$")
_EXACT = 0.001  # well below a cent
_MOVE, _STAY = ("disponivel", "total"), ("poupanca", "investimento", "outras contas")  # the Sumário's columns


def _ops():
    from . import workbook_ops
    return workbook_ops


def _number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _term(amount: float) -> str:
    """The amount as the last term of a sum, as blank_workbook writes it: '+1234.50', '-50.25', or nothing for 0
    (more decimals only when the rest of the sum has fractions of a cent)."""
    amount = round(amount, 6)
    if not amount:
        return ""
    return f"{amount:+.2f}" if amount == round(amount, 2) else f"{amount:+.6f}"


def _with(content, amount: float):
    """The content of A2 (a formula, a number or nothing) with `amount` as its last term, in the place of the one it
    has; None when it is something else."""
    if content in (None, "") or _number(content):
        return round(amount, 6)
    if isinstance(content, str) and content.startswith("="):
        return _LAST_TERM.sub("", content).rstrip() + _term(amount)
    return None


def _months(ctx) -> tuple[list[int], dict[str, int]] | None:
    """(rows, columns) of the Sumário's months; the first one is the opening row."""
    if acc.SUMMARY not in ctx.values or CONF not in ctx.values:
        return None
    head = acc._header_cols(ctx, acc.SUMMARY)
    if not {"mes", *_MOVE} <= head.keys():
        return None
    rows = [r for r in range(2, ctx.max_row(acc.SUMMARY) + 1) if _to_date(ctx.cell(acc.SUMMARY, r, head["mes"]))]
    return (rows, {k: head[k] for k in (*_MOVE, *_STAY) if k in head}) if rows else None


def _evaluate(ctx, rows: list[int], cols: dict[str, int], total=None) -> dict[tuple, object]:
    """{(row, column): value} of those months, and A2 as (None, TOTAL), recalculated with `total` in A2 when given, on
    a copy of the grids. An empty cell counts as 0, and a month without a Disponível or a total has nothing to move."""
    from .workbook_cache import Overlay
    from .workbook_calc import WorkbookCalc

    values, formulas = Overlay(ctx.values), Overlay(ctx.formulas)
    edits = list(ctx.doc.edits) if ctx.doc else []
    if total is not None:
        edits.append((CONF, TOTAL, "formula" if isinstance(total, str) else "value", total))
    for sheet, ref, kind, payload in edits:
        r, c = split_cell(ref)
        formulas.patch(sheet, r, c, payload)
        values.patch(sheet, r, c, None if kind == "formula" else payload)
    calc = WorkbookCalc(values, formulas)
    out = {(r, k): calc.value(acc.SUMMARY, r, c) for r in rows for k, c in cols.items()
           if k in _STAY or r == rows[0] or ctx.cell(acc.SUMMARY, r, c, formulas=True) not in (None, "")}
    out = {k: 0.0 if v in (None, "") else v for k, v in out.items()}
    return out | {(None, TOTAL): calc.value(CONF, *split_cell(TOTAL))}  # nothing here: it could not be calculated


def _plan(ctx, wanted: float, every_month: bool):
    """The new content of A2 that opens the Disponível at `wanted`, or None when the app can't change it safely.
    `every_month`: recalculate all of them (a write); without it only the opening row, and that no later month has a
    Disponível or a total typed by hand (what a page needs to know, cheap enough for every read)."""
    found = _months(ctx)
    content = ctx.cell(CONF, *split_cell(TOTAL), formulas=True)
    if not found or _with(content, 0) is None:
        return None
    rows, cols = found
    typed = (ctx.cell(acc.SUMMARY, r, cols[k], formulas=True) for r in rows for k in _MOVE)
    if any(f not in (None, "") and not (isinstance(f, str) and f.startswith("=")) for f in typed):
        return None  # the change would stop at that month
    if not every_month:
        rows = rows[:1]
    opening = (rows[0], "disponivel")
    base = _evaluate(ctx, rows, cols, _with(content, 0))
    if not all(map(_number, base.values())):
        return None
    amount = round(wanted - base[opening], 6)
    step = amount if abs(amount) >= _EXACT * 5 else 1.0  # nothing to add: still make sure that A2 is what moves them
    moved = _evaluate(ctx, rows, cols, _with(content, step))
    for k, v in moved.items():
        if not _number(v) or abs(v - base[k] - (0.0 if k[1] in _STAY else step)) >= _EXACT:
            return None
    if step == amount and abs(moved[opening] - wanted) >= _EXACT:
        return None
    return _with(content, amount)


def first_month(repo, movements: list[dict]) -> tuple[int, int] | None:
    """The month the opening balance refers to: the first one with anything in it (income, an expense, a movement in an
    account, or the «Recebido» mark the wizard writes from the start month on), else the first after the opening row."""
    from . import repository as rp

    sheet = repo.summary_sheet()
    rows = sheet.rows[1:] if sheet else []
    moved = {(m["year"], m["month"]) for m in movements if m["reforco"] or m["rendimento"]}
    marks: dict[int, dict[int, list]] = {}
    for r in rows:
        if r.year not in marks:
            marks[r.year] = {}
            for s in (income.payslips if (income := repo.income(r.year)) else []):
                marks[r.year].setdefault(s.month, []).append(s.recebido)
        # everyone's mark: adding a person (people.add_person) writes theirs in every month of the year
        marked = marks[r.year].get(r.month)
        if (marked and None not in marked) or (r.year, r.month) in moved or any(
                rp._num(r.values.get(k)) for k in (rp.S_INCOME, rp.S_EXPENSE_TOTAL)):
            return r.year, r.month
    return (rows[0].year, rows[0].month) if rows else None


def read(ctx, repo, movements: list[dict]) -> dict | None:
    """What the app shows: {"value", "year", "month", "editable"}, or None without a Sumário to read it from.
    `movements`: the ones of accounts.read_accounts."""
    found, month = _months(ctx), first_month(repo, movements)
    if not found or not month:
        return None
    value = _evaluate(ctx, found[0][:1], found[1])[(found[0][0], "disponivel")]
    if not _number(value):
        return None
    value = round(value, 2) + 0.0  # never -0.0
    return {"value": value, "year": month[0], "month": month[1],
            "editable": _plan(ctx, value, every_month=False) is not None}


def set_opening(path: Path, *, value: float | None) -> dict:
    """Change the balance the main account started with; None is 0. One commit: every month's Disponível and total
    move by the difference, in the recalculation of that commit."""
    if value is not None and not _number(value):
        raise _ops().OpError("O saldo não é um número", params={"field": "value", "rule": "not_number"})
    wanted = round(float(value or 0.0), 2)

    def edit(doc, ctx):
        total = _plan(ctx, wanted, every_month=True)
        if total is None:
            raise _ops().OpError("Não dá para mudar este saldo na app, porque o ficheiro calcula-o de uma forma "
                                 "que a app não reconhece.", "cell_not_editable")
        if isinstance(total, str):
            doc.set_formula(CONF, TOTAL, total)
        else:
            doc.set_value(CONF, TOTAL, total)
        return {}
    return _ops()._commit(path, edit)
