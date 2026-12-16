"""Integration tests: the synthetic workbook always; the real one (data/data.xlsx) too when present."""
import os
from datetime import date
from pathlib import Path

import pytest

from app.repository import LegacyRepository, build_summary
from app.sources import XlsxSource

from tests.fixture_workbook import shared_path

XLSX = shared_path()  # synthetic workbook (tests/fixture_workbook.py), never the real one

REAL = Path(__file__).resolve().parents[2] / "data" / "data.xlsx"
# PDM_SKIP_REAL=1 turns the [real] cases off (shared screens, agents, recordings): they show as
# skipped with this reason, so it is visible that the real workbook was not checked.
SKIP_REAL = os.environ.get("PDM_SKIP_REAL", "").strip() == "1"
_REAL_MARKS = [pytest.mark.skip(reason="PDM_SKIP_REAL=1: real workbook not checked")] if SKIP_REAL else []
BOOKS = [pytest.param(XLSX, id="synthetic")] + (
    [pytest.param(REAL, id="real", marks=_REAL_MARKS)] if REAL.exists() else [])


@pytest.fixture(scope="module", params=BOOKS)
def repo(request):
    """Read-only checks: also run on the real workbook when it is present locally (never in CI)."""
    return LegacyRepository(XlsxSource(request.param), today=date(2026, 12, 3))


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
