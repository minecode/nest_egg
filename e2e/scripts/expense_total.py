"""Print the total of one category in one month, read by the engine (synthetic or downloaded workbooks only).

    cd backend && .venv/bin/python ../e2e/scripts/expense_total.py <xlsx> <year> <month> <category>
"""
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from app.repository import LegacyRepository  # noqa: E402
from app.sources import XlsxSource  # noqa: E402

path, year, month, category = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
lines = LegacyRepository(XlsxSource(Path(path)), today=date(2026, 12, 3)).expenses(year).lines
print(round(sum(x.amount for x in lines if x.category == category and x.month == month), 2))
