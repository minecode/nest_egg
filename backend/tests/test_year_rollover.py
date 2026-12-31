"""Year rollover: "today" fixed on 31 Dec and on 1 Jan, never the real clock.

The synthetic workbook (tests/fixture_workbook.py) has the years 2025–2027, actual data up to
December 2026, and no 2028 tabs. So 31 Dec 2026 → 1 Jan 2027 crosses into a year the workbook
already has, and 31 Dec 2027 → 1 Jan 2028 crosses into one it does not.

Reading takes `today=date(...)`; writing and formulas use `formula.TODAY_OVERRIDE`, always reset
in a `finally`.
"""
import shutil
from contextlib import contextmanager
from datetime import date

import pytest

from app import formula
from app import savings_rule
from app import workbook_ops as ops
from app.people import add_person
from app.repository import LegacyRepository, build_summary, goals_status, income_history, timeline
from app.sources import XlsxSource
from app.workbook_cache import forget, workbook_grids

from tests.fixture_workbook import PEOPLE, shared_old_path, shared_path

XLSX = shared_path()  # synthetic workbook, never the real one

DEC_31_2026 = date(2026, 12, 31)
JAN_01_2027 = date(2027, 1, 1)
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
    shutil.copy2(XLSX, path)
    yield path
    forget(path)


def repo(path, today: date) -> LegacyRepository:
    forget(path)
    return LegacyRepository(XlsxSource(path), today=today)


def future_months(path, year: int, today: date) -> list[int]:
    r = repo(path, today)
    s = build_summary(year, r.income(year), r.expenses(year), r.summary_sheet(), r.today)
    return [m["month"] for m in s["months"] if m["is_future"]]


# ------------------------------------------------------------------ reading

@pytest.mark.parametrize("today, year, future", [
    (DEC_31_2026, 2026, []),
    (DEC_31_2026, 2027, list(range(1, 13))),
    (JAN_01_2027, 2026, []),
    (JAN_01_2027, 2027, list(range(2, 13))),  # January is the current month, no longer a projection
    (DEC_31_2027, 2027, []),
    (JAN_01_2028, 2027, []),
], ids=lambda v: v.isoformat() if isinstance(v, date) else None)
def test_summary_future_months_flip_at_midnight(today, year, future):
    assert future_months(XLSX, year, today) == future


@pytest.mark.parametrize("today", [DEC_31_2026, JAN_01_2027, DEC_31_2027, JAN_01_2028], ids=str)
def test_summary_has_no_warnings_on_either_side_of_new_year(today):
    r = repo(XLSX, today)
    for year in r.years():
        s = build_summary(year, r.income(year), r.expenses(year), r.summary_sheet(), r.today)
        assert s["warnings"] == [], (year, s["warnings"])
        assert s["today"] == today.isoformat()


@pytest.mark.parametrize("today, last_closed", [
    (DEC_31_2026, (2026, 12)),
    (JAN_01_2027, (2027, 1)),
    (DEC_31_2027, (2027, 12)),
    (JAN_01_2028, (2027, 12)),  # the workbook ends in 2027: nothing is a projection any more
], ids=lambda v: v.isoformat() if isinstance(v, date) else None)
def test_timeline_boundary_between_actual_and_projection(today, last_closed):
    rows = timeline(repo(XLSX, today).summary_sheet(), today)["rows"]
    past = [(x["year"], x["month"]) for x in rows if not x["is_future"]]
    future = [(x["year"], x["month"]) for x in rows if x["is_future"]]
    assert past[-1] == last_closed
    assert all(p <= last_closed for p in past)
    assert all(f > last_closed for f in future)
    assert len(past) + len(future) == len(rows)


def test_new_year_reads_2028_as_missing_not_empty():
    r = repo(XLSX, JAN_01_2028)
    assert 2028 not in r.years()
    assert r.income(2028) is None and r.expenses(2028) is None


@pytest.mark.parametrize("today, received_months", [(DEC_31_2026, 0), (JAN_01_2027, 1)], ids=str)
def test_income_history_counts_the_new_january_as_received(today, received_months):
    r = repo(XLSX, today)
    hist = income_history(r, today)
    y2027 = next(y for y in hist["years"] if y["year"] == 2027)
    slips = r.income(2027).payslips
    for person in r.people():
        jan = sum(s.liquido or 0 for s in slips if s.person == person and s.month == 1)
        whole = sum(s.liquido or 0 for s in slips if s.person == person)
        assert y2027["by_person"][person]["received"] == pytest.approx(jan * received_months, abs=0.01)
        assert y2027["by_person"][person]["projected"] == pytest.approx(whole - jan * received_months, abs=0.01)
    items_2026 = [i for i in hist["items"] if i["year"] == 2026]
    assert not any(i["is_future"] for i in items_2026)


def _goal(when: str, target: str, created: str | None = "2026-06-01", value: float = 1e9) -> dict:
    precision = "ano" if len(when) == 4 else "mes"
    return {"row": 2, "name": "Teste", "value": value, "date": when, "target_date": target,
            "precision": precision, "metric": "total", "metric_label": ops.GOAL_METRICS["total"],
            "note": None, "created": created}


@pytest.mark.parametrize("today, status, months_left", [
    (DEC_31_2026, "em_risco", 0),   # last day of the target year: not failed yet
    (JAN_01_2027, "falhado", 0),    # the day after: failed
], ids=lambda v: v.isoformat() if isinstance(v, date) else None)
def test_goal_for_the_ending_year_fails_only_on_1_january(today, status, months_left):
    tl = timeline(repo(XLSX, today).summary_sheet(), today)
    [g] = goals_status([_goal("2026", "2026-12-31")], tl, today)
    assert g["status"] == status
    assert g["months_left"] == months_left
    assert g["monthly_needed"] is None  # no division by zero months


@pytest.mark.parametrize("today, months_left", [(DEC_31_2026, 12), (JAN_01_2027, 11)], ids=str)
def test_goal_for_next_year_counts_months_across_new_year(today, months_left):
    tl = timeline(repo(XLSX, today).summary_sheet(), today)
    [g] = goals_status([_goal("2027", "2027-12-31")], tl, today)
    assert g["months_left"] == months_left
    assert g["status"] in ("em_risco", "no_caminho")
    assert g["monthly_needed"] == pytest.approx(g["missing"] / months_left, abs=0.01)


def test_goal_created_on_1_january_takes_december_as_baseline():
    tl = timeline(repo(XLSX, JAN_01_2027).summary_sheet(), JAN_01_2027)
    [g] = goals_status([_goal("2027", "2027-12-31", created="2027-01-01")], tl, JAN_01_2027)
    base = g["tracking"]["baseline"]
    assert (base["year"], base["month"]) == (2026, 12)


# ------------------------------------------------------------------ writing (TODAY_OVERRIDE)

def _recebido(path, year: int, today: date) -> dict[tuple[str, int], bool | None]:
    return {(s.person, s.month): s.recebido for s in repo(path, today).income(year).payslips}


@pytest.mark.parametrize("today, changed, first_pending", [
    (DEC_31_2026, 12 * len(PEOPLE), 1),
    (JAN_01_2027, 11 * len(PEOPLE), 2),
], ids=lambda v: v.isoformat() if isinstance(v, date) else None)
def test_mark_future_pending_starts_after_the_current_month(book, today, changed, first_pending):
    with today_is(today):
        assert ops.mark_future_pending(book)["changed"] == changed
    flags = _recebido(book, 2027, today)
    for (person, month), rec in flags.items():
        assert rec is (False if month >= first_pending else True), (person, month)
    assert all(rec is not False for rec in _recebido(book, 2026, today).values())


@pytest.mark.parametrize("today", [DEC_31_2027, JAN_01_2028], ids=str)
def test_mark_future_pending_with_no_future_tabs_changes_nothing(book, today):
    with today_is(today):
        assert ops.mark_future_pending(book)["changed"] == 0


@pytest.mark.parametrize("today, january_counts", [(DEC_31_2026, True), (JAN_01_2027, False)], ids=str)
def test_received_rule_recalculates_with_the_overridden_today(book, today, january_counts):
    """Jan 2027 marked "n": on 31 Dec it is still a projection (counts in the Total); on 1 Jan it
    is the current month and a salary not received does not count."""
    with today_is(today):  # the read too: TODAY() is recalculated for the day it is read (S3, #228)
        ops.set_received(book, year=2027, month=1, person_index=0, recebido=False)
        v, f = workbook_grids(book)
        inc = repo(book, today).income(2027)
    assert any("TODAY()" in str(c) for c in f.get("Receitas 27")[10] if c)  # the rule was upgraded
    jan = {s.person: s.liquido for s in inc.payslips if s.month == 1}
    hh = next(h for h in inc.household if h.month == 1)
    expected = (jan[PEOPLE[0]] if january_counts else 0) + jan[PEOPLE[1]] + hh.outras_receitas
    assert hh.total_sheet == pytest.approx(expected, abs=0.01)


@pytest.mark.parametrize("today, january_flag", [(DEC_31_2026, False), (JAN_01_2027, True)], ids=str)
def test_add_person_marks_only_future_months_as_pending(book, today, january_flag):
    with today_is(today):
        add_person(book, name="Carla")
    flags = _recebido(book, 2027, today)
    assert flags[("Carla", 1)] is january_flag
    assert flags[("Carla", 2)] is False
    assert _recebido(book, 2026, today)[("Carla", 12)] is True


def _poupanca(path, today):
    """{(year, month): Sumário «Poupança»} from the recalculated values, and the Poupança formulas by row."""
    forget(path)
    v, f = workbook_grids(path)
    ctx = ops.Context(v, f)
    c, rows = savings_rule._rows(ctx)
    return {(d.year, d.month): ctx.cell("Sumário", r, c["poupanca"]) for r, d, _ in rows}, [x for _, _, x in rows]


@pytest.fixture
def old_book(tmp_path):
    """The synthetic workbook in the OLD format (before ADR-0007), as the migration script receives it."""
    path = tmp_path / "old.xlsx"
    shutil.copy2(shared_old_path(), path)
    yield path
    forget(path)


@pytest.mark.parametrize("today, last_kept", [(DEC_31_2026, (2026, 11)), (JAN_01_2027, (2026, 12))],
                         ids=["31dec", "1jan"])
def test_migration_at_the_turn_of_the_year(old_book, today, last_kept):
    """#216/#212: the current month counts as future (it is not closed). On 31 Dec 2026 the transfers up to November
    become reforços and December's is dropped; on 1 Jan 2027 December is kept and January's is dropped. Months
    before the boundary keep their recalculated savings, every month its totals, and no transfer is left from the
    boundary on, whatever today becomes later: the gate is a fixed date, never TODAY()."""
    from app import accounts, migration
    from tests.fixture_workbook import ACCOUNTS

    book = old_book
    with today_is(today):
        v, f = workbook_grids(book)
        ctx = ops.Context(v, f)
        assert savings_rule.legacy(ctx)
        past = savings_rule.past_transfers(ctx)
        assert (past[-1]["year"], past[-1]["month"]) == last_kept
        before, _ = _poupanca(book, today)
        sumario = [list(r) for r in v["Sumário"]]
        plan = migration.transfer_plan(ctx)
        migration.migrate(book, make_backup=False, **ACCOUNTS)
    after, formulas = _poupanca(book, today)
    cut = (today.year, today.month)
    assert {k: x for k, x in after.items() if k < cut} == {k: x for k, x in before.items() if k < cut}
    forget(book)
    with today_is(today):  # the same day as `sumario`: the forecast of the months to come depends on it (#371)
        check = migration.check({"Sumário": sumario}, workbook_grids(book)[0], cut, *plan)
    assert check["ok"] and check["totals_equal"] == check["flows_equal"] == check["balances_equal"] == len(before)
    assert all("TODAY" not in (x or "").upper() and "$B$5" not in (x or "") for x in formulas)
    kept = [m for m in accounts.read_accounts(workbook_grids(book)[0])["movements"] if m["note"] == savings_rule.NOTE]
    assert [(m["year"], m["month"]) for m in kept][-1] == last_kept
    assert {m["account"] for m in kept} == {ACCOUNTS["savings"]}
    for later in (today, date(2027, 6, 15), DEC_31_2027):
        with today_is(later):
            forget(book)
            v, f = workbook_grids(book)
            ctx = ops.Context(v, f)
            assert not savings_rule.legacy(ctx) and savings_rule.transfers(ctx) == []


def test_an_old_workbook_is_refused_and_untouched(old_book):
    """ADR-0007: the app opens only the current format and never converts. Opening an old workbook (the store's
    check, the folder's boot) answers with its code and writes nothing."""
    from app import workbook_format
    from app.folder import FolderError, FolderStore

    before = old_book.read_bytes()
    with today_is(DEC_31_2026):
        with pytest.raises(Exception) as e:
            workbook_format.require_current(old_book)
        assert e.value.code == "file_old_format"
        folder = old_book.parent / "pasta"
        folder.mkdir()
        shutil.copy2(old_book, folder / "data.xlsx")
        with pytest.raises(FolderError) as e:
            FolderStore(folder).check()
        assert e.value.code == "file_old_format"
    assert old_book.read_bytes() == before


def test_writing_the_last_day_of_the_last_year_still_works(book):
    with today_is(DEC_31_2027):
        ops.add_expense(book, year=2027, month=12, category="Supermercados", amount=12.5)
        ops.set_event(book, year=2027, month=12, text="Passagem de ano")
    r = repo(book, DEC_31_2027)
    s = build_summary(2027, r.income(2027), r.expenses(2027), r.summary_sheet(), r.today)
    assert s["months"][11]["expenses_regular"] == pytest.approx(12.5)
    assert s["months"][11]["event"] == "Passagem de ano"
    assert s["warnings"] == []


YEAR_2028_WRITES = {
    "add_expense": lambda p: ops.add_expense(p, year=2028, month=1, category="Supermercados", amount=10),
    "add_other_income": lambda p: ops.add_other_income(p, year=2028, month=1, amount=10),
    "set_received": lambda p: ops.set_received(p, year=2028, month=1, person_index=0, recebido=True),
    "set_salary": lambda p: ops.set_salary(p, year=2028, month=1, person_index=0, net=1000),
    "set_event": lambda p: ops.set_event(p, year=2028, month=1, text="Ano novo"),
}


@pytest.mark.parametrize("write", list(YEAR_2028_WRITES), ids=str)
def test_writing_into_the_new_year_creates_it_in_the_same_commit(book, write):
    """P0-2 (#49): on 1 January the first write into a year the file does not have yet creates it, in
    that write's commit: one backup, so one Desfazer takes back the year and the write together."""
    before = book.read_bytes()
    backups = book.parent / "backups"
    with today_is(JAN_01_2028):
        YEAR_2028_WRITES[write](book)
        assert len(list(backups.glob("*.xlsx"))) == 1
        r = repo(book, JAN_01_2028)
        assert r.years() == [2025, 2026, 2027, 2028]
        s = build_summary(2028, r.income(2028), r.expenses(2028), r.summary_sheet(), r.today)
        assert s["warnings"] == []
        ops.undo(book)
    assert book.read_bytes() == before


@pytest.mark.parametrize("year", [2024, 2039], ids=["before_the_first", "after_the_horizon"])
def test_a_year_that_cannot_be_created_is_year_missing_and_nothing_is_written(book, year):
    before = book.read_bytes()
    with today_is(JAN_01_2028):  # horizon: 2028 + 10
        with pytest.raises(ops.OpError) as e:
            ops.add_expense(book, year=year, month=1, category="Supermercados", amount=10)
    assert e.value.code == "year_missing"
    # the app shows this text as it is: the year, without the file's sheets (#195)
    assert str(e.value) == f"O ficheiro não tem o ano {year}"
    assert book.read_bytes() == before


def test_a_file_that_starts_next_january_made_on_24_december(tmp_path):
    """#195: the start wizard accepts it. The years start at 2027, December 2026 cannot be written (and nothing
    changes in the file), and January 2027 can."""
    from app import blank_workbook
    from .test_blank_workbook import answers
    path = tmp_path / "data.xlsx"
    with today_is(date(2026, 12, 24)):
        blank_workbook.create(path, answers(start_year=2027, start_month=1))
        before = path.read_bytes()
        for write in (lambda: ops.add_expense(path, year=2026, month=12, category="Supermercado", amount=10),
                      lambda: ops.add_other_income(path, year=2026, month=12, amount=10, category="Outros", note="x")):
            with pytest.raises(ops.OpError) as e:
                write()
            assert (e.value.code, str(e.value)) == ("year_missing", "O ficheiro não tem o ano 2026")
            assert path.read_bytes() == before
        ops.add_expense(path, year=2027, month=1, category="Supermercado", amount=10)
    assert path.read_bytes() != before


@pytest.mark.parametrize("today", [DEC_31_2026, JAN_01_2027], ids=str)
def test_add_goal_records_the_overridden_today_as_creation_date(book, today):
    """The creation date drives the goal's tracking baseline, so it must follow the same "today"
    as the rest of the writes (formula.TODAY_OVERRIDE), not the real clock."""
    with today_is(today):
        ops.add_goal(book, name="Fundo", value=5000, when="2027-12", metric="total")
    forget(book)
    [goal] = ops.read_goals(workbook_grids(book)[0])
    assert goal["created"] == today.isoformat()


def _summary_grids(edit=None):
    """Plain copies of the synthetic grids, with edit(values, sheet, date_col) applied."""
    from app.parsing import normalize

    v, f = workbook_grids(XLSX)
    values = {k: [list(r) for r in v[k]] for k in v}
    sheet = next(k for k in values if normalize(k) == "sumario")
    date_col = next(i for i, h in enumerate(values[sheet][0]) if normalize(h or "") == "mes")
    if edit:
        edit(values, sheet, date_col)
    return ops.Context(values, {k: f[k] for k in f})


def _text_date(year, month):
    def edit(values, sheet, col):
        for row in values[sheet]:
            if hasattr(row[col], "year") and (row[col].year, row[col].month) == (year, month):
                row[col] = f"{month:02d}/{year}"
    return edit


@pytest.mark.parametrize("edit, year, code", [
    (None, 2028, "year_missing"),                       # no rows, no tabs, and a read: never created here
    (_text_date(2026, 11), 2026, "file_damaged"),        # the year exists, its row is unreadable
    (lambda v, s, c: v.__setitem__("Despesas 28", []), 2028, "file_damaged"),  # tab but no rows
    (lambda v, s, c: v[s][0].__setitem__(c, "Data"), 2026, "file_damaged"),   # no 'Mês' column
], ids=["not_prepared", "month_row_damaged", "tab_without_rows", "no_month_column"])
def test_event_row_missing_is_year_missing_only_for_a_year_that_does_not_exist(edit, year, code):
    with pytest.raises(ops.OpError) as e:
        ops._summary_row(_summary_grids(edit), year, 11 if year == 2026 else 1)
    assert e.value.code == code


# ---- S3 (#228, ADR-0008): TODAY() is recalculated in memory when the date changes, without a write


def _january_total(path, today, cold: bool) -> float:
    """The household Total of January 2027 as the app reads it on `today` (cold: file re-read)."""
    with today_is(today):
        src = repo(path, today) if cold else LegacyRepository(XlsxSource(path), today=today)
        return next(h for h in src.income(2027).household if h.month == 1).total_sheet


def _files(path) -> dict:
    return {p.relative_to(path.parent): (p.stat().st_mtime_ns, p.read_bytes()) for p in path.parent.rglob("*") if p.is_file()}


@pytest.fixture
def pending_january(book):
    """January 2027 marked "n" on 31 Dec 2026: the Total rule with TODAY() is in the file, and
    January still counts (a projection)."""
    with today_is(DEC_31_2026):
        ops.set_received(book, year=2027, month=1, person_index=0, recebido=False)
    return book


@pytest.mark.parametrize("cold", [False, True], ids=["app-left-open", "app-reopened"])
def test_the_month_change_recalculates_today_without_writing(pending_january, cold):
    book = pending_january
    counted = _january_total(book, DEC_31_2026, cold)
    before = _files(book)
    pending = _january_total(book, JAN_01_2027, cold)
    with today_is(JAN_01_2027):
        jan = {s.person: s.liquido for s in repo(book, JAN_01_2027).income(2027).payslips if s.month == 1}
    assert counted - pending == pytest.approx(jan[PEOPLE[0]], abs=0.01) and jan[PEOPLE[0]] > 0
    assert _files(book) == before  # no save, no backup, no Desfazer
    assert _january_total(book, DEC_31_2026, cold) == pytest.approx(counted)  # follows the date both ways


def _disk_matches_today(path, today) -> bool:
    forget(path)
    with today_is(today):
        disk, _ = workbook_grids(path, refresh=False)
        disk = [list(r) for r in disk["Receitas 27"]]
        fresh, _ = workbook_grids(path)
        return disk == fresh["Receitas 27"]


@pytest.mark.parametrize("write", ["ordinary", "structural"])
def test_the_next_write_saves_the_values_recalculated_for_today(pending_january, write):
    book = pending_january
    assert not _disk_matches_today(book, JAN_01_2027)  # stale in the file on 1 Jan
    _january_total(book, JAN_01_2027, cold=False)  # read first: the app has the refreshed values
    with today_is(JAN_01_2027):
        if write == "ordinary":
            ops.add_expense(book, year=2026, month=12, category="Supermercados", amount=1, note="Teste")
        else:
            ops.add_category(book, name="Categoria S3", new_group="Grupo S3")
    assert _disk_matches_today(book, JAN_01_2027)


def test_a_book_without_today_only_recalculates_the_sumario_on_read(book, monkeypatch):
    """The forecast expense depends on the current month (#371), so the Sumário is worked out again when the day changes;
    the other sheets are not, and a book without a forecast is not recalculated at all."""
    from app import workbook_calc

    calls = []
    real = workbook_calc.WorkbookCalc.recalc
    monkeypatch.setattr(workbook_calc.WorkbookCalc, "recalc", lambda self, sheets: calls.append(sheets) or real(self, sheets))
    for day in (DEC_31_2026, JAN_01_2027):
        with today_is(day):
            repo(book, day).income(2026)
    assert calls == [["Sumário"], ["Sumário"]]

    calls.clear()
    monkeypatch.setattr(workbook_calc, "forecast_columns", lambda values: None)
    with today_is(DEC_31_2026):
        repo(book, DEC_31_2026).income(2026)
    assert calls == []


def test_a_failed_refresh_falls_back_to_the_saved_values(pending_january, monkeypatch):
    """A calculator bug while refreshing must not block every read: the app reads what the file has."""
    from app import workbook_calc

    book = pending_january
    saved = _january_total(book, DEC_31_2026, cold=True)

    def boom(self, sheets):
        raise RuntimeError("calculator bug")

    monkeypatch.setattr(workbook_calc.WorkbookCalc, "recalc", boom)
    assert _january_total(book, JAN_01_2027, cold=True) == pytest.approx(saved)


# ---- E4 (#162): backups across midnight on 31 December

@pytest.mark.parametrize("clock", [
    ("2026-12-31 23:59:59.999999", "2027-01-01 00:00:00.000000"),   # the clock moves on
    ("2026-12-31 23:59:59.999999", "2026-12-31 23:59:59.999999"),   # a coarse clock: the same instant
    ("2027-01-01 00:00:00.500000", "2026-12-31 23:59:59.900000"),   # the clock is set back across the year (NTP)
], ids=["moves-on", "same-instant", "set-back"])
def test_backups_across_new_year_keep_their_order_and_undo_the_right_action(book, monkeypatch, clock):
    """An action just before midnight on 31 Dec and one just after: two backups whose names sort in the order the
    actions happened (the rotation and Desfazer go by name), whatever the clock does, and Desfazer undoes the
    newest action first. The names carry the wall clock (storage), the writes the app's "today"."""
    from datetime import datetime

    from app import storage
    from tests.test_history import _FrozenClock

    monkeypatch.setattr(storage, "datetime", _FrozenClock)
    first, second = (datetime.strptime(c, "%Y-%m-%d %H:%M:%S.%f") for c in clock)
    _FrozenClock.at = first
    with today_is(first.date()):
        ops.set_event(book, year=2026, month=12, text="Passagem de ano")
    _FrozenClock.at = second
    with today_is(second.date()):
        ops.set_event(book, year=2027, month=1, text="Ano novo")
    names = [p.name for p in storage.list_backups(book)]
    assert len(names) == 2 and names == sorted(names) and names[0].startswith(f"data-{first:%Y%m%d}-")

    def events():
        r = repo(book, JAN_01_2027)
        return (build_summary(2026, r.income(2026), r.expenses(2026), r.summary_sheet(), r.today)["months"][11]["event"],
                build_summary(2027, r.income(2027), r.expenses(2027), r.summary_sheet(), r.today)["months"][0]["event"])

    assert events() == ("Passagem de ano", "Ano novo")
    ops.undo(book)  # the newest action: January's event
    assert events()[0] == "Passagem de ano" and events()[1] != "Ano novo"
    ops.undo(book)
    assert events()[0] != "Passagem de ano"
