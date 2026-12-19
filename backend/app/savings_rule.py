"""The Disponível's limit ('Configurações' A5) and the old automatic savings transfer (#216).

Old workbooks compute each month's Sumário «Poupança» as

    IF(<Disponível do mês anterior> >= A5, <Poupança anterior> + B5, <Poupança anterior>) + reforço + juros

i.e. when the current account reached the threshold, B5 moved to savings with no movement in any account
(an older app version also wrote a variant gated to the months after TODAY(), with C5 as an on/off switch).

Owner decision (2026-12-19): the rule stops moving money. A5 becomes the **limit of the Disponível**: the
overview warns when the Disponível is above it, and the user moves the money. `convert` is the one-time,
confirmed change of an old workbook (one commit, one backup, one Desfazer); nothing changes until then:

* the transfers of the months **before the current one** are kept, so past totals do not move:
  - with the accounts sheet, they become reforços of the savings account the user picks (as movements),
    and the formula loses the transfer: `=<Poupança anterior> + reforço + juros`;
  - without it, the formula keeps them, gated by a fixed date and with the limit and the amount frozen:
    `=IF(AND($E{r}<DATE(y,m,1),<Disponível anterior>>=6000),<Poupança anterior>+300,<Poupança anterior>)+…`
    A literal date (never TODAY(), which would turn next month's transfer on as time passes) and literal
    numbers (A5 stays editable as the limit and must not rewrite the past). Valid in Excel and Google Sheets.
* **the current month counts as future**: it is not closed, so its transfer is dropped together with every
  later one. The money stays in the Disponível, which is what the alert is for. The boundary is the first day
  of the month of the conversion (31 Dec 2026 keeps up to November 2026; 1 Jan 2027 keeps up to December 2026).

B5 and C5 are no longer used; the cells stay as they are (no renaming of the user's labels).
"""

from __future__ import annotations

import re
from pathlib import Path

from . import accounts as acc
from .parsing import normalize, parse_number
from .xlsx_writer import cell_ref

CONF = "Configurações"
Q = f"'{CONF}'"
NOTE = "transferência automática (regra da poupança)"
_REF = r"\$?[A-Z]+\$?\d+"
# the original rule
_RULE = re.compile(
    rf"^=IF\((?P<prev_v>{_REF})>=" + re.escape(Q) + rf"!\$A\$5,(?P<prev_o>{_REF})\+" + re.escape(Q)
    + rf"!\$B\$5,(?P<prev_o2>{_REF})\)(?P<rest>.*)$")
# the variant limited to the months after TODAY() (savings rule «só no futuro», before #216)
_RULE_FUTURE = re.compile(
    rf"^=IF\(AND\({_REF}>TODAY\(\)," + re.escape(Q) + rf'!\$C\$5<>"n",(?P<prev_v>{_REF})>=' + re.escape(Q)
    + rf"!\$A\$5\),(?P<prev_o>{_REF})\+" + re.escape(Q) + rf"!\$B\$5,(?P<prev_o2>{_REF})\)(?P<rest>.*)$", re.I)
# what `convert` writes without the accounts sheet: the past transfers, frozen (not a live rule any more)
_FROZEN = re.compile(
    rf"^=IF\(AND\({_REF}<DATE\(\d+,\d+,1\),{_REF}>=-?[\d.]+\),{_REF}\+-?[\d.]+,(?P<prev_o2>{_REF})\)(?P<rest>.*)$", re.I)


def _flat(f) -> str | None:
    return f.replace(" ", "") if isinstance(f, str) else None


def _live(f) -> re.Match | None:
    """The match of a live rule (it reads A5/B5 and still moves money), else None."""
    f = _flat(f)
    return (_RULE.match(f) or _RULE_FUTURE.match(f)) if f else None


def _is_rule(f) -> bool:
    """Any formula that adds an automatic transfer: a live rule, or the frozen past of a converted one."""
    f = _flat(f)
    return bool(f and (_live(f) or _FROZEN.match(f)))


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
    return x if isinstance(x, (int, float)) and not isinstance(x, bool) else (parse_number(x) or 0.0)


def _lit(x: float) -> str:
    """A number as a formula literal."""
    x = round(float(x), 2)
    return str(int(x)) if x.is_integer() else repr(x)


def _rows(ctx):
    """[(row, date, Poupança formula)] of the Sumário months (none without a Sumário)."""
    if acc.SUMMARY not in ctx.values:
        return {}, []
    c = _summary_cols(ctx)
    if not c["mes"] or not c["poupanca"]:
        return c, []
    out = []
    for r in range(2, ctx.max_row(acc.SUMMARY) + 1):
        d = ctx.cell(acc.SUMMARY, r, c["mes"])
        if hasattr(d, "year"):
            out.append((r, d, ctx.cell(acc.SUMMARY, r, c["poupanca"], formulas=True)))
    return c, out


def _cutoff() -> tuple[int, int]:
    """The first month the rule no longer moves money: the current one (it is not closed yet)."""
    t = _ops()._today()
    return t.year, t.month


def _before(ym: tuple[int, int]) -> tuple[int, int]:
    y, m = ym
    return (y - 1, 12) if m == 1 else (y, m - 1)


def transfers(ctx, until: tuple[int, int] | None = None) -> list[dict]:
    """Months where an automatic transfer applied (from the computed values), up to `until` included."""
    c, rows = _rows(ctx)
    out = []
    for (r0, _, _), (r, d, f) in zip(rows, rows[1:]):
        if until and (d.year, d.month) > until:
            break
        if not _is_rule(f):
            continue
        g = lambda col, row: _num(ctx.cell(acc.SUMMARY, row, c[col])) if c.get(col) else 0.0  # noqa: E731
        auto = round(g("poupanca", r) - g("poupanca", r0) - g("reforco", r) - g("juros", r), 2)
        if abs(auto) > 0.005:
            out.append({"year": d.year, "month": d.month, "amount": auto, "previous_available": round(g("disponivel", r0), 2)})
    return out


def frozen_transfers(ctx) -> list[dict]:
    """The past transfers a conversion without the accounts sheet kept in the formula (same shape as `transfers`).
    For turning the accounts on later (#212): record these as reforços, then `drop_frozen`, in one transaction."""
    _, rows = _rows(ctx)
    frozen = {(d.year, d.month) for _, d, f in rows if _FROZEN.match(_flat(f) or "")}
    return [x for x in transfers(ctx) if (x["year"], x["month"]) in frozen]


def drop_frozen(doc, ctx) -> int:
    """Inside an edit: rewrite the frozen formulas without the transfer (`=<Poupança anterior> + reforço + juros`).
    Only safe together with recording `frozen_transfers` elsewhere (e.g. as movements), or the past totals drop.
    Returns how many formulas changed."""
    c, rows = _rows(ctx)
    n = 0
    for r, _, f in rows:
        m = _FROZEN.match(_flat(f) or "")
        if m:
            doc.set_formula(acc.SUMMARY, cell_ref(r, c["poupanca"]), f"={m['prev_o2']}{m['rest']}")
            n += 1
    return n


def limit(ctx) -> float | None:
    """The Disponível's limit (A5), or None when it is empty, not a number or not above 0."""
    if CONF not in ctx.values:
        return None
    v = ctx.cell(CONF, 5, 1)
    if isinstance(v, bool) or v in (None, ""):
        return None
    n = v if isinstance(v, (int, float)) else parse_number(v)
    return float(n) if n and n > 0 else None


def legacy(ctx) -> bool:
    """True while the Sumário still moves money on its own (a live rule in any month)."""
    _, rows = _rows(ctx)
    return any(_live(f) for _, _, f in rows)


def read(ctx) -> dict:
    """What Definições › «Limite do Disponível» shows, and what `convert` would do today."""
    old = legacy(ctx)
    cut = _cutoff()
    past = transfers(ctx, _before(cut)) if old else []
    dropped = [x for x in transfers(ctx) if (x["year"], x["month"]) >= cut] if old else []
    return {
        "configurable": CONF in ctx.values,
        "limit": limit(ctx),
        "legacy": old,
        "from": {"year": cut[0], "month": cut[1]},
        "past_transfers": past,
        "dropped_count": len(dropped),
    }


def projection_rule(ctx):
    """The rule for the app's projection after the end of the Sumário (projection.extend): it keeps running only
    while the workbook still has the live rule; the template months' own transfers come from the values, so a
    converted workbook's frozen past is never repeated as a reforço."""
    from .projection import Rule

    active = legacy(ctx) and str(ctx.cell(CONF, 5, 3) or "s").strip().lower() not in ("n", "nao", "não", "no")
    fired = {(x["year"], x["month"]): x["amount"] for x in transfers(ctx)}
    return Rule(active, _num(ctx.cell(CONF, 5, 1)) if CONF in ctx.values else 0.0,
                _num(ctx.cell(CONF, 5, 2)) if CONF in ctx.values else 0.0, fired)


def set_limit(path: Path, *, value: float | None) -> dict:
    """Write the Disponível's limit (A5); None clears it (no alert). Refused while the old rule still reads A5:
    changing it would change the transfers of past months, so the conversion comes first."""
    if value is not None and value <= 0:
        raise _err("Escreve um valor acima de 0.")

    def edit(doc, ctx):
        if CONF not in ctx.values:
            raise _err("O ficheiro não tem onde guardar o limite.", "file_damaged")
        if legacy(ctx):
            raise _err("Primeiro deixa de passar dinheiro para a poupança sozinho.", "conflict")
        doc.set_value(CONF, "A5", value)
        if not str(ctx.cell(CONF, 4, 1) or "").strip():
            doc.set_value(CONF, "A4", "Limite do Disponível")
        return {}
    return _ops()._commit(path, edit)


def convert(path: Path, *, account: str | None) -> dict:
    """The one-time conversion of an old workbook (module docstring). One commit."""
    def edit(doc, ctx):
        c, rows = _rows(ctx)
        live = [(r, _live(f), _RULE_FUTURE.match(_flat(f) or "")) for r, _, f in rows if _live(f)]
        if not live:
            raise _err("O ficheiro já não passa dinheiro para a poupança sozinho.", "conflict")
        cut = _cutoff()
        past = transfers(ctx, _before(cut))
        with_accounts = acc.enabled(ctx.values)
        target = None
        if with_accounts and past:
            data = acc._need(ctx)
            target = next((a for a in data["accounts"] if account and normalize(a["name"]) == normalize(account)), None)
            if not target or target["bucket"] != "Poupança":
                raise _err("Escolhe uma conta que conte para a Poupança.")
            acc.write_movements(doc, ctx, [{"year": x["year"], "month": x["month"], "account": target["name"],
                                            "reforco": x["amount"], "note": NOTE} for x in past], add=True)
        E = acc._letter(c["mes"])
        thr, amt = _lit(_num(ctx.cell(CONF, 5, 1))), _lit(_num(ctx.cell(CONF, 5, 2)))
        for r, m, future in live:
            plain = f"={m['prev_o2']}{m['rest']}"
            if with_accounts or future:
                # with the accounts the past is in the movements; the TODAY() variant never added past months
                f = plain
            else:
                f = (f"=IF(AND(${E}{r}<DATE({cut[0]},{cut[1]},1),{m['prev_v']}>={thr}),{m['prev_o']}+{amt},"
                     f"{m['prev_o2']}){m['rest']}")
            doc.set_formula(acc.SUMMARY, cell_ref(r, c["poupanca"]), f)
        return {"kept": past, "account": target["name"] if target else None,
                "mode": "accounts" if with_accounts else "formula", "formulas": len(live)}
    return _ops()._commit(path, edit)
