"""Month-by-month series of every year, for the analytics page (time windows, YTD/MTD,
same period last year, forecast).

Each month carries what was registered and, for future months, what is expected:
- income: received (y) up to the current month; the expected net in future months (forecast)
- expenses: what is in the Despesas tab; for future months also the Sumário projection
  (its "Despesa total (mensal)", which uses the forecast when nothing is registered)
- by category (expenses) and by source (people, other-income categories)
- net worth columns from the Sumário

`forecast` is the forecast expense of each month and its categories, by the app's rule (forecast.py): every month of
the file with one, and the 12 after it (or after today), which the file may not have yet (ADR-0010).
"""

from __future__ import annotations

from datetime import date

from .forecast import WINDOW, forecasts, month_index
from .parsing import split_income_note
from .repository import (
    S_AVAILABLE, S_EXPENSE_TOTAL, S_FORECAST, S_INVEST, S_SAVINGS, S_TOTAL, LegacyRepository, _num, _r, build_summary,
)

UNCATEGORISED = "Sem categoria"


def analytics(repo: LegacyRepository, today: date) -> dict:
    sheet = repo.summary_sheet()
    srows = {(r.year, r.month): r.values for r in sheet.rows} if sheet else {}
    categories: dict[str, dict] = {}
    other_cats: list[str] = []
    months: list[dict] = []
    spent: dict[int, dict[str, float]] = {}  # {month: registered by category}, of the months below
    for year in repo.years():
        income, expenses = repo.income(year), repo.expenses(year)
        s = build_summary(year, income, expenses, sheet, today)
        by_cat: dict[int, dict[str, float]] = {m: {} for m in range(1, 13)}
        if expenses:
            for c in expenses.categories:
                key = f"{c['section']}|{c['category']}"
                categories.setdefault(key, {"key": key, "section": c["section"], "group": c.get("group"), "category": c["category"]})
            for x in expenses.lines:
                key = f"{x.section}|{x.category}"
                categories.setdefault(key, {"key": key, "section": x.section, "group": x.group, "category": x.category})
                by_cat[x.month][key] = by_cat[x.month].get(key, 0.0) + x.amount
        other_by_cat: dict[int, dict[str, float]] = {m: {} for m in range(1, 13)}
        if income:
            for h in income.household:
                for it in h.items:
                    cat = it.get("category") or split_income_note(it.get("note"))[0] or UNCATEGORISED
                    other_by_cat[h.month][cat] = other_by_cat[h.month].get(cat, 0.0) + it["amount"]
                    if cat not in other_cats:
                        other_cats.append(cat)
                rest = (h.outras_receitas or 0.0) - sum(other_by_cat[h.month].values())
                if abs(rest) > 0.005:  # a plain number (not =SUM(...)) in the cell
                    other_by_cat[h.month][UNCATEGORISED] = other_by_cat[h.month].get(UNCATEGORISED, 0.0) + rest
                    if UNCATEGORISED not in other_cats:
                        other_cats.append(UNCATEGORISED)
        for m in s["months"]:
            mo = m["month"]
            sv = srows.get((year, mo), {})
            registered = m["expenses"]
            sheet_total = _num(sv.get(S_EXPENSE_TOTAL))
            projected = registered
            if m["is_future"] and sheet_total is not None:
                projected = max(registered, sheet_total)
            if (srows and not sv) or not (registered or m["income_expected"] or sv):
                continue  # before the Sumário starts (e.g. only subscriptions in Despesas 22)
            spent[month_index(year, mo)] = by_cat[mo]
            months.append({
                "year": year, "month": mo,
                "is_future": m["is_future"],
                "is_current": (year, mo) == (today.year, today.month),
                "income": m["income"],                      # received; forecast in future months
                "income_forecast": m["income_forecast"],
                "income_expected": m["income_expected"],
                "pending": m["pending"],
                "by_person": {p: _r(v) for p, v in m["income_by_person"].items()},
                "other_income": m["other_income"],
                "other_by_category": {k: _r(v) for k, v in other_by_cat[mo].items() if abs(v) > 0.004},
                "expenses": registered,
                "expenses_regular": m["expenses_regular"],
                "expenses_temporary": m["expenses_temporary"],
                "expenses_projected": _r(projected),
                "expenses_forecast_avg": _r(_num(sv.get(S_FORECAST))),
                "by_category": {k: _r(v) for k, v in by_cat[mo].items() if abs(v) > 0.004},
                "net_worth": _r(_num(sv.get(S_TOTAL))),
                "savings": _r(_num(sv.get(S_SAVINGS))),
                "investments": _r(_num(sv.get(S_INVEST))),
                "available": _r(_num(sv.get(S_AVAILABLE))),
                "event": m["event"],
            })
    return {
        "today": today.isoformat(),
        "people": repo.people(),
        "categories": list(categories.values()),
        "other_categories": other_cats,
        "months": months,
        "forecast": _forecast(spent, today),
    }


def _forecast(spent: dict[int, dict[str, float]], today: date) -> list[dict]:
    if not spent:
        return []
    first, now = min(spent), month_index(today.year, today.month)
    run = range(first, max(max(spent), now) + WINDOW + 1)
    out = []
    for i, f in zip(run, forecasts([spent.get(i, {}) for i in run], now - first)):
        total = sum(f["by"].values()) if f else 0.0
        if total > 0.004:  # no spending to forecast from: no forecast
            out.append({"year": i // 12, "month": i % 12 + 1, "months": f["months"], "total": _r(total),
                        "by_category": {k: _r(v) for k, v in f["by"].items() if abs(v) > 0.004}})
    return out
