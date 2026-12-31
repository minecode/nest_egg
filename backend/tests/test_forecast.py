"""The forecast of a month's expenses (#371, #367, #368; ADR-0006 decision 15): app/forecast.py, the Sumário's column
in the calculation the app reads and saves (workbook_calc.AppCalc), and the formulas of new books and new years.
Synthetic books only; "today" is fixed."""
import re
import shutil
from datetime import date

import openpyxl
import pytest

from app import blank_workbook, formula
from app import workbook_ops as ops
from app.analytics import _forecast, analytics
from app.forecast import forecasts, month_index
from app.repository import LegacyRepository, timeline
from app.sources import XlsxSource
from app.workbook_cache import forget, workbook_grids
from app.workbook_calc import AppCalc, WorkbookCalc, forecast_columns
from app.xlsx_writer import cell_ref

from tests.fixture_workbook import shared_path

FORECAST = "Despesa total (prevista mensal)"


def totals(months, now):
    return [round(sum(f["by"].values()), 2) if f else None for f in forecasts([{"x": v} if v else {} for v in months], now)]


# ---------------------------------------------------------------- the rule, on plain numbers

def test_the_forecast_does_not_fall_towards_the_end_of_the_year():
    # a year of 1 000 a month, then 1 January with nothing registered
    assert totals([1000] * 12 + [0] * 12, 12)[12:] == [1000] * 12


def test_the_first_expense_of_a_month_is_not_its_total():
    # 50 registered on 5 January: January and the months to come stay at 1 000
    assert totals([1000] * 12 + [50] + [0] * 11, 12)[12:] == [1000] * 12
    # the month goes over its forecast: from then on it counts with what was spent
    assert totals([1000] * 12 + [2200] + [0] * 2, 12)[12:] == [1000, 1100, 1108.33]


def test_a_month_to_come_with_a_bill_already_registered_keeps_at_least_its_forecast():
    assert totals([1000] * 12 + [0, 0, 300, 0], 12)[12:] == [1000] * 4
    assert totals([1000] * 12 + [0, 0, 2200, 0], 12)[12:] == [1000, 1000, 1000, 1100]


def test_a_closed_month_counts_as_registered_and_an_empty_one_with_its_own_forecast():
    # 600 in a month already closed is its total, below the forecast or not
    assert totals([1000] * 11 + [400, 0], 12)[12] == 950
    # nothing registered in the 6th month: it counts with the mean of the five before it (1 000), not with 0
    assert totals([1000] * 5 + [0] + [1000] * 6 + [0], 12)[12] == 1000
    # a refund larger than the spending is a registered month too
    assert totals([1000] * 3 + [-200, 0], 4)[4] == 700
    assert totals([-200, 1000, 0], 2)[2] == 400


def test_the_months_before_the_first_expense_do_not_count():
    # started in October: November forecasts what October was, not a tenth of it
    assert totals([0] * 9 + [1000, 0, 0], 10) == [None] * 10 + [1000, 1000]
    assert totals([0] * 12, 6) == [None] * 12  # no spending: no forecast


def test_only_the_12_months_before():
    assert totals([9000] + [1000] * 12 + [0], 13)[13] == 1000
    assert forecasts([{"x": 1.0}] * 14, 14)[13]["months"] == 12
    assert forecasts([{"x": 1.0}] * 4, 4)[3]["months"] == 3


def test_the_categories_add_up_to_the_total_also_through_months_that_count_as_forecast():
    months = [{"a": 600.0, "b": 400.0}] * 6 + [{}] + [{"a": 900.0, "c": 300.0}] * 5 + [{"a": 40.0}, {}, {"c": 5000.0}, {}]
    by_total = forecasts([{"x": sum(m.values())} if m else {} for m in months], 12)
    by_category = forecasts(months, 12)
    for t, c in zip(by_total, by_category):
        assert (t is None) == (c is None)
        if t:
            assert sum(c["by"].values()) == pytest.approx(t["by"]["x"])
    assert set(by_category[-1]["by"]) == {"a", "b", "c"}


# ---------------------------------------------------------------- the Sumário the app reads and saves

@pytest.fixture
def at(monkeypatch):
    return lambda *day: monkeypatch.setattr(formula, "TODAY_OVERRIDE", date(*day))


def new_book(tmp_path, at, start=(2025, 1), until=(2026, 12), amount=1000.0):
    """A book of the start wizard with the same spending every month from `start` to `until`."""
    path = tmp_path / "data.xlsx"
    at(*start, 1)
    blank_workbook.create(path, {"household": "Casa Exemplo", "start_year": start[0], "start_month": start[1],
                                 "people": [{"name": "Ana", "net": 1500}], "accounts": [], "opening": 5000})
    at(*until, 28)
    a, b = start[0] * 12 + start[1] - 1, until[0] * 12 + until[1] - 1
    ops.add_expenses(path, [{"year": i // 12, "month": i % 12 + 1, "category": "Supermercado", "amount": amount} for i in range(a, b + 1)])
    return path


def as_made_before(path):
    """The formulas the wizard wrote before #368: the mean of the first year from January on, whatever the start."""
    def edit(doc, ctx):
        sheet, _, spent, col = forecast_columns(ctx.values)
        for r in range(4, 15):  # February to December
            k = cell_ref(r, spent)
            doc.set_formula(sheet, cell_ref(r, col), f"=IF({k}>0,{k},AVERAGE({cell_ref(3, spent)}:{cell_ref(r - 1, spent)}))")
    ops._commit(path, edit)


def as_converted(path, own_month=True):
    """The formulas of a converted Google Sheets book whose planned amount is the forecast: a month without regular
    expenses shows it as spending. `own_month`: the usual forecast, IF(K>0,K,AVERAGE(…)); else the mean alone."""
    def edit(doc, ctx):
        sheet, _, spent, col = forecast_columns(ctx.values)
        regular = [str(v) for v in ctx.values[sheet][0]].index("Despesa (mensal)") + 1
        for r in range(3, ctx.max_row(sheet) + 1):
            f = ctx.cell(sheet, r, regular, formulas=True)[1:]
            doc.set_formula(sheet, cell_ref(r, regular), f"=IF({f}=0,{cell_ref(r, col)},{f})")
            if r > 3 and not own_month:
                doc.set_formula(sheet, cell_ref(r, col), f"=AVERAGE({cell_ref(max(3, r - 12), spent)}:{cell_ref(r - 1, spent)})")
    ops._commit(path, edit)


def rows(path, day):
    return {(r["year"], r["month"]): r for r in timeline(LegacyRepository(XlsxSource(path), today=date(*day)).summary_sheet(), date(*day))["rows"]}


def forecast_formulas(path) -> dict[tuple[int, int], str]:
    ws = openpyxl.load_workbook(path)["Sumário"]
    head = [c.value for c in ws[1]]
    m, f = head.index("Mês") + 1, head.index(FORECAST) + 1
    return {(ws.cell(r, m).value.year, ws.cell(r, m).value.month): ws.cell(r, f).value for r in range(3, ws.max_row + 1)}


def test_a_year_of_steady_spending_is_forecast_whole(tmp_path, at):
    """The case of #371: on 5 January, with the first expense of the year, the year was forecast at about 60 %."""
    path = new_book(tmp_path, at)
    at(2027, 1, 5)
    ops.add_expense(path, year=2027, month=1, category="Supermercado", amount=50)
    forget(path)  # as saved, and as read again
    for _ in range(2):
        got = rows(path, (2027, 1, 5))
        assert [got[2027, m]["expenses_forecast"] for m in range(1, 13)] == [1000] * 12
        # the balances to come take 1 000 a month: 1 500 of net salary comes in
        assert got[2027, 12]["available"] - got[2027, 1]["available"] == pytest.approx(11 * 500)
    # in the file too: any program that reads it without calculating sees the numbers of the app
    values, _ = workbook_grids(path, refresh=False)
    _, _, _, col = forecast_columns(values)
    assert [round(r[col - 1], 2) for r in values["Sumário"][-12:]] == [1000] * 12


def today_kept(path, day):
    """The closed months and today's balances are the ones of the formulas alone; returns how many forecasts of the months
    to come are not."""
    values, formulas = workbook_grids(path)
    plain, shown = WorkbookCalc(values, formulas), AppCalc(values, formulas)
    sheet, month, _, forecast = forecast_columns(values)
    head = [str(v) for v in values[sheet][0]]
    same = changed = 0
    for r in range(2, len(values[sheet]) + 1):
        d = values[sheet][r - 1][month - 1]
        for c in range(1, len(head) + 1):
            a, b = plain.value(sheet, r, c), shown.value(sheet, r, c)
            if (d.year, d.month) < day or (d.year, d.month) == day and head[c - 1] in ("Disponível", "Total", "Balanço (mensal)"):
                assert a == b, (d, head[c - 1])
                same += 1
            elif c == forecast and a != pytest.approx(b, abs=0.01):
                changed += 1
    assert same > 200
    return changed


@pytest.mark.parametrize("day", [(2026, 12, 15), (2027, 1, 2)], ids=["with expenses", "nothing registered yet"])
def test_the_available_of_today_stays_and_so_do_the_closed_months(tmp_path, at, day):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    at(*day)
    assert today_kept(path, day[:2]) >= 10
    forget(path)


def test_the_available_does_not_move_when_a_month_without_expenses_closes(tmp_path, at):
    """A book of the wizard before #368, started in October and with nothing in December: December's own forecast is right
    (1 000 €), but the balance of today stays the one of its formula, the one it has once the month is closed."""
    path = new_book(tmp_path, at, start=(2026, 10), until=(2026, 11))
    as_made_before(path)
    seen = []
    for day in ((2026, 12, 1), (2026, 12, 31), (2027, 1, 1)):
        at(*day)
        got = rows(path, day)[2026, 12]
        seen.append(got["available"])
        assert got["expenses_forecast"] == (1000 if day[0] == 2026 else pytest.approx(2000 / 11, abs=0.01))
        assert day[0] == 2027 or today_kept(path, (2026, 12)) == 1  # December's own
    assert seen[0] == seen[1] == seen[2]


def test_a_bill_registered_ahead_does_not_make_its_month_the_bill_alone(tmp_path, at):
    """The balances to come count at least the forecast, as the pages do: ten euros a month registered ahead do not add
    990 € a month to the Disponível of December."""
    path = new_book(tmp_path, at)
    at(2027, 1, 5)
    ops.add_expense(path, year=2027, month=1, category="Supermercado", amount=1000)
    before = rows(path, (2027, 1, 5))
    ops.add_expenses(path, [{"year": 2027, "month": m, "category": "Supermercado", "amount": 10} for m in range(2, 13)])
    after = rows(path, (2027, 1, 5))
    assert [after[2027, m]["expenses"] for m in range(1, 13)] == [1000] + [10] * 11
    for k in before:
        assert [after[k][c] for c in ("balance", "available", "total")] == [before[k][c] for c in ("balance", "available", "total")], k
    # above the forecast it counts whole, and in the months after it too (the forecast rises)
    ops.add_expense(path, year=2027, month=3, category="Supermercado", amount=2190)
    got = rows(path, (2027, 1, 5))
    assert [got[2027, m]["balance"] for m in (2, 3, 4)] == [500, 1500 - 2200, 1500 - 1100]
    # what is left of the month once it is closed is what was registered
    at(2027, 3, 1)
    assert rows(path, (2027, 3, 1))[2027, 2]["balance"] == -10  # its salary was not received
    # and in the file, for whatever reads it without calculating
    ops.add_expense(path, year=2027, month=1, category="Supermercado", amount=1)
    forget(path)
    values, _ = workbook_grids(path, refresh=False)
    col = [str(v) for v in values["Sumário"][0]].index("Balanço (mensal)")
    assert [round(r[col], 2) for r in values["Sumário"][-11:-9]] == [-10, -2200]


@pytest.mark.parametrize("own_month", [True, False], ids=["the usual formula", "a mean without the month itself"])
def test_a_converted_book_where_a_month_without_expenses_shows_its_forecast(tmp_path, at, own_month):
    """The migration of a Google Sheets book writes «Despesa (mensal)» as IF(total=0, the planned amount, total): what
    is only a forecast must not count as registered, nor depend on what the file had before."""
    path = new_book(tmp_path, at)
    at(2027, 1, 5)
    ops.add_expense(path, year=2027, month=1, category="Supermercado", amount=50)
    as_converted(path, own_month)

    def check(day, left, first, last):
        got = rows(path, day)
        page = analytics(LegacyRepository(XlsxSource(path), today=date(*day)), date(*day))["forecast"]
        page = {(f["year"], f["month"]): f["total"] for f in page}
        for m in range(day[1] + 1, 13):
            assert got[2027, m]["expenses_forecast"] == pytest.approx(page[2027, m], abs=0.011), m
            assert got[2027, m]["expenses"] == got[2027, m]["expenses_forecast"]
            assert got[2027, m]["balance"] == pytest.approx(1500 - page[2027, m], abs=0.011)
        assert [round(page[2027, m]) for m in (day[1] + 1, 12)] == [first, last]
        assert got[2027, day[1]]["balance"] == left
        return {k: r for k, r in got.items() if k > day[:2]}
    check((2027, 1, 5), -50, 1000, 1000)  # January's salary is still to be received
    at(2027, 3, 2)
    ops.add_expenses(path, [{"year": 2027, "month": m, "category": "Supermercado", "amount": a} for m, a in ((1, 350), (2, 700), (3, 100))])
    first = check((2027, 3, 2), -100, 919, 846)
    ops.set_event(path, year=2027, month=5, text="Nada muda")
    again = check((2027, 3, 2), -100, 919, 846)
    assert [{k: v for k, v in r.items() if k != "event"} for r in again.values()] == [{k: v for k, v in r.items() if k != "event"} for r in first.values()]


def test_books_that_already_exist_are_right_without_being_converted(tmp_path, at):
    """A read writes nothing, and a write leaves the forecast's formulas as they were (ADR-0007)."""
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    before, formulas = path.read_bytes(), forecast_formulas(path)
    at(2027, 1, 2)
    got = rows(path, (2027, 1, 2))
    assert path.read_bytes() == before
    year = [got[2027, m]["expenses_forecast"] for m in range(1, 13)]
    assert min(year) > 0.9 * max(year)
    ops.add_expense(path, year=2027, month=1, category="Supermercados", amount=5)
    assert forecast_formulas(path) == formulas
    forget(path)


def test_someone_who_starts_in_october(tmp_path, at):
    """#368: November was forecast at a tenth of October."""
    path = new_book(tmp_path, at, start=(2026, 10), until=(2026, 10))
    at(2026, 11, 2)
    got = rows(path, (2026, 11, 2))
    assert [got[2026, m]["expenses_forecast"] for m in (9, 10, 11, 12)] == [0, 1000, 1000, 1000]
    answer = analytics(LegacyRepository(XlsxSource(path), today=date(2026, 11, 2)), date(2026, 11, 2))["forecast"]
    assert (answer[0]["year"], answer[0]["month"], answer[0]["months"]) == (2026, 11, 1)
    assert answer[0]["by_category"] == {"regular|Supermercado": 1000}


def test_no_spending_no_forecast(tmp_path, at):
    path = tmp_path / "data.xlsx"
    at(2026, 12, 20)
    blank_workbook.create(path, {"household": "Casa Exemplo", "start_year": 2026, "start_month": 12,
                                 "people": [{"name": "Ana", "net": 1500}], "accounts": [], "opening": 5000})
    assert analytics(LegacyRepository(XlsxSource(path), today=date(2026, 12, 20)), date(2026, 12, 20))["forecast"] == []
    assert rows(path, (2026, 12, 20))[2026, 12]["expenses_forecast"] == 0


def test_a_mean_that_is_not_an_expense_is_no_forecast():
    """Only a refund so far, or spending that a refund cancels: the pages say «Sem previsão», never 0 € or less."""
    day, jan = date(2026, 3, 1), month_index(2026, 1)
    assert _forecast({jan: {"x": -50.0}}, day) == []
    assert [(f["month"], f["total"]) for f in _forecast({jan: {"x": 50.0}, jan + 1: {"x": -50.0}}, day)] == [(2, 50.0)]


@pytest.mark.parametrize("own_month", [True, False], ids=["the usual formula", "a mean without the month itself"])
def test_the_available_of_today_in_a_converted_book_with_nothing_registered_this_month(tmp_path, at, own_month):
    """Its month takes the forecast, as its formulas do: the same on the first day, on the last one, after a save and
    once the month is closed."""
    path = new_book(tmp_path, at)
    at(2027, 1, 2)
    ops.add_expense(path, year=2027, month=6, category="Supermercado", amount=10)  # the year exists, January is empty
    as_converted(path, own_month)
    december = rows(path, (2027, 1, 2))[2026, 12]["available"]
    for day in ((2027, 1, 2), (2027, 1, 31), (2027, 2, 1)):
        at(*day)
        assert rows(path, day)[2027, 1]["available"] == december - 1000, day
        ops.set_event(path, year=2027, month=5, text=f"dia {day[2]}")
        assert rows(path, day)[2027, 1]["available"] == december - 1000, day


@pytest.mark.parametrize("formula_of_the_month", ["={G}-MAX({H},{K})", "={G}-{H}", "={G}-{K}"])
def test_a_balance_formula_of_the_user_counts_the_forecast_once(tmp_path, at, formula_of_the_month):
    path = new_book(tmp_path, at)
    at(2027, 1, 5)
    ops.add_expense(path, year=2027, month=3, category="Supermercado", amount=300)

    def edit(doc, ctx):
        sheet, _, spent, col = forecast_columns(ctx.values)
        head = [str(v) for v in ctx.values[sheet][0]]
        r = ctx.max_row(sheet) - 9  # March
        cells = {"G": cell_ref(r, head.index("Receita (mensal)") + 1), "H": cell_ref(r, col), "K": cell_ref(r, spent)}
        doc.set_formula(sheet, cell_ref(r, head.index("Balanço (mensal)") + 1), formula_of_the_month.format(**cells))
    ops._commit(path, edit)
    got = rows(path, (2027, 1, 5))
    assert got[2027, 3]["expenses"] == 300 and got[2027, 3]["balance"] == 500


def test_only_a_refund_so_far_does_not_add_money_to_the_months_to_come(tmp_path, at):
    path = new_book(tmp_path, at, start=(2026, 9), until=(2026, 9), amount=-80)
    at(2026, 10, 2)
    got = rows(path, (2026, 10, 2))
    assert [got[2026, m]["expenses_forecast"] for m in (10, 11, 12)] == [0, 0, 0]
    assert [got[2026, m]["balance"] for m in (11, 12)] == [1500, 1500]


def test_the_forecast_moves_on_when_the_month_changes(tmp_path, at):
    """Read again without a write: 100 € registered in December count as December's total once it is closed."""
    path = new_book(tmp_path, at, until=(2026, 11))
    at(2026, 12, 30)
    ops.add_expense(path, year=2026, month=12, category="Supermercado", amount=100)
    ops.add_expense(path, year=2027, month=2, category="Supermercado", amount=1)
    assert rows(path, (2026, 12, 30))[2027, 1]["expenses_forecast"] == 1000
    at(2027, 1, 1)
    assert rows(path, (2027, 1, 1))[2027, 1]["expenses_forecast"] == 925


def test_a_forecast_typed_by_hand_stays_and_a_sumario_out_of_order_keeps_its_formulas(tmp_path, at):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    at(2027, 1, 2)
    values, formulas = ({n: [list(r) for r in g[n]] for n in g.keys()} for g in workbook_grids(path))
    sheet, month, _, col = forecast_columns(values)
    last = len(values[sheet])
    formulas[sheet][last - 1][col - 1] = values[sheet][last - 1][col - 1] = 777
    calc = AppCalc(values, formulas)
    assert calc.value(sheet, last, col) == 777
    assert calc.value(sheet, last - 1, col) > 0
    # with 10 € registered in that month, its balance takes the 777 €; a balance typed by hand stays too
    head = [str(v) for v in values[sheet][0]]
    spent, income, balance = (head.index(h) + 1 for h in ("Despesa total (mensal)", "Receita (mensal)", "Balanço (mensal)"))
    regular = head.index("Despesa (mensal)") + 1
    for c in (regular, spent):
        formulas[sheet][last - 1][c - 1] = values[sheet][last - 1][c - 1] = 10
    calc = AppCalc(values, formulas)
    assert calc.value(sheet, last, balance) == calc.value(sheet, last, income) - 777
    formulas[sheet][last - 1][balance - 1] = values[sheet][last - 1][balance - 1] = 123
    assert AppCalc(values, formulas).value(sheet, last, balance) == 123

    values[sheet][5][month - 1], values[sheet][6][month - 1] = values[sheet][6][month - 1], values[sheet][5][month - 1]
    plain, shown = WorkbookCalc(values, formulas), AppCalc(values, formulas)
    assert [shown.value(sheet, r, col) for r in range(3, last)] == [plain.value(sheet, r, col) for r in range(3, last)]
    values[sheet][0][col - 1] = "Outra coisa"
    assert forecast_columns(values) is None and AppCalc(values, formulas).value(sheet, last, col) == 777
    forget(path)


# ---------------------------------------------------------------- the formulas of new books and new years

def windows(path) -> dict[tuple[int, int], tuple[tuple[int, int], tuple[int, int]] | None]:
    """{month: (first, last) month its formula averages}"""
    ws = openpyxl.load_workbook(path)["Sumário"]
    m = [c.value for c in ws[1]].index("Mês") + 1
    of = lambda r: (ws.cell(int(r), m).value.year, ws.cell(int(r), m).value.month)
    found = {k: re.search(r"AVERAGE\([A-Z]+(\d+):[A-Z]+(\d+)\)", f) for k, f in forecast_formulas(path).items()}
    return {k: (of(x[1]), of(x[2])) if x else None for k, x in found.items()}


def before(k, n):
    i = k[0] * 12 + k[1] - 1 - n
    return i // 12, i % 12 + 1


def test_a_new_year_averages_12_months_not_as_many_as_december(tmp_path, at):
    """#367: December of the first year averages 11 months, and every year after it copied that."""
    path = new_book(tmp_path, at, start=(2025, 1), until=(2025, 12))
    at(2026, 1, 3)
    ops.add_expense(path, year=2027, month=1, category="Supermercado", amount=5)  # two years in one commit
    w = windows(path)
    assert w[2025, 12] == ((2025, 1), (2025, 11))
    for k in [(y, m) for y in (2026, 2027) for m in range(1, 13)]:
        assert w[k] == (before(k, 12), before(k, 1)), k


@pytest.mark.parametrize("start", [6, 12])
def test_the_formulas_leave_out_the_months_before_the_start(tmp_path, at, start):
    path = new_book(tmp_path, at, start=(2026, start), until=(2026, 12))
    at(2027, 1, 3)
    ops.add_expense(path, year=2027, month=2, category="Supermercado", amount=5)
    w = windows(path)
    for k in [(2026, m) for m in range(start + 1, 13)] + [(2027, m) for m in range(1, 13)]:
        assert w[k] == (max(before(k, 12), (2026, start)), before(k, 1)), k


def test_a_new_year_of_a_book_made_before_leaves_out_the_months_before_the_start(tmp_path, at):
    """The books of the wizard before #368 average the months of the first year from January, at 0."""
    path = new_book(tmp_path, at, start=(2026, 10), until=(2026, 12))
    as_made_before(path)
    assert windows(path)[2026, 12] == ((2026, 1), (2026, 11))
    at(2027, 1, 3)
    ops.add_expense(path, year=2027, month=1, category="Supermercado", amount=5)
    w = windows(path)
    assert w[2027, 1] == ((2026, 10), (2026, 12))
    assert w[2027, 10] == ((2026, 10), (2027, 9))
    assert w[2027, 12] == ((2026, 12), (2027, 11))


def test_a_forecast_formula_of_another_shape_is_copied_as_it_is(tmp_path, at):
    path = new_book(tmp_path, at, start=(2026, 1), until=(2026, 12))

    def edit(doc, ctx):
        sheet, _, spent, col = forecast_columns(ctx.values)
        doc.set_formula(sheet, cell_ref(14, col), f"={cell_ref(13, spent)}*1.1")
    ops._commit(path, edit)
    at(2027, 1, 3)
    ops.add_expense(path, year=2027, month=1, category="Supermercado", amount=5)
    f = forecast_formulas(path)
    assert re.fullmatch(r"=[A-Z]+14\*1\.1", f[2027, 1]) and re.fullmatch(r"=[A-Z]+25\*1\.1", f[2027, 12])
