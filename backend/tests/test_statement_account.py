"""The statement of any account (#344), on copies of the synthetic workbook."""
from datetime import date

import pytest

from app import accounts as acc
from app import statement as stmt
from app import workbook_ops as ops
from app.engine import Workbook
from app.repository import LegacyRepository
from app.sources import XlsxSource
from app.workbook_cache import workbook_grids

from tests.test_statement_moves import A, B, MAIN, book, entries, read, record, summary, today_is, tx  # noqa: F401 — `book` is a fixture

OUT = acc.OUTSIDE
a, b = acc.account_end(A), acc.account_end(B)
NOV = (2026, 11)


def read_of(path, account: str, *txs: dict, period=None) -> dict:
    """The statement of `account`. `period`: the first and the last day it has movements in (by default, these ones)."""
    parsed = {"transactions": list(txs), "period": period or [txs[0]["date"], txs[-1]["date"]],
              "assigned_period": {"year": txs[0]["year"], "month": txs[0]["month"]}}
    return stmt.reconcile_account(parsed, LegacyRepository(XlsxSource(path)), account)


def one_of(path, account: str, t: dict, period=None) -> dict:
    return read_of(path, account, t, period=period)["transactions"][0]


def pick(t: dict, kind: str = "outside", account: str | None = None, **more) -> dict:
    return {k: t[k] for k in ("date", "description", "amount", "year", "month")} | {"kind": kind, "account": account} | more


def apply(path, account: str | None = A, lines=(), **more) -> dict:
    return Workbook(path).apply_statement(list(lines), account=account, **more)


def new(path, before: list[dict]) -> list[dict]:
    rows = {(e["row"], e["type"]) for e in before}
    return [e for e in entries(path) if (e["row"], e["type"]) not in rows]


def saldo(path, account: str, ym=NOV) -> float:
    return acc.balances(acc.read_accounts(workbook_grids(path)[0]), [ym])[account][0]["saldo"]


def state(path, ym=NOV) -> dict:
    """What a movement can change: the main account, the balance of each account and what was spent."""
    s = summary(path, *ym)
    spent = sum(line.amount or 0 for line in LegacyRepository(XlsxSource(path)).expenses(ym[0]).lines if line.month == ym[1])
    return {"main": s["Disponível"], A: saldo(path, A, ym), B: saldo(path, B, ym), "spent": spent}


def changes(path, before: dict, ym=NOV) -> dict:
    return {k: round(v - before[k], 2) for k, v in state(path, ym).items() if round(v - before[k], 2)}


# ------------------------------------------------------------------ money from outside, in Contas
def test_money_from_outside_only_changes_its_account(book):
    had, before = entries(book), state(book)
    record(book, 120.5, OUT, a, note="Prenda")
    (e,) = new(book, had)
    assert (e["source"], e["target"], e["amount"], e["editable"]) == (OUT, a, 120.5, True)
    assert changes(book, before) == {A: 120.5}
    series = acc.balances(acc.read_accounts(workbook_grids(book)[0]), [NOV])[A][0]
    assert series["entradas"] >= 120.5 and series["rendimento"] == 0  # money that came in, not income of the account


def test_money_from_outside_can_be_edited_and_deleted(book):
    had, before = entries(book), state(book)
    record(book, 120.5, OUT, a)
    (e,) = new(book, had)
    edit = lambda e, **to: acc.update_entry(book, row=e["row"], expected=e, **{k: e[k] for k in ("type", "year", "month", "amount", "source", "target", "note")} | to)  # noqa: E731
    edit(e, amount=80)
    (e,) = new(book, had)
    assert (e["amount"], e["source"], e["editable"]) == (80, OUT, True)
    edit(e, source=a, target=OUT)  # the other way round: a normal withdrawal, that can be edited again
    (e,) = new(book, had)
    assert (e["source"], e["target"], e["editable"]) == (a, OUT, True) and changes(book, before) == {A: -80}
    edit(e, source=OUT, target=b)
    (e,) = new(book, had)
    assert (e["source"], e["target"], e["editable"]) == (OUT, b, True) and changes(book, before) == {B: 80}
    acc.delete_entry(book, row=e["row"], expected=e)
    assert (new(book, had), changes(book, before)) == ([], {})


# ------------------------------------------------------------------ what the review is told
def test_the_review_is_about_that_account(book):
    r = read_of(book, A, tx("2026-11-12", -871.37), tx("2026-11-13", 652.11))
    assert (r["account"], r["accounts"], r["people"], r["salaries"], r["unmatched_items"]) == (A, [B], {}, [], [])
    assert [t["status"] for t in r["transactions"]] == ["em_falta", "receita"]
    assert all("suggestion" not in t and "salary_suggestion" not in t for t in r["transactions"])
    assert r["categories"][2026]
    assert read(book, tx("2026-11-12", -871.37))["account"] is None


def test_an_expense_or_an_income_of_the_main_account_is_not_in_it(book):
    repo = LegacyRepository(XlsxSource(book))
    spent = next(i for line in repo.expenses(2026).lines if line.month == 11 for i in line.items or [] if i["amount"] > 1)
    assert one_of(book, A, tx("2026-11-12", -spent["amount"]))["status"] == "em_falta"
    paid = next(p for p in repo.income(2026).payslips if p.month == 11 and p.liquido)
    assert one_of(book, A, tx("2026-11-25", paid.liquido, "ORDENADO"))["status"] == "receita"


@pytest.mark.parametrize(("amount", "text", "says"), [
    (1.23, "JUROS CREDORES", "Rendimento"), (1.23, "Intérêts créditeurs", "Rendimento"), (871.37, "TRF MENSAL", "veio de outra conta"),
    (-871.37, "TRF MENSAL", "foi para outra conta"), (-300, f"ORDEM {B}", "foi para outra conta"), (-30, "LOJA EXEMPLO", None), (30, f"CONTA {A}", None)])
def test_the_hints_of_an_account(book, amount, text, says):
    hint = one_of(book, A, tx("2026-11-12", amount, text)).get("hint")
    assert says in hint if says else hint is None


def test_the_last_balance_of_each_month(book):
    r = read_of(book, A, tx("2026-11-12", 5) | {"balance": 105.0}, tx("2026-11-30", 5) | {"balance": 110.0})
    assert r["month_end"] == [{"year": 2026, "month": 11, "date": "2026-11-30", "balance": 110.0}]


def test_reading_it_never_writes(book):
    before = book.read_bytes()
    read_of(book, A, tx("2026-11-12", -871.37), tx("2026-11-13", 652.11, "JUROS"))
    assert book.read_bytes() == before


# ------------------------------------------------------------------ saving
@pytest.mark.parametrize(("amount", "kind", "account", "source", "target", "delta"), [
    (871.37, "outside", None, OUT, a, {A: 871.37}), (-871.37, "outside", None, a, OUT, {A: -871.37}),
    (871.37, "main", None, MAIN, a, {A: 871.37, "main": -871.37}), (-871.37, "main", None, a, MAIN, {A: -871.37, "main": 871.37}),
    (871.37, "account", B, b, a, {A: 871.37, B: -871.37}), (-871.37, "account", B, a, b, {A: -871.37, B: 871.37}),
    (871.37, "rendimento", None, None, a, {A: 871.37}), (-871.37, "rendimento", None, None, a, {A: -871.37}),
])
def test_each_choice_moves_the_right_balances_and_is_recognised(book, amount, kind, account, source, target, delta):
    had, before, t = entries(book), state(book), tx("2026-11-12", amount, "OPERACAO 123")
    r = apply(book, moves=[pick(t, kind, account)])
    assert (r["moves_added"], r["rendimentos_added"], r["added"]) == ((0, 1, []) if kind == "rendimento" else (1, 0, []))
    (e,) = new(book, had)
    assert (e["source"], e["target"], e["note"], e["editable"]) == (source, target, "12/11 OPERACAO 123", True)
    assert changes(book, before) == delta
    again = one_of(book, A, t)
    assert (again["status"], again["confidence"], again["match"]["entry"]) == ("registada", "alta", e)
    for other in (tx("2026-11-12", -amount, "OPERACAO 123"), tx("2026-11-12", amount * 2, "OPERACAO 123")):
        assert one_of(book, A, other)["status"] != "registada"


def category_of(path, year=2026) -> str:
    return next(c["category"] for c in LegacyRepository(XlsxSource(path)).expenses(year).categories if c["section"] == "regular")


def test_a_purchase_paid_from_the_account_is_an_expense_and_leaves_the_main_account_as_it_was(book):
    had, before, t, cat = entries(book), state(book), tx("2026-11-12", -71.37, "LOJA EXEMPLO"), category_of(book)
    r = apply(book, lines=[pick(t) | {"category": cat, "section": "regular"}])
    assert (len(r["added"]), r["moves_added"]) == (1, 0)
    (e,) = new(book, had)
    assert (e["source"], e["target"], e["note"]) == (a, MAIN, "12/11 LOJA EXEMPLO")
    assert changes(book, before) == {A: -71.37, "spent": 71.37}
    again = one_of(book, A, t)
    assert (again["status"], again["confidence"], again["match"]["category"]) == ("registada", "alta", cat)


def test_a_movement_to_the_main_account_is_no_purchase(book):
    t = tx("2026-11-12", -71.37, "LOJA EXEMPLO")
    apply(book, moves=[pick(t, "main")])
    assert "category" not in one_of(book, A, t)["match"]


def test_a_purchase_of_the_account_is_only_a_guess_in_the_main_accounts_statement(book):
    """The main account's bank never shows it: one like it there can be another purchase, so it can be recorded."""
    t, cat = tx("2026-11-12", -71.37, "LOJA EXEMPLO"), category_of(book)
    apply(book, lines=[pick(t) | {"category": cat, "section": "regular"}])
    debit, credit = read(book, t, tx("2026-11-12", 71.37, "LOJA EXEMPLO"))["transactions"]
    assert (debit["status"], debit["confidence"]) == ("registada", "baixa")
    assert (credit["status"], credit["confidence"]) == ("registada", "baixa")
    Workbook(book).apply_statement([pick(t) | {"category": cat, "section": "regular"}])  # recorded from there too
    first, second = read(book, t, t)["transactions"]
    assert sorted([first["confidence"], second["confidence"]]) == ["alta", "baixa"]


def test_everything_is_one_save_and_one_undo(book, monkeypatch):
    commits, save = [], ops._save
    monkeypatch.setattr(ops, "_save", lambda *args, **kw: commits.append(1) or save(*args, **kw))
    before = book.read_bytes()
    out, paid, interest = tx("2026-11-12", -871.37), tx("2026-11-13", -71.37, "LOJA EXEMPLO"), tx("2026-11-14", 1.5, "JUROS")
    apply(book, lines=[pick(paid) | {"category": category_of(book), "section": "regular"}], moves=[pick(out, "account", B), pick(interest, "rendimento")])
    assert len(commits) == 1
    ops.undo(book)
    assert book.read_bytes() == before


T = tx("2026-11-12", -71.37, "LOJA EXEMPLO")
@pytest.mark.parametrize(("account", "body"), [
    (A, {"salaries": [{"year": 2026, "month": 11, "person_index": 0, "amount": 5}]}),
    (A, {"income": {"add": [{"year": 2026, "month": 11, "amount": 5}]}}),
    (A, {"notes": [{"year": 2026, "month": 11, "section": "regular", "category": "Luz", "index": 0, "expected": 1, "note": "x"}]}),
    (A, {"lines": [pick(T) | {"category": None}]}),
    (A, {"lines": [pick(T) | {"category": "Supermercados", "amount": 5}]}),
    (A, {"moves": [pick(T, "account", A)]}), (A, {"moves": [pick(T, "account", "Não existe")]}),
    ("Não existe", {"moves": [pick(T)]}), (A, {"moves": [pick(T), pick(T) | {"year": 2020}]}), (A, {}),
    (None, {"moves": [pick(T)]}), (None, {"moves": [pick(T, "rendimento")]}), (None, {"moves": [pick(T, "main")]}),
])
def test_what_makes_no_sense_is_refused_and_nothing_is_saved(book, account, body):
    before = book.read_bytes()
    with pytest.raises(ops.OpError):
        apply(book, account, **body)
    assert book.read_bytes() == before


# ------------------------------------------------------------------ the same transfer in both statements
@pytest.mark.parametrize("days", [0, 1, 3])
@pytest.mark.parametrize("sign", [1, -1])
def test_a_transfer_already_in_the_main_accounts_statement(book, days, sign):
    main, there = tx("2026-11-12", -871.37 * sign, "TRF PARA POUPANCA"), tx(f"2026-11-{12 + days}", 871.37 * sign, "ENTRADA 991")
    Workbook(book).apply_statement([], moves=[pick(main, "account", A)])
    t = one_of(book, A, there)
    assert (t["status"], t["confidence"]) == ("registada", "baixa" if days else "alta")
    assert read(book, main)["transactions"][0]["confidence"] == "alta"


@pytest.mark.parametrize("days", [0, 2, 3])
@pytest.mark.parametrize("sign", [1, -1])
def test_a_transfer_already_in_the_other_accounts_statement(book, days, sign):
    there, main = tx("2026-11-12", 871.37 * sign, "ENTRADA 991"), tx(f"2026-11-{12 + days}", -871.37 * sign, "TRF MENSAL")
    apply(book, moves=[pick(there, "main")])
    t = read(book, main)["transactions"][0]
    assert (t["status"], t["confidence"], t["match"]["kind"]) == ("registada", "baixa" if days else "alta", "conta")


def test_a_transfer_between_two_accounts_is_in_the_statements_of_both(book):
    apply(book, moves=[pick(tx("2026-11-12", -871.37, "SAIDA 1"), "account", B)])
    assert one_of(book, B, tx("2026-11-14", 871.37, "ENTRADA 2"))["confidence"] == "baixa"
    assert one_of(book, B, tx("2026-11-14", -871.37, "ENTRADA 2"))["status"] == "em_falta"
    assert read(book, tx("2026-11-12", -871.37, "TRF"), tx("2026-11-12", 871.37, "TRF"))["counts"] == {"em_falta": 1, "receita": 1}


def test_too_many_days_apart_is_another_transfer(book):
    apply(book, moves=[pick(tx("2026-11-12", 871.37, "ENTRADA 991"), "main")])
    assert read(book, tx("2026-11-16", -871.37))["transactions"][0]["status"] == "em_falta"


@pytest.mark.parametrize("kind", ["outside", "rendimento"])
def test_only_a_transfer_has_two_days(book, kind):
    """Money from outside, or an income, is in one statement: another day is another movement."""
    apply(book, moves=[pick(tx("2026-11-12", 871.37, "ENTRADA 991"), kind)])
    t = one_of(book, A, tx("2026-11-13", 871.37, "ENTRADA 992"))
    assert t["status"] == "receita"


def test_a_purchase_near_a_transfer_is_not_it(book):
    """In the main account's statement a debit is a transfer only when its text says so."""
    apply(book, moves=[pick(tx("2026-11-12", 871.37, "ENTRADA 991"), "main")])
    assert read(book, tx("2026-11-13", -871.37, "LOJA EXEMPLO"))["transactions"][0]["status"] == "em_falta"
    assert read(book, tx("2026-11-13", -871.37, "TRF MB WAY"))["transactions"][0]["status"] == "em_falta"


def test_the_movement_of_the_day_wins_over_the_one_near(book):
    first, second = tx("2026-11-12", 871.37, "ENTRADA"), tx("2026-11-13", 871.37, "ENTRADA")
    apply(book, moves=[pick(first, "main")])
    r = read_of(book, A, first, second)["transactions"]
    assert [t["status"] for t in r] == ["registada", "receita"]
    assert "already" not in r[1]  # that one is the first of them
    apply(book, moves=[pick(second, "main")])
    assert [t["confidence"] for t in read_of(book, A, first, second)["transactions"]] == ["alta", "alta"]


def test_an_equal_text_some_days_before(book):
    """The same words can be another transfer, of the last days of the statement before: it is said, not decided. When
    this statement covers that day and does not have it, the other bank dated the same transfer that way."""
    apply(book, moves=[pick(tx("2026-10-31", 871.37), "main")])
    t = one_of(book, A, tx("2026-11-02", 871.37))
    assert t["status"] == "receita" and "de 31/10" in t["already"]["text"]
    t = one_of(book, A, tx("2026-11-02", 871.37), period=["2026-10-30", "2026-11-30"])
    assert (t["status"], t["confidence"]) == ("registada", "baixa")
    main = read(book, tx("2026-11-02", -871.37))["transactions"][0]
    assert main["status"] == "em_falta" and "de 31/10" in main["already"]["text"]


def test_a_statement_with_a_single_movement_covers_its_month(book):
    Workbook(book).apply_statement([], moves=[pick(tx("2026-11-12", -871.37, "POUPANCA MENSAL"), "account", A)])
    t = one_of(book, A, tx("2026-11-13", 871.37, "POUPANCA MENSAL"))
    assert (t["status"], t["confidence"]) == ("registada", "baixa")


# ------------------------------------------------------------------ money that is already there, recorded as something else
def link(path, t: dict, here: dict) -> None:
    """«É o mesmo movimento»: the entry gets this account in place of outside."""
    e = t["already"]["entry"]
    ends = {k: here if e[k] == OUT else e[k] for k in ("source", "target")}
    acc.update_entry(path, row=e["row"], expected=e, **{k: e[k] for k in ("type", "year", "month", "amount", "note")} | ends)


@pytest.mark.parametrize("days", [0, 2])
@pytest.mark.parametrize("sign", [1, -1])
def test_a_transfer_saved_as_outside_is_not_added_twice(book, days, sign):
    """The default of another account's statement is outside: the main account's statement says the money is there."""
    before = state(book)
    there, main = tx("2026-11-12", 871.37 * sign, "ENTRADA 991"), tx(f"2026-11-{12 + days}", -871.37 * sign, "TRF PARA POUPANCA")
    apply(book, moves=[pick(there)])
    t = read(book, main)["transactions"][0]
    assert t["status"] == ("em_falta" if sign > 0 else "receita")
    assert f"em «{A}», de 12/11, que {'veio de' if sign > 0 else 'foi para'} fora das contas" in t["already"]["text"]
    link(book, t, MAIN)
    assert changes(book, before) == {A: round(871.37 * sign, 2), "main": round(-871.37 * sign, 2)}
    t = read(book, main)["transactions"][0]
    assert (t["status"], t["confidence"]) == ("registada", "baixa" if days else "alta")
    assert one_of(book, A, there)["confidence"] == "alta"


def test_a_transfer_saved_as_outside_in_the_statement_of_a_third_account(book):
    before = state(book)
    apply(book, B, moves=[pick(tx("2026-11-12", 871.37, "ENTRADA 991"))])
    out = tx("2026-11-11", -871.37, "SAIDA 5")
    t = one_of(book, A, out)
    assert t["already"]["entry"]["target"] == b
    link(book, t, a)
    assert changes(book, before) == {A: -871.37, B: 871.37}
    assert one_of(book, A, out)["status"] == "registada"


def test_one_recorded_movement_is_there_once(book):
    apply(book, moves=[pick(tx("2026-11-12", 871.37, "ENTRADA 991"))])
    same = [tx("2026-11-12", -871.37, "TRF 1"), tx("2026-11-12", -871.37, "TRF 2")]
    assert ["already" in t for t in read(book, *same)["transactions"]] == [True, False]


@pytest.mark.parametrize(("day", "amount", "text"), [
    ("2026-11-14", -871.37, "LOJA EXEMPLO"), ("2026-11-16", -871.37, "TRF"), ("2026-11-12", 871.37, "TRF"), ("2026-11-12", -871.38, "TRF")])
def test_money_from_outside_is_not_any_movement_of_the_main_account(book, day, amount, text):
    apply(book, moves=[pick(tx("2026-11-12", 871.37, "DEPOSITO"))])
    assert "already" not in read(book, tx(day, amount, text))["transactions"][0]


@pytest.mark.parametrize("days", [0, 3])
def test_a_transfer_saved_as_an_expense_or_an_income_is_said_in_the_other_statement(book, days):
    later = f"2026-11-{12 + days}"
    Workbook(book).apply_statement([pick(tx("2026-11-12", -871.37, "ORDEM 1")) | {"category": None}],
                                   income={"add": [{"year": 2026, "month": 11, "amount": 652.11, "note": "ORDEM 2", "date": "2026-11-12"}]})
    t = one_of(book, A, tx(later, 871.37, "ENTRADA 991"))
    assert "uma despesa igual na conta principal, de 12/11" in t["already"]["text"] and "entry" not in t["already"]
    assert "uma receita igual na conta principal, de 12/11" in one_of(book, A, tx(later, -652.11, "SAIDA 5"))["already"]["text"]
    assert "already" not in one_of(book, A, tx("2026-11-20", 871.37, "ENTRADA 991"))


def test_a_purchase_of_the_main_account_is_not_money_that_went_to_another(book):
    Workbook(book).apply_statement([pick(tx("2026-11-12", -871.37, "LOJA EXEMPLO")) | {"category": category_of(book)}])
    assert "already" not in one_of(book, A, tx("2026-11-12", 871.37, "ENTRADA 991"))


# ------------------------------------------------------------------ equal amounts that are not the same money
@pytest.mark.parametrize("turned", [False, True])
@pytest.mark.parametrize("transfer_day", ["2026-11-12", "2026-11-11"])
def test_a_purchase_of_the_same_day_and_amount_is_not_the_transfer(book, transfer_day, turned):
    """The entry has the text of the other bank: the movement that speaks of a transfer is that one."""
    apply(book, moves=[pick(tx("2026-11-12", 871.37, "ENTRADA 991"), "main")])
    shop, sent = tx("2026-11-12", -871.37, "LOJA EXEMPLO"), tx(transfer_day, -871.37, "TRF CONTA 22")
    r = read(book, *([sent, shop] if turned else [shop, sent]))["transactions"]
    assert {t["description"]: t["status"] for t in r} == {"LOJA EXEMPLO": "em_falta", "TRF CONTA 22": "registada"}


def test_a_match_by_the_day_alone_can_be_refused(book):
    apply(book, moves=[pick(tx("2026-11-12", 871.37, "ENTRADA 991"), "main")])
    alone = read(book, tx("2026-11-12", -871.37, "LOJA EXEMPLO"))["transactions"][0]
    assert (alone["status"], alone["loose"]) == ("registada", True)
    assert "loose" not in read(book, tx("2026-11-12", -871.37, "TRF CONTA 22"))["transactions"][0]


def test_an_expense_of_another_account_explains_no_other_debit(book):
    """Neither as a different amount nor in a sum: «Corrigir» would change what the other account paid."""
    cat = category_of(book)
    apply(book, lines=[pick(tx("2026-11-12", -871.37, "LOJA UM")) | {"category": cat}, pick(tx("2026-11-13", -652.11, "LOJA DOIS")) | {"category": cat}])
    r = read(book, tx("2026-11-25", -880, "LOJA TRES"), tx("2026-11-26", -1523.48, "LOJA QUATRO"))
    assert [t["status"] for t in r["transactions"]] == ["em_falta", "em_falta"]
    assert {871.37, 652.11} <= {i["amount"] for i in r["unmatched_items"]}  # still listed as not in this statement


def test_a_purchase_of_the_account_has_one_day(book):
    apply(book, lines=[pick(tx("2026-10-31", -8.5, "RESTAURANTE UM")) | {"category": category_of(book)}])
    assert one_of(book, A, tx("2026-11-02", -8.5, "RESTAURANTE DOIS"))["status"] == "em_falta"


@pytest.mark.parametrize("main", [True, False])
def test_the_numbers_of_a_bank_do_not_make_two_transfers_the_same(book, main):
    """«TRF 1234567 P/ REFORCO» at the end of a month, and another in the first days of the next."""
    first, second = tx("2026-10-31", -871.37, "TRF 1234567 P/ REFORCO"), tx("2026-11-02", -871.37, "TRF 1234599 P/ REFORCO")
    Workbook(book).apply_statement([], moves=[pick(first, "account", B)], account=None if main else A)
    t = read(book, second)["transactions"][0] if main else one_of(book, A, second)
    assert t["status"] == "em_falta" and "de 31/10" in t["already"]["text"]


@pytest.mark.parametrize("main", [True, False])
def test_a_movement_left_out_by_the_period_keeps_its_entry(book, main):
    """The same PDF, imported for October and then for November: the October transfer is in it, not to be recorded."""
    first, second = tx("2026-10-31", -871.37, "TRF REFORCO"), tx("2026-11-02", -871.37, "TRF REFORCO")
    Workbook(book).apply_statement([], moves=[pick(first, "account", B)], account=None if main else A)
    parsed = {"transactions": [second], "period": ["2026-10-15", "2026-11-14"], "assigned_period": {"year": 2026, "month": 11},
              "excluded": [{"date": first["date"], "description": first["description"], "amount": first["amount"], "reason": "outside_period"}]}
    repo = LegacyRepository(XlsxSource(book))
    t = (stmt.reconcile(parsed, repo) if main else stmt.reconcile_account(parsed, repo, A))["transactions"][0]
    assert t["status"] == "em_falta"


def test_across_the_turn_of_the_year(book):
    with today_is(date(2027, 1, 2)):
        apply(book, moves=[pick(tx("2026-12-31", 871.37, "ENTRADA 991"), "main")])
        for t in (read(book, tx("2027-01-01", -871.37, "TRF MENSAL"))["transactions"][0], one_of(book, A, tx("2027-01-02", 871.37, "CREDITO"))):
            assert (t["status"], t["confidence"], t["match"]["year"], t["match"]["month"]) == ("registada", "baixa", 2026, 12)
        assert one_of(book, A, tx("2026-12-31", 871.37, "ENTRADA 991"))["confidence"] == "alta"
        assert read(book, tx("2026-01-01", -871.37))["transactions"][0]["status"] == "em_falta"  # a year before


def test_a_movement_recorded_by_hand_is_a_guess_there(book):
    record(book, 871.37, MAIN, a, note="poupança do mês")
    t = one_of(book, A, tx("2026-11-20", 871.37, "ENTRADA 991"))
    assert (t["status"], t["confidence"]) == ("registada", "baixa")
    assert one_of(book, A, tx("2026-11-20", 871.37, f"TRF DE {B}"))["status"] == "receita"  # the text names another account
    assert one_of(book, A, tx("2026-10-20", 871.37, "ENTRADA 991"))["status"] == "receita"


def test_a_day_that_no_year_has_is_not_a_day(book):
    record(book, 871.37, MAIN, a, note="31/02 ENTRADA")
    assert one_of(book, A, tx("2026-11-20", 871.37, "ENTRADA"))["status"] == "receita"
