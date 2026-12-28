import shutil
from datetime import date, datetime

import pytest

from app import workbook_ops as ops
from app.repository import _goal_tracking
from app.workbook_cache import workbook_grids
from app.xlsx_writer import XlsxDoc

from tests.fixture_workbook import shared_path


def _rows(values, today=(2026, 6)):
    out = []
    for i, v in enumerate(values):
        y, m = divmod(2026 * 12 + i, 12)
        out.append({"year": y, "month": m + 1, "is_future": (y, m + 1) > today, "total": v})
    return out


def test_pace_uses_three_months_before_creation_and_grows():
    # Jan..Dec 2026: +100/month until May, then +300/month
    rows = _rows([1000, 1100, 1200, 1300, 1400, 1700, 2000, 2300, 2600, 2900, 3200, 3500])
    g = {"value": 5000, "target_date": "2027-12-31", "created": "2026-06-10"}
    # created in June: baseline = May; history Feb–Apr; last closed month = June (today)
    t = _goal_tracking(g, rows, "total", date(2026, 6, 15))
    assert t["baseline"] == {"year": 2026, "month": 5, "value": 1400}
    assert t["pace_from"] == {"year": 2026, "month": 2} and t["pace_history_months"] == 3
    assert t["pace_months"] == 4 and t["pace"] == (1700 - 1100) / 4 and t["reliable_pace"]
    assert [p["month"] for p in t["series"][:4]] == [2, 3, 4, 5] and t["series"][0]["expected"] is None
    assert t["months_tracked"] == 1 and abs(t["delta"] - (1700 - t["expected_now"])) < 0.01
    # right after creation, before any month closes, there is already a pace from the history
    t0 = _goal_tracking(g, _rows([1000, 1100, 1200, 1300, 1400, 1700], today=(2026, 5)), "total", date(2026, 5, 31))
    assert t0["pace"] == 100 and t0["months_tracked"] == 0
    # three months later the window grew (Feb → Sep)
    t2 = _goal_tracking(g, _rows([1000, 1100, 1200, 1300, 1400, 1700, 2000, 2300, 2600], today=(2026, 9)), "total", date(2026, 9, 30))
    assert t2["pace_months"] == 7 and abs(t2["pace"] - (2600 - 1100) / 7) < 0.01 and t2["months_tracked"] == 4


@pytest.fixture
def book(tmp_path):
    dst = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), dst)
    ops.add_goal(dst, name="Casa", value=1234.56, when="2028-06", metric="poupanca", note="Entrada")
    return dst


def _shown(book):
    [g] = ops.read_goals(workbook_grids(book)[0])
    return g["row"], {"when": g["date"]} | {k: g[k] for k in ("name", "value", "metric", "note")}


@pytest.mark.parametrize("change", [{"name": "Barco"}, {"value": 1234.57}, {"when": "2028"}, {"when": "2028-07"}, {"metric": "total"},
                                    {"note": "Outra"}, {"note": None}])
def test_a_goal_that_is_not_the_one_on_screen_is_never_edited_nor_deleted(book, change):
    """#106: the row alone does not say that it still holds what the screen shows."""
    row, shown = _shown(book)
    saved = book.read_bytes()
    for run in (lambda x: ops.delete_goal(book, row, expected=x),
                lambda x: ops.update_goal(book, row, expected=x, name="Novo", value=1, when="2030")):
        with pytest.raises(ops.OpError) as err:
            run(shown | change)
        assert err.value.code == "conflict"
    assert book.read_bytes() == saved


@pytest.mark.parametrize("when", [datetime(2028, 6, 15), 2028, "2028-06"])
def test_a_goal_whose_date_is_a_real_date_or_a_number_can_still_be_changed(book, when):
    """Written by hand, or by an old version: what the app read is what it compares with."""
    row, _ = _shown(book)
    doc = XlsxDoc(book)
    doc.set_value(ops.GOALS_SHEET, f"C{row}", when)
    doc.set_value(ops.GOALS_SHEET, f"E{row}", 2)  # a note that is a number
    doc.save()
    row, shown = _shown(book)
    assert shown["note"] == "2", "text, as the screen sends it back"
    ops.update_goal(book, row, expected=shown, name="Casa nova", value=2, when="2030")
    row, shown = _shown(book)
    assert (shown["name"], shown["when"]) == ("Casa nova", "2030")
    ops.delete_goal(book, row, expected=shown)
    assert ops.read_goals(workbook_grids(book)[0]) == []
