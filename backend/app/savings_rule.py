"""The Sumário's automatic savings transfer ('Configurações' A5/B5).

Each month the Sumário's Poupança is
    IF(<Disponível do mês anterior> >= A5, <Poupança anterior> + B5, <Poupança anterior>) + reforço + juros
i.e. when the current account reached the threshold, B5 moved to savings — with no movement in
any account. `make_future_only` turns the transfers that already happened (up to the current
month) into reforços of a savings account, and limits the rule to the months after today:

    IF(AND(<Mês> > TODAY(), 'Configurações'!$C$5 <> "n", <Disponível anterior> >= A5), …)

so the Sumário keeps exactly the same numbers and the accounts add up. C5 switches it off.
"""

from __future__ import annotations

import re
from pathlib import Path

from . import accounts as acc
from .parsing import normalize, parse_number
from .xlsx_writer import cell_ref

CONF = "Configurações"
Q = f"'{CONF}'"
_RULE = re.compile(
    r"^=IF\((?P<prev_v>\$?[A-Z]+\$?\d+)>=" + re.escape(Q) + r"!\$A\$5,(?P<prev_o>\$?[A-Z]+\$?\d+)\+" + re.escape(Q)
    + r"!\$B\$5,(?P<prev_o2>\$?[A-Z]+\$?\d+)\)(?P<rest>.*)$")
_RULE_FUTURE = re.compile(
    r"^=IF\(AND\(\$?[A-Z]+\$?\d+>TODAY\(\)," + re.escape(Q) + r'!\$C\$5<>"n",\$?[A-Z]+\$?\d+>=' + re.escape(Q) + r"!\$A\$5\)", re.I)
_FUTURE = re.compile(r"TODAY\(\)", re.I)


def _is_rule(f) -> bool:
    if not isinstance(f, str):
        return False
    f = f.replace(" ", "")
    return bool(_RULE.match(f) or _RULE_FUTURE.match(f))


def _ops():
    from . import workbook_ops
    return workbook_ops


def _err(msg, code="validation"):
    return _ops().OpError(msg, code)


def _summary_cols(ctx):
    cols = acc._header_cols(ctx, acc.SUMMARY)
    return {k: acc._col(cols, *p) for k, p in {
        "mes": ("mes",), "poupanca": ("poupanca",), "reforco": ("reforco poupanca",), "juros": ("juros poupanca",),
        "disponivel": ("disponivel",)}.items()}


def _num(x):
    return x if isinstance(x, (int, float)) else (parse_number(x) or 0.0)


def _rows(ctx):
    """[(row, date, O formula)] of the Sumário months."""
    c = _summary_cols(ctx)
    out = []
    for r in range(2, ctx.max_row(acc.SUMMARY) + 1):
        d = ctx.cell(acc.SUMMARY, r, c["mes"])
        if hasattr(d, "year"):
            out.append((r, d, ctx.cell(acc.SUMMARY, r, c["poupanca"], formulas=True)))
    return c, out


def transfers(ctx, until: tuple[int, int] | None = None) -> list[dict]:
    """Months where the automatic transfer applied (from the computed values)."""
    c, rows = _rows(ctx)
    out = []
    for (r0, _, _), (r, d, f) in zip(rows, rows[1:]):
        if until and (d.year, d.month) > until:
            break
        if not _is_rule(f):
            continue
        g = lambda col, row: _num(ctx.cell(acc.SUMMARY, row, c[col]))  # noqa: E731
        auto = round(g("poupanca", r) - g("poupanca", r0) - g("reforco", r) - g("juros", r), 2)
        if abs(auto) > 0.005:
            out.append({"year": d.year, "month": d.month, "amount": auto, "previous_available": round(g("disponivel", r0), 2)})
    return out


def read(ctx) -> dict:
    t = _ops()._today()
    _, rows = _rows(ctx)
    formulas = [f for _, _, f in rows if _is_rule(f)]
    future_only = bool(formulas) and all(_FUTURE.search(f) for f in formulas)
    active = str(ctx.cell(CONF, 5, 3) or "s").strip().lower() not in ("n", "nao", "não", "no")
    past = transfers(ctx, (t.year, t.month))
    nxt = [x for x in transfers(ctx) if (x["year"], x["month"]) > (t.year, t.month)]
    return {
        "present": bool(formulas), "future_only": future_only, "active": active,
        "threshold": _num(ctx.cell(CONF, 5, 1)), "amount": _num(ctx.cell(CONF, 5, 2)),
        "past_transfers": [] if future_only else past,
        "next_transfers": nxt[:6], "future_count": len(nxt),
    }


def update(path: Path, *, threshold: float, amount: float, active: bool) -> dict:
    if threshold < 0 or amount < 0:
        raise _err("Valores inválidos")

    def edit(doc, ctx):
        if CONF not in ctx.values:
            raise _err("A folha não tem o separador 'Configurações'", "file_damaged")
        doc.set_value(CONF, "A5", threshold)
        doc.set_value(CONF, "B5", amount)
        doc.set_value(CONF, "C4", "Regra ativa (s/n)")
        doc.set_value(CONF, "C5", "s" if active else "n")
        return {}
    return _ops()._commit(path, edit)


def make_future_only(path: Path, *, account: str) -> dict:
    def edit(doc, ctx):
        data = acc._need(ctx)
        a = next((a for a in data["accounts"] if normalize(a["name"]) == normalize(account)), None)
        if not a or a["bucket"] != "Poupança":
            raise _err("Escolhe uma conta do tipo que agrega em Poupança")
        t = _ops()._today()
        past = transfers(ctx, (t.year, t.month))
        if past:
            acc.write_movements(doc, ctx, [{"year": x["year"], "month": x["month"], "account": a["name"], "reforco": x["amount"],
                                            "note": "transferência automática (regra da poupança)"} for x in past], add=True)
        c, rows = _rows(ctx)
        E = acc._letter(c["mes"])
        n = 0
        for r, _, f in rows:
            m = _RULE.match(f.replace(" ", "")) if isinstance(f, str) else None
            if not m or _FUTURE.search(f):
                continue
            doc.set_formula(acc.SUMMARY, cell_ref(r, c["poupanca"]),
                            f'=IF(AND(${E}{r}>TODAY(),{Q}!$C$5<>"n",{m["prev_v"]}>={Q}!$A$5),{m["prev_o"]}+{Q}!$B$5,{m["prev_o2"]}){m["rest"]}')
            n += 1
        if not str(ctx.cell(CONF, 4, 3) or "").strip():
            doc.set_value(CONF, "C4", "Regra ativa (s/n)")
            doc.set_value(CONF, "C5", "s")
        return {"moved": past, "formulas": n, "account": a["name"]}
    return _ops()._commit(path, edit)
