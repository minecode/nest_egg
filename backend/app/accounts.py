"""Accounts (contas): several investment / savings / current accounts behind the Sumário.

Three tabs in the workbook, so the sheet keeps working on its own:

  'Tipos de conta'     Tipo | Agrega em (Sumário) | Nota
  'Contas'             Conta | Tipo | Saldo inicial | Ativa (s/n) | Nota | Agrega em (fórmula)
  'Movimentos contas'  Ano | Mês | Conta | Agrega em (fórmula) | Reforço | Rendimento | Nota | Liquidação | Ligado a

"Agrega em" is one of the Sumário buckets: Investimento (column R), Poupança (column O) or
Outras contas (a new column next to the others). The Sumário's monthly reinforcement and
interest columns become SUMIFS over 'Movimentos contas', so a reinforcement written in the
app or directly in the sheet lands in the same place. The main current account is the
Sumário's "Disponível" and is not listed in 'Contas'.

Every workbook of the current format has the three tabs (ADR-0007): an old workbook gets them from
the migration script (app/migration.py, scripts/migrate_workbook.py), never from the app.
"""

from __future__ import annotations

import re
from pathlib import Path

from .parsing import MONTHS_PT, normalize, parse_number
from .xlsx_writer import cell_ref

TYPES = "Tipos de conta"
ACCOUNTS = "Contas"
MOVES = "Movimentos contas"
SUMMARY = "Sumário"
BUCKETS = ["Investimento", "Poupança", "Outras contas"]
MAX_ROWS = 5000

_Q = lambda s: f"'{s}'"  # noqa: E731
MV = lambda col: f"{_Q(MOVES)}!${col}$2:${col}${MAX_ROWS}"  # noqa: E731
AC = lambda col: f"{ACCOUNTS}!${col}$2:${col}$500"  # noqa: E731


# Each movement or income is a row of its own (ADR-0012). Money from the main account is a Reforço +x without a kind,
# an income a Rendimento ±x without a kind. Money that leaves an account has its kind in column H:
#   Conta principal  the money goes back to the main account   → Reforço −x (Disponível +x)
#   Receita          it arrived as an income already registered → Rendimento −x (the income moves Disponível)
#   Transferência    to another account                         → Reforço −x here, +x on the other account
#   Levantamento     withdrawn directly (cash, paid from there)  → Rendimento −x (leaves the household)
#                    with FROM_OUTSIDE in column I, the opposite: money from outside every account → Rendimento +x
# The Sumário formulas do not change: the reforço column moves the Disponível, the rendimento column does not.
LIQ_KINDS = {"principal": "Conta principal", "receita": "Receita", "transferencia": "Transferência", "levantamento": "Levantamento"}
LIQ_HEADERS = ("Liquidação", "Ligado a")
FROM_OUTSIDE = "← Fora das contas"


def _liq_kind(v) -> str | None:
    if v in (None, ""):
        return None
    n = normalize(str(v))
    return next((k for k, label in LIQ_KINDS.items() if normalize(label) == n or k == n), "principal")


def _as_written(kind, label, reforco: float, rendimento: float, link) -> bool:
    """False for a row with a kind that the app never writes: another label, the amount in the other column or with
    the other sign, a transfer that points nowhere. Writing it again would move a total (hand-made, ADR-0008)."""
    if kind is None:
        return True
    if normalize(str(label)) not in (kind, normalize(LIQ_KINDS[kind])):
        return False
    if kind == "transferencia":
        return not rendimento and str(link or "")[:1] in ("→", "←")
    if kind == "levantamento" and link == FROM_OUTSIDE:
        return rendimento >= 0 and not reforco
    return (reforco <= 0 and not rendimento) if kind == "principal" else (rendimento <= 0 and not reforco)


def _ops():
    from . import workbook_ops
    return workbook_ops


def _err(msg, code="validation"):
    return _ops().OpError(msg, code)


def enabled(values) -> bool:
    """The three tabs are there (always, in the current format, unless deleted by hand)."""
    return ACCOUNTS in values and MOVES in values and TYPES in values


# ------------------------------------------------------------------ reading

def _rows(values, sheet):
    grid = values.get(sheet) or []
    return [(i, row) for i, row in enumerate(grid[1:], start=2)]


def _cell(row, i):
    return row[i] if i < len(row) else None


def read_accounts(values) -> dict:
    if not enabled(values):  # only when the tabs were deleted by hand: nothing to show
        return {"types": [], "accounts": [], "movements": [], "buckets": BUCKETS}
    types = [{"row": r, "name": str(_cell(row, 0)).strip(), "bucket": str(_cell(row, 1) or "").strip(), "note": _cell(row, 2)}
             for r, row in _rows(values, TYPES) if _cell(row, 0) not in (None, "")]
    bucket_of = {normalize(t["name"]): t["bucket"] for t in types}
    accounts = []
    for r, row in _rows(values, ACCOUNTS):
        name = _cell(row, 0)
        if name in (None, ""):
            continue
        t = str(_cell(row, 1) or "").strip()
        accounts.append({
            "row": r, "name": str(name).strip(), "type": t, "bucket": bucket_of.get(normalize(t), ""),
            "initial": parse_number(_cell(row, 2)) or 0.0,
            "active": str(_cell(row, 3) or "s").strip().lower() not in ("n", "nao", "não", "no"),
            "note": _cell(row, 4),
        })
    movements = []
    for r, row in _rows(values, MOVES):
        y, m, acc = parse_number(_cell(row, 0)), parse_number(_cell(row, 1)), _cell(row, 2)
        if not y or not m or acc in (None, ""):
            continue
        ref, ren, kind, link = parse_number(_cell(row, 4)) or 0.0, parse_number(_cell(row, 5)) or 0.0, _liq_kind(_cell(row, 7)), _cell(row, 8) or None
        movements.append({
            "row": r, "year": int(y), "month": int(m), "account": str(acc).strip(), "reforco": ref, "rendimento": ren,
            "note": _cell(row, 6), "kind": kind, "link": link, "as_written": _as_written(kind, _cell(row, 7), ref, ren, link),
        })
    return {"types": types, "accounts": accounts, "movements": movements, "buckets": BUCKETS}


def balances(data: dict, months: list[tuple[int, int]]) -> dict[str, list[dict]]:
    """Per account, for each (year, month): reforço and rendimento (the rows without a kind), the
    liquidations (negative = money that left the account) and the balance at month end. `entradas` and
    `saidas` (negative) are the same movements by direction: reforço + liquidação = entradas + saídas."""
    by = {}
    for mv in data["movements"]:
        cell = by.setdefault(normalize(mv["account"]), {}).setdefault((mv["year"], mv["month"]), [0.0, 0.0, 0.0, 0.0, 0.0])
        moved = mv["reforco"] + (mv["rendimento"] if mv.get("kind") else 0.0)
        cell[3 if moved > 0 else 4] += moved
        if mv.get("kind"):
            cell[2] += moved
        else:
            cell[0] += mv["reforco"]
            cell[1] += mv["rendimento"]
    out = {}
    for a in data["accounts"]:
        bal = a["initial"]
        series = []
        moves = by.get(normalize(a["name"]), {})
        for k in [k for k in moves if months and k < months[0]]:
            bal += sum(moves[k][:3])
        for ym in months:
            ref, ren, liq, into, out_of = moves.get(ym, (0.0,) * 5)
            bal += ref + ren + liq
            series.append({"year": ym[0], "month": ym[1], "reforco": round(ref, 2), "rendimento": round(ren, 2),
                           "liquidacao": round(liq, 2), "entradas": round(into, 2), "saidas": round(out_of, 2),
                           "saldo": round(bal, 2)})
        out[a["name"]] = series
    return out


# ------------------------------------------------------------------ helpers

def _header_cols(ctx, sheet) -> dict[str, int]:
    out = {}
    for c, v in enumerate(ctx.values[sheet][0], start=1):
        if v not in (None, ""):
            out.setdefault(normalize(str(v)), c)
    return out


def _col(cols: dict[str, int], *prefixes) -> int:
    for p in prefixes:
        for name, c in cols.items():
            if name == p:
                return c
    for p in prefixes:
        for name, c in cols.items():
            if name.startswith(p):
                return c
    raise _err(f"O Sumário não tem a coluna '{prefixes[0]}'", "file_damaged")


def _letter(c: int) -> str:
    return cell_ref(1, c)[:-1]


def _set_widths(doc, sheet, widths: list[float]) -> None:
    part = doc.sheet_part(sheet)
    xml = doc.text(part)
    if "<cols>" in xml:
        return
    cols = "".join(f'<col min="{i}" max="{i}" width="{w}" customWidth="1"/>' for i, w in enumerate(widths, 1))
    doc.set_text(part, xml.replace("<sheetData", f"<cols>{cols}</cols><sheetData", 1))


def _bucket_formula(r: int) -> str:
    return f'=IFERROR(VLOOKUP(B{r},{_Q(TYPES)}!$A$2:$B$100,2,FALSE),"")'


def _move_bucket_formula(r: int) -> str:
    return f'=IFERROR(VLOOKUP(C{r},{ACCOUNTS}!$A$2:$F$500,6,FALSE),"")'


# ------------------------------------------------------------------ editing

def _need(ctx):
    if not enabled(ctx.values):
        raise _err("O ficheiro de dados não tem as folhas das contas.", "file_damaged")
    return read_accounts(ctx.values)


def _free_row(ctx, sheet) -> int:
    grid = ctx.values.get(sheet) or []
    n = ctx.max_row(sheet)
    for r in range(2, n + 1):
        if ctx.cell(sheet, r, 1) in (None, "") and r - 1 < len(grid):
            return r
    return n + 1


def _check_bucket(bucket):
    if bucket not in BUCKETS:
        raise _err(f"'Agrega em' tem de ser um de: {', '.join(BUCKETS)}")


def add_type(path, *, name: str, bucket: str, note: str | None = None):
    _check_bucket(bucket)
    name = name.strip()

    def edit(doc, ctx):
        data = _need(ctx)
        if any(normalize(t["name"]) == normalize(name) for t in data["types"]):
            raise _err(f"Já existe o tipo '{name}'")
        r = _free_row(ctx, TYPES)
        doc.set_value(TYPES, cell_ref(r, 1), name)
        doc.set_value(TYPES, cell_ref(r, 2), bucket)
        doc.set_value(TYPES, cell_ref(r, 3), note or None)
        return {"row": r}
    return _ops()._commit(path, edit)


def update_type(path, *, old: str, name: str | None = None, bucket: str | None = None, note: str | None = None):
    if bucket:
        _check_bucket(bucket)

    def edit(doc, ctx):
        data = _need(ctx)
        t = next((t for t in data["types"] if normalize(t["name"]) == normalize(old)), None)
        if not t:
            raise _err(f"O tipo '{old}' não existe", "not_found")
        if name and name.strip() != t["name"]:
            if any(normalize(x["name"]) == normalize(name) for x in data["types"]):
                raise _err(f"Já existe o tipo '{name}'")
            doc.set_value(TYPES, cell_ref(t["row"], 1), name.strip())
            for a in data["accounts"]:
                if normalize(a["type"]) == normalize(old):
                    doc.set_value(ACCOUNTS, cell_ref(a["row"], 2), name.strip())
        if bucket:
            doc.set_value(TYPES, cell_ref(t["row"], 2), bucket)
        if note is not None:
            doc.set_value(TYPES, cell_ref(t["row"], 3), note or None)
        return {"row": t["row"]}
    return _ops()._commit(path, edit)


def delete_type(path, *, name: str):
    def edit(doc, ctx):
        data = _need(ctx)
        t = next((t for t in data["types"] if normalize(t["name"]) == normalize(name)), None)
        if not t:
            raise _err(f"O tipo '{name}' não existe", "not_found")
        used = [a["name"] for a in data["accounts"] if normalize(a["type"]) == normalize(name)]
        if used:
            raise _err(f"O tipo '{name}' está em uso por: {', '.join(used)}")
        for c in (1, 2, 3):
            doc.set_value(TYPES, cell_ref(t["row"], c), None)
        return {"row": t["row"]}
    return _ops()._commit(path, edit)


def add_account(path, *, name: str, type: str, initial: float = 0.0, note: str | None = None):
    name = name.strip()

    def edit(doc, ctx):
        data = _need(ctx)
        if not name:
            raise _err("Indica o nome da conta")
        if any(normalize(a["name"]) == normalize(name) for a in data["accounts"]):
            raise _err(f"Já existe a conta '{name}'")
        if not any(normalize(t["name"]) == normalize(type) for t in data["types"]):
            raise _err(f"O tipo '{type}' não existe", "not_found")
        r = _free_row(ctx, ACCOUNTS)
        doc.set_value(ACCOUNTS, cell_ref(r, 1), name)
        doc.set_value(ACCOUNTS, cell_ref(r, 2), type)
        doc.set_value(ACCOUNTS, cell_ref(r, 3), initial or 0)
        doc.set_value(ACCOUNTS, cell_ref(r, 4), "s")
        doc.set_value(ACCOUNTS, cell_ref(r, 5), note or None)
        doc.set_formula(ACCOUNTS, cell_ref(r, 6), _bucket_formula(r))
        return {"row": r}
    return _ops()._commit(path, edit)


def update_account(path, *, old: str, name: str | None = None, type: str | None = None,
                   initial: float | None = None, active: bool | None = None, note: str | None = None):
    def edit(doc, ctx):
        data = _need(ctx)
        a = next((a for a in data["accounts"] if normalize(a["name"]) == normalize(old)), None)
        if not a:
            raise _err(f"A conta '{old}' não existe", "not_found")
        if name and name.strip() != a["name"]:
            if any(normalize(x["name"]) == normalize(name) for x in data["accounts"]):
                raise _err(f"Já existe a conta '{name}'")
            doc.set_value(ACCOUNTS, cell_ref(a["row"], 1), name.strip())
            for mv in data["movements"]:
                if normalize(mv["account"]) == normalize(old):
                    doc.set_value(MOVES, cell_ref(mv["row"], 3), name.strip())
                # transfer halves point at each other by account name ("→ X" / "← X", see
                # _liq_group): rename those links too, or the pair is orphaned and deleting or
                # editing one half leaves the other behind (money appears or is counted twice)
                link = str(mv.get("link") or "")
                if mv.get("kind") == "transferencia" and link[:1] in ("→", "←") and normalize(link[1:].strip()) == normalize(old):
                    doc.set_value(MOVES, cell_ref(mv["row"], 9), f"{link[0]} {name.strip()}")
        if type:
            if not any(normalize(t["name"]) == normalize(type) for t in data["types"]):
                raise _err(f"O tipo '{type}' não existe", "not_found")
            doc.set_value(ACCOUNTS, cell_ref(a["row"], 2), type)
        if initial is not None:
            doc.set_value(ACCOUNTS, cell_ref(a["row"], 3), initial)
        if active is not None:
            doc.set_value(ACCOUNTS, cell_ref(a["row"], 4), "s" if active else "n")
        if note is not None:
            doc.set_value(ACCOUNTS, cell_ref(a["row"], 5), note or None)
        return {"row": a["row"]}
    return _ops()._commit(path, edit)


def delete_account(path, *, name: str):
    """Removes the account and its movements (cells cleared; the totals drop accordingly)."""
    def edit(doc, ctx):
        data = _need(ctx)
        a = next((a for a in data["accounts"] if normalize(a["name"]) == normalize(name)), None)
        if not a:
            raise _err(f"A conta '{name}' não existe", "not_found")
        for c in range(1, 7):
            doc.set_value(ACCOUNTS, cell_ref(a["row"], c), None)
        n = 0
        for mv in data["movements"]:
            if normalize(mv["account"]) == normalize(name):
                for c in range(1, 10):
                    doc.set_value(MOVES, cell_ref(mv["row"], c), None)
                n += 1
        return {"row": a["row"], "movements_removed": n}
    return _ops()._commit(path, edit)


# ------------------------------------------------------------------ movements and income, one by one (ADR-0012)
#
# The app shows a row (two for a transfer) as an entry: a movement of `amount` from `source` to `target`, or an
# income of the account `target`. An end is {"kind": "main" | "account" | "outside", "name": the account's name | None}.
# A row without a kind can hold a movement and an income (the ones typed in the old monthly grid): two entries,
# told apart by their type.

HAND_MADE_TEXT = "Este movimento foi escrito à mão no ficheiro e a app não o consegue alterar. Podes apagá-lo e registá-lo de novo."
MAIN = {"kind": "main", "name": None}
OUTSIDE = {"kind": "outside", "name": None}


def account_end(name: str) -> dict:
    return {"kind": "account", "name": name}


def _linked(mv: dict) -> str:
    """The account a transfer half points at ("→ X" / "← X")."""
    return str(mv.get("link") or "").lstrip("→←").strip()


def _pairs(movements: list[dict]) -> dict[int, dict]:
    """{row: the other half} of the transfers with both halves in the file. Each half has one pair at most, also
    when two transfers are equal."""
    halves = [m for m in movements if m.get("kind") == "transferencia"]
    out: dict[int, dict] = {}
    for a in (m for m in halves if m["reforco"] < 0):
        b = next((m for m in halves if m["row"] not in out and m["reforco"] > 0
                  and (m["year"], m["month"]) == (a["year"], a["month"])
                  and normalize(m["account"]) == normalize(_linked(a)) and normalize(_linked(m)) == normalize(a["account"])
                  and abs(m["reforco"] + a["reforco"]) < 0.005), None)
        if b:
            out[a["row"]], out[b["row"]] = b, a
    return out


def entries(data: dict) -> list[dict]:
    """The movements and the income of 'Movimentos contas', one by one, by month and row. `editable`: False for a row
    written by hand in a way the app never does, which can only be deleted; `fixed_note`: the note says what the row
    is (savings_rule.NOTE) and stays."""
    from .savings_rule import NOTE
    pairs = _pairs(data["movements"])
    names = {normalize(a["name"]): a["name"] for a in data["accounts"]}  # a row typed by hand may write it another way
    out = []

    def end(name):
        return account_end(names.get(normalize(name), name))

    def add(mv, type, amount, source, target, income=None):
        if not round(amount, 2):
            return
        if type == "movimento" and amount < 0:  # e.g. a negative reforço typed in the old grid: money going back
            amount, source, target = -amount, target, source
        out.append({"row": mv["row"], "type": type, "year": mv["year"], "month": mv["month"], "amount": round(amount, 2),
                    "source": source, "target": target, "note": None if mv["note"] in (None, "") else str(mv["note"]), "income": income,
                    "editable": mv["as_written"], "fixed_note": str(mv["note"] or "").strip() == NOTE})

    for mv in data["movements"]:
        if not 1 <= mv["month"] <= 12:  # typed by hand: no month of the Sumário nor of the balances has it
            continue
        here = end(mv["account"])
        moved = mv["reforco"] + mv["rendimento"]
        if mv["kind"] is None:
            add(mv, "movimento", mv["reforco"], MAIN, here)
            add(mv, "rendimento", mv["rendimento"], None, here)
        elif mv["kind"] == "transferencia":
            if mv["reforco"] > 0 and mv["row"] in pairs:
                continue  # shown once, from its source
            add(mv, "movimento", moved, end(_linked(mv)), here)
        elif mv["kind"] == "levantamento":
            add(mv, "movimento", -moved, here, OUTSIDE)
        else:
            add(mv, "movimento", -moved, here, MAIN, income=str(mv["link"] or LIQ_KINDS["receita"]) if mv["kind"] == "receita" else None)
    return sorted(out, key=lambda e: (e["year"], e["month"], e["row"]))


def _account(data, name):
    a = next((a for a in data["accounts"] if normalize(a["name"]) == normalize(name or "")), None)
    if not a:
        raise _err(f"A conta «{name}» não existe" if name else "Escolhe a conta", "not_found" if name else "validation")
    return a["name"]


_INCOME_LINK = re.compile(r"receitas (\d\d) · (\w{3}) · (.*) · ([^·]*)", re.I)


def has_income_link(data: dict, incomes: list[dict], item: dict) -> bool:
    """Does a movement say that its money is `item`, one of `incomes` («Já o registei como receita»)? The link is the text
    the form wrote («Receitas 26 · nov · Vendas · 40,55 €»): the income of that month and amount, so two equal ones are
    one here. When there is none, it was edited since: it is the one that still has the text and the month or the amount."""
    def cents(i):
        return round(i["amount"] * 100)

    def text(i):
        description = i["description"] if i["description"] is not None else i["note"]
        return normalize(" · ".join(t for t in (i["category"], description) if t) or "sem descrição")

    if item["amount"] < 0:  # the form offers only money that came in
        return False
    at = (item["year"], item["month"])
    for mv in data["movements"]:
        m = _INCOME_LINK.fullmatch(str(mv["link"] or "")) if mv.get("kind") == "receita" else None
        month = m and next((n for n, name in enumerate(MONTHS_PT, start=1) if name[:3] == m[2].lower()), None)
        if not month:
            continue
        there, amount = (2000 + int(m[1]), month), int(re.sub(r"\D", "", m[4]) or 0)
        if any((i["year"], i["month"]) == there and cents(i) == amount for i in incomes):
            if at == there and cents(item) == amount:
                return True
        elif text(item) == normalize(m[3]) and (at == there or cents(item) == amount):
            return True
    return False


def account_name(values, name: str) -> str:
    """The name of an account as the file has it; refused when there is none."""
    return _account(read_accounts(values), name)


def _rows_of(data, *, type: str, amount: float, source: dict | None, target: dict, income: str | None = None,
             link: str | None = None) -> list[tuple]:
    """(account, reforço, rendimento, kind, ligado a) of the rows an entry is written in."""
    amount = round(float(amount), 2) or 0
    if not amount:
        raise _err("Indica o valor")
    if type == "rendimento":
        return [(_account(data, target["name"]), None, amount, None, None)]
    if amount < 0:
        raise _err("O valor tem de ser maior do que 0. Para o sentido contrário, troca «De» e «Para»")
    ends = (source or MAIN)["kind"], target["kind"]
    if ends == ("main", "account"):
        return [(_account(data, target["name"]), amount, None, None, None)]
    if ends == ("outside", "account"):
        return [(_account(data, target["name"]), None, amount, "levantamento", FROM_OUTSIDE)]
    if ends == ("outside", "main"):
        raise _err("O dinheiro que entra de fora na conta principal regista-se em Receitas")
    if ends[0] != "account":
        raise _err("Escolhe duas contas diferentes")
    src = _account(data, source["name"])
    if ends[1] == "outside":
        return [(src, None, -amount, "levantamento", link)]
    if ends[1] == "main":
        return [(src, None, -amount, "receita", income)] if income else [(src, -amount, None, "principal", "Conta principal")]
    dst = _account(data, target["name"])
    if dst == src:
        raise _err("Escolhe duas contas diferentes")
    return [(src, -amount, None, "transferencia", f"→ {dst}"), (dst, amount, None, "transferencia", f"← {src}")]


def _next_row(ctx, taken: set[int]) -> int:
    """The first row with nothing typed in it (a row half typed by hand is not free), after the ones in `taken`."""
    last, r = ctx.max_row(MOVES), max(taken) + 1 if taken else 2
    while r <= last and any(ctx.cell(MOVES, r, c) not in (None, "") for c in (1, 2, 3, 5, 6, 7, 8, 9)):
        r += 1
    if r > MAX_ROWS:  # the totals of the Sumário stop there: a movement after it would not count
        raise _err("O ficheiro já não tem espaço para mais movimentos das contas")
    return r


def _write_rows(doc, ctx, rows: list[tuple], *, year: int, month: int, note: str | None, taken: set[int], reuse=()) -> list[int]:
    """Each of `rows` (see _rows_of) in a row of its own, never merged with another: first in `reuse`, then in free
    ones. The rows of `reuse` left over are cleared (a transfer that became a single row)."""
    free = list(reuse)
    out = []
    for name, reforco, rendimento, kind, link in rows:
        row = free.pop(0) if free else _next_row(ctx, taken)
        taken.add(row)
        if kind:
            for c, h in enumerate(LIQ_HEADERS, 8):
                if not str(ctx.cell(MOVES, 1, c) or "").strip():
                    doc.set_value(MOVES, cell_ref(1, c), h)
        for c, v in ((1, int(year)), (2, int(month)), (3, name), (5, reforco), (6, rendimento), (7, (note or "").strip() or None)):
            doc.set_value(MOVES, cell_ref(row, c), v)
        doc.set_formula(MOVES, cell_ref(row, 4), _move_bucket_formula(row))
        if kind or row in reuse:  # a free row has nothing there
            doc.set_value(MOVES, cell_ref(row, 8), LIQ_KINDS[kind] if kind else None)
            doc.set_value(MOVES, cell_ref(row, 9), link)
        out.append(row)
    for row in free:
        _clear_row(doc, row)
    return out


def _clear_row(doc, row: int) -> None:
    for c in range(1, 10):
        doc.set_value(MOVES, cell_ref(row, c), None)


def write_movements(doc, ctx, items: list[dict]) -> list[int]:
    """Reforços from the main account inside an edit, each in a row of its own (the migration script)."""
    data, taken = _need(ctx), set()
    return [r for it in items for r in _write_rows(
        doc, ctx, [(_account(data, it["account"]), round(it["reforco"], 2), None, None, None)],
        year=it["year"], month=it["month"], note=it.get("note"), taken=taken)]


def _ensure_month(ctx, year: int, month: int) -> None:
    """A year still to come is created by its first movement (ADR-0010); a month that is not in the Sumário is refused,
    or the amount would leave the account without reaching a total. The years before the file's first one are its
    opening balances, also when the Sumário has a row for them."""
    from .years import file_years
    ops = _ops()
    have = file_years(ctx.values)
    if have and year < have[0]:
        raise _err(f"O ficheiro não tem o ano {year}", "year_missing")
    try:
        ops._summary_row(ctx, year, month)
    except ops.OpError as e:
        if e.code != "file_damaged" or year not in have:
            raise
        raise _err("O ficheiro não tem totais desse mês, por isso o valor não ia contar. Escolhe outro mês") from None


def _same(entry: dict, expected: dict) -> bool:
    def end(e):
        return (e["kind"], normalize(e.get("name") or "")) if e else None
    return (all(entry[k] == expected[k] for k in ("type", "year", "month")) and abs(entry["amount"] - expected["amount"]) < 0.005
            and all((entry[k] or None) == (expected.get(k) or None) for k in ("note", "income"))
            and end(entry["source"]) == end(expected.get("source")) and end(entry["target"]) == end(expected["target"]))


def _take(doc, data, row: int, expected: dict) -> tuple[dict, dict, list[int]]:
    """(the entry, the row's movement, the rows it leaves free) for the entry the screen showed. The other entry of a shared
    row stays where it is: only this one's cell is cleared."""
    entry = next((e for e in entries(data) if e["row"] == row and e["type"] == expected["type"]), None)
    if not entry or not _same(entry, expected):
        raise _err(_ops().CONFLICT_TEXT, "conflict")
    mv = next(m for m in data["movements"] if m["row"] == row)
    if mv["kind"] is None and round(mv["reforco"], 2) and round(mv["rendimento"], 2):
        doc.set_value(MOVES, cell_ref(row, 5 if entry["type"] == "movimento" else 6), None)
        return entry, mv, []
    other = _pairs(data["movements"]).get(row)
    return entry, mv, [row] + ([other["row"]] if other else [])


def add_entry(path, *, type: str, year: int, month: int, amount: float, target: dict, source: dict | None = None,
              note: str | None = None, income: str | None = None, until_month: int | None = None):
    """A movement between two accounts, or an income of one, in rows of its own. `until_month` repeats it in each
    month up to that one, of the same year, in the same commit. `income`: the income already recorded that this
    money is, so it does not count twice (account → main account)."""
    last = until_month or month

    def edit(doc, ctx):
        if last < month:
            raise _err("O último mês tem de ser depois do primeiro")
        if income and last > month:
            raise _err("Uma receita já registada só corresponde a um movimento")
        data = _need(ctx)
        rows = _rows_of(data, type=type, amount=amount, source=source, target=target, income=income)
        for m in range(month, last + 1):
            _ensure_month(ctx, year, m)
        taken: set[int] = set()
        return {"rows": [r for m in range(month, last + 1)
                         for r in _write_rows(doc, ctx, rows, year=year, month=m, note=note, taken=taken)]}
    return _ops()._commit(path, edit)


def add_statement_moves(path, items: list[dict], here: dict = MAIN):
    """The movements of a bank statement, the one of the account `here`, each in a row and a month of its own, in one
    commit. `amount` as the bank shows it: below 0 the money went from `here` to the end `other`, above 0 it came from
    there. `other` None: an income of `here`."""
    def edit(doc, ctx):
        data, taken, out = _need(ctx), set(), []
        for it in items:
            if it["other"] is None:
                rows = _rows_of(data, type="rendimento", amount=it["amount"], source=None, target=here)
            else:
                source, target = (here, it["other"]) if it["amount"] < 0 else (it["other"], here)
                rows = _rows_of(data, type="movimento", amount=abs(it["amount"]), source=source, target=target)
            _ensure_month(ctx, it["year"], it["month"])
            out += _write_rows(doc, ctx, rows, year=it["year"], month=it["month"], note=it.get("note"), taken=taken)
        return {"rows": out}
    return _ops()._commit(path, edit)


def update_entry(path, *, row: int, expected: dict, type: str, year: int, month: int, amount: float, target: dict,
                 source: dict | None = None, note: str | None = None, income: str | None = None):
    """Rewrite an entry (any field, both ends included) in the rows it already has."""
    def edit(doc, ctx):
        data = _need(ctx)
        entry, mv, reuse = _take(doc, data, row, expected)
        if not entry["editable"]:
            raise _err(HAND_MADE_TEXT, "cell_not_editable")
        rows = _rows_of(data, type=type, amount=amount, source=source, target=target, income=income,
                        link=mv["link"] if mv["kind"] == "levantamento" and mv["link"] != FROM_OUTSIDE else None)
        if (year, month) != (mv["year"], mv["month"]):
            _ensure_month(ctx, year, month)
        return {"rows": _write_rows(doc, ctx, rows, year=year, month=month, note=entry["note"] if entry["fixed_note"] else note,
                                    taken=set(), reuse=reuse)}
    return _ops()._commit(path, edit)


def delete_entry(path, *, row: int, expected: dict):
    """Remove an entry (a transfer with its two halves)."""
    def edit(doc, ctx):
        _, _, rows = _take(doc, _need(ctx), row, expected)
        for r in rows:
            _clear_row(doc, r)
        return {"rows": rows or [row]}
    return _ops()._commit(path, edit)
