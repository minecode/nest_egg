"""Convert an old workbook to the one format the app opens (ADR-0007, #212).

Run only by scripts/migrate_workbook.py, on a copy of the user's file: the app itself never converts
(workbook_format.py refuses an old workbook). One commit (`workbook_ops._commit`): surgical writes,
the full recalculation and the XML check of every save. What it does:

1. the accounts tabs ('Tipos de conta', 'Contas', 'Movimentos contas'), when the workbook has none:
   the starting types, one savings account and one investment account (names given by the caller:
   nothing is hard-coded here). Every value that was typed into the Sumário (Reforço/Juros Poupança,
   Reforço Investimento and the gains added by hand to Investimento) becomes a row of 'Movimentos
   contas', the initial capital of each bucket ('Configurações' B2/C2) the account's initial balance,
   and the Sumário's monthly columns read the movements (SUMIFS), so its numbers stay the same;
2. the old automatic savings transfer (savings_rule.py, #216): the transfers of the months before the
   current one become reforços of the savings account (rows of their own, note savings_rule.NOTE), the
   ones from the current month on are dropped (the money stays in the Disponível: the totals do not
   change), and the Sumário's «Poupança» formulas lose the rule; the fixed amounts an in-app conversion
   left in the formula (`frozen_transfers`) become reforços too;
3. '_app' with `template_version` (app_settings.TEMPLATE_VERSION).

The user's own sheets, the Sumário's extra columns and every other cell stay as they are. `report()` and
`check()` answer with counts only (never values, names or notes): the script prints them.
"""

from __future__ import annotations

import re
from datetime import date, datetime
from pathlib import Path

from . import accounts as acc
from . import app_settings
from . import savings_rule as srule
from . import workbook_format
from .parsing import normalize, parse_number
from .xlsx_writer import cell_ref

DEFAULT_TYPES = [("Investimento", "Investimento"), ("Conta poupança", "Poupança"), ("Conta à ordem", "Outras contas")]
NEW_SUMMARY_COLUMNS = ("Outras contas", "Reforço outras contas")
CONF = srule.CONF
# sheets of the template and the ones the app creates; any other sheet is the user's own
_TEMPLATE = {"configuracoes", "template despesas", "template receitas", "sumario", "objetivos", "situacao irs",
             "saldos reais", normalize(acc.TYPES), normalize(acc.ACCOUNTS), normalize(acc.MOVES),
             normalize(app_settings.SHEET)}
_YEAR_TAB = re.compile(r"^(receitas|despesas) \d{2}(\d{2})?$")
# the Sumário's columns the template has (normalized; one «Idade»/«Salário base» per person); any other header is
# the user's own column (only counted, for the report)
_SUMMARY_TEMPLATE = {normalize(h) for h in (
    "Mês", "Eventos", "Receita (mensal)", "Despesa total (prevista mensal)", "Despesa (mensal)",
    "Despesa temporária (mensal)", "Despesa total (mensal)", "Delta despesa (mensal)", "Balanço (mensal)", "Delta total",
    "Poupança", "Reforço Poupança (mensal)", "Juros Poupança", "Investimento", "Reforço Investimento (mensal)",
    "Lucro Investimento (mensal)", "Disponível", "Total (previsto)", "Total (sem investimentos)", "Total",
    "Lucro (mensal)", "Lucro (total)", *NEW_SUMMARY_COLUMNS)}
_PER_PERSON = ("idade (", "salario base (")


def _ops():
    from . import workbook_ops
    return workbook_ops


def _err(msg, code="validation"):
    return _ops().OpError(msg, code)


# ------------------------------------------------------------------ cells

def _summary_rows(ctx, mes_col) -> list[int]:
    rows = []
    for r in range(2, ctx.max_row(acc.SUMMARY) + 1):
        v = ctx.cell(acc.SUMMARY, r, mes_col)
        if isinstance(v, (date, datetime)):
            rows.append(r)
    return rows


_STRING = re.compile(r'"(?:[^"]|"")*"')
_FUNCTION = re.compile(r"[A-Za-z_][A-Za-z0-9_.]*\s*\(")
_NOTE = re.compile(r'N\(\s*("(?:[^"]|"")*")\s*\)', re.I)


def has_references(formula: str) -> bool:
    """True when a formula reads anything but constants: a cell, a range, another sheet or a name. Function names
    (followed by «(») and text in quotes are not references."""
    body = _FUNCTION.sub("(", _STRING.sub('""', formula.lstrip("=")))
    return bool(re.search(r"[A-Za-z$!:\[]", body))


def _lit(x: float) -> str:
    x = round(float(x), 2)
    return str(int(x)) if x.is_integer() else repr(x)


class _Amounts:
    """The amounts typed into the Sumário (reforços, juros, gains, initial balances) as they go into another sheet.
    A formula of constants is copied as it is. A formula with references cannot be copied (they would point at
    another sheet): before the current month it becomes its recalculated value (with its N("…") notes); from the
    current month on it is counted in `refused` (the value of a month that is not closed is the owner's to decide)."""

    def __init__(self, cutoff: tuple[int, int]):
        self.cutoff = cutoff
        self.refused = 0

    def of(self, ctx, sheet, r, c, ym: tuple[int, int] | None) -> tuple | None:
        f = ctx.cell(sheet, r, c, formulas=True)
        v = ctx.cell(sheet, r, c)
        formula = isinstance(f, str) and f.startswith("=")
        if formula and has_references(f) and ym is not None and ym >= self.cutoff:
            self.refused += 1
            return None
        num = parse_number(v) if not isinstance(v, (int, float)) or isinstance(v, bool) else float(v)
        if not num:
            return None
        if not formula:
            return ("value", num)
        if not has_references(f):
            return ("formula", f)
        notes = _NOTE.findall(f)
        return ("formula", "=" + _lit(num) + "".join(f"+N({n})" for n in notes)) if notes else ("value", round(num, 2))

    def value(self, num: float, ym: tuple[int, int]) -> tuple | None:
        """An amount known only from the values (a difference between months): only before the current month."""
        if ym >= self.cutoff:
            self.refused += 1
            return None
        return ("value", round(num, 2)) if abs(num) > 0.004 else None


def _write(doc, sheet, r, c, what):
    if what is None:
        doc.set_value(sheet, cell_ref(r, c), None)
    elif what[0] == "formula":
        doc.set_formula(sheet, cell_ref(r, c), what[1])
    else:
        doc.set_value(sheet, cell_ref(r, c), what[1])


def _copy_style(doc, sheet, src_ref: str, dst_ref: str) -> None:
    src = doc.get_cell_xml(sheet, src_ref) or ""
    m = re.search(r'\ss="(\d+)"', src.split(">", 1)[0])
    part = doc.sheet_part(sheet)
    xml = doc.text(part)
    cm = re.search(r'<c r="%s"(\s[^>]*?)?(/?>)' % dst_ref, xml)
    if not cm:
        return
    head = re.sub(r'\ss="\d+"', "", cm.group(0)[:-len(cm.group(2))])
    new = head + (f' s="{m.group(1)}"' if m else "") + cm.group(2)
    doc.set_text(part, xml[: cm.start()] + new + xml[cm.end():])


# ------------------------------------------------------------------ structure (counts only)

def _summary_header(values) -> list[str]:
    grid = values.get(acc.SUMMARY) or []
    return [normalize(str(v)) for v in (grid[0] if grid else []) if v not in (None, "")]


def user_sheets(names) -> int:
    """How many sheets are the user's own (not the template's, not a year tab, not the app's)."""
    return sum(1 for n in names if normalize(n) not in _TEMPLATE and not _YEAR_TAB.match(normalize(n)))


def user_columns(values) -> int:
    """How many Sumário columns are the user's own (their header is none of the template's)."""
    return sum(1 for h in _summary_header(values) if h not in _SUMMARY_TEMPLATE and not h.startswith(_PER_PERSON))


SUMMARY_KEYS = ("mes", "poupanca", "reforco poupanca", "juros poupanca", "investimento", "reforco investimento",
                "disponivel", "total", "total (previsto)", "total (sem investimentos)")


def summary_columns(values) -> dict[str, int]:
    """{key: column (1-based)} of the Sumário columns the migration and its check use, resolved alike for both: the
    header equal to the key, else the first one that starts with it and is not another key («Total (€)» is the
    Total, never «Total (previsto)»). A missing one is refused with its (template) name."""
    grid = values.get(acc.SUMMARY) or []
    head = [normalize(str(v)) if v not in (None, "") else "" for v in (grid[0] if grid else [])]
    out = {}
    for key in SUMMARY_KEYS:
        c = next((i for i, h in enumerate(head) if h == key), None)
        if c is None:
            c = next((i for i, h in enumerate(head) if h.startswith(key) and h not in SUMMARY_KEYS), None)
        if c is None:
            raise _err(f"O Sumário não tem a coluna «{key}».", "file_damaged")
        out[key] = c + 1
    return out


def transfer_plan(ctx) -> tuple[dict, dict]:
    """({(year, month): amount} kept as reforços, {(year, month): amount} dropped from the current month on)."""
    kept: dict[tuple[int, int], float] = {}
    for x in srule.past_transfers(ctx) + srule.frozen_transfers(ctx):
        kept[(x["year"], x["month"])] = kept.get((x["year"], x["month"]), 0.0) + x["amount"]
    cut = srule._cutoff()
    dropped = {(x["year"], x["month"]): x["amount"] for x in srule.transfers(ctx, rule=srule._live)
               if (x["year"], x["month"]) >= cut}
    return kept, dropped


def report(ctx) -> dict:
    """What the migration finds and would do, as counts (never values, names or notes)."""
    _, rows = srule._rows(ctx)
    live = [f for _, _, f in rows if srule._live(f)]
    kept, dropped = transfer_plan(ctx)
    has_accounts = acc.enabled(ctx.values)
    names = list(ctx.values.keys())
    return {
        "format": workbook_format.status(ctx.values),
        "months": len(rows),
        "rule_classic": sum(1 for f in live if not srule._RULE_FUTURE.match(f)),
        "rule_today": sum(1 for f in live if srule._RULE_FUTURE.match(f)),
        "rule_frozen": sum(1 for _, _, f in rows if srule._frozen(f)),
        "transfers_kept": len(kept),
        "transfers_dropped": len(dropped),
        "has_accounts": has_accounts,
        "sheets_to_create": [s for s in ([] if has_accounts else [acc.TYPES, acc.ACCOUNTS, acc.MOVES])
                             + ([] if app_settings.present(ctx.values) else [app_settings.SHEET])],
        "user_sheets": user_sheets(names),
        "user_columns": user_columns(ctx.values),
        "new_columns": 0 if has_accounts else len(NEW_SUMMARY_COLUMNS),
    }


# ------------------------------------------------------------------ the check

_TOTALS = ("total", "total (previsto)", "total (sem investimentos)")
_FLOWS = ("reforco poupanca", "juros poupanca", "reforco investimento")


def _monthly(values) -> dict[tuple[int, int], dict[str, float]]:
    """{(year, month): {key: value}} of the Sumário's SUMMARY_KEYS columns (summary_columns), from the computed
    values."""
    cols = summary_columns(values)
    out = {}
    for row in (values.get(acc.SUMMARY) or [])[1:]:
        d = row[cols["mes"] - 1] if cols["mes"] - 1 < len(row) else None
        if isinstance(d, (date, datetime)):
            out[(d.year, d.month)] = {k: _number(row[c - 1] if c - 1 < len(row) else None) for k, c in cols.items() if k != "mes"}
    return out


def _number(v) -> float:
    if isinstance(v, bool) or v in (None, ""):
        return 0.0
    return float(v) if isinstance(v, (int, float)) else (parse_number(v) or 0.0)


def _close(a: float, b: float) -> bool:
    return abs(a - b) < 0.005


def check(before, after, cutoff: tuple[int, int], kept: dict, dropped: dict) -> dict:
    """Compare the Sumário before and after (recalculated values), in EVERY month:
    - the three Total columns, equal;
    - the flows: Investimento and its reforço and the juros equal, the savings reforço plus the kept transfer
      (`kept`, now a reforço);
    - the balances: Poupança minus, and Disponível plus, exactly the transfers that stop (`dropped`, cumulative), so
      they are equal before `cutoff`.
    Counts only. A Sumário without one of the columns is refused (summary_columns)."""
    b, a = _monthly(before), _monthly(after)
    totals = flows = balances = 0
    gone = 0.0
    for k in sorted(b):
        x, y = b[k], a.get(k)
        gone += dropped.get(k, 0.0)
        if y is None:
            continue
        totals += all(_close(x[c], y[c]) for c in _TOTALS)
        flows += (_close(x["investimento"], y["investimento"]) and _close(x["juros poupanca"], y["juros poupanca"])
                  and _close(x["reforco investimento"], y["reforco investimento"])
                  and _close(x["reforco poupanca"] + kept.get(k, 0.0), y["reforco poupanca"]))
        balances += _close(x["poupanca"] - gone, y["poupanca"]) and _close(x["disponivel"] + gone, y["disponivel"])
    n = len(b)
    return {
        "months": n, "totals_equal": totals, "total_columns": len(_TOTALS), "flows_equal": flows,
        "balances_equal": balances, "past_months": len([k for k in b if k < cutoff]),
        "ok": n > 0 and len(a) == n and totals == flows == balances == n,
    }


# ------------------------------------------------------------------ the migration

def _gain(ctx, amounts: _Amounts, r: int, c_R: int, c_S: int, ym: tuple[int, int]) -> tuple | None:
    """The month's investment gain (rendimento). The template's form is `=<Investimento anterior>+<reforço>+<gain>`:
    a gain of constants that starts with + or − is copied; any other formula (`=R16*1.004+S17`, a gain with
    references) or a typed value gives the difference of the values, before the current month (refused from it on,
    unless it is a plain value)."""
    S = acc.SUMMARY
    f = ctx.cell(S, r, c_R, formulas=True)
    if isinstance(f, str) and f.startswith("="):
        body = f[1:].replace(" ", "")
        m = re.match(r"\$?%s\$?%d(?![0-9])" % (acc._letter(c_R), r - 1), body)
        if m:
            rest = re.sub(r"^\+\$?%s\$?%d(?![0-9])" % (acc._letter(c_S), r), "", body[m.end():])
            if not rest:
                return None
            if rest[0] in "+-" and not has_references(rest):
                return ("formula", "=" + (rest[1:] if rest[0] == "+" else rest))
    diff = _number(ctx.cell(S, r, c_R)) - _number(ctx.cell(S, r - 1, c_R)) - _number(ctx.cell(S, r, c_S))
    if not (isinstance(f, str) and f.startswith("=")):  # a typed balance: the difference is known in any month
        return ("value", round(diff, 2)) if abs(diff) > 0.004 else None
    return amounts.value(diff, ym)


def _create_accounts(doc, ctx, *, savings: str, investments: str, transfers: list[dict]) -> int:
    """The three tabs, the two accounts and their movements, and the Sumário reading them. Returns the number of
    movements written. Every read happens before the writes that could change it."""
    S = acc.SUMMARY
    col = summary_columns(ctx.values)  # the same columns the check compares
    mes, c_P, c_Q = col["mes"], col["reforco poupanca"], col["juros poupanca"]
    c_R, c_S, c_V = col["investimento"], col["reforco investimento"], col["disponivel"]
    c_X, c_Y = col["total (sem investimentos)"], col["total"]
    last = max(c for c, v in enumerate(ctx.values[S][0], 1) if v not in (None, ""))
    c_AI, c_AJ = last + 1, last + 2  # after every column, the user's own included
    rows = _summary_rows(ctx, mes)
    if len(rows) < 2:
        raise _err("O Sumário não tem meses.", "file_damaged")
    first = rows[0]

    # 1. what was typed into the Sumário, and the old automatic transfers (rows of their own)
    amounts = _Amounts(srule._cutoff())
    moves = []  # (year, month, account, reforco, rendimento, note)
    for r in rows[1:]:
        d = ctx.cell(S, r, mes)
        ym = (d.year, d.month)
        s_inv = amounts.of(ctx, S, r, c_S, ym)
        ren_inv = _gain(ctx, amounts, r, c_R, c_S, ym)
        if s_inv or ren_inv:
            moves.append((d.year, d.month, investments, s_inv, ren_inv, None))
        p_sav, q_sav = amounts.of(ctx, S, r, c_P, ym), amounts.of(ctx, S, r, c_Q, ym)
        if p_sav or q_sav:
            moves.append((d.year, d.month, savings, p_sav, q_sav, None))
    if amounts.refused:
        n = amounts.refused
        raise _err(f"{n} {'valor' if n == 1 else 'valores'} de reforço, juros ou rendimento do mês atual ou de meses futuros "
                   f"{'é uma fórmula' if n == 1 else 'são fórmulas'} com referências: o script não "
                   f"{'o converte' if n == 1 else 'os converte'}.")
    moves += [(t["year"], t["month"], savings, ("value", t["amount"]), None, srule.NOTE) for t in transfers]
    moves.sort(key=lambda m: (m[0], m[1]))  # stable: the month's own row first, then its transfer

    # 2. the three tabs
    T, A, M = acc.TYPES, acc.ACCOUNTS, acc.MOVES
    doc.add_sheet(T)
    for c, h in enumerate(["Tipo", "Agrega em (Sumário)", "Nota"], 1):
        doc.set_value(T, cell_ref(1, c), h)
    for i, (t, b) in enumerate(DEFAULT_TYPES, 2):
        doc.set_value(T, cell_ref(i, 1), t)
        doc.set_value(T, cell_ref(i, 2), b)
    doc.set_value(T, "E1", "Valores possíveis em «Agrega em»: " + ", ".join(acc.BUCKETS))
    acc._set_widths(doc, T, [22, 22, 40])

    doc.add_sheet(A)
    for c, h in enumerate(["Conta", "Tipo", "Saldo inicial", "Ativa (s/n)", "Nota", "Agrega em"], 1):
        doc.set_value(A, cell_ref(1, c), h)
    init_inv = amounts.of(ctx, CONF, 2, 3, None) if CONF in ctx.values else None  # the start: always closed
    init_sav = amounts.of(ctx, CONF, 2, 2, None) if CONF in ctx.values else None
    for i, (name, t, init) in enumerate([(investments, "Investimento", init_inv), (savings, "Conta poupança", init_sav)], 2):
        doc.set_value(A, cell_ref(i, 1), name)
        doc.set_value(A, cell_ref(i, 2), t)
        _write(doc, A, i, 3, init or ("value", 0))
        doc.set_value(A, cell_ref(i, 4), "s")
        doc.set_formula(A, cell_ref(i, 6), acc._bucket_formula(i))
    acc._set_widths(doc, A, [22, 18, 14, 12, 40, 16])

    doc.add_sheet(M)
    for c, h in enumerate(["Ano", "Mês", "Conta", "Agrega em", "Reforço", "Rendimento (juros/valorização)", "Nota"], 1):
        doc.set_value(M, cell_ref(1, c), h)
    for i, (y, m, name, ref, ren, note) in enumerate(moves, 2):
        doc.set_value(M, cell_ref(i, 1), y)
        doc.set_value(M, cell_ref(i, 2), m)
        doc.set_value(M, cell_ref(i, 3), name)
        doc.set_formula(M, cell_ref(i, 4), acc._move_bucket_formula(i))
        _write(doc, M, i, 5, ref)
        _write(doc, M, i, 6, ren)
        if note:
            doc.set_value(M, cell_ref(i, 7), note)
    acc._set_widths(doc, M, [8, 6, 22, 16, 14, 18, 40])

    # 3. the Sumário's monthly columns read the movements
    if CONF in ctx.values:
        doc.set_formula(CONF, "B2", f'=SUMIFS({acc.AC("C")},{acc.AC("F")},"Poupança")')
        doc.set_formula(CONF, "C2", f'=SUMIFS({acc.AC("C")},{acc.AC("F")},"Investimento")')
    L = {k: acc._letter(v) for k, v in dict(R=c_R, S=c_S, E=mes, AI=c_AI, AJ=c_AJ).items()}

    def sumifs(c, bucket, r):
        MV = acc.MV
        return f'SUMIFS({MV(c)},{MV("A")},YEAR(${L["E"]}{r}),{MV("B")},MONTH(${L["E"]}{r}),{MV("D")},"{bucket}")'

    doc.set_value(S, cell_ref(1, c_AI), NEW_SUMMARY_COLUMNS[0])
    doc.set_value(S, cell_ref(1, c_AJ), NEW_SUMMARY_COLUMNS[1])
    doc.set_formula(S, cell_ref(first, c_AI), f'=SUMIFS({acc.AC("C")},{acc.AC("F")},"Outras contas")')
    doc.set_value(S, cell_ref(first, c_AJ), 0)
    for c in (c_AI, c_AJ):
        _copy_style(doc, S, cell_ref(1, c_Y), cell_ref(1, c))
        _copy_style(doc, S, cell_ref(first, c_Y), cell_ref(first, c))

    def append(r, c, extra):
        f = ctx.cell(S, r, c, formulas=True)
        if isinstance(f, str) and f.startswith("="):
            doc.set_formula(S, cell_ref(r, c), f + extra)

    append(first, c_V, f"-{L['AI']}{first}")
    append(first, c_Y, f"+{L['AI']}{first}")
    append(first, c_X, f"+{L['AI']}{first}")
    for r in rows[1:]:
        p = r - 1
        doc.set_formula(S, cell_ref(r, c_P), "=" + sumifs("E", "Poupança", r))
        doc.set_formula(S, cell_ref(r, c_Q), "=" + sumifs("F", "Poupança", r))
        doc.set_formula(S, cell_ref(r, c_S), "=" + sumifs("E", "Investimento", r))
        doc.set_formula(S, cell_ref(r, c_R), f"={L['R']}{p}+{L['S']}{r}+" + sumifs("F", "Investimento", r))
        doc.set_formula(S, cell_ref(r, c_AJ), "=" + sumifs("E", "Outras contas", r))
        doc.set_formula(S, cell_ref(r, c_AI), f"={L['AI']}{p}+{L['AJ']}{r}+" + sumifs("F", "Outras contas", r))
        for c in (c_AI, c_AJ):
            _copy_style(doc, S, cell_ref(r, c_Y), cell_ref(r, c))
        append(r, c_V, f"-{L['AJ']}{r}")
        append(r, c_Y, f"+{L['AI']}{r}")
        append(r, c_X, f"+{L['AI']}{r}")
    return len(moves)


def _savings_target(ctx, savings: str) -> str:
    """With the accounts tabs already there: the savings account that receives the old transfers (the one called
    `savings`, else the only savings account)."""
    pool = [a for a in acc.read_accounts(ctx.values)["accounts"] if a["bucket"] == "Poupança"]
    named = next((a for a in pool if normalize(a["name"]) == normalize(savings)), None)
    if named:
        return named["name"]
    if len(pool) == 1:
        return pool[0]["name"]
    raise _err("Indica a conta de poupança que recebe as transferências automáticas antigas (--conta-poupanca).")


def migrate(path: Path, *, savings: str, investments: str, make_backup: bool = True) -> dict:
    """Convert the workbook at `path` in place, in one commit (module docstring). The caller works on a copy.
    `savings` / `investments`: the names of the two accounts to create (or, with the accounts tabs already there,
    the savings account for the old transfers). Returns counts only."""
    savings, investments = (savings or "").strip(), (investments or "").strip()
    if not savings or not investments or normalize(savings) == normalize(investments):
        raise _err("As duas contas precisam de nomes diferentes.")

    def edit(doc, ctx):
        kind = workbook_format.status(ctx.values)
        if kind != workbook_format.OLD:
            raise _err("O ficheiro já está no formato atual." if kind == workbook_format.CURRENT
                       else "O ficheiro é de uma versão mais recente da app.", "conflict")
        if acc.SUMMARY not in ctx.values:
            raise _err("O ficheiro não tem Sumário.", "file_damaged")
        # every read first: the transfers come from the values the edits below change
        kept = srule.past_transfers(ctx) + srule.frozen_transfers(ctx)
        has_accounts = acc.enabled(ctx.values)
        if has_accounts:
            movements = len(acc.write_movements(doc, ctx, [
                {"year": t["year"], "month": t["month"], "account": _savings_target(ctx, savings),
                 "reforco": t["amount"], "note": srule.NOTE} for t in kept], separate=True)) if kept else 0
        else:
            movements = _create_accounts(doc, ctx, savings=savings, investments=investments, transfers=kept)
        live = srule.drop_live(doc, ctx)
        frozen = srule.drop_frozen(doc, ctx)
        app_settings.edit_version(doc, ctx)
        return {"accounts_created": 0 if has_accounts else 2, "movements": movements, "transfers_kept": len(kept),
                "rule_classic": live["classic"], "rule_today": live["today"], "rule_frozen": frozen}
    return _ops()._commit(path, edit, make_backup=make_backup)
