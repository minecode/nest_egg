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

from tests.fixture_workbook import PEOPLE, shared_path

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
    with today_is(today):
        ops.set_received(book, year=2027, month=1, person_index=0, recebido=False)
    v, f = workbook_grids(book)
    assert any("TODAY()" in str(c) for c in f.get("Receitas 27")[10] if c)  # the rule was upgraded
    inc = repo(book, today).income(2027)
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


@pytest.mark.parametrize("today, last_kept", [(DEC_31_2026, (2026, 11)), (JAN_01_2027, (2026, 12))],
                         ids=["31dec", "1jan"])
@pytest.mark.parametrize("with_accounts", [True, False], ids=["accounts", "no-accounts"])
def test_savings_rule_conversion_at_the_turn_of_the_year(book, today, last_kept, with_accounts):
    """#216: the current month counts as future (it is not closed). On 31 Dec 2026 the transfers up to November are
    kept and December's is dropped; on 1 Jan 2027 December is kept and January's is dropped. Months before the
    boundary keep their recalculated totals, and no transfer is left from the boundary on, whatever today becomes
    later: the gate is a fixed date, never TODAY()."""
    from app import accounts
    with today_is(today):
        if with_accounts:
            accounts.enable_accounts(book)
        v, f = workbook_grids(book)
        info = savings_rule.read(ops.Context(v, f))
        assert info["legacy"]
        assert (info["past_transfers"][-1]["year"], info["past_transfers"][-1]["month"]) == last_kept
        before, _ = _poupanca(book, today)
        out = savings_rule.convert(book, account="Poupança" if with_accounts else None)
        assert out["mode"] == ("accounts" if with_accounts else "formula")
        assert [(x["year"], x["month"]) for x in out["kept"]][-1] == last_kept
    after, formulas = _poupanca(book, today)
    cut = (today.year, today.month)
    assert {k: x for k, x in after.items() if k < cut} == {k: x for k, x in before.items() if k < cut}
    assert all("TODAY" not in (x or "").upper() for x in formulas)
    for later in (today, date(2027, 6, 15), DEC_31_2027):
        with today_is(later):
            forget(book)
            v, f = workbook_grids(book)
            ctx = ops.Context(v, f)
            assert not savings_rule.legacy(ctx)
            assert [x for x in savings_rule.transfers(ctx) if (x["year"], x["month"]) >= cut] == []
            if not with_accounts:  # the frozen past still adds them, exactly as before
                kept = savings_rule.transfers(ctx)
                assert kept and (kept[-1]["year"], kept[-1]["month"]) == last_kept


def test_savings_rule_frozen_past_for_the_accounts_later(book):
    """#216 → #212: after a conversion without the accounts sheet, `frozen_transfers` lists exactly the past
    transfers the conversion kept, and `drop_frozen` (inside one commit, with them recorded elsewhere) removes them
    from the formula; nothing else in the Sumário formulas changes."""
    with today_is(DEC_31_2026):
        v, f = workbook_grids(book)
        kept = savings_rule.read(ops.Context(v, f))["past_transfers"]
        savings_rule.convert(book, account=None)
        forget(book)
        v, f = workbook_grids(book)
        ctx = ops.Context(v, f)
        assert [(x["year"], x["month"], x["amount"]) for x in savings_rule.frozen_transfers(ctx)] == \
            [(x["year"], x["month"], x["amount"]) for x in kept]
        before, _ = _poupanca(book, DEC_31_2026)
        ops._commit(book, lambda doc, c: {"n": savings_rule.drop_frozen(doc, c)})
        after, formulas = _poupanca(book, DEC_31_2026)
        forget(book)
        v, f = workbook_grids(book)
        assert savings_rule.frozen_transfers(ops.Context(v, f)) == []
    assert all("DATE(" not in (x or "") for x in formulas)
    # without anything recording them, each month's savings drop by the transfers up to it (so callers must record them)
    first = kept[0]["year"], kept[0]["month"]
    for ym, value in after.items():
        if ym >= first:
            dropped = sum(x["amount"] for x in kept if (x["year"], x["month"]) <= ym)
            assert round(before[ym] - value, 2) == round(dropped, 2), ym


def test_savings_rule_old_workbook_untouched_until_the_conversion(book):
    """#216: reading an old workbook (the overview, Definições, the projection) writes nothing."""
    from app import engine
    before = book.read_bytes()
    with today_is(DEC_31_2026):
        v, f = workbook_grids(book)
        ctx = ops.Context(v, f)
        assert savings_rule.legacy(ctx) and savings_rule.read(ctx)["past_transfers"]
        savings_rule.projection_rule(ctx)
        engine.Workbook(book).timeline()
    assert book.read_bytes() == before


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
    "set_salary": lambda p: ops.set_salary(p, year=2028, month=1, person_index=0, mode="liquido", net=1000),
    # The Sumário has no 2028 rows: this is a year that is not prepared yet, not a damaged file
    # (docs/design/mensagens.md: year_missing = «Escrever num ano que não existe»).
    "set_event": lambda p: ops.set_event(p, year=2028, month=1, text="Ano novo"),
}


@pytest.mark.parametrize("write", list(YEAR_2028_WRITES), ids=str)
def test_writing_into_a_year_without_tabs_is_year_missing(book, write):
    before = book.read_bytes()
    with today_is(JAN_01_2028):
        with pytest.raises(ops.OpError) as e:
            YEAR_2028_WRITES[write](book)
    assert e.value.code == "year_missing"
    assert book.read_bytes() == before  # nothing written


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
    (None, 2028, "year_missing"),                       # no rows, no tabs: not prepared yet
    (_text_date(2026, 11), 2026, "file_damaged"),        # the year exists, its row is unreadable
    (lambda v, s, c: v.__setitem__("Despesas 28", []), 2028, "file_damaged"),  # tab but no rows
    (lambda v, s, c: v[s][0].__setitem__(c, "Data"), 2026, "file_damaged"),   # no 'Mês' column
], ids=["not_prepared", "month_row_damaged", "tab_without_rows", "no_month_column"])
def test_event_row_missing_is_year_missing_only_for_a_year_that_does_not_exist(edit, year, code):
    with pytest.raises(ops.OpError) as e:
        ops._summary_row(_summary_grids(edit), year, 11 if year == 2026 else 1)
    assert e.value.code == code
