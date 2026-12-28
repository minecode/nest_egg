"""Movements between accounts and income, one row each (ADR-0012, #334), on copies of the synthetic workbook."""
import shutil
from contextlib import contextmanager
from datetime import date

import pytest

from app import accounts as acc
from app import formula
from app import savings_rule
from app import workbook_ops as ops
from app.workbook_cache import forget, workbook_grids
from app.xlsx_writer import cell_ref

from tests.fixture_workbook import shared_path

A, B = "Poupanças", "Investimentos"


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


def data(path) -> dict:
    return acc.read_accounts(workbook_grids(path)[0])


def entries(path, *, year=2026, month=None) -> list[dict]:
    return [e for e in acc.entries(data(path)) if e["year"] == year and month in (None, e["month"])]


def new(path, before) -> list[dict]:
    """The entries that were not in `before`."""
    return [e for e in acc.entries(data(path)) if e not in before]


def summary(path, year: int, month: int) -> dict:
    grid = workbook_grids(path)[0][acc.SUMMARY]
    at = next(i for i, h in enumerate(grid[0]) if h == "Mês")
    row = next(r for r in grid[1:] if getattr(r[at], "year", None) == year and r[at].month == month)
    return {str(h): v for h, v in zip(grid[0], row) if h}


def raw(path, cells: dict) -> None:
    """Rows typed by hand (or by an older version), without the app's checks: {(row, column): value}."""
    def edit(doc, ctx):
        for (r, c), v in cells.items():
            doc.set_value(acc.MOVES, cell_ref(r, c), v)
        for r in {r for r, _ in cells}:
            doc.set_formula(acc.MOVES, cell_ref(r, 4), acc._move_bucket_formula(r))
        return {}
    ops._commit(path, edit)


def free_row(path) -> int:
    return max(m["row"] for m in data(path)["movements"]) + 1


def move(path, amount, source, target, *, year=2026, month=11, **more):
    end = lambda e: e if isinstance(e, dict) else acc.account_end(e)  # noqa: E731
    return acc.add_entry(path, type="movimento", year=year, month=month, amount=amount, source=end(source), target=end(target), **more)


def test_the_rows_already_in_the_file_are_shown_as_they_are(book):
    """No conversion: the monthly amounts are entries, and add up to the balances of the account."""
    d = data(book)
    shown = acc.entries(d)
    assert shown and all(e["type"] in ("movimento", "rendimento") for e in shown)
    for name in (A, B):
        total = sum(m["reforco"] + m["rendimento"] for m in d["movements"] if m["account"] == name)
        end = acc.account_end(name)
        moved = sum(e["amount"] * (1 if e["target"] == end else -1) for e in shown if end in (e["source"], e["target"]))
        assert moved == pytest.approx(total, abs=0.005)


def test_a_new_movement_never_touches_the_ones_of_the_same_month(book):
    before = acc.entries(data(book))
    for amount in (10, 20.5):
        move(book, amount, acc.MAIN, A, note=f"Plano {amount}")
    assert [e for e in acc.entries(data(book)) if e in before] == before
    assert [(e["amount"], e["note"]) for e in new(book, before)] == [(10, "Plano 10"), (20.5, "Plano 20.5")]


def test_a_shared_row_keeps_the_other_entry(book):
    """The old grid wrote a reforço and an income in the same row: each one is changed and deleted alone."""
    r = free_row(book)
    raw(book, {(r, 1): 2026, (r, 2): 11, (r, 3): A, (r, 5): 100, (r, 6): 7, (r, 7): "Antigo"})
    before = summary(book, 2026, 11)
    both = [e for e in entries(book, month=11) if e["row"] == r]
    assert [(e["type"], e["amount"]) for e in both] == [("movimento", 100), ("rendimento", 7)]
    acc.update_entry(book, row=r, expected=both[0], type="movimento", year=2026, month=10, amount=60,
                     source=acc.MAIN, target=acc.account_end(A), note="Mudado")
    now = [e for e in acc.entries(data(book)) if e["note"] in ("Antigo", "Mudado")]
    assert [(e["type"], e["month"], e["amount"], e["note"]) for e in now] == [
        ("movimento", 10, 60, "Mudado"), ("rendimento", 11, 7, "Antigo")]
    assert summary(book, 2026, 11)["Disponível"] == pytest.approx(before["Disponível"] + 40)
    acc.delete_entry(book, row=r, expected=both[1])
    assert not [e for e in acc.entries(data(book)) if e["note"] == "Antigo"]
    assert [e["amount"] for e in acc.entries(data(book)) if e["note"] == "Mudado"] == [60]


def test_a_negative_reforco_of_the_old_grid_is_money_back_in_the_main_account(book):
    r = free_row(book)
    raw(book, {(r, 1): 2026, (r, 2): 11, (r, 3): A, (r, 5): -80})
    before = summary(book, 2026, 11)
    e = next(e for e in entries(book, month=11) if e["row"] == r)
    assert (e["amount"], e["source"], e["target"]) == (80, acc.account_end(A), acc.MAIN)
    # saved again as it is, no total moves
    acc.update_entry(book, row=r, expected=e, type="movimento", year=2026, month=11, amount=80, source=e["source"], target=e["target"])
    assert summary(book, 2026, 11) == before


def test_two_equal_transfers_are_two_entries_with_a_pair_each(book):
    before = acc.entries(data(book))
    move(book, 25, A, B)
    move(book, 25, A, B)
    both = new(book, before)
    assert [(e["amount"], e["source"]["name"], e["target"]["name"]) for e in both] == [(25, A, B)] * 2
    acc.delete_entry(book, row=both[0]["row"], expected=both[0])
    left = [m for m in data(book)["movements"] if m["kind"] == "transferencia"]
    assert sorted(m["reforco"] for m in left) == [-25, 25]
    assert len(new(book, before)) == 1


def test_half_a_transfer_is_still_shown_and_can_be_deleted(book):
    """Deleting an account leaves the other half of its transfers: the money did reach the other account."""
    move(book, 25, A, B)
    acc.delete_account(book, name=A)
    e = next(e for e in entries(book, month=11) if e["source"] == acc.account_end(A))
    assert (e["amount"], e["target"]) == (25, acc.account_end(B))
    acc.delete_entry(book, row=e["row"], expected=e)
    assert not [m for m in data(book)["movements"] if m["kind"] == "transferencia"]


@pytest.mark.parametrize("change", [{"amount": 11}, {"month": 10}, {"target": acc.account_end(B)}, {"source": acc.account_end(B)}, {"type": "rendimento"},
                                    {"note": "Outra"}, {"income": "Receitas 26 · Venda"}])
def test_an_entry_that_changed_is_never_edited_nor_deleted(book, change):
    """#106: the row alone does not say that it still holds what the screen shows."""
    before = acc.entries(data(book))
    move(book, 10, acc.MAIN, A)
    e = new(book, before)[0]
    saved = book.read_bytes()
    for run in (lambda x: acc.delete_entry(book, row=e["row"], expected=x),
                lambda x: acc.update_entry(book, row=e["row"], expected=x, type="movimento", year=2026, month=11, amount=1,
                                           source=acc.MAIN, target=acc.account_end(A))):
        with pytest.raises(ops.OpError) as err:
            run(e | change)
        assert err.value.code == "conflict"
    assert book.read_bytes() == saved


def test_a_cash_movement_keeps_what_it_was_linked_to(book):
    r = free_row(book)
    raw(book, {(r, 1): 2026, (r, 2): 11, (r, 3): A, (r, 6): -30, (r, 8): "Levantamento", (r, 9): "Obras"})
    e = next(e for e in entries(book, month=11) if e["row"] == r)
    assert (e["amount"], e["target"]) == (30, acc.OUTSIDE)
    acc.update_entry(book, row=r, expected=e, type="movimento", year=2026, month=11, amount=35, source=e["source"], target=e["target"])
    mv = next(m for m in data(book)["movements"] if m["row"] == r)
    assert (mv["rendimento"], mv["kind"], mv["link"]) == (-35, "levantamento", "Obras")


def test_an_entry_can_change_from_movement_to_income(book):
    before = acc.entries(data(book))
    move(book, 40, A, B)
    e = new(book, before)[0]
    acc.update_entry(book, row=e["row"], expected=e, type="rendimento", year=2026, month=11, amount=-3, target=acc.account_end(B))
    assert [(x["type"], x["amount"], x["source"], x["target"]) for x in new(book, before)] == [("rendimento", -3, None, acc.account_end(B))]
    assert not [m for m in data(book)["movements"] if m["kind"]]


def test_income_can_be_negative_and_moves_only_the_account(book):
    before = summary(book, 2026, 11)
    acc.add_entry(book, type="rendimento", year=2026, month=11, amount=-12.34, target=acc.account_end(B))
    after = summary(book, 2026, 11)
    assert after["Disponível"] == before["Disponível"]
    assert after["Total"] == pytest.approx(before["Total"] - 12.34)


@pytest.mark.parametrize("today", [date(2026, 12, 31), date(2027, 1, 1), date(2027, 12, 31), date(2028, 1, 1)])
def test_a_movement_in_a_year_still_to_come_creates_it(book, today):
    """2028 is not in the file: without the year, the amount would leave the account and reach no month."""
    with today_is(today):
        before = book.read_bytes()
        move(book, 100, acc.MAIN, A, year=2028, month=2, until_month=3)
        jan, mar = summary(book, 2028, 1), summary(book, 2028, 3)
        assert mar["Poupança"] - jan["Poupança"] == pytest.approx(200)
        assert len(entries(book, year=2028)) == 2
        ops.undo(book)
        assert book.read_bytes() == before
    formula.TODAY_OVERRIDE = date(2026, 12, 3)


def test_a_year_the_file_cannot_have_is_refused(book):
    before = book.read_bytes()
    for year in (2020, 2099):
        with pytest.raises(ops.OpError) as e:
            move(book, 1, acc.MAIN, A, year=year)
        assert e.value.code == "year_missing"
    assert book.read_bytes() == before


def test_the_file_never_takes_a_movement_the_totals_would_not_read(book, monkeypatch):
    monkeypatch.setattr(acc, "MAX_ROWS", free_row(book))
    move(book, 1, acc.MAIN, A)
    before = book.read_bytes()
    with pytest.raises(ops.OpError):
        move(book, 1, acc.MAIN, A)
    assert book.read_bytes() == before


def test_the_income_link_of_a_stale_screen_is_never_put_back(book):
    """The link decides whether the Disponível moves: editing only the note on an old screen must not restore it."""
    before = acc.entries(data(book))
    move(book, 50, A, acc.MAIN, income="Receitas 26 · Venda")
    shown = new(book, before)[0]
    acc.update_entry(book, row=shown["row"], expected=shown, type="movimento", year=2026, month=11, amount=50,
                     source=shown["source"], target=shown["target"])  # in another window: not an income after all
    saved = book.read_bytes()
    with pytest.raises(ops.OpError) as e:
        acc.update_entry(book, row=shown["row"], expected=shown, type="movimento", year=2026, month=11, amount=50,
                         source=shown["source"], target=shown["target"], income=shown["income"], note="Nova")
    assert e.value.code == "conflict" and book.read_bytes() == saved


def test_names_typed_another_way_are_the_accounts_own(book):
    r = free_row(book)
    raw(book, {(r, 1): 2026, (r, 2): 11, (r, 3): "poupanças", (r, 5): -5, (r, 8): "Transferência", (r, 9): "→ INVESTIMENTOS"})
    e = next(e for e in entries(book, month=11) if e["row"] == r)
    assert (e["source"], e["target"], e["editable"]) == (acc.account_end(A), acc.account_end(B), True)


def test_a_month_that_does_not_exist_is_not_an_entry(book):
    before = acc.entries(data(book))
    r = free_row(book)
    raw(book, {(r, 1): 2026, (r, 2): 13, (r, 3): A, (r, 5): 5})
    assert acc.entries(data(book)) == before


@pytest.mark.parametrize("cells", [
    {6: -20, 8: "Conta principal"}, {5: 20, 8: "Conta principal"}, {6: 5, 8: "juros"}, {6: 30, 8: "Levantamento"},
    {5: -30, 8: "Receita"}, {5: -30, 8: "Transferência", 9: B},
])
def test_a_row_the_app_never_writes_is_only_deleted(book, cells):
    """Saving it again, even with only a new note, would move a total."""
    start = summary(book, 2026, 11)
    r = free_row(book)
    raw(book, {(r, 1): 2026, (r, 2): 11, (r, 3): A} | {(r, c): v for c, v in cells.items()})
    e = next(e for e in entries(book, month=11) if e["row"] == r)
    assert e["editable"] is False
    saved = book.read_bytes()
    with pytest.raises(ops.OpError) as err:
        acc.update_entry(book, row=r, expected=e, type=e["type"], year=2026, month=11, amount=e["amount"], source=e["source"],
                         target=e["target"], note="Nova")
    assert err.value.code == "cell_not_editable" and book.read_bytes() == saved
    acc.delete_entry(book, row=r, expected=e)
    assert summary(book, 2026, 11) == start


@pytest.mark.parametrize("cells", [{3: A, 5: 77, 7: "Por acabar"}, {8: "Levantamento"}, {7: "Só uma nota"}])
def test_a_half_typed_row_is_never_written_over(book, cells):
    r = free_row(book)
    raw(book, {(r, c): v for c, v in cells.items()})
    before = acc.entries(data(book))
    move(book, 10, acc.MAIN, A)
    assert [(e["row"], e["source"], e["target"]) for e in new(book, before)] == [(r + 1, acc.MAIN, acc.account_end(A))]
    grid = workbook_grids(book)[0][acc.MOVES]
    assert {c: grid[r - 1][c - 1] for c in cells} == cells


def test_the_opening_row_of_the_sumario_is_not_a_month(book):
    """December 2024 is the balance the file starts with: an amount there would reach the account and no total."""
    assert summary(book, 2024, 12)
    before = book.read_bytes()
    with pytest.raises(ops.OpError) as e:
        move(book, 100, acc.MAIN, A, year=2024, month=12)
    assert e.value.code == "year_missing" and book.read_bytes() == before


def test_an_old_automatic_transfer_is_still_one_after_an_edit(book):
    """The projection tells them apart by their note (savings_rule.projection_transfers)."""
    old = next(e for e in acc.entries(data(book)) if e["fixed_note"])
    fired = savings_rule.projection_transfers(workbook_grids(book)[0])
    acc.update_entry(book, row=old["row"], expected=old, type="movimento", year=old["year"], month=old["month"],
                     amount=old["amount"], source=old["source"], target=old["target"], note="Outra nota")
    assert savings_rule.projection_transfers(workbook_grids(book)[0]) == fired
