"""Integration test against the real workbook (skipped when data/data.xlsx is absent)."""
from datetime import date
from pathlib import Path

import pytest

from app.repository import LegacyRepository, build_summary
from app.sources import XlsxSource

XLSX = Path(__file__).resolve().parents[2] / "data" / "data.xlsx"
pytestmark = pytest.mark.skipif(not XLSX.exists(), reason="data/data.xlsx missing")


@pytest.fixture(scope="module")
def repo():
    return LegacyRepository(XlsxSource(XLSX), today=date(2026, 12, 3))


def test_people_and_years(repo):
    assert len(repo.people()) >= 1
    assert repo.years()


def test_every_year_reconciles_with_sheet_totals(repo):
    sheet = repo.summary_sheet()
    for year in repo.years():
        s = build_summary(year, repo.income(year), repo.expenses(year), sheet, repo.today)
        assert s["warnings"] == [], (year, s["warnings"])
        # past months: expenses equal the Sumário's "Despesa total (mensal)"
        for m in s["months"]:
            row = next((r for r in sheet.rows if (r.year, r.month) == (year, m["month"])), None)
            if row and not m["is_future"] and m["expenses"]:
                assert m["expenses"] == pytest.approx(row.values["despesa_total_mensal"], abs=0.01)
