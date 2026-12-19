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
  - without it, the formula keeps them as fixed amounts: each month whose transfer fired becomes
    `=<Poupança anterior>+300+reforço+juros+N("transferência automática (regra da poupança)")`, and every other month
    the plain formula. Literal amounts (never re-evaluated: correcting a past expense cannot switch a past transfer on
    or off; A5 stays editable as the limit and must not rewrite the past); the N("…") marker is worth 0 in Excel and
    Google Sheets and lets `frozen_transfers` find them again (#212 records them as reforços when the accounts are on).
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
_REF = r"\$?[A-Za-z]+\$?\d+"
_S = r"\s*"
# Configurações!$A$5, quoted or not (Excel writes it unquoted), absolute or not
_CONF = r"(?:'Configurações'|Configurações)!"


def _cell_ref(col: str) -> str:
    return _CONF + rf"\$?{col}\$?5"


def _tokens(*parts: str) -> str:
    return _S.join(parts)


# Detection tolerates spaces between tokens; `rest` (everything after the IF's closing parenthesis, typed by the
# user or the template) is kept verbatim, spaces and all. It must be empty or start with a binary + or −: only then
# is `<ref><rest>` the same sum as `IF(…)<rest>` (a `*2` after the IF is the user's own formula: left alone).
_REST = r"(?P<rest>(?:\s*[+-].*)?)$"
# the original rule
_RULE = re.compile("^=" + _S + _tokens(
    r"IF", r"\(", rf"(?P<prev_v>{_REF})", ">=", _cell_ref("A"), ",", rf"(?P<prev_o>{_REF})", r"\+", _cell_ref("B"),
    ",", rf"(?P<prev_o2>{_REF})", r"\)") + _REST, re.I | re.S)
# the variant limited to the months after TODAY() (savings rule «só no futuro», before #216)
_RULE_FUTURE = re.compile("^=" + _S + _tokens(
    r"IF", r"\(", r"AND", r"\(", _REF, ">", r"TODAY", r"\(", r"\)", ",", _cell_ref("C"), "<>", '"n"', ",",
    rf"(?P<prev_v>{_REF})", ">=", _cell_ref("A"), r"\)", ",", rf"(?P<prev_o>{_REF})", r"\+", _cell_ref("B"), ",",
    rf"(?P<prev_o2>{_REF})", r"\)") + _REST, re.I | re.S)
# what `convert` writes without the accounts sheet for a month whose transfer fired: a literal amount and a marker
_FROZEN = re.compile("^=" + _S + rf"(?P<base>{_REF}){_S}\+{_S}(?P<amount>\d+(?:\.\d+)?)(?P<rest>.*)"
                     + _tokens(r"\+", "N", r"\(", '"' + re.escape(NOTE) + '"', r"\)") + _S + "$", re.S)


def _live(f) -> re.Match | None:
    """The match of a live rule (it reads A5/B5 and still moves money), else None."""
    return (_RULE.match(f) or _RULE_FUTURE.match(f)) if isinstance(f, str) else None


def _frozen(f) -> re.Match | None:
    return _FROZEN.match(f) if isinstance(f, str) else None


def _is_rule(f) -> bool:
    """Any formula that adds an automatic transfer: a live rule, or the frozen past of a converted one."""
    return bool(_live(f) or _frozen(f))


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
    """The past transfers a conversion without the accounts sheet kept in the formula, with their fixed amounts:
    [{year, month, amount}]. For turning the accounts on later (#212): record these as reforços, then
    `drop_frozen`, in one transaction."""
    _, rows = _rows(ctx)
    out = []
    for _, d, f in rows:
        m = _frozen(f)
        if m:
            out.append({"year": d.year, "month": d.month, "amount": round(float(m["amount"]), 2)})
    return out


def drop_frozen(doc, ctx) -> int:
    """Inside an edit: rewrite the frozen formulas without the transfer (`=<Poupança anterior>` + the rest, as it
    was). Only safe together with recording `frozen_transfers` elsewhere (e.g. as movements), or the past totals
    drop. Returns how many formulas changed."""
    c, rows = _rows(ctx)
    n = 0
    for r, _, f in rows:
        m = _frozen(f)
        if m:
            doc.set_formula(acc.SUMMARY, cell_ref(r, c["poupanca"]), f"={m['base']}{m['rest']}")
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
    fired: dict[tuple[int, int], float] = {}
    for x in transfers(ctx):
        fired[(x["year"], x["month"])] = fired.get((x["year"], x["month"]), 0.0) + x["amount"]
    # with the accounts sheet, the conversion recorded them as reforços of their own rows, marked with NOTE
    data = acc.read_accounts(ctx.values)
    savings = {normalize(a["name"]) for a in data["accounts"] if a["bucket"] == "Poupança"}
    for mv in data["movements"]:
        if not mv.get("kind") and str(mv.get("note") or "").strip() == NOTE and normalize(mv["account"]) in savings:
            k = (mv["year"], mv["month"])
            fired[k] = fired.get(k, 0.0) + mv["reforco"]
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
        live = [(r, d, _live(f), bool(_RULE_FUTURE.match(f))) for r, d, f in rows if _live(f)]
        if not live:
            raise _err("O ficheiro já não passa dinheiro para a poupança sozinho.", "conflict")
        cut = _cutoff()
        past = transfers(ctx, _before(cut))
        b5 = _num(ctx.cell(CONF, 5, 2)) if CONF in ctx.values else 0.0
        # the amount as the formula added it (B5), unless the values say otherwise
        fired = {(x["year"], x["month"]): (b5 if abs(x["amount"] - b5) < 0.005 else x["amount"]) for x in past}
        with_accounts = acc.enabled(ctx.values)
        target = None
        if with_accounts and past:
            data = acc._need(ctx)
            target = next((a for a in data["accounts"] if account and normalize(a["name"]) == normalize(account)), None)
            if not target or target["bucket"] != "Poupança":
                raise _err("Escolhe uma conta que conte para a Poupança.")
            # rows of their own (never added to a reforço already there), so the projection can tell them apart
            acc.write_movements(doc, ctx, [{"year": x["year"], "month": x["month"], "account": target["name"],
                                            "reforco": fired[(x["year"], x["month"])], "note": NOTE} for x in past],
                                separate=True)
        for r, d, m, future in live:
            amount = None if (with_accounts or future) else fired.get((d.year, d.month))
            if amount is None:
                # with the accounts the past is in the movements; the TODAY() variant never added past months;
                # a month whose transfer did not fire, or from the current month on, adds nothing
                f = f"={m['prev_o2']}{m['rest']}"
            else:
                f = f'={m["prev_o"]}+{_lit(amount)}{m["rest"]}+N("{NOTE}")'
            doc.set_formula(acc.SUMMARY, cell_ref(r, c["poupanca"]), f)
        return {"kept": past, "account": target["name"] if target else None,
                "mode": "accounts" if with_accounts else "formula", "formulas": len(live)}
    return _ops()._commit(path, edit)
