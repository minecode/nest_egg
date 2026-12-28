"""#311: the main account's opening balance, read and changed in the app (app/main_account.py).

Invented names and amounts only. "Today" is fixed with formula.TODAY_OVERRIDE, reset in a finally.
"""
from contextlib import contextmanager
from datetime import date

import pytest

from app import accounts, blank_workbook as bw, formula, main_account, people, storage
from app import workbook_ops as ops
from app.repository import LegacyRepository
from app.sources import XlsxSource
from app.workbook_cache import forget, workbook_grids
from tests import fixture_workbook as fixture

TODAY = date(2026, 12, 28)
CONF, SUMMARY = "Configurações", "Sumário"
KEPT = ("Poupança", "Investimento", "Outras contas", "Receita (mensal)", "Despesa total (mensal)", "Balanço (mensal)")


@contextmanager
def today_is(d: date):
    formula.TODAY_OVERRIDE = d
    try:
        yield
    finally:
        formula.TODAY_OVERRIDE = None


def create(path, **over):
    bw.create(path, {"household": "Casa do Teste", "start_year": 2026, "start_month": 12, "opening_available": 800.5,
                     "people": [{"name": "Ana", "net": 1500}],
                     "accounts": [{"name": "Poupança", "type": "Conta poupança", "balance": 1000.1},
                                  {"name": "Corretora", "type": "Investimento", "balance": 400.2},
                                  {"name": "À ordem", "type": "Conta à ordem", "balance": 250.3}]} | over)
    return path


@pytest.fixture
def book(tmp_path):
    with today_is(TODAY):
        path = create(tmp_path / "data.xlsx")
        yield path
    forget(path)


@pytest.fixture
def converted(tmp_path):
    """A workbook of the old kind after the migration script: A2 is `=B2+C2+2000`, four years, no wizard marks."""
    with today_is(TODAY):
        path = fixture.build(tmp_path / "data.xlsx")
        yield path
    forget(path)


def read(path, today=TODAY):
    forget(path)
    values, formulas = workbook_grids(path)
    return main_account.read(ops.Context(values, formulas), LegacyRepository(XlsxSource(path), today=today),
                             accounts.read_accounts(values)["movements"])


def rows(path):
    values, _ = workbook_grids(path, refresh=False)
    head, *body = values[SUMMARY]
    return [dict(zip(head, r)) for r in body if r and r[head.index("Mês")]]


def total(path):
    return workbook_grids(path, refresh=False)[1][CONF][1][0]


def write_raw(path, sheet, ref, content):
    """What someone who edits the file by hand leaves there."""
    def edit(doc, _ctx):
        (doc.set_formula if isinstance(content, str) and content.startswith("=") else doc.set_value)(sheet, ref, content)
    ops._commit(path, edit, make_backup=False)


def assert_moved(before, after, delta):
    """Every month's Disponível and total move by `delta`; the rest of the Sumário stays."""
    assert len(before) == len(after) > 12
    for b, a in zip(before, after):
        for k in ("Disponível", "Total", "Total (sem investimentos)"):
            assert a[k] - b[k] == pytest.approx(delta, abs=1e-6), (b["Mês"], k)
        for k in KEPT:
            assert (a[k] or 0) == pytest.approx(b[k] or 0, abs=1e-6), (b["Mês"], k)


def test_the_app_reads_the_balance_and_the_month_of_the_wizard(book):
    assert read(book) == {"value": 800.5, "year": 2026, "month": 12, "editable": True}


@pytest.mark.parametrize("value, term", [(1234.56, "+1234.56"), (-80.1, "-80.10"), (0, ""), (None, ""), (0.07, "+0.07")])
def test_changing_it_moves_every_month_by_the_difference(book, value, term):
    ops.set_received(book, year=2026, month=12, person_index=0, recebido=True)
    ops.add_expense(book, year=2026, month=12, category="Supermercado", amount=100.25)
    before, profit = rows(book), [r["Lucro (total)"] for r in rows(book)[1:]]
    main_account.set_opening(book, value=value)
    assert_moved(before, rows(book), (value or 0) - 800.5)
    assert [r["Lucro (total)"] for r in rows(book)[1:]] == pytest.approx(profit)  # it is not a gain
    assert total(book) == '=B2+C2+SUMIFS(Contas!$C$2:$C$500,Contas!$F$2:$F$500,"Outras contas")' + term
    assert read(book) == {"value": value or 0, "year": 2026, "month": 12, "editable": True}


def test_the_file_is_the_one_the_wizard_would_have_made(book, tmp_path):
    """Corrected in the app or right from the start: the same formula and the same months."""
    main_account.set_opening(book, value=1300)
    other = create(tmp_path / "outro.xlsx", opening_available=1300)
    assert total(book) == total(other)
    assert [r["Disponível"] for r in rows(book)] == pytest.approx([r["Disponível"] for r in rows(other)])


def test_a_balance_left_empty_in_the_wizard_can_be_set_later(tmp_path):
    with today_is(TODAY):
        path = create(tmp_path / "data.xlsx", opening_available=None)
        assert read(path)["value"] == 0
        main_account.set_opening(path, value=-50)
        assert total(path).endswith('"Outras contas")-50.00') and rows(path)[0]["Disponível"] == pytest.approx(-50)


def test_one_change_is_one_backup_and_desfazer_gives_the_same_bytes_back(book):
    before = book.read_bytes()
    main_account.set_opening(book, value=1200)
    changed = book.read_bytes()
    assert len(storage.list_backups(book)) == 1
    ops.undo(book)
    assert book.read_bytes() == before and read(book)["value"] == 800.5
    ops.redo(book)
    assert book.read_bytes() == changed and read(book)["value"] == 1200


def test_only_the_total_is_written(book):
    """The surgical write: no other formula of the workbook changes."""
    before = workbook_grids(book, refresh=False)[1]
    main_account.set_opening(book, value=1200)
    after = workbook_grids(book, refresh=False)[1]
    changed = [(s, r, c) for s in before for r, row in enumerate(before[s], 1) for c, f in enumerate(row, 1)
               if isinstance(f, str) and f != after[s][r - 1][c - 1]]
    assert changed == [(CONF, 2, 1)]


def test_a_converted_workbook_keeps_its_formula_and_gets_the_new_amount(converted):
    before = rows(converted)
    opening = read(converted)
    assert opening["editable"] and opening["value"] == pytest.approx(before[0]["Disponível"])
    assert (opening["year"], opening["month"]) == (before[1]["Mês"].year, before[1]["Mês"].month)
    assert total(converted) == "=B2+C2+2000"
    main_account.set_opening(converted, value=opening["value"] + 350.25)
    assert total(converted) == "=B2+C2+2350.25"
    assert_moved(before, rows(converted), 350.25)


@pytest.mark.parametrize("content, expected", [
    (5000, 5700),  # a plain number: the difference is added to it
    ("=5000", "=5000+700.00"),
    ("=B2+C2+1000+500", "=B2+C2+1000+1200.00"),
    ("=B2+C2 - 500", "=B2+C2+200.00"),
    ("=B2+C2-700", "=B2+C2"),
    ("=SUM(B2:C2,2000)", "=SUM(B2:C2,2000)+700.00"),
    ("=B2+C2+2*1000", "=B2+C2+2*1000+700.00"),
    ("=B2+C2+2*-5", "=B2+C2+2*-5+700.00"),  # the sign belongs to the product
    ('=B2+C2+2000+N("contado à mão")', '=B2+C2+2000+N("contado à mão")+700.00'),
    ("=B2+C2+1000/3", "=B2+C2+1000/3+700.00"),
    ("=B2+C2+1E+3", "=B2+C2+1E+3+700.00"),  # +3 is the exponent
    ("=B2+C2+1.E+3", "=B2+C2+1.E+3+700.00"),
])
def test_any_sum_can_be_changed(converted, content, expected):
    write_raw(converted, CONF, "A2", content)
    before = rows(converted)
    # the balance itself, not the one rounded to cents: the months must move by exactly 700
    main_account.set_opening(converted, value=round(before[0]["Disponível"] + 700, 2))
    after = total(converted)
    if content == "=B2+C2+1000/3":  # fractions of a cent stay in the rest of the sum; the balance is exact
        assert after.startswith(content + "+") and rows(converted)[0]["Disponível"] == pytest.approx(
            round(before[0]["Disponível"] + 700, 2), abs=1e-5)
        return
    assert after == expected or workbook_grids(converted, refresh=False)[0][CONF][1][0] == expected
    assert_moved(before, rows(converted), 700)


@pytest.mark.parametrize("cells", [
    {"A2": "vinte mil"},  # not a number
    {"A2": '=B2+C2&"0"'},  # a text: the sum would go inside it
    {"A2": "=B2+C2>5"},
    {"A2": "=XPTO(B2)"},  # a function the app can't calculate
    {"A2": 40000, "B2": "=A2/2"},  # the savings would move with it
    {"Disponível": 1234},  # typed by hand: it doesn't come from the total
    {"Total": 21234},
    {"A2": "=SUMPRODUCT(B2:C2)+800"},  # the engine does not have SUMPRODUCT
])
def test_another_shape_is_left_alone(converted, cells):
    head = workbook_grids(converted, refresh=False)[0][SUMMARY][0]
    for ref, content in cells.items():
        if ref in head:
            write_raw(converted, SUMMARY, ops.cell_ref(2, head.index(ref) + 1), content)
        else:
            write_raw(converted, CONF, ref, content)
    before = converted.read_bytes()
    opening = read(converted)
    assert opening is None or opening["editable"] is False
    for value in (4321, 0, None):  # 0 too: what can't be calculated is not 0
        with pytest.raises(ops.OpError) as e:
            main_account.set_opening(converted, value=value)
        assert e.value.code == "cell_not_editable" and "4321" not in str(e.value)
    assert converted.read_bytes() == before and storage.list_backups(converted) == []


@pytest.mark.parametrize("column, content", [("Disponível", 7777), ("Total", 7777), ("Disponível", "=7000+777")])
def test_a_later_month_worked_out_by_hand_is_not_changed_by_halves(converted, column, content):
    """The balance would move only up to that month, and the accumulated profit would drop by the difference."""
    row, head = 16, workbook_grids(converted, refresh=False)[0][SUMMARY][0]
    write_raw(converted, SUMMARY, ops.cell_ref(row, head.index(column) + 1), content)
    before = converted.read_bytes()
    if not isinstance(content, str):  # a number is seen without calculating every month: the page offers no change
        assert read(converted)["editable"] is False
    with pytest.raises(ops.OpError) as e:
        main_account.set_opening(converted, value=1000)
    assert e.value.code == "cell_not_editable"
    assert converted.read_bytes() == before and storage.list_backups(converted) == []


def test_nothing_to_add_still_needs_a_balance_that_comes_from_the_total(converted):
    """The balance asked for is the one of the sum without its last term: the write must still be a real change."""
    head = workbook_grids(converted, refresh=False)[0][SUMMARY][0]
    write_raw(converted, SUMMARY, ops.cell_ref(2, head.index("Disponível") + 1), "=XPTO(1)")
    with pytest.raises(ops.OpError):
        main_account.set_opening(converted, value=0)
    assert total(converted) == "=B2+C2+2000"


def test_changing_it_many_times_leaves_one_term_and_an_exact_balance(book):
    head = total(book).rsplit("+", 1)[0]
    for value in (1e12, -0.01, 33.33, 1e9, 800.5):  # a slip with too many digits can be corrected
        main_account.set_opening(book, value=value)
        assert rows(book)[0]["Disponível"] == pytest.approx(value, abs=1e-3)
    assert total(book) == head + "+800.50" and rows(book)[0]["Disponível"] == pytest.approx(800.5, abs=1e-9)


@pytest.mark.parametrize("value", ["muito", True, float("nan"), float("inf")])
def test_only_a_number_is_accepted(book, value):
    before = book.read_bytes()
    with pytest.raises(ops.OpError) as e:
        main_account.set_opening(book, value=value)
    assert e.value.code == "validation" and e.value.params == {"field": "value", "rule": "not_number"}
    assert book.read_bytes() == before


def test_the_month_is_the_first_one_with_something_in_it(tmp_path):
    with today_is(TODAY):
        path = create(tmp_path / "data.xlsx", start_month=10)
        assert read(path)["month"] == 10
        ops.add_expense(path, year=2026, month=8, category="Supermercado", amount=20)  # typed for an earlier month
        assert read(path)["month"] == 8
        accounts.add_entry(path, type="rendimento", year=2026, month=5, amount=1, target=accounts.account_end("À ordem"))
        assert read(path)["month"] == 5
        accounts.add_entry(path, type="movimento", year=2026, month=3, amount=50, source=accounts.MAIN, target=accounts.account_end("Poupança"))
        assert read(path)["month"] == 3


@pytest.mark.parametrize("start_year, start_month", [(2026, 12), (2026, 10), (2027, 3)])
def test_a_person_added_later_leaves_the_month_as_it_was(tmp_path, start_year, start_month):
    """people.add_person marks every month of the year for the new person, the ones before the start too."""
    with today_is(TODAY):
        path = create(tmp_path / "data.xlsx", start_year=start_year, start_month=start_month)
        people.add_person(path, name="Rui")
        assert read(path) == {"value": 800.5, "year": start_year, "month": start_month, "editable": True}


@pytest.mark.parametrize("today", [date(2026, 12, 31), date(2027, 1, 1)])
def test_the_turn_of_the_year(tmp_path, today):
    """Started in December: the same month and balance on both sides of the new year, and the change reaches 2027."""
    with today_is(date(2026, 12, 31)):
        path = create(tmp_path / "data.xlsx")
    with today_is(today):
        ops.add_expense(path, year=2027, month=1, category="Farmácia", amount=8)
        assert read(path, today) == {"value": 800.5, "year": 2026, "month": 12, "editable": True}
        before = rows(path)
        assert before[13]["Mês"].year == 2027
        main_account.set_opening(path, value=1000)
        assert_moved(before, rows(path), 199.5)


def test_it_joins_a_transaction(book):
    """Two actions in one save: the second reads what the first one wrote."""
    with ops.transaction(book):
        main_account.set_opening(book, value=1000)
        main_account.set_opening(book, value=1100)
    assert len(storage.list_backups(book)) == 1 and read(book)["value"] == 1100
    assert total(book).endswith('"Outras contas")+1100.00')
