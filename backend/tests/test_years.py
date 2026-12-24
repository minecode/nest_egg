"""P0-2 (#49): the years the app shows and the year created by the first write into it (app/years.py).

Synthetic workbook only (years 2025–2027). "Today" is fixed with formula.TODAY_OVERRIDE, reset in a finally.
"""
import re
import shutil
import zipfile
from contextlib import contextmanager
from datetime import date, datetime

import pytest

from app import app_settings, formula, years
from app import workbook_ops as ops
from app.repository import LegacyRepository, build_summary
from app.sources import XlsxSource
from app.workbook_cache import forget, workbook_grids

from tests.fixture_workbook import CHARTS, shared_path

DEC_31_2027 = date(2027, 12, 31)
JAN_01_2028 = date(2028, 1, 1)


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
    yield path
    forget(path)


def grids(path):
    forget(path)
    return workbook_grids(path, refresh=False)


def repo(path, today):
    forget(path)
    return LegacyRepository(XlsxSource(path), today=today)


# ------------------------------------------------------------------ which years

@pytest.mark.parametrize("today, horizon, shown", [
    (date(2026, 6, 1), 10, list(range(2025, 2037))),
    (date(2026, 6, 1), 0, [2025, 2026]),                  # 2027 is in the file but after the horizon: hidden
    (date(2026, 6, 1), 1, [2025, 2026, 2027]),
    (date(2030, 1, 1), 2, [2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032]),
])
def test_visible_years(today, horizon, shown):
    names = ["Despesas 25", "Receitas 25", "Despesas 26", "Receitas 26", "Despesas 27", "Sumário"]
    assert years.visible(names, today, horizon) == shown


def test_visible_years_of_a_file_without_years_is_empty():
    assert years.visible(["Sumário"], date(2026, 1, 1), 10) == []


@pytest.mark.parametrize("raw, clean", [(10, 10), (0, 0), (50, 50), (51, 10), (-1, 10), (2.5, 10), (3.0, 3),
                                        ("5", 10), (True, 10), (None, 10)])
def test_horizon_from_a_hand_edited_value_is_always_usable(raw, clean):
    assert years.clean_horizon(raw) == clean


def test_horizon_is_a_setting_of_the_workbook(book):
    assert years.horizon(grids(book)[0]) == years.DEFAULT_HORIZON
    app_settings.write(book, year_horizon=3)
    assert years.horizon(grids(book)[0]) == 3


# ------------------------------------------------------------------ creating a year

def _new_year(book, today=JAN_01_2028, year=2028, **kw):
    with today_is(today):
        return ops.add_expense(book, year=year, month=kw.get("month", 1), category="Supermercados",
                               amount=kw.get("amount", 10))


def test_the_new_year_is_a_copy_of_the_last_one_with_nothing_in_it(book):
    _new_year(book)
    values, formulas = grids(book)
    names = list(values)
    # each new tab right after the same tab of the year before
    assert names.index("Despesas 28") == names.index("Despesas 27") + 1
    assert names.index("Receitas 28") == names.index("Receitas 27") + 1
    d27, d28 = formulas["Despesas 27"], formulas["Despesas 28"]
    assert [r[0] if r else None for r in d28[:18]] == [r[0] if r else None for r in d27[:18]]  # same rows
    assert values["Despesas 28"][2][1] == 10  # the expense written
    for r in range(3, 15):
        row = values["Despesas 28"][r - 1]
        if len(row) > 2:  # a category (groups have no numbers)
            assert row[2:13] == [0] * 11
    assert len(values["Despesas 28"]) == 18  # the extraordinary categories of 2027 are not copied
    assert values["Despesas 28"][16][0] == "Total" and values["Despesas 28"][17][0] == "Despesas temporárias"


def test_the_new_year_keeps_the_charts_and_reads_without_warnings(book):
    _new_year(book)
    with zipfile.ZipFile(book) as z:
        assert sum("charts/" in n for n in z.namelist()) == CHARTS
    with today_is(JAN_01_2028):  # TODAY() in the Total is recalculated on read: the same day as the reader's
        r = repo(book, JAN_01_2028)
        s = build_summary(2028, r.income(2028), r.expenses(2028), r.summary_sheet(), r.today)
    assert s["warnings"] == []
    assert s["months"][0]["expenses_regular"] == pytest.approx(10)


def test_salaries_of_the_new_year_are_decembers_without_its_extras_and_not_received(book):
    with today_is(DEC_31_2027):
        ops.set_salary_extras(book, year=2027, month=12, person_index=0, extras=[{"amount": 900, "note": "Subsídio de Natal"}])
    values, formulas = grids(book)
    december = values["Receitas 27"][6][23]  # X7: Ana, December
    _new_year(book)
    values, formulas = grids(book)
    r28 = values["Receitas 28"]
    assert r28[6][1:25] == [round(december - 900, 2), values["Receitas 27"][6][24]] * 12
    assert r28[8][1:25] == ["n"] * 24
    assert r28[9][1:25:2] == [0] * 12
    assert all(v is None for v in r28[1][1:25])  # the gross rows of an older workbook stay empty (ADR-0009)
    # the Total counts «n» only up to today, for this year's months
    assert 'DATE(2028,3,1)<=TODAY()' in formulas["Receitas 28"][10][5]


def test_the_summary_continues_month_by_month_into_the_new_year(book):
    _new_year(book)
    values, formulas = grids(book)
    sumario = values["Sumário"]
    head = sumario[0]
    col = {h: i for i, h in enumerate(head)}
    rows = [r for r in sumario[1:] if isinstance(r[col["Mês"]], datetime)]
    assert [(r[col["Mês"]].year, r[col["Mês"]].month) for r in rows[-12:]] == [(2028, m) for m in range(1, 13)]
    jan = len(sumario) - 11  # 1-based row of January 2028
    f = formulas["Sumário"][jan - 1]
    assert f[col["Receita (mensal)"]] == "='Receitas 28'!B11"
    assert f[col["Despesa (mensal)"]] == "='Despesas 28'!B17"
    assert f[col["Despesa temporária (mensal)"]] == "=SUM('Despesas 28'!B19:B77)"
    assert f[col["Disponível"]].startswith(f"=U{jan - 1}+M{jan}")  # chains from December 2027
    assert formulas["Sumário"][jan + 10][col["Despesa (mensal)"]] == "='Despesas 28'!M17"
    assert sumario[jan - 1][col["Eventos"]] == "-"


def test_writing_further_ahead_creates_the_years_in_between(book):
    _new_year(book, today=JAN_01_2028, year=2030)
    with today_is(JAN_01_2028):
        r = repo(book, JAN_01_2028)
        assert r.years() == [2025, 2026, 2027, 2028, 2029, 2030]
        s = build_summary(2030, r.income(2030), r.expenses(2030), r.summary_sheet(), r.today)
    assert s["warnings"] == []


def test_the_horizon_limits_what_a_write_creates(book):
    app_settings.write(book, year_horizon=1)
    before = book.read_bytes()
    with pytest.raises(ops.OpError) as e:
        _new_year(book, today=JAN_01_2028, year=2030)
    assert e.value.code == "year_missing"
    assert book.read_bytes() == before
    _new_year(book, today=JAN_01_2028, year=2029)


def test_one_transaction_creates_the_year_once_and_sees_it(book):
    with today_is(JAN_01_2028):
        with ops.transaction(book):
            ops.add_expense(book, year=2028, month=1, category="Supermercados", amount=10)
            ops.add_expense(book, year=2028, month=1, category="Supermercados", amount=5)
            ops.set_event(book, year=2028, month=2, text="Mudança")
            ops.add_other_income(book, year=2028, month=3, amount=7)
    values, formulas = grids(book)
    assert [n for n in values if n.endswith("28")] == ["Receitas 28", "Despesas 28"]
    assert formulas["Despesas 28"][2][1] == "=SUM(10,5)"
    assert len(list((book.parent / "backups").glob("*.xlsx"))) == 1


def test_a_salary_from_a_new_year_on_creates_it_first(book):
    with today_is(JAN_01_2028):
        ops.set_salary(book, year=2028, month=6, person_index=1, net=2000, scope="a_partir")
    values, _ = grids(book)
    assert values["Receitas 28"][6][12] == 2000 and values["Receitas 28"][6][24] == 2000  # Bruno, Jun and Dec


def test_a_failed_write_into_a_new_year_leaves_the_file_as_it_was(book):
    before = book.read_bytes()
    with today_is(JAN_01_2028):
        with pytest.raises(ops.OpError):
            ops.add_expense(book, year=2028, month=1, category="Não existe", amount=10)
    assert book.read_bytes() == before


def test_copy_sheet_leaves_out_what_hangs_off_the_source(book):
    from app.xlsx_writer import XlsxDoc
    doc = XlsxDoc(book)
    assert "<drawing" in doc.text(doc.sheet_part("Despesas 26"))  # the fixture's bar chart
    doc.copy_sheet("Despesas 26", "Cópia")
    xml = doc.text(doc.sheet_part("Cópia"))
    assert "<drawing" not in xml and "r:id=" not in xml
    names = doc.sheet_names()
    assert names.index("Cópia") == names.index("Despesas 26") + 1
    doc.save(book)
    import openpyxl
    wb = openpyxl.load_workbook(book)
    assert wb["Cópia"]["A3"].value == wb["Despesas 26"]["A3"].value


def test_reading_a_year_still_to_come_writes_nothing(book):
    before = book.read_bytes()
    r = repo(book, JAN_01_2028)
    assert r.income(2028) is None and r.expenses(2028) is None
    s = build_summary(2028, None, None, r.summary_sheet(), r.today)
    assert all(m["expenses_regular"] == 0 for m in s["months"])
    assert book.read_bytes() == before


def test_a_year_read_before_it_exists_reads_like_the_year_its_first_write_creates(book):
    with today_is(DEC_31_2027):
        ops.set_salary_extras(book, year=2027, month=12, person_index=1, extras=[{"amount": 300, "note": "Prémio"}])
    with today_is(JAN_01_2028):
        r = repo(book, JAN_01_2028)
        assert years.still_to_come(r.tab_names(), 2028, JAN_01_2028, 10)
        before_inc, before_exp = years.empty_income(r, 2028), years.empty_expenses(r, 2028)
        ops.set_event(book, year=2028, month=1, text="-")  # a write that creates the year and changes nothing in it
        r = repo(book, JAN_01_2028)
        inc, exp = r.income(2028), r.expenses(2028)
    assert [(s.month, s.person, s.liquido, s.recebido) for s in before_inc.payslips] == \
        [(s.month, s.person, s.liquido, s.recebido) for s in inc.payslips]
    assert before_exp.categories == exp.categories and exp.lines == []
    assert (before_inc.tab, before_exp.tab) == (inc.tab, exp.tab)


# ------------------------------------------------------------------ review of #49: regressions

def _rows(book, sheet="Sumário"):
    from app.xlsx_writer import XlsxDoc
    part = XlsxDoc(book).sheet_part(sheet)
    with zipfile.ZipFile(book) as z:
        xml = z.read(part).decode()
    return [int(n) for n in re.findall(r'<row r="(\d+)"', xml)], xml


def test_rows_with_formatting_only_after_december_are_reused_not_repeated(book):
    """Excel and Sheets save empty rows that only carry a format: the new months take their place, never a
    second <row> with the same number (Excel would "repair" the file and drop rows)."""
    from app.xlsx_writer import XlsxDoc
    doc = XlsxDoc(book)
    part = doc.sheet_part("Sumário")
    last = max(_rows(book)[0])
    doc.set_text(part, doc.text(part).replace(
        "</sheetData>", "".join(f'<row r="{r}" s="1" customFormat="1"/>' for r in range(last + 1, last + 7)) + "</sheetData>"))
    doc.save(book)
    forget(book)
    _new_year(book)
    rows, xml = _rows(book)
    assert rows == sorted(set(rows)) and rows[-1] == last + 12
    assert re.search(r'<dimension ref="A1:[A-Z]+%d"' % (last + 12), xml)  # readers that trust it see the new rows
    values, _ = grids(book)
    col = values["Sumário"][0].index("Mês")
    assert values["Sumário"][last][col] == datetime(2028, 1, 1)


def test_a_save_that_would_repeat_a_row_is_refused(book):
    from app.xlsx_writer import XlsxDoc
    doc = XlsxDoc(book)
    part = doc.sheet_part("Sumário")
    doc.set_text(part, doc.text(part).replace("</sheetData>", '<row r="2"/></sheetData>'))
    with pytest.raises(ValueError, match="linhas repetidas"):
        doc._check_xml()


def test_a_december_edit_earlier_in_the_same_commit_is_what_the_new_year_copies(book):
    """An extra added to December and a write into the new year in one transaction: the new year gets December's
    salary without the extra, the same as with two separate writes, and the cache is what the file holds."""
    other = book.parent / "other.xlsx"
    shutil.copy2(book, other)
    extra = [{"amount": 900, "note": "Subsídio de Natal"}]
    with today_is(JAN_01_2028):
        ops.set_salary_extras(other, year=2027, month=12, person_index=0, extras=extra)
        ops.add_expense(other, year=2028, month=1, category="Supermercados", amount=10)
        with ops.transaction(book):
            ops.set_salary_extras(book, year=2027, month=12, person_index=0, extras=extra)
            ops.add_expense(book, year=2028, month=1, category="Supermercados", amount=10)
        cached, _ = workbook_grids(book, refresh=False)
        cached = [list(r) for r in cached["Receitas 28"]]
    on_disk, _ = grids(book)
    expected, _ = grids(other)
    forget(other)
    assert on_disk["Receitas 28"][6] == expected["Receitas 28"][6]
    assert on_disk["Receitas 28"][6][1] == round(on_disk["Receitas 27"][6][23] - 900, 2)
    assert cached == [list(r) for r in on_disk["Receitas 28"]]


def test_a_salary_until_a_year_still_to_come_reaches_it(book):
    with today_is(JAN_01_2028):
        ops.set_salary(book, year=2028, month=6, person_index=1, net=2000, scope="a_partir", until=(2030, 3))
    values, _ = grids(book)
    assert values["Receitas 30"][6][2] == 2000 and values["Receitas 30"][6][6] == 2000  # Bruno, Jan and Mar 2030
    assert values["Receitas 30"][6][8] != 2000  # April 2030 is after «Até»


def test_an_event_on_a_summary_row_of_a_year_without_tabs_is_written(book):
    """The Sumário's opening row (December before the first year) has no tabs: an event there is written,
    no year is created."""
    values, _ = grids(book)
    col = values["Sumário"][0].index("Mês")
    first = next(r[col] for r in values["Sumário"][1:] if isinstance(r[col], datetime))
    assert first.year < 2025  # the opening row
    with today_is(JAN_01_2028):
        ops.set_event(book, year=first.year, month=first.month, text="Início")
    values, _ = grids(book)
    assert years.file_years(list(values)) == [2025, 2026, 2027]


def test_a_statement_of_a_year_still_to_come_can_be_categorised(book):
    """Importing January's statement before the new year exists: the expenses are missing, with the categories
    the year will have, never «no tab»."""
    from app.engine import Workbook
    parsed = {"transactions": [{"date": "2028-01-03", "year": 2028, "month": 1, "amount": -12.5,
                                "description": "SUPERMERCADO", "balance": None}],
              "period": None, "assigned_period": None}
    before = book.read_bytes()
    with today_is(date(2028, 1, 5)):
        forget(book)
        out = Workbook(book).reconcile_statement(parsed)
    assert [t["status"] for t in out["transactions"]] == ["em_falta"]
    assert "Supermercados" in [c["category"] for c in out["categories"][2028]]
    assert book.read_bytes() == before
