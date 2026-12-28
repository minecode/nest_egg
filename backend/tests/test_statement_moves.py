"""A statement's movements between accounts and salaries (#335), on copies of the synthetic workbook."""
import shutil
from contextlib import contextmanager
from datetime import date

import pytest

from app import accounts as acc
from app import formula
from app import statement as stmt
from app import workbook_ops as ops
from app.engine import Workbook
from app.repository import LegacyRepository
from app.sources import XlsxSource
from app.workbook_cache import forget, workbook_grids

from tests.fixture_workbook import shared_path

A, B = "Poupanças", "Investimentos"
MAIN = acc.MAIN


@contextmanager
def today_is(d: date):
    formula.TODAY_OVERRIDE = d
    try:
        yield
    finally:
        formula.TODAY_OVERRIDE = None


@pytest.fixture
def book(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    with today_is(date(2026, 12, 3)):
        yield path
    forget(path)


def tx(day: str, amount: float, text: str = "TRF MENSAL") -> dict:
    return {"date": day, "description": text, "amount": amount, "year": int(day[:4]), "month": int(day[5:7])}


def read(path, *txs: dict) -> dict:
    period = {"year": txs[0]["year"], "month": txs[0]["month"]}
    parsed = {"transactions": list(txs), "period": [txs[0]["date"], txs[-1]["date"]], "assigned_period": period}
    return stmt.reconcile(parsed, LegacyRepository(XlsxSource(path)))


def one(path, t: dict) -> dict:
    return read(path, t)["transactions"][0]


def entries(path) -> list[dict]:
    return acc.entries(acc.read_accounts(workbook_grids(path)[0]))


def record(path, amount: float, source: dict, target: dict, *, year=2026, month=11, note=None, **more) -> None:
    acc.add_entry(path, type="movimento", year=year, month=month, amount=amount, source=source, target=target, note=note, **more)


def choose(t: dict, account: str, **more) -> dict:
    return {k: t[k] for k in ("date", "description", "amount", "year", "month")} | {"account": account} | more


def summary(path, year: int, month: int) -> dict:
    grid = workbook_grids(path)[0][acc.SUMMARY]
    at = next(i for i, h in enumerate(grid[0]) if h == "Mês")
    row = next(r for r in grid[1:] if getattr(r[at], "year", None) == year and r[at].month == month)
    return {str(h): v for h, v in zip(grid[0], row) if h}


def slip(path, year: int, month: int, person: int):
    inc = LegacyRepository(XlsxSource(path)).income(year)
    return next(p for p in inc.payslips if p.month == month and p.person == inc.people[person])


# ------------------------------------------------------------------ what the review is told
def test_the_review_gets_the_active_accounts_the_people_and_their_salaries(book):
    kind = acc.read_accounts(workbook_grids(book)[0])["types"][0]["name"]
    acc.add_account(book, name="Conta antiga", type=kind)
    acc.update_account(book, old="Conta antiga", active=False)
    r = read(book, tx("2026-11-12", -871.37))
    assert sorted(r["accounts"]) == [B, A]
    assert r["people"][2026] == ["Ana", "Bruno"]
    ana = slip(book, 2026, 11, 0)
    assert {"year": 2026, "month": 11, "person_index": 0, "amount": round(ana.liquido, 2), "extras": 0, "received": True} in r["salaries"]


# ------------------------------------------------------------------ recognising what is already there
@pytest.mark.parametrize(("amount", "source", "target"), [(-871.37, MAIN, acc.account_end(A)), (871.37, acc.account_end(A), MAIN)])
def test_a_recorded_movement_is_recognised_by_its_day(book, amount, source, target):
    record(book, 871.37, source, target, note="12/11 TRF MENSAL")
    t = one(book, tx("2026-11-12", amount, "OPERACAO 123"))
    assert (t["status"], t["confidence"], t["match"]["kind"]) == ("registada", "alta", "conta")
    entry = t["match"]["entry"]
    assert (entry["source"], entry["target"], entry["amount"], entry["editable"]) == (source, target, 871.37, True)
    # another day (more than the 3 that two banks can differ, #344), the other direction or another amount is another movement
    for other in (tx("2026-11-16", amount), tx("2026-11-12", -amount), tx("2026-11-12", amount * 2)):
        assert one(book, other)["status"] in ("em_falta", "receita")


def test_the_day_is_compared_whole(book):
    """«3/1» is not the start of «3/12», nor «1/11» of «11/11»."""
    record(book, 871.37, MAIN, acc.account_end(A), month=12, note="3/12 TRF")
    record(book, 652.11, MAIN, acc.account_end(A), month=11, note="1/11 TRF")
    assert one(book, tx("2026-12-03", -871.37))["status"] == "registada"
    assert one(book, tx("2027-01-03", -871.37))["status"] == "em_falta"
    assert one(book, tx("2026-11-11", -652.11))["status"] == "em_falta"


def test_a_movement_recorded_by_hand_is_a_guess(book):
    """Without a day it needs the same month and a text that reads as a transfer or names the account."""
    record(book, 871.37, MAIN, acc.account_end(B))
    for text in ("TRF MENSAL", "ORDEM INVESTIMENTOS"):
        t = one(book, tx("2026-11-12", -871.37, text))
        assert (t["status"], t["confidence"]) == ("registada", "baixa")
    assert one(book, tx("2026-11-12", -871.37, "LOJA DE EXEMPLO"))["status"] == "em_falta"
    assert one(book, tx("2026-12-01", -871.37))["status"] == "em_falta"


def test_one_recorded_movement_is_one_of_the_statement(book):
    record(book, 871.37, MAIN, acc.account_end(A), note="12/11 TRF MENSAL")
    r = read(book, tx("2026-11-12", -871.37), tx("2026-11-12", -871.37))
    assert sorted(t["status"] for t in r["transactions"]) == ["em_falta", "registada"]


def test_movements_that_never_pass_by_the_main_account_are_not_recognised(book):
    record(book, 871.37, acc.account_end(A), acc.account_end(B), note="12/11 TRF")
    record(book, 652.11, acc.account_end(A), acc.OUTSIDE, note="12/11 TRF")
    for amount in (871.37, 652.11):
        assert one(book, tx("2026-11-12", -amount))["status"] == "em_falta"
        assert one(book, tx("2026-11-12", amount))["status"] == "receita"


def test_an_expense_that_fits_wins_over_an_undated_movement(book):
    ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=871.37, note="12/11 TRF MENSAL")
    record(book, 871.37, MAIN, acc.account_end(A))
    assert one(book, tx("2026-11-12", -871.37))["match"]["category"] == "Supermercados"


@pytest.mark.parametrize("sign", [-1, 1])
def test_a_guess_and_an_item_of_that_date_in_the_next_month_are_compared(book, sign):
    """Both fit the same movement: the one with the date wins, and the statement is read (it failed when they tied)."""
    if sign < 0:
        ops.add_expenses(book, [{"year": 2026, "month": 12, "category": "Supermercados", "amount": 871.37, "note": "TRF", "date": "2026-11-28"}])
        record(book, 871.37, MAIN, acc.account_end(A))
    else:
        ops.add_other_incomes(book, [{"year": 2026, "month": 12, "amount": 871.37, "note": "Resgate", "category": None, "date": "2026-11-28"}])
        record(book, 871.37, acc.account_end(A), MAIN)
    for text in ("TRF MENSAL", "RESGATE DE EXEMPLO"):
        t = one(book, tx("2026-11-28", sign * 871.37, text))
        assert t["match"]["month"] == 12 and "entry" not in t["match"]


def test_two_movements_of_the_same_day_and_amount_keep_their_accounts(book):
    a, b, shop = tx("2026-11-03", -100.01, "TRF P/ POUPANCAS"), tx("2026-11-03", -100.01, "TRF P/ INVESTIMENTOS"), tx("2026-11-03", -100.01, "COMPRA CINEMA")
    Workbook(book).apply_statement([], moves=[choose(b, B)])
    assert [t["status"] for t in read(book, a, shop, b)["transactions"]] == ["em_falta", "em_falta", "registada"]
    Workbook(book).apply_statement([], moves=[choose(a, A, note="Para as férias")])
    got = read(book, a, shop, b)["transactions"]
    assert [t.get("match", {}).get("entry", {}).get("target", {}).get("name") for t in got] == [A, None, B]


def test_a_dated_movement_to_another_account_than_the_text_says_is_only_probable(book):
    record(book, 871.37, MAIN, acc.account_end(B), note="12/11 Outra coisa")
    t = one(book, tx("2026-11-12", -871.37, "TRF P/ POUPANCAS"))
    assert (t["status"], t["confidence"]) == ("registada", "baixa")


def test_a_guess_is_the_movement_that_names_the_account(book):
    """The undated movement is not the first transfer of that amount: never an MB WAY, nor one that names another account."""
    record(book, 50.01, MAIN, acc.account_end(A))
    rows = [tx("2026-11-03", -50.01, "TRF MB WAY P/ JOAO"), tx("2026-11-04", -50.01, "TRF P/ INVESTIMENTOS"),
            tx("2026-11-05", -50.01, "TRF 123"), tx("2026-11-10", -50.01, "TRF P/ POUPANCAS")]
    assert [t["status"] for t in read(book, *rows)["transactions"]] == ["em_falta"] * 3 + ["registada"]
    assert [t["status"] for t in read(book, *rows[:2])["transactions"]] == ["em_falta"] * 2
    assert one(book, rows[2])["confidence"] == "baixa"


def test_a_transfer_that_names_an_account_is_never_a_sum_of_expenses(book):
    for amount in (20.01, 30.02):
        ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=amount)
    assert one(book, tx("2026-11-12", -50.03, "COMPRA LOJA"))["status"] == "dividida"
    assert one(book, tx("2026-11-12", -50.03, "TRF P/ INVESTIMENTOS"))["status"] == "em_falta"
    assert one(book, tx("2026-11-12", -30.52, "TRF P/ INVESTIMENTOS"))["status"] == "em_falta"  # nor a different value
    t = one(book, tx("2026-11-12", -50.03, "TRF 123"))
    assert t["status"] == "dividida" and "hint" not in t


def test_across_the_turn_of_the_year(book):
    record(book, 871.37, MAIN, acc.account_end(A), year=2026, month=12, note="02/01 TRF")
    t = one(book, tx("2027-01-02", -871.37))
    assert t["status"] == "registada" and (t["match"]["year"], t["match"]["month"]) == (2026, 12)


def test_the_hints_point_to_the_accounts(book):
    assert "outra conta tua" in one(book, tx("2026-11-12", -871.37))["hint"]
    assert "a conta de onde veio" in one(book, tx("2026-11-12", 871.37, "LIQ PARCIAL POUPANCA"))["hint"]
    assert "hint" not in one(book, tx("2026-11-12", -871.37, "LOJA DE EXEMPLO"))


# ------------------------------------------------------------------ saving
def test_a_movement_saved_from_the_statement_is_neither_an_expense_nor_an_income(book):
    before, start = entries(book), summary(book, 2026, 11)
    out_, back = tx("2026-11-12", -871.37, "TRF MENSAL"), tx("2026-11-20", 52.11, "LIQ PARCIAL")
    r = Workbook(book).apply_statement([], moves=[choose(out_, A), choose(back, B, note="Venda de um fundo")])
    assert (r["moves_added"], r["salaries_updated"], r["added"], r["income_added"]) == (2, 0, [], 0)
    new = [e for e in entries(book) if e not in before]
    assert [(e["amount"], e["source"], e["target"], e["note"], e["month"], e["editable"]) for e in new] == [
        (871.37, MAIN, acc.account_end(A), "12/11 TRF MENSAL", 11, True), (52.11, acc.account_end(B), MAIN, "20/11 Venda de um fundo", 11, True)]
    end = summary(book, 2026, 11)
    assert {k for k in start if isinstance(start[k], (int, float)) and abs((end[k] or 0) - (start[k] or 0)) > 0.005}  # the totals follow
    for tab in ("Despesas 26", "Receitas 26"):
        assert not [c for row in workbook_grids(book)[0][tab] for c in row if c in (871.37, 52.11)]
    # read again, both are there, by their day
    again = read(book, out_, back)["transactions"]
    assert [(t["status"], t["confidence"]) for t in again] == [("registada", "alta")] * 2


def test_everything_chosen_is_one_save_and_one_undo(book, monkeypatch):
    """An expense, an income, a movement and a salary."""
    before, saves, save = book.read_bytes(), [], ops._save
    monkeypatch.setattr(ops, "_save", lambda *a, **k: (saves.append(1), save(*a, **k))[1])
    t = tx("2026-11-12", -871.37)
    Workbook(book).apply_statement(
        [{"date": "2026-11-05", "description": "LOJA", "year": 2026, "month": 11, "amount": -12.3, "category": "Supermercados"}],
        income={"add": [{"year": 2026, "month": 11, "amount": 30, "note": "Reembolso", "date": "2026-11-04"}]},
        moves=[choose(t, A)], salaries=[{"year": 2026, "month": 11, "person_index": 0, "amount": 2612.4}])
    assert len(saves) == 1
    assert slip(book, 2026, 11, 0).liquido == 2612.4 and any(e["amount"] == 871.37 for e in entries(book))
    ops.undo(book)
    assert book.read_bytes() == before


@pytest.mark.parametrize("bad", [{"account": "Não existe"}, {"year": 2019}, {"amount": 0}])
def test_a_movement_that_cannot_be_saved_leaves_the_file_as_it_was(book, bad):
    before = book.read_bytes()
    with pytest.raises(ops.OpError):
        Workbook(book).apply_statement(
            [], moves=[choose(tx("2026-11-12", -871.37), A), choose(tx("2026-11-13", -5), A) | bad],
            salaries=[{"year": 2026, "month": 11, "person_index": 0, "amount": 2612.4}])
    assert book.read_bytes() == before


def test_a_movement_of_a_year_still_to_come_creates_it(book):
    formula.TODAY_OVERRIDE = date(2028, 1, 2)
    t = tx("2028-01-02", -871.37)
    Workbook(book).apply_statement([], moves=[choose(t, A)])
    assert one(book, t)["status"] == "registada"


# ------------------------------------------------------------------ a credit that is a salary
def test_a_credit_becomes_the_salary_of_that_month_received(book):
    ops.set_received(book, year=2026, month=11, person_index=1, recebido=False)
    ana, next_ = slip(book, 2026, 11, 0).liquido, slip(book, 2026, 12, 1).liquido
    r = Workbook(book).apply_statement([], salaries=[{"year": 2026, "month": 11, "person_index": 1, "amount": 1934.56}])
    assert (r["salaries_updated"], r["moves_added"], r["income_added"]) == (1, 0, 0)
    got = slip(book, 2026, 11, 1)
    assert (got.liquido, got.recebido) == (1934.56, True)
    assert slip(book, 2026, 11, 0).liquido == ana and slip(book, 2026, 12, 1).liquido == next_  # only that month
    t = one(book, tx("2026-11-27", 1934.56, "ORDENADO"))
    assert (t["status"], t["match"]["kind"], t["match"]["who"]) == ("receita_registada", "vencimento", "Bruno")


def test_the_credit_is_the_months_total_extras_included(book):
    """The subsídio stays, and the rest of the salary makes up the credit's amount."""
    ops.set_salary(book, year=2026, month=11, person_index=0, net=3000, extras=[{"amount": 500, "note": "Subsídio de Natal"}])
    Workbook(book).apply_statement([], salaries=[{"year": 2026, "month": 11, "person_index": 0, "amount": 3123.45}])
    got = slip(book, 2026, 11, 0)
    assert (round(got.liquido, 2), got.extra_total, got.extra_items[0]["note"]) == (3123.45, 500, "Subsídio de Natal")
    s = next(s for s in read(book, tx("2026-11-27", 1.0))["salaries"] if (s["year"], s["month"], s["person_index"]) == (2026, 11, 0))
    assert (s["amount"], s["extras"], s["received"]) == (3123.45, 500, True)


def test_a_salary_still_to_be_received_is_suggested_not_locked(book):
    ops.set_salary(book, year=2026, month=11, person_index=1, net=1934.56, recebido=False)
    t = one(book, tx("2026-11-27", 1934.56, "ORDENADO"))
    assert t["status"] == "receita" and "match" not in t
    assert t["salary_suggestion"] == {"year": 2026, "month": 11, "person_index": 1, "sure": True} and "hint" not in t


SUGGESTED = {"year": 2026, "month": 11, "person_index": 1, "sure": True}


def waiting(book, *people: int, net=1800.0) -> None:
    for p in people:
        ops.set_salary(book, year=2026, month=11, person_index=p, net=net, recebido=False)


@pytest.mark.parametrize("text", ["TRF ORDENADO EMPRESA", "VENCIMENTO NOV", "SALÁRIO", "VERSEMENT SALAIRE"])
def test_a_salary_is_detected_by_its_text_when_the_amount_changed_a_little(book, text):
    ops.set_salary(book, year=2026, month=11, person_index=0, net=2500)  # received, and far from this amount
    waiting(book, 1)
    t = one(book, tx("2026-11-27", 1822.4, text))
    assert t["salary_suggestion"] == SUGGESTED and "hint" not in t


@pytest.mark.parametrize(("day", "amount", "text"), [
    ("2026-11-27", 300.0, "ADIANTAMENTO ORDENADO"),  # far from what is expected
    ("2026-10-27", 1822.4, "ORDENADO"),  # nobody waits for October's
])
def test_a_text_that_says_salary_without_a_clear_owner_only_gets_a_hint(book, day, amount, text):
    waiting(book, 1)
    t = one(book, tx(day, amount, text))
    assert "salary_suggestion" not in t and "escolhe de quem é" in t["hint"]


def test_a_text_that_does_not_say_salary_suggests_none(book):
    waiting(book, 1)
    for text in ("TRF CARLOS", "JUROS VENCIMENTO DEPOSITO", "VENCIMENTO DP 123"):
        t = one(book, tx("2026-11-27", 1822.4, text))
        assert "salary_suggestion" not in t and "vencimento" not in t.get("hint", "")
    learned = stmt.reconcile({"transactions": [tx("2026-11-27", 1822.4, "ORDENADO")], "period": None, "assigned_period": None},
                             LegacyRepository(XlsxSource(book)), income_rules={stmt.merchant_key("ORDENADO"): "Rendas"})["transactions"][0]
    assert learned["learned"] and "salary_suggestion" not in learned  # the user already said what it is


def test_no_hint_about_a_salary_in_a_year_with_nobody_to_choose(book):
    t = one(book, tx("2019-11-27", 1822.4, "ORDENADO"))
    assert t["status"] == "receita" and "hint" not in t


def test_two_people_waiting_for_the_same_month(book):
    waiting(book, 0, 1)
    assert "salary_suggestion" not in one(book, tx("2026-11-27", 1822.4, "ORDENADO"))  # whose is it?
    # the exact one says whose it is, so the other is of the person left
    ops.set_salary(book, year=2026, month=11, person_index=0, net=2500, recebido=False)
    rows = read(book, tx("2026-11-26", 1822.4, "ORDENADO"), tx("2026-11-27", 2500, "ORDENADO"), tx("2026-11-28", 1700, "ORDENADO"))["transactions"]
    assert [r.get("salary_suggestion", {}).get("person_index") for r in rows] == [1, 0, None]
    assert "hint" in rows[2]


def test_the_name_in_the_text_says_whose_salary_it_is(book):
    waiting(book, 0, 1)
    assert one(book, tx("2026-11-27", 1800, "ORDENADO BRUNO"))["salary_suggestion"] == SUGGESTED
    assert one(book, tx("2026-11-27", 1822.4, "ORDENADO BRUNO"))["salary_suggestion"] == SUGGESTED
    # with the same amount and no name it can be of either: only a hint, until one of them is received
    t = one(book, tx("2026-11-27", 1800, "ORDENADO"))
    assert "salary_suggestion" not in t and t["hint"] == stmt.WHOSE
    both = read(book, tx("2026-11-27", 1800, "ORDENADO"), tx("2026-11-27", 1800, "ORDENADO"))["transactions"]
    assert sorted(t["salary_suggestion"]["person_index"] for t in both) == [0, 1] and all(t["salary_suggestion"]["sure"] for t in both)
    Workbook(book).apply_statement([], salaries=[{"year": 2026, "month": 11, "person_index": 1, "amount": 1800}])
    t = one(book, tx("2026-11-27", 1800, "ORDENADO"))
    assert (t["status"], t["match"]["who"]) == ("receita_registada", "Bruno")  # the one it paid, not Ana's


def test_a_salary_already_received_that_is_nearer_is_not_taken_for_another_persons(book):
    ops.set_salary(book, year=2026, month=11, person_index=0, net=2500)
    waiting(book, 1, net=2400)
    for text in ("ORDENADO ANA", "ORDENADO"):
        assert "salary_suggestion" not in one(book, tx("2026-11-27", 2500.4, text))
    assert one(book, tx("2026-11-27", 2500.4, "ORDENADO BRUNO"))["salary_suggestion"] == SUGGESTED


@pytest.mark.parametrize(("november", "amount"), [(True, 1500.5), (False, 1500.5), (False, 1510.0)])
def test_in_the_first_days_of_a_month_a_salary_can_be_of_the_month_before(book, november, amount):
    """One credit never marks two salaries by itself: with the month before there too, the user confirms the month."""
    for m, received in ((11, november), (12, False)):
        ops.set_salary(book, year=2026, month=m, person_index=1, net=1500.5, recebido=received)
    t = one(book, tx("2026-12-02", amount, "ORDENADO"))
    assert t["status"] == "receita" and t["hint"] == stmt.WHICH_MONTH
    assert t["salary_suggestion"] == {"year": 2026, "month": 12, "person_index": 1, "sure": False}


def test_a_salary_of_the_last_days_is_of_that_month(book):
    for m in (11, 12):
        ops.set_salary(book, year=2026, month=m, person_index=1, net=1500.5, recebido=False)
    assert one(book, tx("2026-11-28", 1500.5, "ORDENADO"))["salary_suggestion"] == SUGGESTED
    # November waits for another amount: is it December's, paid early?
    ops.set_salary(book, year=2026, month=11, person_index=1, net=1400, recebido=False)
    got = one(book, tx("2026-11-28", 1500.5, "TRF"))["salary_suggestion"]
    assert (got["month"], got["sure"]) == (12, False)
    ops.set_salary(book, year=2026, month=11, person_index=1, net=1500.5)
    assert one(book, tx("2026-11-28", 1500.5, "ORDENADO"))["status"] == "receita_registada"


def test_a_late_salary_of_the_month_before_is_detected(book):
    ops.set_salary(book, year=2026, month=11, person_index=1, net=1500.5, recebido=False)
    ops.set_salary(book, year=2026, month=12, person_index=1, net=1600, recebido=False)
    assert one(book, tx("2026-12-02", 1500.5, "ORDENADO"))["salary_suggestion"] == SUGGESTED


def test_a_month_with_no_salary_yet_is_of_the_only_person(book):
    for p in (0, 1):
        ops.set_salary(book, year=2026, month=11, person_index=p, net=0, recebido=False)
    ops.set_salary(book, year=2026, month=11, person_index=0, net=2500)
    assert one(book, tx("2026-11-27", 1822.4, "ORDENADO"))["salary_suggestion"] == SUGGESTED


@pytest.mark.parametrize(("today", "day", "ym"), [(date(2026, 12, 31), "2026-12-31", (2026, 12)), (date(2027, 1, 1), "2027-01-01", (2027, 1))])
def test_a_detected_salary_at_the_turn_of_the_year_is_of_its_own_month(book, today, day, ym):
    formula.TODAY_OVERRIDE = today
    for y, m in ((2026, 12), (2027, 1)):
        ops.set_salary(book, year=y, month=m, person_index=1, net=1934.56, recebido=False)
    got = one(book, tx(day, 1934.56, "ORDENADO"))["salary_suggestion"]
    assert (got["year"], got["month"], got["sure"]) == (*ym, today.month == 12)  # on 1 Jan it can be December's


def test_reading_a_statement_never_writes(book):
    waiting(book, 1)
    before = book.read_bytes()
    assert one(book, tx("2026-11-27", 1800.0, "ORDENADO"))["salary_suggestion"] == SUGGESTED
    assert book.read_bytes() == before and slip(book, 2026, 11, 1).recebido is False


def test_two_credits_for_the_same_salary_are_refused(book):
    before = book.read_bytes()
    s = {"year": 2026, "month": 11, "person_index": 0}
    with pytest.raises(ops.OpError) as e:
        Workbook(book).apply_statement([], salaries=[s | {"amount": 1000}, s | {"amount": 1200}])
    assert "mais do que um movimento" in str(e.value) and book.read_bytes() == before
    Workbook(book).apply_statement([], salaries=[s | {"amount": 1000}, s | {"amount": 1200, "person_index": 1}])
    assert [slip(book, 2026, 11, p).liquido for p in (0, 1)] == [1000, 1200]


def test_a_person_that_is_not_there_is_refused(book):
    before = book.read_bytes()
    with pytest.raises(ops.OpError):
        Workbook(book).apply_statement([], salaries=[{"year": 2026, "month": 11, "person_index": 7, "amount": 1000}])
    assert book.read_bytes() == before
