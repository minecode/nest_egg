"""Reader for the current ("legacy") wide-format sheet layout.

Receitas tab ("Receitas 26"):
    row 1:  '>' | janeiro | (blank) | fevereiro | (blank) | ...
            each month spans N columns, one per person (N is detected).
    rows:   labelled lines (Ordenado base, Taxa retenção irs, ..., Vencimento líquido,
            Duodécimos, Recebido (s/n), Outras receitas, Total) until the first blank row.
    later:  IRS withholding table starting at a row labelled 'a partir'
            (limite | taxa | parcela a abater).

Despesas tab ("Despesas 26"):
    row 1:  'Categoria/Mês' | janeiro .. dezembro | total
    rows:   group headings (no numbers, e.g. 'Saúde e bem-estar') followed by categories.
            Each cell is usually =SUM(a,b,c,...): the arguments are individual purchases;
            negative arguments are refunds. A 'Total' row closes the regular expenses.
    after:  'Despesas temporárias' heading + ad-hoc categories (Carro, Férias, ...),
            NOT included in the Total row (the Sumário adds them separately).

Sumário tab:
    row 1: column labels; then one row per month ('Mês' is a date), Nov/2022 onwards,
    with income, expenses, forecast, savings, investments and net worth.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from datetime import date, datetime

from .parsing import formula_items, looks_numeric, month_number, normalize, parse_bool, parse_number, split_irs_adjust, split_item_note, split_net_extras, join_item_note

# label (normalized, prefix match) -> field name. Order matters: more specific first.
PAYSLIP_LABELS: list[tuple[str, str]] = [
    ("ordenado base", "base"),
    ("taxa retencao irs", "taxa_irs"),
    ("taxa de retencao irs", "taxa_irs"),
    ("retencao irs", "retencao_irs"),
    ("taxa de contribuicao", "taxa_ss"),
    ("contribuicao para seguranca social", "contribuicao_ss"),
    ("vencimento liquido", "liquido"),
    ("duodecimos", "duodecimos"),
    ("recebido", "recebido"),
]
HOUSEHOLD_LABELS: list[tuple[str, str]] = [
    ("outras receitas", "outras_receitas"),
    ("total", "total"),
]


@dataclass
class Payslip:
    year: int
    month: int
    person: str
    base: float | None = None
    taxa_irs: float | None = None
    retencao_irs: float | None = None
    taxa_ss: float | None = None
    contribuicao_ss: float | None = None
    liquido: float | None = None
    duodecimos: bool | None = None
    recebido: bool | None = None
    extras: dict[str, float | str | None] = field(default_factory=dict)
    # amounts added at the end of the net-salary formula (subsídios, prémios, acertos)
    extra_items: list[dict] = field(default_factory=list)
    extra_total: float = 0.0
    # 'Retenção IRS' written as table amount + adjustment (payslip ≠ tables): positive amounts
    irs_tabela: float | None = None
    irs_acerto: float | None = None
    irs_acerto_note: str | None = None


@dataclass
class HouseholdIncome:
    year: int
    month: int
    outras_receitas: float = 0.0
    total_sheet: float | None = None  # the sheet's own "Total" row, for cross-checking
    # the arguments of the "Outras receitas" =SUM(...): {index, expr, amount, note, category, description}
    items: list[dict] = field(default_factory=list)


@dataclass
class IrsBracket:
    limite: float
    taxa: float
    parcela_abater: float


@dataclass
class IncomeYear:
    year: int
    tab: str
    people: list[str]
    payslips: list[Payslip]
    household: list[HouseholdIncome]
    irs_table: list[IrsBracket]


@dataclass
class ExpenseLine:
    year: int
    month: int
    section: str  # 'regular' | 'temporaria'
    group: str | None
    category: str
    amount: float
    items: list[dict] | None = None  # individual purchases recovered from =SUM(...)


@dataclass
class ExpenseYear:
    year: int
    tab: str
    categories: list[dict]  # [{section, group, category}] in sheet order
    lines: list[ExpenseLine]
    sheet_totals: dict[int, float]  # the sheet's own 'Total' row (regular only)


@dataclass
class SummaryRow:
    year: int
    month: int
    values: dict[str, object]


@dataclass
class SummarySheet:
    tab: str
    columns: list[dict]  # [{key, label}]
    rows: list[SummaryRow]
    people: list[str]  # from 'Salário base (<nome>)' headers, in order


def year_from_tab(name: str) -> int | None:
    match = re.search(r"(\d{4}|\d{2})\s*$", name.strip())
    if not match:
        return None
    year = int(match.group(1))
    return year + 2000 if year < 100 else year


def _cell(row: list, idx: int):
    return row[idx] if idx < len(row) else None


def _is_blank(row: list) -> bool:
    return all(str(c).strip() == "" for c in row if c is not None)


def find_month_header(rows: list[list], max_rows: int = 5) -> tuple[int, list[tuple[int, int]]] | None:
    """Return (row_index, [(month, column_index), ...]) of the first row naming months.

    Only the first `max_rows` rows are searched; a year may start mid-way (Receitas 22
    only has novembro/dezembro).
    """
    for r, row in enumerate(rows[:max_rows]):
        months = [(month_number(c), i) for i, c in enumerate(row[1:], start=1)]
        months = [(m, i) for m, i in months if m]
        if months:
            return r, months
    return None


def _match(label: str, table: list[tuple[str, str]]) -> str | None:
    key = normalize(label)
    for prefix, name in table:
        if key.startswith(prefix):
            return name
    return None


def _slug(label: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", normalize(label)).strip("_")


def _dated_expense_items(items: list[dict], year: int, month: int) -> list[dict]:
    """Each item with its «dd/mm» date (ISO or None) and the note without it (ADR-0006)."""
    out = []
    for it in items:
        _, when, desc = split_item_note(it.get("note"), year, month)
        out.append(it | {"note": desc, "date": when.isoformat() if when else None})
    return out


def _other_items(formula, value, year: int, month: int) -> list[dict]:
    items = formula_items(formula) if isinstance(formula, str) else None
    if items is None:
        items = [{"expr": str(value), "amount": round(value, 2), "note": None}] if value else []
    out = []
    for i, it in enumerate(items):
        if not it["amount"] and not it.get("note"):
            continue  # =SUM(0) placeholders
        cat, when, desc = split_item_note(it.get("note"), year, month, with_category=True)
        out.append(it | {"index": i, "category": cat, "description": desc, "note": join_item_note(cat, None, desc),
                         "date": when.isoformat() if when else None})
    return out


def read_income_tab(name: str, rows: list[list], people: list[str] | None = None,
                    formulas: list[list] | None = None) -> IncomeYear:
    year = year_from_tab(name)
    header = find_month_header(rows)
    if year is None or header is None:
        raise ValueError(f"Tab '{name}' does not look like a Receitas tab")
    header_row, months = header

    widths = [months[i + 1][1] - months[i][1] for i in range(len(months) - 1)]
    width = max(1, min(widths) if widths else len(people or []) or 1)
    people = list(people or [])
    people += [f"Pessoa {i + 1}" for i in range(len(people), width)]
    people = people[:width]

    payslips = {(m, p): Payslip(year, m, people[p]) for m, _ in months for p in range(width)}
    household = {m: HouseholdIncome(year, m) for m, _ in months}

    r = header_row + 1
    while r < len(rows) and not _is_blank(rows[r]):
        row = rows[r]
        label = str(_cell(row, 0) or "").strip()
        r += 1
        if not label:
            continue
        hh_field = _match(label, HOUSEHOLD_LABELS)
        ps_field = None if hh_field else _match(label, PAYSLIP_LABELS)
        for month, col in months:
            if hh_field:
                value = parse_number(_cell(row, col))
                if hh_field == "outras_receitas":
                    household[month].outras_receitas = value or 0.0
                    household[month].items = _other_items(
                        _cell(formulas[r - 1], col) if formulas is not None and r - 1 < len(formulas) else None, value,
                        year, month)
                else:
                    household[month].total_sheet = value
                continue
            for p in range(width):
                raw = _cell(row, col + p)
                slip = payslips[(month, p)]
                if ps_field in ("recebido",):
                    setattr(slip, ps_field, parse_bool(raw))
                elif ps_field == "duodecimos":
                    num = parse_number(raw)
                    slip.duodecimos = None if num is None else bool(num)
                elif ps_field:
                    setattr(slip, ps_field, parse_number(raw))
                    if ps_field == "retencao_irs" and formulas is not None:
                        adj = split_irs_adjust(_cell(formulas[r - 1], col + p) if r - 1 < len(formulas) else None)
                        if adj:
                            slip.irs_tabela, slip.irs_acerto, slip.irs_acerto_note = adj
                    if ps_field == "liquido" and formulas is not None:
                        split = split_net_extras(_cell(formulas[r - 1], col + p) if r - 1 < len(formulas) else None)
                        if split and split[1]:
                            slip.extra_items = split[1]
                            slip.extra_total = round(sum(i["amount"] for i in split[1]), 2)
                else:
                    num = parse_number(raw)
                    slip.extras[_slug(label)] = num if num is not None else (raw or None)

    irs_table: list[IrsBracket] = []
    for i, row in enumerate(rows):
        if normalize(_cell(row, 0) or "") == "a partir":
            for brow in rows[i:]:
                limite, taxa, parcela = (parse_number(_cell(brow, c)) for c in (1, 2, 3))
                if limite is None or taxa is None:
                    break
                irs_table.append(IrsBracket(limite, taxa, parcela or 0.0))
            break

    return IncomeYear(
        year=year,
        tab=name,
        people=people,
        payslips=sorted(payslips.values(), key=lambda s: (s.month, people.index(s.person))),
        household=[household[m] for m in sorted(household)],
        irs_table=irs_table,
    )


def read_expense_tab(name: str, rows: list[list], formulas: list[list] | None = None) -> ExpenseYear:
    year = year_from_tab(name)
    header = find_month_header(rows)
    if year is None or header is None:
        raise ValueError(f"Tab '{name}' does not look like a Despesas tab")
    header_row, months = header

    lines: list[ExpenseLine] = []
    categories: list[dict] = []
    sheet_totals: dict[int, float] = {}
    section, group = "regular", None
    for r in range(header_row + 1, len(rows)):
        row = rows[r]
        label = str(_cell(row, 0) or "").strip()
        if not label:
            continue
        key = normalize(label)
        values = {m: parse_number(_cell(row, col)) for m, col in months}
        has_numbers = any(v is not None for v in values.values())
        if key == "total":
            sheet_totals = {m: v or 0.0 for m, v in values.items()}
            section, group = "temporaria", "Despesas temporárias"
            continue
        if key.startswith("despesas temporarias"):
            section, group = "temporaria", label
            continue
        # A regular row without numbers is a group title. Below the Total every labelled row is an
        # extraordinary category, with or without amounts yet: a category just created there has empty
        # month cells (#200; the same rule as workbook_ops.list_categories).
        if not has_numbers and section == "regular":
            group = label
            continue
        categories.append({"section": section, "group": group, "category": label})
        frow = formulas[r] if formulas and r < len(formulas) else []
        for month, col in months:
            amount = values[month]
            if not amount:
                continue
            raw = _cell(frow, col)
            if isinstance(raw, str) and raw.startswith("="):
                items = formula_items(raw)
            else:  # a plain number is one item (editable like any other)
                items = [{"expr": f"{amount:.2f}".rstrip("0").rstrip("."), "amount": amount, "note": None}]
            if items is not None:
                items = _dated_expense_items(items, year, month)
            lines.append(ExpenseLine(year, month, section, group, label, amount, items))
    return ExpenseYear(year=year, tab=name, categories=categories, lines=lines, sheet_totals=sheet_totals)


def _to_date(value) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, (int, float)) and 20000 < value < 80000:  # Sheets serial date
        from datetime import timedelta

        return date(1899, 12, 30) + timedelta(days=int(value))
    if isinstance(value, str):
        for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%m/%d/%Y"):
            try:
                return datetime.strptime(value.strip(), fmt).date()
            except ValueError:
                pass
    return None


def read_summary_tab(name: str, rows: list[list]) -> SummarySheet:
    header = rows[0] if rows else []
    columns, used = [], set()
    for i, label in enumerate(header):
        if label in (None, ""):
            continue
        key = _slug(str(label)) or f"col_{i}"
        while key in used:
            key += "_"
        used.add(key)
        columns.append({"key": key, "label": str(label).strip(), "index": i})

    date_col = next((c["index"] for c in columns if normalize(c["label"]) == "mes"), None)
    if date_col is None:
        raise ValueError(f"Tab '{name}' has no 'Mês' column")

    people = []
    for c in columns:
        m = re.match(r"sal[aá]rio base \((.+)\)", c["label"], re.IGNORECASE)
        if m:
            people.append(m.group(1).strip())

    out = []
    for row in rows[1:]:
        d = _to_date(_cell(row, date_col))
        if not d:
            continue
        values = {}
        for c in columns:
            v = _cell(row, c["index"])
            if isinstance(v, (datetime, date)):
                v = v.isoformat()[:10]
            elif isinstance(v, str) and c["index"] != date_col and looks_numeric(v):
                v = parse_number(v)
            values[c["key"]] = v
        out.append(SummaryRow(d.year, d.month, values))
    return SummarySheet(
        tab=name,
        columns=[{"key": c["key"], "label": c["label"]} for c in columns],
        rows=out,
        people=people,
    )
