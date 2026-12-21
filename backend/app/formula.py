"""A small spreadsheet formula evaluator, enough for the "Balanço financeiro" template.

Used after the app writes into a workbook: every formula that depends on the edited cells
is recomputed and its cached value is written back to the .xlsx. The app reads those cached
values (the Sumário, each category's total), so this evaluator is the app's calculation engine,
not a service to Excel (ADR-0008).

Supported: numbers, strings, booleans, + - * / ^ & %, comparisons, cell references and
ranges (optionally sheet-qualified, $-anchored), and the functions in FUNCTIONS. Anything
else raises Unsupported and the caller keeps the cell's cached value.

Google Sheets-only formulas are exported as IFERROR(__xludf.DUMMYFUNCTION("<original>"), cached);
the workbook calculator resolves the template's known ones (see workbook_calc.py).
"""

from __future__ import annotations

import math
import re
from datetime import date, datetime, timedelta

EXCEL_EPOCH = datetime(1899, 12, 30)


class Unsupported(Exception):
    """The formula uses something this evaluator does not implement."""


class XlError(Exception):
    """A spreadsheet error value (#N/A, #DIV/0!, #VALUE!...). Caught by IFERROR."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


# ---------------------------------------------------------------- tokenizer

_TOKEN_RE = re.compile(
    r"""
    (?P<ws>\s+)
  | (?P<string>"(?:[^"]|"")*")
  | (?P<colref>(?:(?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?\$?[A-Za-z]{1,3}\$?\d+:\$?[A-Za-z]{1,3})(?![\w\d($])
  | (?P<ref>(?:(?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)(?![\w(])
  | (?P<number>\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)
  | (?P<func>[A-Za-z_][\w.]*)\s*\(
  | (?P<bool>TRUE|FALSE)\b
  | (?P<op><>|<=|>=|[-+*/^&=<>%(),;])
    """,
    re.VERBOSE,
)


def tokenize(text: str) -> list[tuple[str, str]]:
    tokens, pos = [], 0
    while pos < len(text):
        m = _TOKEN_RE.match(text, pos)
        if not m:
            raise Unsupported(f"cannot tokenize at {text[pos:pos + 20]!r}")
        pos = m.end()
        kind = m.lastgroup
        if kind == "ws":
            continue
        tokens.append((kind, m.group(kind)))
    return tokens


# ---------------------------------------------------------------- parser (Pratt)

_BINARY = {
    "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1,
    "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5,
}


class _Parser:
    def __init__(self, tokens):
        self.t = tokens
        self.i = 0

    def peek(self):
        return self.t[self.i] if self.i < len(self.t) else (None, None)

    def next(self):
        tok = self.peek()
        self.i += 1
        return tok

    def expect(self, value):
        kind, v = self.next()
        if v != value:
            raise Unsupported(f"expected {value!r}, got {v!r}")

    def parse(self):
        node = self.expr(0)
        if self.i != len(self.t):
            raise Unsupported(f"trailing tokens {self.t[self.i:]}")
        return node

    def expr(self, min_prec):
        left = self.unary()
        while True:
            kind, v = self.peek()
            if kind == "op" and v == "%":
                self.next()
                left = ("bin", "/", left, ("num", 100.0))
                continue
            if kind != "op" or v not in _BINARY or _BINARY[v] < min_prec:
                return left
            self.next()
            prec = _BINARY[v]
            right = self.expr(prec + (0 if v == "^" else 1))
            left = ("bin", v, left, right)

    def unary(self):
        kind, v = self.peek()
        if kind == "op" and v in "+-":
            self.next()
            operand = self.expr(5)  # binds tighter than * / but looser than ^
            return ("neg", operand) if v == "-" else operand
        return self.atom()

    def atom(self):
        kind, v = self.next()
        if kind == "number":
            return ("num", float(v))
        if kind == "string":
            return ("str", v[1:-1].replace('""', '"'))
        if kind == "bool":
            return ("bool", v == "TRUE")
        if kind in ("ref", "colref"):
            return ("ref", v)
        if kind == "func":
            args = []
            if self.peek()[1] == ")":
                self.next()
            else:
                while True:
                    if self.peek()[1] in (",", ";", ")"):
                        args.append(("empty",))
                    else:
                        args.append(self.expr(0))
                    sep = self.next()[1]
                    if sep == ")":
                        break
                    if sep not in (",", ";"):
                        raise Unsupported(f"bad argument separator {sep!r}")
            return ("call", v.upper(), args)
        if kind == "op" and v == "(":
            node = self.expr(0)
            self.expect(")")
            return node
        raise Unsupported(f"unexpected token {v!r}")


_PARSE_CACHE: dict[str, tuple] = {}


def parse(formula: str):
    text = formula[1:] if formula.startswith("=") else formula
    node = _PARSE_CACHE.get(text)
    if node is None:
        node = _Parser(tokenize(text)).parse()
        _PARSE_CACHE[text] = node
    return node


# ---------------------------------------------------------------- references

_CELL_RE = re.compile(r"^\$?([A-Za-z]{1,3})\$?(\d+)?$")


def col_index(letters: str) -> int:
    n = 0
    for ch in letters.upper():
        n = n * 26 + ord(ch) - 64
    return n


def col_letters(index: int) -> str:
    out = ""
    while index:
        index, rem = divmod(index - 1, 26)
        out = chr(65 + rem) + out
    return out


def split_ref(ref: str) -> tuple[str | None, str]:
    if "!" in ref:
        sheet, addr = ref.rsplit("!", 1)
        if sheet.startswith("'"):
            sheet = sheet[1:-1].replace("''", "'")
        return sheet, addr
    return None, ref


def parse_addr(addr: str) -> tuple[int, int | None, int, int | None]:
    """'B3' -> (row, col, row, col); 'B3:M4'; 'B32:Z' (open-ended rows -> None)."""
    parts = addr.split(":")
    m1 = _CELL_RE.match(parts[0])
    if not m1:
        raise Unsupported(f"bad reference {addr}")
    c1, r1 = col_index(m1.group(1)), int(m1.group(2)) if m1.group(2) else None
    if len(parts) == 1:
        return r1, c1, r1, c1
    m2 = _CELL_RE.match(parts[1])
    if not m2:
        raise Unsupported(f"bad reference {addr}")
    c2, r2 = col_index(m2.group(1)), int(m2.group(2)) if m2.group(2) else None
    return r1, c1, r2, c2


class Range:
    def __init__(self, rows: list[list]):
        self.rows = rows

    def flat(self):
        for row in self.rows:
            yield from row


# ---------------------------------------------------------------- values

def to_number(v) -> float:
    if v is None or v == "":
        return 0.0
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, datetime):
        return (v - EXCEL_EPOCH).total_seconds() / 86400
    if isinstance(v, date):
        return float((v - EXCEL_EPOCH.date()).days)
    if isinstance(v, str):
        try:
            return float(v.replace(",", "."))
        except ValueError:
            raise XlError("#VALUE!")
    if isinstance(v, Range):
        raise XlError("#VALUE!")
    raise XlError("#VALUE!")


def to_bool(v) -> bool:
    if isinstance(v, str):
        if v.upper() in ("TRUE", "FALSE"):
            return v.upper() == "TRUE"
        raise XlError("#VALUE!")
    return to_number(v) != 0


def to_text(v) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def from_serial(n: float) -> datetime:
    return EXCEL_EPOCH + timedelta(days=n)


def _numbers(args, *, include_text=False):
    for a in args:
        if isinstance(a, Range):
            for v in a.flat():
                if isinstance(v, (int, float, datetime, date)) and not isinstance(v, bool):
                    yield to_number(v)
        elif a is None:
            continue
        else:
            yield to_number(a)


def _compare(op, a, b):
    if isinstance(a, str) or isinstance(b, str):
        a, b = to_text(a).lower(), to_text(b).lower()
    else:
        a, b = to_number(a), to_number(b)
    return {"=": a == b, "<>": a != b, "<": a < b, ">": a > b, "<=": a <= b, ">=": a >= b}[op]


def _rounddown(x, digits=0):
    f = 10 ** int(to_number(digits))
    return math.trunc(round(to_number(x) * f, 9)) / f


def _roundup(x, digits=0):
    f = 10 ** int(to_number(digits))
    x = round(to_number(x) * f, 9)
    return (math.ceil(x) if x > 0 else math.floor(x)) / f


def _round(x, digits=0):
    f = 10 ** int(to_number(digits))
    x = to_number(x) * f
    return math.floor(abs(x) + 0.5 + 1e-9) * (1 if x >= 0 else -1) / f


def _lookup(value, table: Range, index, approximate, vertical=True):
    rows = table.rows if vertical else [list(col) for col in zip(*table.rows)]
    idx = int(to_number(index))
    approximate = True if approximate is None else to_bool(approximate)
    if approximate:
        target, found = to_number(value), None
        for row in rows:
            key = row[0]
            if key is None or key == "" or isinstance(key, str):
                continue
            if to_number(key) <= target:
                found = row
            else:
                break
        if found is None:
            raise XlError("#N/A")
    else:
        found = next((r for r in rows if r and _compare("=", r[0], value)), None)
        if found is None:
            raise XlError("#N/A")
    if idx < 1 or idx > len(found):
        raise XlError("#REF!")
    return found[idx - 1]


def _forecast(x, ys: Range, xs: Range):
    pairs = [(to_number(a), to_number(b)) for a, b in zip(xs.flat(), ys.flat())
             if a not in (None, "") and b not in (None, "")]
    if len(pairs) < 2:
        raise XlError("#DIV/0!")
    mx = sum(p[0] for p in pairs) / len(pairs)
    my = sum(p[1] for p in pairs) / len(pairs)
    sxx = sum((p[0] - mx) ** 2 for p in pairs)
    if sxx == 0:
        raise XlError("#DIV/0!")
    b = sum((p[0] - mx) * (p[1] - my) for p in pairs) / sxx
    return my + b * (to_number(x) - mx)


def _average(*args):
    nums = list(_numbers(args))
    if not nums:
        raise XlError("#DIV/0!")
    return sum(nums) / len(nums)


def _n(v):
    if isinstance(v, Range):
        v = next(v.flat(), None)
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, (datetime, date)):
        return to_number(v)
    return 0.0


def _criteria_match(value, crit) -> bool:
    """SUMIFS criterion: a value (equality; text case-insensitive) or "<>x", ">=x", "<x"…"""
    if isinstance(crit, str):
        m = re.match(r"^(<>|>=|<=|>|<|=)(.*)$", crit)
        if m:
            op, rhs = m.group(1), m.group(2)
            try:
                rhs_v = float(rhs.replace(",", "."))
                return _compare(op, value if value not in (None, "") else 0, rhs_v) if not isinstance(value, str) else op == "<>"
            except ValueError:
                return _compare(op, to_text(value), rhs)
        if isinstance(value, str) or value is None:
            return to_text(value).strip().lower() == crit.strip().lower()
        return False
    if value is None or value == "" or isinstance(value, str):
        return False
    return abs(to_number(value) - to_number(crit)) < 1e-9


def _sumifs(sum_range, *pairs):
    if len(pairs) % 2:
        raise XlError("#VALUE!")
    total_cells = list(sum_range.flat()) if isinstance(sum_range, Range) else [sum_range]
    crits = [(list(r.flat()) if isinstance(r, Range) else [r], c) for r, c in zip(pairs[::2], pairs[1::2])]
    total = 0.0
    for i, v in enumerate(total_cells):
        if all(i < len(cells) and _criteria_match(cells[i], c) for cells, c in crits):
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                total += v
    return total


# TODAY() — overridable for tests / for a workspace's notion of "today"
TODAY_OVERRIDE: date | None = None


def _today():
    d = TODAY_OVERRIDE or date.today()
    return datetime(d.year, d.month, d.day)


def _date(y, m, d):
    y, m, d = int(to_number(y)), int(to_number(m)), int(to_number(d))
    y += (m - 1) // 12
    m = (m - 1) % 12 + 1
    return datetime(y, m, 1) + timedelta(days=d - 1)


def _as_date(v) -> datetime:
    if isinstance(v, datetime):
        return v
    if isinstance(v, date):
        return datetime(v.year, v.month, v.day)
    return from_serial(to_number(v))


def _datedif(start, end, unit):
    s, e, u = _as_date(start), _as_date(end), to_text(unit).upper()
    if e < s:
        raise XlError("#NUM!")
    if u == "D":
        return float((e - s).days)
    months = (e.year - s.year) * 12 + e.month - s.month - (1 if e.day < s.day else 0)
    if u == "M":
        return float(months)
    if u == "Y":
        return float(months // 12)
    raise Unsupported(f"DATEDIF unit {u}")


FUNCTIONS = {
    "SUM": lambda *a: sum(_numbers(a)),
    "AVERAGE": _average,
    "MIN": lambda *a: min(_numbers(a), default=0.0),
    "MAX": lambda *a: max(_numbers(a), default=0.0),
    "ABS": lambda x: abs(to_number(x)),
    "ROUNDDOWN": _rounddown,
    "ROUNDUP": _roundup,
    "ROUND": _round,
    "VLOOKUP": lambda v, t, i, a=None: _lookup(v, t, i, a, True),
    "HLOOKUP": lambda v, t, i, a=None: _lookup(v, t, i, a, False),
    "N": _n,
    "FORECAST": _forecast,
    "_XLFN.FORECAST.LINEAR": _forecast,
    "FORECAST.LINEAR": _forecast,
    "DATE": _date,
    "TODAY": _today,
    "SUMIFS": _sumifs,
    "SUMIF": lambda rng, crit, sr=None: _sumifs(sr if sr is not None else rng, rng, crit),
    "YEAR": lambda d: float(_as_date(d).year),
    "MONTH": lambda d: float(_as_date(d).month),
    "DAY": lambda d: float(_as_date(d).day),
    "DATEDIF": _datedif,
}
LAZY = {"IF", "IFERROR", "AND", "OR", "NOT"}


# ---------------------------------------------------------------- evaluator

class Evaluator:
    """Evaluates one parsed formula. `resolver` provides cell values and ranges:

        resolver.cell(sheet | None, row, col) -> value
        resolver.range(sheet | None, r1, c1, r2 | None, c2) -> list[list]
        resolver.dummy(original_formula_text) -> value   (Google Sheets-only formulas)
    """

    def __init__(self, resolver):
        self.r = resolver

    def eval(self, node):
        kind = node[0]
        if kind == "num":
            return node[1]
        if kind == "str":
            return node[1]
        if kind == "bool":
            return node[1]
        if kind == "empty":
            return None
        if kind == "neg":
            return -to_number(self.scalar(node[1]))
        if kind == "ref":
            sheet, addr = split_ref(node[1])
            r1, c1, r2, c2 = parse_addr(addr)
            if (r1, c1) == (r2, c2):
                return self.r.cell(sheet, r1, c1)
            return Range(self.r.range(sheet, r1, c1, r2, c2))
        if kind == "bin":
            _, op, a, b = node
            a, b = self.scalar(a), self.scalar(b)
            if op == "&":
                return to_text(a) + to_text(b)
            if op in ("=", "<>", "<", ">", "<=", ">="):
                return _compare(op, a, b)
            x, y = to_number(a), to_number(b)
            if op == "+":
                return x + y
            if op == "-":
                return x - y
            if op == "*":
                return x * y
            if op == "/":
                if y == 0:
                    raise XlError("#DIV/0!")
                return x / y
            if op == "^":
                return x ** y
        if kind == "call":
            return self.call(node[1], node[2])
        raise Unsupported(f"node {kind}")

    def scalar(self, node):
        v = self.eval(node)
        if isinstance(v, Range):
            if len(v.rows) == 1 and len(v.rows[0]) == 1:
                return v.rows[0][0]
            raise XlError("#VALUE!")
        return v

    def call(self, name, args):
        if name == "IF":
            cond = to_bool(self.scalar(args[0]))
            if cond:
                return self.eval(args[1]) if len(args) > 1 else True
            return self.eval(args[2]) if len(args) > 2 else False
        if name == "IFERROR":
            inner = args[0]
            if inner[0] == "call" and inner[1] == "__XLUDF.DUMMYFUNCTION":
                original = self.scalar(inner[2][0])
                return self.r.dummy(original)
            try:
                v = self.eval(inner)
                return v
            except XlError:
                return self.eval(args[1])
        if name == "AND":
            return all(to_bool(v) for v in self._flat_args(args))
        if name == "OR":
            return any(to_bool(v) for v in self._flat_args(args))
        if name == "NOT":
            return not to_bool(self.scalar(args[0]))
        fn = FUNCTIONS.get(name)
        if fn is None:
            raise Unsupported(f"function {name}")
        values = [self.eval(a) for a in args]
        try:
            return fn(*values)
        except TypeError as exc:
            raise Unsupported(f"{name}: {exc}")

    def _flat_args(self, args):
        for a in args:
            v = self.eval(a)
            if isinstance(v, Range):
                yield from (x for x in v.flat() if x not in (None, ""))
            else:
                yield v
