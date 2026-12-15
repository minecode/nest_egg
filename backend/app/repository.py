"""Read-side repository over the legacy layout + the yearly summary calculation."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date

from .legacy_reader import (
    ExpenseYear,
    IncomeYear,
    SummarySheet,
    read_expense_tab,
    read_income_tab,
    read_summary_tab,
    year_from_tab,
)
from .parsing import MONTHS_PT, normalize
from .sources import SheetSource

# Sumário columns the dashboard uses (slugs of the header labels)
S_INCOME = "receita_mensal"
S_FORECAST = "despesa_total_prevista_mensal"
S_EXPENSE = "despesa_mensal"
S_EXPENSE_TEMP = "despesa_temporaria_mensal"
S_EXPENSE_TOTAL = "despesa_total_mensal"
S_BALANCE = "balanco_mensal"
S_SAVINGS = "poupanca"
S_INVEST = "investimento"
S_AVAILABLE = "disponivel"
S_TOTAL = "total"
S_TOTAL_FORECAST = "total_previsto"
S_PROFIT_TOTAL = "lucro_total"
S_EVENTS = "eventos"
S_OTHER = "outras_contas"


class LegacyRepository:
    def __init__(self, source: SheetSource, people: list[str] | None = None, today: date | None = None):
        self.source = source
        self._people = people or []
        self._today = today

    @property
    def today(self) -> date:
        return self._today or date.today()

    def _tabs(self, prefix: str) -> dict[int, str]:
        tabs = {}
        for name in self.source.tab_names():
            if normalize(name).startswith(prefix):
                year = year_from_tab(name)
                if year:
                    tabs[year] = name
        return tabs

    def years(self) -> list[int]:
        return sorted(set(self._tabs("receitas")) | set(self._tabs("despesas")))

    def tab_names(self) -> list[str]:
        return self.source.tab_names()

    def raw_tab(self, name: str) -> list[list]:
        return self.source.read_tab(name)

    def summary_sheet(self) -> SummarySheet | None:
        tab = next((t for t in self.source.tab_names() if normalize(t) == "sumario"), None)
        return read_summary_tab(tab, self.source.read_tab(tab)) if tab else None

    def people(self) -> list[str]:
        if self._people:
            return self._people
        sheet = self.summary_sheet()
        return sheet.people if sheet else []

    def income(self, year: int) -> IncomeYear | None:
        tab = self._tabs("receitas").get(year)
        return read_income_tab(tab, self.source.read_tab(tab), self.people(), self.source.read_formulas(tab)) if tab else None

    def expenses(self, year: int) -> ExpenseYear | None:
        tab = self._tabs("despesas").get(year)
        if not tab:
            return None
        return read_expense_tab(tab, self.source.read_tab(tab), self.source.read_formulas(tab))

    def refresh(self) -> None:
        self.source.invalidate()


def _r(x: float | None) -> float | None:
    return None if x is None else round(x + 0.0, 2)


def _num(v) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def build_summary(
    year: int,
    income: IncomeYear | None,
    expenses: ExpenseYear | None,
    sheet: SummarySheet | None = None,
    today: date | None = None,
) -> dict:
    today = today or date.today()
    people = income.people if income else []
    sheet_rows = {r.month: r.values for r in sheet.rows if r.year == year} if sheet else {}
    months = []
    warnings: list[str] = []

    for m in range(1, 13):
        is_future = (year, m) > (today.year, today.month)
        slips = [s for s in income.payslips if s.month == m] if income else []
        hh = next((h for h in income.household if h.month == m), None) if income else None
        by_person, by_person_expected = {}, {}
        for s in slips:
            net = s.liquido or 0.0
            by_person_expected[s.person] = _r(net)
            # future months count what we expect to receive (forecast); the current and past months
            # only what is marked as received (y)
            by_person[s.person] = _r(net if (s.recebido is not False or is_future) else 0.0)
        other = hh.outras_receitas if hh else 0.0
        received = sum(by_person.values()) + other
        expected = sum(by_person_expected.values()) + other
        forecast = received if is_future else 0.0
        flagged = sum(v for p, v in by_person_expected.items()
                      if next((s.recebido for s in slips if s.person == p), True) is not False) + other
        # the sheet's Total uses the flag in every month (old formula) or only up to today (new one)
        candidates = {round(flagged, 2), round(expected if is_future else flagged, 2)}
        sheet_total = flagged
        if hh and hh.total_sheet is not None and all(abs(hh.total_sheet - c) > 0.01 for c in candidates):
            warnings.append(f"Receitas {MONTHS_PT[m - 1]}: total da folha {hh.total_sheet:.2f} ≠ calculado {sheet_total:.2f}")

        lines = [x for x in expenses.lines if x.month == m] if expenses else []
        regular = sum(x.amount for x in lines if x.section == "regular")
        temporary = sum(x.amount for x in lines if x.section == "temporaria")
        if expenses and m in expenses.sheet_totals and abs(expenses.sheet_totals[m] - regular) > 0.01:
            warnings.append(f"Despesas {MONTHS_PT[m - 1]}: total da folha {expenses.sheet_totals[m]:.2f} ≠ calculado {regular:.2f}")

        sv = sheet_rows.get(m, {})
        exp_forecast = _num(sv.get(S_FORECAST))
        spent = regular + temporary
        months.append({
            "month": m,
            "label": MONTHS_PT[m - 1],
            "is_future": is_future,
            "event": sv.get(S_EVENTS) if sv.get(S_EVENTS) not in (None, "", "-") else None,
            "income_by_person": by_person,
            "income_by_person_expected": by_person_expected,
            "other_income": _r(other),
            "income": _r(received),
            "income_expected": _r(expected),
            "income_forecast": _r(forecast),      # part of 'income' that is a forecast (future month)
            "pending": _r(expected - received),
            "expenses_regular": _r(regular),
            "expenses_temporary": _r(temporary),
            "expenses": _r(spent),
            "expenses_forecast": _r(exp_forecast),
            "balance": _r(received - spent),
            # straight from the Sumário sheet (net worth and the sheet's own balance)
            "sheet": {
                "balance": _r(_num(sv.get(S_BALANCE))),
                "savings": _r(_num(sv.get(S_SAVINGS))),
                "investments": _r(_num(sv.get(S_INVEST))),
                "available": _r(_num(sv.get(S_AVAILABLE))),
                "total": _r(_num(sv.get(S_TOTAL))),
                "total_forecast": _r(_num(sv.get(S_TOTAL_FORECAST))),
                "profit_total": _r(_num(sv.get(S_PROFIT_TOTAL))),
            } if sv else None,
        })

    cumulative = 0.0
    for row in months:
        cumulative += row["balance"]
        row["cumulative_balance"] = _r(cumulative)

    def total(key):
        return sum(r[key] for r in months)

    def per_person(attr, sign=1):
        if not income:
            return {}
        return {p: _r(sign * sum((getattr(s, attr) or 0) for s in income.payslips if s.person == p)) for p in people}

    categories: dict[tuple, float] = {}
    if expenses:
        for x in expenses.lines:
            k = (x.section, x.group, x.category)
            categories[k] = categories.get(k, 0.0) + x.amount

    # net worth: latest non-future month of the year that has Sumário values
    past = [r for r in months if r["sheet"] and not r["is_future"]] or [r for r in months if r["sheet"]]
    net_worth = past[-1]["sheet"] | {"month": past[-1]["month"]} if past else None

    inc, spent = total("income"), total("expenses")
    return {
        "year": year,
        "today": today.isoformat(),
        "people": people,
        "has_income": income is not None,
        "has_expenses": expenses is not None,
        "has_sheet": bool(sheet_rows),
        "months": months,
        "totals": {
            "income": _r(inc),
            "income_expected": _r(total("income_expected")),
            "income_forecast": _r(total("income_forecast")),
            "pending": _r(total("pending")),
            "expenses": _r(spent),
            "expenses_regular": _r(total("expenses_regular")),
            "expenses_temporary": _r(total("expenses_temporary")),
            "balance": _r(inc - spent),
            "savings_rate": _r((inc - spent) / inc) if inc else None,
            "income_by_person": {p: _r(sum(r["income_by_person"].get(p, 0) for r in months)) for p in people},
            "other_income": _r(total("other_income")),
            "gross_by_person": per_person("base"),
            "irs_withheld_by_person": per_person("retencao_irs", -1),
            "social_security_by_person": per_person("contribuicao_ss", -1),
        },
        "net_worth": net_worth,
        "expenses_by_category": [
            {"section": k[0], "group": k[1], "category": k[2], "amount": _r(v)}
            for k, v in sorted(categories.items(), key=lambda kv: -kv[1])
        ],
        "warnings": warnings,
    }


def expenses_detail(exp: ExpenseYear) -> dict:
    cells: dict[str, dict] = {}
    for x in exp.lines:
        key = f"{x.section}|{x.category}"
        cells.setdefault(key, {})[x.month] = {"amount": _r(x.amount), "items": x.items}
    rows = []
    for c in exp.categories:
        key = f"{c['section']}|{c['category']}"
        months = cells.get(key, {})
        rows.append(c | {
            "months": {m: months.get(m) for m in range(1, 13)},
            "total": _r(sum(v["amount"] for v in months.values())),
        })
    return {"year": exp.year, "tab": exp.tab, "rows": rows, "sheet_totals": exp.sheet_totals}


def timeline(sheet: SummarySheet, today: date) -> dict:
    out = []
    for r in sheet.rows:
        v = r.values
        out.append({
            "year": r.year,
            "month": r.month,
            "is_future": (r.year, r.month) > (today.year, today.month),
            "event": v.get(S_EVENTS) if v.get(S_EVENTS) not in (None, "", "-") else None,
            "income": _r(_num(v.get(S_INCOME))),
            "expenses": _r(_num(v.get(S_EXPENSE_TOTAL))),
            "expenses_forecast": _r(_num(v.get(S_FORECAST))),
            "balance": _r(_num(v.get(S_BALANCE))),
            "savings": _r(_num(v.get(S_SAVINGS))),
            "investments": _r(_num(v.get(S_INVEST))),
            "available": _r(_num(v.get(S_AVAILABLE))),
            "other_accounts": _r(_num(v.get(S_OTHER))),
            "total": _r(_num(v.get(S_TOTAL))),
            "total_forecast": _r(_num(v.get(S_TOTAL_FORECAST))),
        })
    return {"today": today.isoformat(), "columns": sheet.columns, "rows": out}


def payslip_status(year: int, month: int, recebido: bool | None, today: date) -> str:
    """What the sheet says (y → recebido, n → por receber), for any month. Whether it counts is
    decided elsewhere: future months are projections and always count; only the current and
    past months use the flag."""
    return "recebido" if recebido is not False else "por_receber"


def income_detail(income: IncomeYear, today: date | None = None) -> dict:
    today = today or date.today()
    return {
        "year": income.year,
        "tab": income.tab,
        "people": income.people,
        "payslips": [asdict(s) | {"status": payslip_status(income.year, s.month, s.recebido, today)}
                     for s in income.payslips],
        "household": [asdict(h) for h in income.household],
        "irs_table": [asdict(b) for b in income.irs_table],
    }


GOAL_FIELD = {"total": "total", "poupanca": "savings", "investimento": "investments", "disponivel": "available",
              "outras_contas": "other_accounts"}


def goals_status(goals: list[dict], tl: dict, today: date) -> list[dict]:
    """Progress of each goal against the Sumário timeline (actual + the sheet's projection)."""
    rows = tl["rows"]
    past = [r for r in rows if not r["is_future"]]
    out = []
    for g in goals:
        field = GOAL_FIELD[g["metric"]]
        current_row = past[-1] if past else None
        current = current_row[field] if current_row else None
        target_date = date.fromisoformat(g["target_date"])
        at_target = next((r for r in rows if (r["year"], r["month"]) == (target_date.year, target_date.month)), None)
        beyond = at_target is None and rows and (target_date.year, target_date.month) > (rows[-1]["year"], rows[-1]["month"])
        projected = at_target[field] if at_target else None
        months_left = max(0, (target_date.year - today.year) * 12 + target_date.month - today.month)
        missing = None if current is None else max(0.0, g["value"] - current)
        if current is not None and current >= g["value"]:
            status = "atingido"
        elif target_date < today:
            status = "falhado"
        elif projected is not None:
            status = "no_caminho" if projected >= g["value"] else "em_risco"
        else:
            status = "sem_projecao"
        out.append(g | {
            "tracking": _goal_tracking(g, rows, field, today),
            "current": _r(current),
            "progress": _r(min(1.0, current / g["value"])) if current is not None and g["value"] else None,
            "projected": _r(projected),
            "beyond_projection": bool(beyond),
            "months_left": months_left,
            "missing": _r(missing),
            "monthly_needed": _r(missing / months_left) if missing and months_left else None,
            "status": status,
        })
    return out


GOAL_PACE_HISTORY = 3  # months before the goal's creation that also count for the real pace


def _goal_tracking(g: dict, rows: list[dict], field: str, today: date) -> dict | None:
    """Since the goal was created: the steady monthly saving needed to reach it, the path that
    implies, the real values month by month, and when the goal is reached at the pace so far.

    The real pace also uses the GOAL_PACE_HISTORY months before the creation (so a new goal
    already has a pace), and the window keeps growing as months close."""
    import math

    created = date.fromisoformat(g["created"]) if g.get("created") else today
    target = date.fromisoformat(g["target_date"])
    idx = {(r["year"], r["month"]): i for i, r in enumerate(rows)}
    # baseline: end of the month before the goal was created (what was known then)
    by, bm = (created.year, created.month - 1) if created.month > 1 else (created.year - 1, 12)
    bi = idx.get((by, bm), idx.get((created.year, created.month)))
    if bi is None or rows[bi][field] is None:
        return None
    base = rows[bi]
    v0 = base[field]
    span = max(1, (target.year - base["year"]) * 12 + target.month - base["month"])
    need = (g["value"] - v0) / span
    hi = bi
    while hi > 0 and bi - hi < GOAL_PACE_HISTORY and rows[hi - 1][field] is not None and not rows[hi - 1]["is_future"]:
        hi -= 1
    series = [{"year": r["year"], "month": r["month"], "expected": None, "actual": r[field], "projected": None, "history": True}
              for r in rows[hi:bi]]
    for k, r in enumerate(rows[bi:], start=0):
        if (r["year"], r["month"]) > (target.year, target.month):
            break
        series.append({"year": r["year"], "month": r["month"], "expected": round(v0 + need * k, 2),
                       "actual": None if r["is_future"] else r[field],
                       "projected": r[field] if r["is_future"] else None})
    hit = next((r for r in rows[bi:] if r[field] is not None and r[field] >= g["value"]), None)
    proj_eta = f'{hit["year"]}-{hit["month"]:02d}' if hit else None
    proj_diff = (hit["year"] * 12 + hit["month"]) - (target.year * 12 + target.month) if hit else None
    out = {"created": created.isoformat(), "inferred": not g.get("created"),
           "baseline": {"year": base["year"], "month": base["month"], "value": _r(v0)},
           "monthly_needed": _r(need), "series": series, "months_tracked": 0,
           "projection_eta": proj_eta, "projection_eta_diff_months": proj_diff}

    # real pace: from GOAL_PACE_HISTORY months before the baseline up to the last closed month
    real = [i for i in range(bi, len(rows)) if not rows[i]["is_future"] and rows[i][field] is not None]
    li = real[-1] if real else bi
    window = li - hi
    if window > 0:
        last_r = rows[li]
        pace = (last_r[field] - rows[hi][field]) / window
        eta, eta_diff = None, None
        if last_r[field] >= g["value"]:
            eta = f'{last_r["year"]}-{last_r["month"]:02d}'
        elif pace > 0:
            n = math.ceil((g["value"] - last_r[field]) / pace)
            y, m = divmod(last_r["year"] * 12 + last_r["month"] - 1 + n, 12)
            eta = f"{y}-{m + 1:02d}"
            eta_diff = (y * 12 + m) - (target.year * 12 + target.month - 1)
        out |= {"pace": _r(pace), "pace_months": window, "pace_from": {"year": rows[hi]["year"], "month": rows[hi]["month"]},
                "pace_history_months": bi - hi, "eta": eta, "eta_diff_months": eta_diff, "reliable_pace": window >= 3}
    done = [x for x in series if not x.get("history") and x["actual"] is not None][1:]
    if done:
        last = done[-1]
        out |= {"months_tracked": len(done), "expected_now": _r(last["expected"]), "actual_now": _r(last["actual"]),
                "delta": _r(last["actual"] - last["expected"])}
    return out


DEFAULT_INCOME_CATEGORIES = ["Reembolsos", "Reembolso IRS", "Juros e dividendos", "Vendas", "Ofertas", "Cashback",
                             "Transferências", "Outros"]
UNCATEGORISED = "Sem categoria"


def income_history(repo: LegacyRepository, today: date, custom_categories: list[str] | None = None) -> dict:
    """Every Receitas tab: net salary per person (received / still to receive or projected) and the
    "Outras receitas" items with their category (N("[Categoria] descrição") in the sheet)."""
    years, items = [], []
    used: list[str] = []
    for y in sorted(repo._tabs("receitas")):
        inc = repo.income(y)
        if not inc:
            continue
        by_person = {p: {"received": 0.0, "projected": 0.0} for p in inc.people}
        for s in inc.payslips:
            if not s.liquido:
                continue
            future = (y, s.month) > (today.year, today.month)
            key = "projected" if future or s.recebido is False else "received"
            by_person[s.person][key] += s.liquido
        other = {"received": 0.0, "projected": 0.0}
        by_cat: dict[str, float] = {}
        for h in inc.household:
            future = (y, h.month) > (today.year, today.month)
            other["projected" if future else "received"] += h.outras_receitas or 0.0
            for it in h.items:
                cat = it["category"] or UNCATEGORISED
                by_cat[cat] = by_cat.get(cat, 0.0) + it["amount"]
                if it["category"] and it["category"] not in used:
                    used.append(it["category"])
                items.append({"year": y, "month": h.month, "is_future": future} | it)
        years.append({
            "year": y,
            "by_person": {p: {k: _r(v) for k, v in d.items()} for p, d in by_person.items()},
            "other": {k: _r(v) for k, v in other.items()},
            "other_by_category": {k: _r(v) for k, v in by_cat.items()},
        })
    cats = list(dict.fromkeys([*(custom_categories or []), *DEFAULT_INCOME_CATEGORIES, *used]))
    return {"today": today.isoformat(), "people": repo.people(), "categories": cats, "years": years, "items": items}
