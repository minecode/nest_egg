"""Parsing helpers for values coming from the sheet.

Values may arrive already typed (Google Sheets API with UNFORMATTED_VALUE returns
floats, percentages as fractions) or as Portuguese-formatted text from a CSV export
("€3.150,00", "-€839,00", "38,36%").
"""

from __future__ import annotations

import ast
import operator
import re
import unicodedata
from datetime import date

MONTHS_PT = [
    "janeiro", "fevereiro", "março", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
]


def normalize(text: str) -> str:
    """Lowercase, strip accents and surrounding whitespace (for label matching)."""
    text = unicodedata.normalize("NFKD", str(text))
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", text).strip().lower()


_MONTH_INDEX = {normalize(m): i + 1 for i, m in enumerate(MONTHS_PT)}
_MONTH_INDEX.update({normalize(m[:3]): i + 1 for i, m in enumerate(MONTHS_PT)})


def month_number(label) -> int | None:
    """'janeiro' / 'Jan' / 'MARÇO' -> 1..12, otherwise None."""
    if label is None:
        return None
    return _MONTH_INDEX.get(normalize(label))


_NUMERIC_TEXT = re.compile(r"^\(?\s*[-+]?\s*(?:€|EUR)?\s*\d[\d.,\s]*\s*(?:€|EUR|%)?\s*\)?$", re.IGNORECASE)


def looks_numeric(text: str) -> bool:
    """True for text that is a formatted number ("1.234,56 €", "-12", "38,36%", "(5,00)"),
    False for text that merely contains digits ("Viagem Paris 2027"). parse_number is lenient
    on purpose (it drops every non-digit), so use this before coercing free-text cells."""
    return bool(_NUMERIC_TEXT.match(text.strip()))


def parse_number(value) -> float | None:
    """Parse a cell into a float. Returns None for empty / non-numeric cells.

    Percentages become fractions ("38,36%" -> 0.3836) so they match what the
    Sheets API returns for percent-formatted cells.
    """
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip()
    if not text:
        return None
    is_percent = text.endswith("%")
    negative = text.startswith("-") or (text.startswith("(") and text.endswith(")"))
    cleaned = re.sub(r"[^\d,.]", "", text)
    if not cleaned or not re.search(r"\d", cleaned):
        return None
    # Portuguese format: '.' thousands, ',' decimals. If there is no comma but a
    # single '.' followed by 1-2 digits, treat the dot as decimal separator.
    if "," in cleaned:
        cleaned = cleaned.replace(".", "").replace(",", ".")
    elif cleaned.count(".") == 1 and re.search(r"\.\d{1,2}$", cleaned):
        pass
    else:
        cleaned = cleaned.replace(".", "")
    try:
        number = float(cleaned)
    except ValueError:
        return None
    if negative:
        number = -number
    if is_percent:
        number = number / 100
    return number


def parse_bool(value) -> bool | None:
    """'y'/'s'/'sim'/'yes'/TRUE -> True, 'n'/'não'/FALSE -> False, else None."""
    if isinstance(value, bool):
        return value
    if value is None:
        return None
    text = normalize(value)
    if text in {"y", "s", "sim", "yes", "true", "1", "x"}:
        return True
    if text in {"n", "nao", "no", "false", "0"}:
        return False
    return None


# --- formula items -----------------------------------------------------------------

_OPS = {
    ast.Add: operator.add, ast.Sub: operator.sub,
    ast.Mult: operator.mul, ast.Div: operator.truediv,
    ast.USub: operator.neg, ast.UAdd: operator.pos,
}


def eval_arithmetic(expr: str) -> float | None:
    """Safely evaluate a plain arithmetic expression ('40-30', '1900*1.23'). None if not one."""
    try:
        tree = ast.parse(expr.strip().replace(",", "."), mode="eval")
    except SyntaxError:
        return None

    def ev(node):
        if isinstance(node, ast.Expression):
            return ev(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return float(node.value)
        if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
            return _OPS[type(node.op)](ev(node.left), ev(node.right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in _OPS:
            return _OPS[type(node.op)](ev(node.operand))
        raise ValueError(node)

    try:
        return ev(tree)
    except (ValueError, ZeroDivisionError):
        return None


def _split_args(text: str) -> list[str]:
    """Split function arguments on top-level commas (ignoring commas in parentheses/quotes)."""
    args, depth, cur, in_str = [], 0, "", False
    for ch in text:
        if ch == '"':
            in_str = not in_str
        elif not in_str and ch == "(":
            depth += 1
        elif not in_str and ch == ")":
            depth -= 1
        if ch == "," and depth == 0 and not in_str:
            args.append(cur)
            cur = ""
        else:
            cur += ch
    args.append(cur)
    return [a.strip() for a in args if a.strip()]


_NOTE_RE = re.compile(r'\+?\s*N\(\s*"((?:[^"]|"")*)"\s*\)', re.IGNORECASE)


def formula_items(formula) -> list[dict] | None:
    """Split a hand-typed cell formula into its individual amounts.

    '=SUM(23.75,0.65,40-30)' -> [{expr:'23.75',amount:23.75,note:None}, ..., {expr:'40-30',amount:10}]
    '=SUM(12.5+N("Pingo Doce"))' -> [{expr:'12.5', amount:12.5, note:'Pingo Doce'}]
    '=1900*1.23-1900*1.23'   -> [{expr:'1900*1.23-1900*1.23', amount: 0}]
    Returns None when the cell is not such a formula (references, other functions).
    """
    if not isinstance(formula, str) or not formula.startswith("="):
        return None
    body = formula[1:].strip()
    match = re.fullmatch(r"(?i)SUM\((.*)\)", body, re.S)
    exprs = _split_args(match.group(1)) if match else [body]
    items = []
    for expr in exprs:
        notes = [n.replace('""', '"') for n in _NOTE_RE.findall(expr)]
        clean = _NOTE_RE.sub("", expr).strip()
        amount = eval_arithmetic(clean)
        if amount is None:
            return None
        items.append({"expr": clean, "amount": round(amount, 2), "note": " · ".join(notes) or None})
    return items


_TRAILING_CONSTS = re.compile(r"((?:[+-]\d+(?:\.\d+)?)+)$")


IRS_ADJUST_NOTE = "Acerto IRS"
_IRS_ADJUST = re.compile(r'^=\s*-\(\s*(-?\d+(?:\.\d+)?)\s*\+\s*SUM\(\s*(-?\d+(?:\.\d+)?)\s*(?:\+\s*N\("((?:[^"]|"")*)"\))?\s*\)\s*\)\s*$', re.I)


def split_irs_adjust(formula) -> tuple[float, float, str | None] | None:
    """The 'Retenção IRS' cell as written by the app when the payslip differs from the tables:

    '=-(816+SUM(-1+N("Acerto IRS")))'  -> (816.0, -1.0, 'Acerto IRS')   (withheld = 816 - 1 = 815)

    i.e. withheld amount = table amount + adjustment. Anything else (the sheet's own formula, a
    plain value) has no adjustment: None."""
    if not isinstance(formula, str):
        return None
    m = _IRS_ADJUST.match(formula.strip())
    if not m:
        return None
    note = m.group(3).replace('""', '"') if m.group(3) is not None else None
    return float(m.group(1)), float(m.group(2)), note


def irs_adjust_formula(table_amount: float, adjust: float, note: str | None = None) -> str | float:
    """Inverse of split_irs_adjust: the cell content (negative, as in the sheet)."""
    fmt = lambda x: (f"{x:.2f}".rstrip("0").rstrip(".") or "0")  # noqa: E731
    if abs(adjust) < 0.005:
        return -round(table_amount, 2)
    text = (note or IRS_ADJUST_NOTE).strip().replace('"', '""')
    return f'=-({fmt(table_amount)}+SUM({fmt(adjust)}+N("{text}")))'


def split_net_extras(formula) -> tuple[str, list[dict]] | None:
    """Split a 'Vencimento líquido' formula into its core and the extra amounts added at the end.

    '=IF(B8<>1,B2+B4+B6,B2+B2/6*B8+B4+B6-0.01)+212.4'        -> core '=IF(...)', [212.4]
    '=IF(...)+SUM(120+N("Subsídio de refeição"),50+N("Prémio"))' -> core '=IF(...)', [120, 50] with notes
    '=B2+B2/6*B8+B4+B6-0.01'                                   -> no extras (cent rounding)
    None when the cell is not a formula.
    """
    if not isinstance(formula, str) or not formula.startswith("="):
        return None
    f = formula.strip()
    if f.endswith(")"):
        depth, i = 0, len(f) - 1
        in_str = False
        while i >= 0:
            ch = f[i]
            if ch == '"':
                in_str = not in_str
            elif not in_str and ch == ")":
                depth += 1
            elif not in_str and ch == "(":
                depth -= 1
                if depth == 0:
                    break
            i -= 1
        head = f[:i]
        if re.search(r"\+\s*SUM$", head, re.I):
            core = re.sub(r"\+\s*SUM$", "", head, flags=re.I).rstrip()
            items = formula_items("=SUM" + f[i:])
            if items is not None and len(core) > 1:
                return core, items
        return f, []
    compact = f.replace(" ", "")
    m = _TRAILING_CONSTS.search(compact)
    if not m or m.start() <= 1:
        return f, []
    core, tail = compact[:m.start()], m.group(1)
    terms = re.findall(r"[+-]\d+(?:\.\d+)?", tail)
    if not core.endswith(")") and abs(sum(float(t) for t in terms)) < 0.05:
        return f, []  # cent rounding of a hand-written formula, not an extra
    return core, [{"expr": t.lstrip("+"), "amount": round(float(t), 2), "note": None} for t in terms]


_INCOME_CAT = re.compile(r"^\s*\[([^\]]+)\]\s*(.*)$", re.S)
_ITEM_DATE = re.compile(r"^(\d{1,2})/(\d{1,2})(?=\s|$)\s*(.*)$", re.S)


def item_date(day: int, month: int, sheet_year: int, column_month: int) -> date | None:
    """The date of a «dd/mm» written in the item of a month column: the sheet's year, or the
    year next to it when the date crosses the turn of the year (a December date in a January
    column is of the previous year; a January date in a December column, of the next one).
    None when the day does not exist or the date is more than one month away from the column."""
    for year in (sheet_year - 1, sheet_year, sheet_year + 1):
        if abs((year * 12 + month) - (sheet_year * 12 + column_month)) <= 1:
            try:
                return date(year, month, day)
            except ValueError:
                return None
    return None


def date_in_window(value: date, sheet_year: int, column_month: int) -> bool:
    """Can an item of this month column carry this date (the column's month ± 1)?"""
    return item_date(value.day, value.month, sheet_year, column_month) == value


def split_item_note(note: str | None, sheet_year: int, column_month: int, *,
                    with_category: bool = False) -> tuple[str | None, date | None, str | None]:
    """The parts of an item's note (ADR-0006): «dd/mm descrição» for an expense,
    «[Categoria] dd/mm descrição» for an «Outras receitas» item (`with_category`).

    '05/12 Pingo Doce' (Despesas 26, December) -> (None, date(2026, 12, 5), 'Pingo Doce')
    '[Reembolsos] 30/12 MB WAY' (Receitas 27, January) -> ('Reembolsos', date(2026, 12, 30), 'MB WAY')
    A «dd/mm» that is no date of this column (impossible day, months away) stays in the
    description, without error."""
    if not note:
        return None, None, None
    category, rest = None, note
    if with_category:
        m = _INCOME_CAT.match(note)
        if m:
            category, rest = m.group(1).strip() or None, m.group(2)
    rest = rest.strip()
    m = _ITEM_DATE.match(rest)
    if m:
        found = item_date(int(m.group(1)), int(m.group(2)), sheet_year, column_month)
        if found is not None:
            return category, found, m.group(3).strip() or None
    return category, None, rest or None


def join_item_note(category: str | None, when: date | None, description: str | None) -> str | None:
    """Inverse of split_item_note: the text of the item's N("…")."""
    category = (category or "").strip().replace("[", "(").replace("]", ")")
    parts = [f"[{category}]" if category else "", f"{when.day:02d}/{when.month:02d}" if when else "",
             (description or "").strip()]
    return " ".join(p for p in parts if p) or None




def split_income_note(note: str | None) -> tuple[str | None, str | None]:
    """'[Reembolsos] 03/06 MB WAY de João' -> ('Reembolsos', '03/06 MB WAY de João')."""
    if not note:
        return None, None
    m = _INCOME_CAT.match(note)
    if not m:
        return None, note.strip() or None
    return m.group(1).strip() or None, m.group(2).strip() or None


def join_income_note(category: str | None, description: str | None) -> str | None:
    return join_item_note(category, None, description)
