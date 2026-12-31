"""The per-category forecast the app shows (#211) adds up to the Sumário's forecast (ADR-0006 decisions 13 and 15).

Both follow app/forecast.py (#371): the Sumário's «Despesa total (prevista mensal)» in the calculation the app reads and
saves, and `/analytics` `forecast` for the pages. On the synthetic workbook, the total and the sum of the categories of
`/analytics` equal the timeline's `expenses_forecast` of the current month and every month to come, to the cent. "Today"
is fixed, including 31 Dec / 1 Jan.
"""
from datetime import date

import pytest

from app import formula
from app.analytics import analytics
from app.repository import LegacyRepository, timeline
from app.sources import XlsxSource
from app.workbook_cache import forget

from tests.fixture_workbook import shared_path

XLSX = shared_path()  # synthetic workbook, never the real one


def ix(y: int, m: int) -> int:
    return y * 12 + m - 1


@pytest.mark.parametrize("today", [date(2026, 6, 15), date(2026, 12, 31), date(2027, 1, 1)])
def test_categories_add_up_to_the_sumario_forecast(today, monkeypatch):
    monkeypatch.setattr(formula, "TODAY_OVERRIDE", today)
    forget(XLSX)
    r = LegacyRepository(XlsxSource(XLSX), today=today)
    answer = analytics(r, today)
    forecast = {ix(f["year"], f["month"]): f for f in answer["forecast"]}
    rows = [x for x in timeline(r.summary_sheet(), today)["rows"] if ix(x["year"], x["month"]) >= ix(today.year, today.month)]
    assert len(rows) >= 12  # the months of 2027, with nothing registered
    for row in rows:
        f = forecast[ix(row["year"], row["month"])]
        assert f["months"] == 12
        assert f["total"] == pytest.approx(row["expenses_forecast"], abs=0.006), (row["year"], row["month"])
        assert sum(f["by_category"].values()) == pytest.approx(f["total"], abs=0.05), (row["year"], row["month"])
    # the extraordinary spending is in
    assert any(k.startswith("temporaria|") for f in forecast.values() for k in f["by_category"])
    # and a year more than the file has: the app shows the years to come before they are in it (ADR-0010)
    assert max(forecast) == ix(2028, 12)
    forget(XLSX)
