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

from pathlib import Path

from .parsing import normalize, parse_number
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


# Liquidations (column H) are rows of their own, never merged with the month's reforço/rendimento:
#   Conta principal  the money goes back to the main account   → Reforço −x (Disponível +x)
#   Receita          it arrived as an income already registered → Rendimento −x (the income moves Disponível)
#   Transferência    to another account                         → Reforço −x here, +x on the other account
#   Levantamento     withdrawn directly (cash, paid from there)  → Rendimento −x (leaves the household)
# The Sumário formulas do not change: the reforço column moves the Disponível, the rendimento column does not.
LIQ_KINDS = {"principal": "Conta principal", "receita": "Receita", "transferencia": "Transferência", "levantamento": "Levantamento"}
LIQ_HEADERS = ("Liquidação", "Ligado a")


def _liq_kind(v) -> str | None:
    if v in (None, ""):
        return None
    n = normalize(str(v))
    return next((k for k, label in LIQ_KINDS.items() if normalize(label) == n or k == n), "principal")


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
        movements.append({
            "row": r, "year": int(y), "month": int(m), "account": str(acc).strip(),
            "reforco": parse_number(_cell(row, 4)) or 0.0, "rendimento": parse_number(_cell(row, 5)) or 0.0,
            "note": _cell(row, 6), "kind": _liq_kind(_cell(row, 7)), "link": _cell(row, 8) or None,
        })
    return {"types": types, "accounts": accounts, "movements": movements, "buckets": BUCKETS}


def balances(data: dict, months: list[tuple[int, int]]) -> dict[str, list[dict]]:
    """Per account, for each (year, month): reforço and rendimento (the month's own row), the
    liquidations (negative = money that left the account) and the balance at month end."""
    by = {}
    for mv in data["movements"]:
        cell = by.setdefault(normalize(mv["account"]), {}).setdefault((mv["year"], mv["month"]), [0.0, 0.0, 0.0])
        if mv.get("kind"):
            cell[2] += mv["reforco"] + mv["rendimento"]
        else:
            cell[0] += mv["reforco"]
            cell[1] += mv["rendimento"]
    out = {}
    for a in data["accounts"]:
        bal = a["initial"]
        series = []
        moves = by.get(normalize(a["name"]), {})
        for k in [k for k in moves if months and k < months[0]]:
            bal += sum(moves[k])
        for ym in months:
            ref, ren, liq = moves.get(ym, (0.0, 0.0, 0.0))
            bal += ref + ren + liq
            series.append({"year": ym[0], "month": ym[1], "reforco": round(ref, 2), "rendimento": round(ren, 2),
                           "liquidacao": round(liq, 2), "saldo": round(bal, 2)})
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


def set_movement(path, *, year: int, month: int, account: str, reforco: float | None = None,
                 rendimento: float | None = None, note: str | None = None):
    """Set (replace) the month's reinforcement / income of an account."""
    return set_movements(path, [{"year": year, "month": month, "account": account, "reforco": reforco,
                                 "rendimento": rendimento, "note": note}])


def set_movements(path, items: list[dict]):
    """Several month/account cells in one commit (one backup, one recalculation)."""
    def edit(doc, ctx):
        return {"rows": write_movements(doc, ctx, items)}
    return _ops()._commit(path, edit)


def _next_row(ctx, start: int, taken: set[int]) -> int:
    r = start
    while r in taken or (r - 1 < len(ctx.values.get(MOVES) or []) and ctx.cell(MOVES, r, 1) not in (None, "")):
        r += 1
    return r


def write_movements(doc, ctx, items: list[dict], add: bool = False, separate: bool = False) -> list[int]:
    """Write movements inside an edit. add=True adds the reforço/rendimento to what is there. separate=True writes
    each item in a row of its own, never merged with the month's row (the Sumário and the balances add all rows)."""
    data = _need(ctx)
    rows_out = []
    taken: set[int] = set()
    grid_rows: dict[tuple, list[int]] = {}
    current: dict[int, dict] = {}
    for mv in data["movements"]:
        if mv.get("kind"):  # liquidations keep their own rows
            continue
        grid_rows.setdefault((mv["year"], mv["month"], normalize(mv["account"])), []).append(mv["row"])
        current[mv["row"]] = mv
    next_free = _free_row(ctx, MOVES)
    for it in items:
        account = it["account"]
        a = next((a for a in data["accounts"] if normalize(a["name"]) == normalize(account)), None)
        if not a:
            raise _err(f"A conta '{account}' não existe", "not_found")
        key = (int(it["year"]), int(it["month"]), normalize(account))
        existing = [] if separate else (grid_rows.get(key) or [])
        base = {"reforco": 0.0, "rendimento": 0.0}
        if existing:
            r = existing[0]
            for row in existing:
                if row in current:
                    base["reforco"] += current[row]["reforco"]
                    base["rendimento"] += current[row]["rendimento"]
            for extra in existing[1:]:  # merge duplicates typed in the sheet
                for c in range(1, 8):
                    doc.set_value(MOVES, cell_ref(extra, c), None)
            grid_rows[key] = [r]
        else:
            r = next_free = _next_row(ctx, next_free, taken)
            taken.add(r)
            grid_rows[key] = [r]
            doc.set_value(MOVES, cell_ref(r, 1), key[0])
            doc.set_value(MOVES, cell_ref(r, 2), key[1])
            doc.set_value(MOVES, cell_ref(r, 3), a["name"])
            doc.set_formula(MOVES, cell_ref(r, 4), _move_bucket_formula(r))
        for f, c in (("reforco", 5), ("rendimento", 6)):
            if it.get(f) is not None:
                v = (base[f] + it[f]) if add else it[f]
                doc.set_value(MOVES, cell_ref(r, c), round(v, 2) or 0)
            elif add and existing and len(existing) > 1:
                doc.set_value(MOVES, cell_ref(r, c), round(base[f], 2) or 0)
        if it.get("note") is not None:
            prev = (current.get(r) or {}).get("note") if add else None
            doc.set_value(MOVES, cell_ref(r, 7), "; ".join(x for x in (prev, it["note"]) if x) or None)
        rows_out.append(r)
        if add:  # later items for the same cell add on top of this one
            current[r] = {"reforco": (base["reforco"] + (it.get("reforco") or 0)), "rendimento": (base["rendimento"] + (it.get("rendimento") or 0)),
                          "note": "; ".join(x for x in ((current.get(r) or {}).get("note"), it.get("note")) if x)}
    return rows_out


# ------------------------------------------------------------------ liquidations

def _account(data, name):
    a = next((a for a in data["accounts"] if normalize(a["name"]) == normalize(name or "")), None)
    if not a:
        raise _err(f"A conta '{name}' não existe", "not_found")
    return a


def _liq_rows(data, *, account, amount, kind, target, link):
    """(account, reforço, rendimento, ligado a) of the rows a liquidation writes."""
    if kind not in LIQ_KINDS:
        raise _err(f"Destino desconhecido: {kind}")
    amount = round(abs(float(amount)), 2)
    if not amount:
        raise _err("Indica o valor a liquidar")
    src = _account(data, account)
    if kind == "transferencia":
        dst = _account(data, target)
        if dst["name"] == src["name"]:
            raise _err("Escolhe outra conta para a transferência")
        return [(src["name"], -amount, None, f"→ {dst['name']}"), (dst["name"], amount, None, f"← {src['name']}")]
    if kind == "principal":
        return [(src["name"], -amount, None, link or "Conta principal")]
    if kind == "receita" and not link:
        raise _err("Escolhe a receita recebida a que a liquidação corresponde")
    return [(src["name"], None, -amount, link)]


def _write_liq(doc, ctx, rows, *, year, month, kind, note, reuse=()):
    for c, h in enumerate(LIQ_HEADERS, 8):
        if not str(ctx.cell(MOVES, 1, c) or "").strip():
            doc.set_value(MOVES, cell_ref(1, c), h)
    taken: set[int] = set()
    free = list(reuse)
    r = _free_row(ctx, MOVES)
    out = []
    for acc_name, ref, ren, lk in rows:
        if free:
            row = free.pop(0)
        else:
            r = row = _next_row(ctx, r, taken)
        taken.add(row)
        doc.set_value(MOVES, cell_ref(row, 1), int(year))
        doc.set_value(MOVES, cell_ref(row, 2), int(month))
        doc.set_value(MOVES, cell_ref(row, 3), acc_name)
        doc.set_formula(MOVES, cell_ref(row, 4), _move_bucket_formula(row))
        doc.set_value(MOVES, cell_ref(row, 5), ref)
        doc.set_value(MOVES, cell_ref(row, 6), ren)
        doc.set_value(MOVES, cell_ref(row, 7), (note or "").strip() or None)
        doc.set_value(MOVES, cell_ref(row, 8), LIQ_KINDS[kind])
        doc.set_value(MOVES, cell_ref(row, 9), lk)
        out.append(row)
    for row in free:  # a transfer that became a single row
        for c in range(1, 10):
            doc.set_value(MOVES, cell_ref(row, c), None)
    return out


def _liq_group(data, row):
    """The liquidation row and, for a transfer, its other half (source first)."""
    mv = next((m for m in data["movements"] if m["row"] == row), None)
    if not mv or not mv.get("kind"):
        raise _err("Liquidação não encontrada", "not_found")
    gone = [mv]
    if mv["kind"] == "transferencia":
        link = str(mv.get("link") or "")
        other = link[2:].strip()
        back = ("← " if link.startswith("→") else "→ ") + mv["account"]
        pair = next((m for m in data["movements"] if m["row"] != row and m.get("kind") == "transferencia"
                     and (m["year"], m["month"]) == (mv["year"], mv["month"]) and normalize(m["account"]) == normalize(other)
                     and normalize(str(m.get("link") or "")) == normalize(back)
                     and abs(m["reforco"] + mv["reforco"]) < 0.005), None)
        if pair:
            gone.append(pair)
        gone.sort(key=lambda m: m["reforco"])  # the source (negative) first
    return gone


def add_liquidation(path, *, year: int, month: int, account: str, amount: float, kind: str,
                    target: str | None = None, link: str | None = None, note: str | None = None):
    """Take `amount` out of an account, as its own row of 'Movimentos contas' (see LIQ_KINDS)."""
    def edit(doc, ctx):
        data = _need(ctx)
        rows = _liq_rows(data, account=account, amount=amount, kind=kind, target=target, link=link)
        return {"rows": _write_liq(doc, ctx, rows, year=year, month=month, kind=kind, note=note)}
    return _ops()._commit(path, edit)


def update_liquidation(path, *, row: int, year: int, month: int, account: str, amount: float, kind: str,
                       target: str | None = None, link: str | None = None, note: str | None = None):
    """Rewrite a liquidation (any field, the destination included) in the rows it already has."""
    def edit(doc, ctx):
        data = _need(ctx)
        old = _liq_group(data, row)
        rows = _liq_rows(data, account=account, amount=amount, kind=kind, target=target, link=link)
        return {"rows": _write_liq(doc, ctx, rows, year=year, month=month, kind=kind, note=note, reuse=[m["row"] for m in old])}
    return _ops()._commit(path, edit)


def delete_liquidation(path, *, row: int):
    """Remove a liquidation row (and the other half of a transfer)."""
    def edit(doc, ctx):
        gone = _liq_group(_need(ctx), row)
        for m in gone:
            for c in range(1, 10):
                doc.set_value(MOVES, cell_ref(m["row"], c), None)
        return {"rows": [m["row"] for m in gone]}
    return _ops()._commit(path, edit)
