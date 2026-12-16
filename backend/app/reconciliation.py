"""Monthly reconciliation: the real end-of-month balance (from the bank) vs what the sheet says.

Tab 'Saldos reais', so the check also works in the sheet on its own:

  Ano | Mês | Conta | Saldo real | Saldo na folha (fórmula) | Diferença (fórmula) | Nota

"Conta principal" is the Sumário's "Disponível" at that month; any other name is an account of
'Contas' (saldo inicial + reforços + rendimentos up to that month, from 'Movimentos contas').
"""

from __future__ import annotations

from pathlib import Path

from . import accounts as acc
from .parsing import normalize, parse_number
from .xlsx_writer import cell_ref

SHEET = "Saldos reais"
MAIN = "Conta principal"
HEADER = ["Ano", "Mês", "Conta", "Saldo real", "Saldo na folha", "Diferença", "Nota"]


def _ops():
    from . import workbook_ops
    return workbook_ops


def _err(msg, code="validation"):
    return _ops().OpError(msg, code)


def read(values) -> list[dict]:
    out = []
    for r, row in acc._rows(values, SHEET):
        y, m, a, real = (parse_number(acc._cell(row, i)) if i != 2 else acc._cell(row, i) for i in range(4))
        if not y or not m or a in (None, ""):
            continue
        out.append({"row": r, "year": int(y), "month": int(m), "account": str(a).strip(),
                    "real": real, "note": acc._cell(row, 6)})
    return out


def _sheet_formula(ctx, r: int, account: str) -> str:
    if normalize(account) == normalize(MAIN):
        cols = acc._header_cols(ctx, acc.SUMMARY)
        disp = acc._letter(acc._col(cols, "disponivel"))
        mes = acc._letter(acc._col(cols, "mes"))
        S = f"'{acc.SUMMARY}'"
        return f"=SUMIFS({S}!${disp}$2:${disp}$600,{S}!${mes}$2:${mes}$600,DATE(A{r},B{r},1))"
    MV = acc.MV
    terms = [f"IFERROR(VLOOKUP(C{r},{acc.AC('A').split(':')[0]}:$C$500,3,FALSE),0)"]
    for col in ("E", "F"):  # reforço, rendimento: previous years + this year up to the month
        terms.append(f'SUMIFS({MV(col)},{MV("C")},C{r},{MV("A")},"<"&A{r})')
        terms.append(f'SUMIFS({MV(col)},{MV("C")},C{r},{MV("A")},A{r},{MV("B")},"<="&B{r})')
    return "=" + "+".join(terms)


def set_balances(path: Path, items: list[dict]) -> dict:
    """items: {year, month, account, real (None = clear), note?}. One commit."""
    def edit(doc, ctx):
        names = {normalize(MAIN): MAIN}
        if acc.enabled(ctx.values):
            names |= {normalize(a["name"]): a["name"] for a in acc.read_accounts(ctx.values)["accounts"]}
        new_sheet = SHEET not in doc.sheet_names()
        if new_sheet:
            doc.add_sheet(SHEET)
            for i, h in enumerate(HEADER, 1):
                doc.set_value(SHEET, cell_ref(1, i), h)
            acc._set_widths(doc, SHEET, [8, 6, 22, 14, 16, 14, 40])
        existing = {} if new_sheet else {(b["year"], b["month"], normalize(b["account"])): b["row"] for b in read(ctx.values)}
        grid_len = 1 if new_sheet else len(ctx.values.get(SHEET) or [])
        next_row = max([grid_len + 1, *[r + 1 for r in existing.values()]])
        rows = []
        for it in items:
            name = names.get(normalize(it["account"]))
            if not name:
                raise _err(f"A conta '{it['account']}' não existe", "not_found")
            key = (int(it["year"]), int(it["month"]), normalize(name))
            r = existing.get(key)
            if it.get("real") is None:
                if r:
                    for c in range(1, 8):
                        doc.set_value(SHEET, cell_ref(r, c), None)
                    existing.pop(key)
                continue
            if not r:
                r = existing[key] = next_row
                next_row += 1
                doc.set_value(SHEET, cell_ref(r, 1), key[0])
                doc.set_value(SHEET, cell_ref(r, 2), key[1])
                doc.set_value(SHEET, cell_ref(r, 3), name)
                doc.set_formula(SHEET, cell_ref(r, 5), _sheet_formula(ctx, r, name))
                doc.set_formula(SHEET, cell_ref(r, 6), f'=IF(D{r}="","",ROUND(D{r}-E{r},2))')
            doc.set_value(SHEET, cell_ref(r, 4), round(float(it["real"]), 2))
            if it.get("note") is not None:
                doc.set_value(SHEET, cell_ref(r, 7), it["note"] or None)
            rows.append(r)
        return {"rows": rows}
    return _ops()._commit(path, edit)


def report(values, timeline_rows: list[dict]) -> dict:
    """Per account and month: sheet balance, real balance, difference and the change in the
    difference vs the previous checked month (where a mismatch started)."""
    data = acc.read_accounts(values)
    months = [(r["year"], r["month"]) for r in timeline_rows]
    bal = acc.balances(data, months) if data["enabled"] else {}
    real = {(b["year"], b["month"], normalize(b["account"])): b for b in read(values)}
    series = {MAIN: {(r["year"], r["month"]): r["available"] for r in timeline_rows}}
    for name, pts in bal.items():
        series[name] = {(p["year"], p["month"]): p["saldo"] for p in pts}
    future = {(r["year"], r["month"]): r["is_future"] for r in timeline_rows}
    out = {}
    for name, s in series.items():
        rows, prev_diff = [], None
        for ym in months:
            b = real.get((*ym, normalize(name)))
            sheet = s.get(ym)
            diff = round(b["real"] - sheet, 2) if b and b["real"] is not None and sheet is not None else None
            rows.append({"year": ym[0], "month": ym[1], "is_future": future[ym], "sheet": sheet,
                         "real": b["real"] if b else None, "diff": diff, "note": b["note"] if b else None,
                         "diff_change": round(diff - prev_diff, 2) if diff is not None and prev_diff is not None else None})
            if diff is not None:
                prev_diff = diff
        out[name] = rows
    return {"accounts": list(series), "main": MAIN, "rows": out}
