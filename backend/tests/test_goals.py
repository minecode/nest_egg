from datetime import date

from app.repository import _goal_tracking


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
