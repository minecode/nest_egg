"""Projection beyond the last month of the Sumário.

The sheet projects only as far as its rows go. The app continues it, month by month, up to the
year the user picks, with the sheet's own assumptions:

* the last 12 months of the sheet are the template year: income and expenses of each calendar
  month repeat (optionally growing by a yearly %);
* the reforços of each account repeat as in the template (the change of Investimento / Outras
  contas, and of Poupança apart from the automatic transfer);
* the automatic savings rule ('Configurações' A5/B5) keeps running while the workbook still has it (an old
  workbook not converted yet, savings_rule.convert): when the previous month's Disponível reached the threshold,
  the amount moves to Poupança. The template months' own transfers come from the sheet (`Rule.fired`), so the
  frozen past of a converted workbook is not repeated as a reforço;
* optional yearly returns on Poupança and Investimento (on top of what the template already has).

Nothing is written to the file: the extra months exist only in the app (`extrapolated: true`).
"""

from __future__ import annotations

from dataclasses import dataclass

MAX_YEAR = 2100

DEFAULTS = {"until": None, "income_growth": 0.0, "expense_growth": 0.0,
            "return_savings": 0.0, "return_investments": 0.0}


@dataclass
class Rule:
    active: bool
    threshold: float
    amount: float
    # {(year, month): amount} the sheet really transferred; None: decide by the threshold (as the future months)
    fired: dict | None = None


def settings(raw: dict | None) -> dict:
    out = dict(DEFAULTS)
    for k, v in (raw or {}).items():
        if k in out:
            out[k] = v
    return out


def _r(x: float) -> float:
    return round(x, 2)


def extend(rows: list[dict], cfg: dict, rule: Rule | None) -> list[dict]:
    """`rows` are the timeline rows (sheet). Returns the new months after the last one."""
    until = cfg.get("until")
    if not until or len(rows) < 13:
        return []
    until = min(int(until), MAX_YEAR)
    last = rows[-1]
    if (last["year"], last["month"]) >= (until, 12):
        return []

    def num(r, k):
        return r.get(k) or 0.0

    tpl = rows[-12:]
    prev_of = rows[-13:-1]
    on = bool(rule and rule.active and rule.amount)
    by_month: dict[int, dict] = {}
    for prev, r in zip(prev_of, tpl):
        if rule and rule.fired is not None:
            transfer = rule.fired.get((r["year"], r["month"]), 0.0)
        else:
            transfer = rule.amount if on and num(prev, "available") >= rule.threshold else 0.0
        d = {k: num(r, k) - num(prev, k) for k in ("savings", "investments", "available", "other_accounts")}
        own_sav = d["savings"] - transfer  # reforços / interest of the savings, without the rule
        inc, exp = num(r, "income"), num(r, "expenses")
        # whatever moves the Disponível besides income − expenses, reforços and the rule (kept as is)
        rest = d["available"] - (inc - exp) + own_sav + d["investments"] + d["other_accounts"] + transfer
        by_month[r["month"]] = {"year": r["year"], "income": inc, "expenses": exp, "own_sav": own_sav,
                                "inv": d["investments"], "other": d["other_accounts"], "rest": rest}

    gi, ge = cfg.get("income_growth") or 0.0, cfg.get("expense_growth") or 0.0
    rs = (1 + (cfg.get("return_savings") or 0.0)) ** (1 / 12) - 1
    ri = (1 + (cfg.get("return_investments") or 0.0)) ** (1 / 12) - 1
    sav, inv, avail, other = (num(last, k) for k in ("savings", "investments", "available", "other_accounts"))
    y, m = last["year"], last["month"]
    out = []
    while (y, m) < (until, 12):
        m += 1
        if m == 13:
            y, m = y + 1, 1
        t = by_month[m]
        years = y - t["year"]  # 1 in the first year after the template
        inc = t["income"] * (1 + gi) ** years
        exp = t["expenses"] * (1 + ge) ** years
        transfer = rule.amount if on and avail >= rule.threshold else 0.0
        sav_ret, inv_ret = sav * rs, inv * ri
        avail = avail + inc - exp - t["own_sav"] - t["inv"] - t["other"] + t["rest"] - transfer
        sav = sav + t["own_sav"] + transfer + sav_ret
        inv = inv + t["inv"] + inv_ret
        other = other + t["other"]
        total = sav + inv + avail + other
        out.append({
            "year": y, "month": m, "is_future": True, "extrapolated": True, "event": None,
            "income": _r(inc), "expenses": _r(exp), "expenses_forecast": _r(exp), "balance": _r(inc - exp),
            "savings": _r(sav), "investments": _r(inv), "available": _r(avail), "other_accounts": _r(other),
            "total": _r(total), "total_forecast": _r(total),
        })
    return out
