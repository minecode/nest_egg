"""S4 of ADR-0008 (#229): a category cell the app cannot split into items (a hand-written formula)
becomes one expense with the same amount, in one commit that Desfazer reverts."""
import shutil
from datetime import date

import pytest

from app import workbook_ops as ops
from app.repository import LegacyRepository, expenses_detail
from app.sources import XlsxSource
from app.workbook_cache import forget, workbook_grids

from tests.fixture_workbook import shared_path

CAT, YEAR, MONTH = "Supermercados", 2026, 11
HAND = "=45.5*2+ROUND(10/3,4)"  # not =SUM(values): the app cannot split it


def make_unreadable(path, month: int = MONTH, formula: str = HAND) -> str:
    """Write a hand formula in Supermercados × month (as a user editing the file would) and return the
    cell's sheet: test setup only, through the same commit as the app."""
    def edit(doc, ctx):
        sheet = ops._tab(ctx, "Despesas", YEAR)
        col = ops._month_col(ctx, sheet, month)
        row = ops._expense_row(doc, ctx, sheet, CAT, "regular", False)
        doc.set_formula(sheet, ops.cell_ref(row, col), formula)
        return {"sheet": sheet}
    return ops._commit(path, edit, make_backup=False)["sheet"]


def cell(path, month: int = MONTH) -> dict:
    forget(path)
    repo = LegacyRepository(XlsxSource(path), today=date(2026, 12, 3))
    row = next(r for r in expenses_detail(repo.expenses(YEAR))["rows"] if r["category"] == CAT)
    return row["months"][month]


@pytest.fixture
def book(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    make_unreadable(path)
    yield path
    forget(path)


def raw(path, month: int = MONTH):
    """The cell's value and formula as the file has them (not rounded to cents)."""
    forget(path)
    values, formulas = workbook_grids(path)
    ctx = ops.Context(values, formulas)
    sheet = ops._tab(ctx, "Despesas", YEAR)
    row, col = ops._expense_row(None, ctx, sheet, CAT, "regular", False), ops._month_col(ctx, sheet, month)
    return ctx.cell(sheet, row, col), ctx.cell(sheet, row, col, formulas=True)


def _sheet_total(path):
    forget(path)
    values, _ = workbook_grids(path)
    return [list(r) for r in values["Sumário"]]


def test_an_unreadable_cell_has_no_items_and_writes_are_refused_without_the_formula(book):
    c = cell(book)
    assert c["items"] is None and c["amount"] == pytest.approx(94.33)
    assert raw(book) == (pytest.approx(91 + 3.3333), HAND)
    with pytest.raises(ops.OpError) as exc:
        ops.add_expense(book, year=YEAR, month=MONTH, category=CAT, amount=1)
    assert exc.value.code == "cell_not_editable"
    text = str(exc.value)
    assert "Supermercados · novembro 2026" in text and "Transformar em despesa" in text
    assert "45" not in text and "=" not in text and "ROUND" not in text  # never the formula or values


def test_replace_with_value_keeps_the_amount_as_one_item_and_undo_brings_the_formula_back(book):
    before, summary, (value, _) = cell(book), _sheet_total(book), raw(book)
    r = ops.replace_expense_cell_with_value(book, year=YEAR, month=MONTH, section="regular", category=CAT,
                                            expected=before["amount"])
    assert r["backup"]  # one commit with a backup: Desfazer
    after = cell(book)
    assert raw(book) == (pytest.approx(value, abs=1e-9), "=SUM(94.3333)")  # the amount does not change
    assert [(i["amount"], i["note"]) for i in after["items"]] == [(pytest.approx(round(value, 2)), None)]  # one item, shown in cents
    assert _sheet_total(book) == summary  # nothing else moves
    ops.add_expense(book, year=YEAR, month=MONTH, category=CAT, amount=1)  # now the app can edit it
    assert len(cell(book)["items"]) == 2
    ops.undo(book)
    ops.undo(book)
    forget(book)
    _, formulas = workbook_grids(book)
    assert any(f == HAND for row in formulas[f"Despesas {YEAR % 100}"] for f in row)


@pytest.mark.parametrize("expected", [1.0, None])
def test_replace_refuses_a_stale_screen(book, expected):
    if expected is None:  # already readable: someone replaced it meanwhile
        ops.replace_expense_cell_with_value(book, year=YEAR, month=MONTH, section="regular", category=CAT,
                                            expected=cell(book)["amount"])
        expected = cell(book)["amount"]
    with pytest.raises(ops.OpError) as exc:
        ops.replace_expense_cell_with_value(book, year=YEAR, month=MONTH, section="regular", category=CAT,
                                            expected=expected)
    assert exc.value.code == "conflict"


def test_an_unreadable_other_income_cell_does_not_send_to_despesas(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)

    def edit(doc, ctx):
        sheet = ops._tab(ctx, "Receitas", YEAR)
        col = ops._month_col(ctx, sheet, MONTH)
        row = ops._label_rows(ctx, sheet)["outras_receitas"]
        doc.set_formula(sheet, ops.cell_ref(row, col), HAND)
    ops._commit(path, edit, make_backup=False)
    with pytest.raises(ops.OpError) as exc:
        ops.add_other_income(path, year=YEAR, month=MONTH, amount=1)
    assert exc.value.code == "cell_not_editable" and "Despesas" not in str(exc.value) and "45" not in str(exc.value)
    forget(path)


@pytest.mark.parametrize("formula, shown", [("=ROUND(0.25/2,4)", 0.13), ("=ROUND(0.25/2,4)", 0.12),
                                            ("=ROUND(-10/4,4)", -2.5), ("=ROUND(0,0)", 0.0)])
def test_replace_accepts_the_amount_as_the_screen_shows_it(tmp_path, formula, shown):
    """The panel sends the amount rounded to cents: a value on a half cent (=0.25/2) is not a conflict (review of #229);
    negative and zero values work too."""
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    make_unreadable(path, formula=formula)
    value, _ = raw(path)
    ops.replace_expense_cell_with_value(path, year=YEAR, month=MONTH, section="regular", category=CAT, expected=shown)
    assert raw(path)[0] == pytest.approx(value, abs=1e-9)
    after = cell(path)
    assert (after is None) if shown == 0 else (after["items"] is not None)  # zero: an empty cell, like any other
    forget(path)
