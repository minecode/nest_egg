"""The forecast of a month's expenses (ADR-0006, decision 15, #371): one rule for the total and for the categories.

The forecast of a month is the mean of the 12 months before it, where
- a month already closed counts with what was registered, or with its own forecast when nothing was;
- the current month and the ones to come count with what was registered or with their own forecast, whichever is
  higher: a month that has not happened is not a month without spending, and the first expense of a month is not its
  total;
- the months before the first expense do not count (fewer months in a younger file).

A month without any month before it to average has no forecast (None).

Who uses it: workbook_calc.AppCalc, for the Sumário's «Despesa total (prevista mensal)» of the current month and the
ones to come and for the balances of the ones to come, and analytics, for the pages.
"""

from __future__ import annotations

WINDOW = 12
_CENT = 0.004


def month_index(year: int, month: int) -> int:
    return year * 12 + month - 1


def forecasts(months: list[dict[str, float]], now: int) -> list[dict | None]:
    """`months`: what was registered in each of a run of consecutive months, {category: amount}. `now`: the position
    of the current month in it (it may be outside). For each month, {"months": how many it averages, "by": {category:
    amount}}, or None. Whether a month counts as registered or as forecast is decided on its total, so the categories
    always add up to the total's own forecast."""
    totals = [sum(m.values()) for m in months]
    first = next((i for i, t in enumerate(totals) if abs(t) > _CENT), None)
    out: list[dict | None] = []
    counted: list[dict[str, float]] = []
    for i, registered in enumerate(months):
        window = counted[max(first, i - WINDOW):i] if first is not None and i > first else []
        by: dict[str, float] = {}
        for m in window:
            for k, v in m.items():
                by[k] = by.get(k, 0.0) + v
        by = {k: v / len(window) for k, v in by.items()}
        out.append({"months": len(window), "by": by} if window else None)
        real = abs(totals[i]) > _CENT and (i < now or totals[i] >= sum(by.values()))
        counted.append(registered if real or not window else by)
    return out
