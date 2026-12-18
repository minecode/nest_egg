"""#189 / ADR-0006: a date on each expense and «Outras receitas» item, stored as the «dd/mm »
prefix of the item's note. Synthetic workbook only (tests/fixture_workbook.py)."""
import shutil
from contextlib import contextmanager
from datetime import date

import pytest

from app import formula
from app import workbook_ops as ops
from app.engine import Workbook
from app.legacy_reader import read_expense_tab
from app.parsing import date_in_window, join_item_note, split_item_note
from app.repository import LegacyRepository
from app.sources import XlsxSource
from app.workbook_cache import forget

from tests.fixture_workbook import shared_path

XLSX = shared_path()  # synthetic workbook, never the real one


# ------------------------------------------------------------------ parsing.py


def test_split_and_join_round_trip():
    cases = [
        ((None, date(2026, 12, 5), "Pingo Doce"), "05/12 Pingo Doce", 2026, 12, False),
        ((None, date(2026, 12, 5), None), "05/12", 2026, 12, False),
        ((None, None, "Pingo Doce"), "Pingo Doce", 2026, 12, False),
        (("Reembolsos", date(2026, 6, 3), "MB WAY de Ana"), "[Reembolsos] 03/06 MB WAY de Ana", 2026, 6, True),
        (("Reembolsos", None, "MB WAY"), "[Reembolsos] MB WAY", 2026, 6, True),
        ((None, date(2026, 6, 3), "MB WAY"), "03/06 MB WAY", 2026, 6, True),
    ]
    for parts, text, year, month, income in cases:
        assert split_item_note(text, year, month, with_category=income) == parts, text
        assert join_item_note(*parts) == text
    assert split_item_note(None, 2026, 1) == (None, None, None)
    assert join_item_note(None, None, "  ") is None


def test_legacy_and_ambiguous_notes():
    # old notes written as «d/m» are dates too (owner decision 2, no migration); the write pads them
    assert split_item_note("5/12 Lidl", 2026, 12) == (None, date(2026, 12, 5), "Lidl")
    assert join_item_note(None, date(2026, 12, 5), "Lidl") == "05/12 Lidl"
    # a day in the month next door is still a date of this column
    assert split_item_note("30/11 Lidl", 2026, 12)[1] == date(2026, 11, 30)
    # not dates: months away, impossible days, no space after, a full date, a fraction-like text
    for text in ("05/03 Lidl", "31/02 algo", "29/02 algo", "05/12Lidl", "05/12/2026 Lidl", "1/2 do jantar"):
        assert split_item_note(text, 2026, 12) == (None, None, text), text
    # accepted risk (ADR-0006): «3/4 do jantar» in March or April reads as a date
    assert split_item_note("3/4 do jantar", 2026, 4) == (None, date(2026, 4, 3), "do jantar")
    # a bracket in an expense note is text, not a category
    assert split_item_note("[x] 05/12 y", 2026, 12) == (None, None, "[x] 05/12 y")


def test_year_turn_window():
    # a December date in a January column is of the previous year, and the reverse
    assert split_item_note("31/12 Jantar", 2027, 1)[1] == date(2026, 12, 31)
    assert split_item_note("01/01 Jantar", 2026, 12)[1] == date(2027, 1, 1)
    assert split_item_note("15/02 x", 2027, 1)[1] == date(2027, 2, 15)
    assert split_item_note("15/11 x", 2027, 1)[1] is None
    assert date_in_window(date(2026, 12, 31), 2027, 1) and date_in_window(date(2027, 1, 1), 2026, 12)
    assert not date_in_window(date(2025, 12, 31), 2027, 1) and not date_in_window(date(2026, 1, 1), 2026, 12)
    assert split_item_note("29/02 x", 2028, 2)[1] == date(2028, 2, 29)  # leap year


def test_reader_splits_the_date_from_the_note():
    rows = [["Despesas 26", "janeiro", "fevereiro"], ["Casa", None, None], ["Super", 30, 12], ["Total", 30, 12]]
    formulas = [[None] * 3 for _ in rows]
    formulas[2][1] = '=SUM(10+N("31/12 Lidl"),20+N("Continente"))'
    formulas[2][2] = '=SUM(12+N("5/2"))'
    exp = read_expense_tab("Despesas 26", rows, formulas)
    jan, feb = exp.lines[0].items, exp.lines[1].items
    assert [(i["date"], i["note"]) for i in jan] == [("2025-12-31", "Lidl"), (None, "Continente")]
    assert [(i["date"], i["note"]) for i in feb] == [("2026-02-05", None)]


# ------------------------------------------------------------------ writes


@pytest.fixture
def book(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(XLSX, path)
    yield path
    forget(path)


@contextmanager
def today_is(d: date):
    formula.TODAY_OVERRIDE = d
    try:
        yield
    finally:
        formula.TODAY_OVERRIDE = None


def _items(path, category="Supermercados", month=11, year=2026, today=date(2026, 12, 3)):
    repo = LegacyRepository(XlsxSource(path), today=today)
    line = next((x for x in repo.expenses(year).lines if x.category == category and x.month == month), None)
    return line.items if line else []


def _other(path, month, year=2026, today=date(2026, 12, 3)):
    repo = LegacyRepository(XlsxSource(path), today=today)
    return next(h for h in repo.income(year).household if h.month == month).items


def _edit(path, items, i, month=11, year=2026, **kw):
    return ops.edit_expense_item(path, year=year, month=month, section="regular", category="Supermercados",
                                 index=i, expected=items[i]["amount"], **kw)


def test_add_with_date_writes_the_prefix(book):
    r = ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=9.5, note="Lidl", date="2026-11-04")
    assert r["formula"].endswith('9.5+N("04/11 Lidl"))')
    assert _items(book)[-1] == {"expr": "9.5", "amount": 9.5, "note": "Lidl", "date": "2026-11-04"}
    r = ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=2, date="2026-11-05")
    assert r["formula"].endswith('2+N("05/11"))')
    assert _items(book)[-1]["date"] == "2026-11-05" and _items(book)[-1]["note"] is None
    ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=3, note="Sem data", date=None)
    assert _items(book)[-1]["date"] is None


def test_add_refuses_a_date_outside_the_window(book):
    before = _items(book)
    for bad in ("2026-09-30", "2025-11-04", "not-a-date", "2026-02-30"):
        with pytest.raises(ops.OpError) as err:
            ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=1, date=bad)
        assert err.value.code == "validation", bad
    assert _items(book) == before  # nothing written


def test_edit_keeps_sets_and_clears_the_date(book):
    ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=4, note="Pão", date="2026-11-07")
    items = _items(book)
    i = len(items) - 1
    _edit(book, items, i, note="Pão e leite")  # only the note: the date stays
    assert {k: _items(book)[i][k] for k in ("note", "date")} == {"note": "Pão e leite", "date": "2026-11-07"}
    _edit(book, _items(book), i, amount=5)  # only the amount: both stay
    assert {k: _items(book)[i][k] for k in ("amount", "note", "date")} == {"amount": 5, "note": "Pão e leite", "date": "2026-11-07"}
    _edit(book, _items(book), i, date="2026-11-08")
    assert _items(book)[i]["date"] == "2026-11-08"
    _edit(book, _items(book), i, note="")  # clearing the note keeps the date
    assert {k: _items(book)[i][k] for k in ("note", "date")} == {"note": None, "date": "2026-11-08"}
    _edit(book, _items(book), i, date=None)
    assert {k: _items(book)[i][k] for k in ("note", "date")} == {"note": None, "date": None}
    with pytest.raises(ops.OpError) as err:
        _edit(book, _items(book), i, date="2026-07-01")
    assert err.value.code == "validation"


def test_move_keeps_the_date_in_the_window_and_clears_it_outside(book):
    ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=6.6, note="Feira", date="2026-11-29")
    items = _items(book)
    r = _edit(book, items, len(items) - 1, to_month=12)  # 29 Nov fits December's window
    assert "date_cleared" not in r and "warnings" not in r
    dec = _items(book, month=12)
    assert {k: dec[-1][k] for k in ("note", "date")} == {"note": "Feira", "date": "2026-11-29"}
    r = _edit(book, dec, len(dec) - 1, month=12, to_month=3)  # not March's
    assert r["date_cleared"] is True and r["warnings"] == ["date_cleared"]
    mar = _items(book, month=3)
    assert {k: mar[-1][k] for k in ("note", "date")} == {"note": "Feira", "date": None}
    # a date sent with the move is checked against the destination instead
    r = _edit(book, mar, len(mar) - 1, month=3, to_month=4, date="2026-04-02")
    assert "date_cleared" not in r and _items(book, month=4)[-1]["date"] == "2026-04-02"
    apr = _items(book, month=4)
    with pytest.raises(ops.OpError):
        _edit(book, apr, len(apr) - 1, month=4, to_month=6, date="2026-04-02")


def test_undo_brings_the_previous_date_back(book):
    ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=7, note="X", date="2026-11-10")
    items = _items(book)
    i = len(items) - 1
    _edit(book, items, i, to_month=6)
    assert _items(book, month=6)[-1]["date"] is None
    ops.undo(book)
    forget(book)
    assert {k: _items(book)[i][k] for k in ("note", "date")} == {"note": "X", "date": "2026-11-10"}
    _edit(book, _items(book), i, date=None)
    ops.undo(book)
    forget(book)
    assert _items(book)[i]["date"] == "2026-11-10"


def test_other_income_dates(book):
    month = 11
    ops.add_other_income(book, year=2026, month=month, amount=25, note="MB WAY", category="Reembolsos", date="2026-11-03")
    items = _other(book, month)
    it = items[-1]
    assert {k: it[k] for k in ("category", "description", "note", "date")} == {
        "category": "Reembolsos", "description": "MB WAY", "note": "[Reembolsos] MB WAY", "date": "2026-11-03"}
    edit = dict(year=2026, month=month, index=it["index"], expected=25)
    ops.edit_other_income_item(book, **edit, note="MB WAY da Ana")  # the date stays
    it = _other(book, month)[-1]
    assert (it["description"], it["date"]) == ("MB WAY da Ana", "2026-11-03")
    ops.edit_other_income_item(book, **edit, category="Prendas")
    assert (_other(book, month)[-1]["category"], _other(book, month)[-1]["date"]) == ("Prendas", "2026-11-03")
    r = ops.edit_other_income_item(book, **edit, to_month=5)
    assert r["date_cleared"] is True
    moved = _other(book, 5)[-1]
    assert (moved["category"], moved["description"], moved["date"]) == ("Prendas", "MB WAY da Ana", None)
    with pytest.raises(ops.OpError) as err:
        ops.add_other_income(book, year=2026, month=month, amount=1, date="2026-02-01")
    assert err.value.code == "validation"


def test_year_turn_writes(book):
    """31 Dec and 1 Jan as "today": an expense of 31 Dec recorded in January (and the reverse)
    keeps its year when read back from each tab."""
    for today in (date(2026, 12, 31), date(2027, 1, 1)):
        with today_is(today):
            ops.add_expense(book, year=2027, month=1, category="Supermercados", amount=11, note="Passagem", date="2026-12-31")
            ops.add_expense(book, year=2026, month=12, category="Supermercados", amount=12, note="Ano novo", date="2027-01-01")
            with pytest.raises(ops.OpError):
                ops.add_expense(book, year=2027, month=1, category="Supermercados", amount=1, date="2025-12-31")
        jan = _items(book, month=1, year=2027, today=today)
        dec = _items(book, month=12, year=2026, today=today)
        assert (jan[-1]["note"], jan[-1]["date"]) == ("Passagem", "2026-12-31")
        assert (dec[-1]["note"], dec[-1]["date"]) == ("Ano novo", "2027-01-01")
        with today_is(today):
            r = _edit(book, jan, len(jan) - 1, month=1, year=2027, to_year=2026, to_month=12)
        assert "date_cleared" not in r
        assert _items(book, month=12, year=2026, today=today)[-1]["date"] == "2026-12-31"


# ------------------------------------------------------------------ statement import


def test_statement_import_passes_the_date(book):
    wb = Workbook(book)
    wb.apply_statement([{"year": 2026, "month": 11, "category": "Supermercados", "amount": -8.4,
                         "date": "2026-11-06", "description": "COMPRA 1111 PADARIA", "learn": False}])
    it = _items(book)[-1]
    assert (it["note"], it["date"]) == ("COMPRA 1111 PADARIA", "2026-11-06")
    # a month the user picked far from the movement: written as before, read back as text
    wb.apply_statement([{"year": 2026, "month": 6, "category": "Supermercados", "amount": -1.2,
                         "date": "2026-11-06", "description": "PADARIA", "learn": False}])
    it = _items(book, month=6)[-1]
    assert (it["note"], it["date"]) == ("06/11 PADARIA", None)

    wb.statement_income(add=[{"year": 2026, "month": 11, "amount": 40, "note": "Transf. de Ana",
                              "category": "Reembolsos", "date": "2026-11-09"}], notes=[])
    inc = _other(book, 11)[-1]
    assert (inc["category"], inc["description"], inc["date"]) == ("Reembolsos", "Transf. de Ana", "2026-11-09")
    wb.statement_income(add=[], notes=[{"year": 2026, "month": 11, "index": inc["index"], "expected": 40,
                                        "note": "Transf. da Ana", "category": None}])  # no date: keeps it
    assert _other(book, 11)[-1]["date"] == "2026-11-09"

    items = _items(book)
    i = len(items) - 1
    ops.set_expense_notes(book, [{"year": 2026, "month": 11, "section": "regular", "category": "Supermercados",
                                  "index": i, "expected": items[i]["amount"], "note": "Padaria"}])
    assert (_items(book)[i]["note"], _items(book)[i]["date"]) == ("Padaria", "2026-11-06")
    ops.set_expense_notes(book, [{"year": 2026, "month": 11, "section": "regular", "category": "Supermercados",
                                  "index": i, "expected": items[i]["amount"], "note": "Padaria", "date": "2026-11-07"}])
    assert _items(book)[i]["date"] == "2026-11-07"

    # a negative expense moved to «Outras receitas» takes its date along
    ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=-5, note="Devolução", date="2026-11-12")
    items = _items(book)
    wb.statement_to_income([{"year": 2026, "month": 11, "section": "regular", "category": "Supermercados",
                             "index": len(items) - 1, "expected": -5, "income_category": "Reembolsos"}])
    inc = _other(book, 11)[-1]
    assert (inc["amount"], inc["description"], inc["date"]) == (5, "Devolução", "2026-11-12")
