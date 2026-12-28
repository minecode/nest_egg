"""An income already recorded that becomes a movement between accounts or a salary (#348), on copies of the synthetic
workbook."""
from datetime import date

import pytest

from app import accounts as acc
from app import formula
from app import workbook_ops as ops
from app.engine import Workbook
from app.repository import LegacyRepository
from app.sources import XlsxSource

from tests.test_statement_account import changes, new, state
from tests.test_statement_moves import A, B, MAIN, book, entries, one, record, slip, tx  # noqa: F401 (book: fixture)

a = acc.account_end(A)
JUN, MAY, NOV = (2026, 6), (2026, 5), (2026, 11)


def items(path, year: int, month: int) -> list[tuple]:
    inc = LegacyRepository(XlsxSource(path)).income(year)
    return [(i["amount"], i["category"], i["description"], i["date"]) for h in inc.household if h.month == month for i in h.items]


def add(path, amount: float, at=NOV, **more) -> dict:
    """A new income, and the fields that point at it."""
    ops.add_other_income(path, year=at[0], month=at[1], amount=amount, **more)
    return {"year": at[0], "month": at[1], "index": len(items(path, *at)) - 1, "expected": amount}


def salary(path, person: int, at=NOV) -> tuple:
    s = slip(path, *at, person)
    return s.liquido, s.recebido


# ------------------------------------------------------------------ a movement between accounts
def test_an_income_becomes_a_movement_from_the_account(book):
    had, before = entries(book), state(book)
    at = add(book, 40.55, note="TRF MENSAL", category="Reembolsos", date="2026-11-12")
    kept = items(book, *NOV)[:-1]
    Workbook(book).convert_other_income(**at, account=A)
    (e,) = new(book, had)
    assert (e["type"], e["source"], e["target"], e["amount"], e["note"], e["income"]) == ("movimento", a, MAIN, 40.55, "12/11 TRF MENSAL", None)
    assert (e["year"], e["month"], e["editable"]) == (2026, 11, True)
    assert items(book, *NOV) == kept
    # the money arrived in the main account as before: what changes is that it came out of the other one
    assert changes(book, before) == {"main": 40.55, A: -40.55}


def test_the_balance_of_the_main_account_stays(book):
    at = add(book, 40.55, note="TRF MENSAL")
    before = state(book)
    Workbook(book).convert_other_income(**at, account=A)
    assert changes(book, before) == {A: -40.55}


def test_a_negative_income_went_to_the_account(book):
    """An income below 0 is money that left: the movement goes the other way."""
    at = add(book, -12.3, note="Acerto", date="2026-11-04")
    had, before = entries(book), state(book)
    Workbook(book).convert_other_income(**at, account=B)
    (e,) = new(book, had)
    assert (e["source"], e["target"], e["amount"], e["note"]) == (MAIN, acc.account_end(B), 12.3, "04/11 Acerto")
    assert changes(book, before) == {B: 12.3}


def test_the_other_incomes_of_the_month_stay_as_they_are(book):
    had = items(book, *JUN)
    Workbook(book).convert_other_income(year=2026, month=6, index=0, expected=40, account=A)
    assert items(book, *JUN) == had[1:]
    (e,) = [e for e in entries(book) if (e["year"], e["month"]) == JUN and e["note"] == "Aniversário"]
    assert e["amount"] == 40


def test_the_fields_changed_on_the_way(book):
    at, had = add(book, 40.55, note="TRF", date="2026-11-12"), entries(book)
    Workbook(book).convert_other_income(**at, account=A, amount=50, note="Do cofre", date="2026-12-02", to_month=12)
    (e,) = new(book, had)
    assert (e["month"], e["amount"], e["note"]) == (12, 50, "02/12 Do cofre")


def test_a_month_far_from_the_day_loses_the_day(book):
    """As when an income is moved (ADR-0006): the answer says so."""
    at, had = add(book, 40.55, note="TRF", date="2026-11-12"), entries(book)
    r = Workbook(book).convert_other_income(**at, account=A, to_month=3)
    assert r["date_cleared"] is True
    (e,) = new(book, had)
    assert (e["month"], e["note"]) == (3, "TRF")


def test_across_the_turn_of_the_year(book):
    """31 December and 1 January: the day stays in the month of the next year."""
    for today in (date(2026, 12, 31), date(2027, 1, 1)):
        formula.TODAY_OVERRIDE = today
        at, had = add(book, 40.55, (2026, 12), note="TRF", date="2026-12-31"), entries(book)
        Workbook(book).convert_other_income(**at, account=A, to_year=2027, to_month=1)
        (e,) = new(book, had)
        assert (e["year"], e["month"], e["note"]) == (2027, 1, "31/12 TRF")


def test_the_statement_recognises_the_movement(book):
    """The income of a statement, corrected afterwards: the same statement finds the movement."""
    t = tx("2026-11-12", 412.37)
    at = add(book, 412.37, note="TRF MENSAL", date="2026-11-12")
    assert one(book, t)["status"] == "receita_registada"
    Workbook(book).convert_other_income(**at, account=A)
    again = one(book, t)
    assert (again["status"], again["confidence"], again["match"]["entry"]["source"]) == ("registada", "alta", a)


# ------------------------------------------------------------------ a salary
@pytest.mark.parametrize("had", [None, 1200.0])
def test_an_income_becomes_the_salary_received(book, had):
    """The month's salary becomes the amount of the income, the other values of the payslip inside it."""
    if had:
        ops.set_salary(book, year=2026, month=11, person_index=1, net=had, recebido=False)
        ops.set_salary_extras(book, year=2026, month=11, person_index=1, extras=[{"amount": 100, "note": "Prémio"}])
    other = salary(book, 0)
    at = add(book, 1834.56, note="VENCIMENTO", date="2026-11-28")
    kept, moves = items(book, *NOV)[:-1], entries(book)
    Workbook(book).convert_other_income(**at, person_index=1)
    assert salary(book, 1) == (1834.56, True) and salary(book, 0) == other
    assert items(book, *NOV) == kept and entries(book) == moves
    if had:
        assert slip(book, 2026, 11, 1).extra_total == 100


def test_the_salary_of_another_month(book):
    at, nov = add(book, 1834.56, note="VENCIMENTO", date="2026-11-30"), salary(book, 1)
    Workbook(book).convert_other_income(**at, person_index=1, to_month=12)
    assert salary(book, 1, (2026, 12)) == (1834.56, True) and salary(book, 1) == nov


@pytest.mark.parametrize("today, day, more, received", [
    (date(2026, 10, 15), None, {}, False),  # the month of the income is still to come
    (date(2026, 10, 15), None, {"to_month": 10}, False),  # also when the salary is of a month that is not
    (date(2026, 10, 31), "2026-10-31", {}, True),  # paid on the last day of the month before
    (date(2026, 10, 31), None, {"date": "2026-10-31"}, True),  # the day the statement gives
    (date(2026, 11, 3), "2026-11-28", {}, False),  # a day still to come, in this month
    (date(2026, 11, 28), "2026-11-28", {}, True),
])
def test_the_salary_is_received_once_the_money_is(book, today, day, more, received):
    formula.TODAY_OVERRIDE = today
    Workbook(book).convert_other_income(**add(book, 1834.56, date=day), person_index=1, **more)
    assert salary(book, 1, (2026, more.get("to_month", 11))) == (1834.56, received)


@pytest.mark.parametrize("today", [date(2026, 12, 31), date(2027, 1, 1)])
def test_the_salary_of_january_paid_on_31_december(book, today):
    formula.TODAY_OVERRIDE = today
    at = add(book, 1834.56, (2027, 1), note="VENCIMENTO", date="2026-12-31")
    Workbook(book).convert_other_income(**at, person_index=0)
    assert salary(book, 0, (2027, 1)) == (1834.56, True)


# ------------------------------------------------------------------ one save, or none
def test_one_save_one_backup_one_undo(book):
    for to in ({"account": A}, {"person_index": 0}):
        at = add(book, 40.55, note="TRF", date="2026-11-12")
        was, had, slips = items(book, *NOV), entries(book), salary(book, 0)
        n = len(list((book.parent / "backups").glob("*.xlsx")))
        assert Workbook(book).convert_other_income(**at, **to)["backup"]
        assert len(list((book.parent / "backups").glob("*.xlsx"))) == n + 1
        ops.undo(book)
        assert (items(book, *NOV), entries(book), salary(book, 0)) == (was, had, slips)


@pytest.mark.parametrize("change, code", [
    ({"account": A, "expected": 41}, "conflict"),  # it changed in the meantime
    ({"account": A, "index": 99}, "conflict"),
    ({"account": "Não existe"}, "not_found"),
    ({"person_index": 7}, "validation"),
    ({"person_index": 0, "amount": -5}, "validation"),
    ({"account": A, "amount": 0}, "validation"),
    ({"account": A, "date": "2026-03-01"}, "validation"),  # a day given that is not of the month
    ({}, "validation"), ({"account": A, "person_index": 0}, "validation"),
])
def test_refused_with_nothing_written(book, change, code):
    at = add(book, 40.55, note="TRF", date="2026-11-12")
    was = book.read_bytes()
    with pytest.raises(ops.OpError) as e:
        Workbook(book).convert_other_income(**at | change)
    assert e.value.code == code
    assert book.read_bytes() == was
    assert "40" not in str(e.value) and "TRF" not in str(e.value)


@pytest.mark.parametrize("to", [{"account": A}, {"person_index": 0}])
def test_the_income_of_a_movement_is_refused(book, to):
    """«Já o registei como receita»: the account went down already, and a second movement would take the money twice."""
    at = add(book, 1234.5, note="Venda · mesa", category="Vendas")
    record(book, 1234.5, a, MAIN, income="Receitas 26 · nov · Vendas · Venda · mesa · 1\u202f234,50\u00a0€")
    was = book.read_bytes()
    with pytest.raises(ops.OpError) as e:
        Workbook(book).convert_other_income(**at | to)
    assert e.value.code == "conflict" and book.read_bytes() == was
    # another amount or another month is another income
    Workbook(book).convert_other_income(**add(book, 234.5), account=A)
    Workbook(book).convert_other_income(**add(book, 1234.5, MAY), account=A)


LINK = "Receitas 26 · nov · Vendas · Mesa nova · 1\u202f234,50\u00a0€"


@pytest.mark.parametrize("edit, refused", [
    ({"amount": 1200}, True), ({"to_year": 2026, "to_month": 10}, True),  # the link still says the old amount or month
    ({"amount": 1200, "to_year": 2026, "to_month": 10}, False),  # nothing left to know it by
])
def test_the_income_of_a_movement_edited_since(book, edit, refused):
    at = add(book, 1234.5, note="Mesa nova", category="Vendas")
    record(book, 1234.5, a, MAIN, income=LINK)
    ops.edit_other_income_item(book, **at, **edit)
    month = edit.get("to_month", 11)
    now = {"year": 2026, "month": month, "index": len(items(book, 2026, month)) - 1, "expected": edit.get("amount", 1234.5)}
    if not refused:
        return Workbook(book).convert_other_income(**now, account=A)
    was = book.read_bytes()
    with pytest.raises(ops.OpError) as e:
        Workbook(book).convert_other_income(**now, account=A)
    assert e.value.code == "conflict" and book.read_bytes() == was


def test_an_income_repeated_every_month_is_not_the_one_of_the_movement(book):
    """The same text and amount in another month: the link has its own income, so this one is free."""
    add(book, 1234.5, note="Mesa nova", category="Vendas")
    record(book, 1234.5, a, MAIN, income=LINK)
    Workbook(book).convert_other_income(**add(book, 1234.5, (2026, 10), note="Mesa nova", category="Vendas"), account=A)


def test_a_negative_income_is_never_the_one_of_a_movement(book):
    add(book, 1234.5, note="Mesa nova", category="Vendas")
    record(book, 1234.5, a, MAIN, income=LINK)
    Workbook(book).convert_other_income(**add(book, -1234.5, note="Acerto"), account=A)
