"""The per-category forecast the app shows (#211, ADR-0006 decision 13) adds up to the Sumário's forecast.

The app (frontend `autonomy.ts` `categoryForecast`) gives each category the mean of the 12 months before the month the
forecast is of, zero months and extraordinary categories included: the Sumário's rule for «Despesa total (prevista
mensal)» (`=IF(K>0,K,AVERAGE(K of the 12 rows before))`). This checks the engine's answers it is computed from: on the
synthetic workbook, the mean of the categories of `/analytics` over that window equals the timeline's
`expenses_forecast` of every month the Sumário still forecasts, to the cent. "Today" is fixed, including 31 Dec / 1 Jan.
"""
from datetime import date

import pytest

from app.analytics import analytics
from app.repository import LegacyRepository, timeline
from app.sources import XlsxSource
from app.workbook_cache import forget

from tests.fixture_workbook import shared_path

XLSX = shared_path()  # synthetic workbook, never the real one


def ix(y: int, m: int) -> int:
    return y * 12 + m - 1


@pytest.mark.parametrize("today", [date(2026, 6, 15), date(2026, 12, 31), date(2027, 1, 1)])
def test_categories_add_up_to_the_sumario_forecast(today):
    forget(XLSX)
    r = LegacyRepository(XlsxSource(XLSX), today=today)
    months = {ix(m["year"], m["month"]): m for m in analytics(r, today)["months"]}
    checked = 0
    for row in timeline(r.summary_sheet(), today)["rows"]:
        f, registered = row["expenses_forecast"], row["expenses"] or 0
        # only the months the Sumário forecasts (the app's rule in forecastExpense)
        if f is None or f <= 0.004 or (registered > 0.004 and abs(f - registered) < 0.01):
            continue
        at = ix(row["year"], row["month"])
        window = [months[i] for i in range(at - 12, at) if i in months]
        assert window, (row["year"], row["month"])
        by_category: dict[str, float] = {}
        for m in window:
            for k, v in m["by_category"].items():
                by_category[k] = by_category.get(k, 0.0) + v
        total = sum(v / len(window) for v in by_category.values())
        assert total == pytest.approx(f, abs=0.006), (row["year"], row["month"])
        checked += 1
    # the 2027 months (nothing registered), whose windows hold months of 0 and the extraordinary spending
    assert checked >= 12
    assert any(k.startswith("temporaria|") for m in months.values() for k in m["by_category"])
