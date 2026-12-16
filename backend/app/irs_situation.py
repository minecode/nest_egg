"""The household's IRS situation over time, one row per change, in the tab 'Situação IRS':

  Ano | Mês | Pessoa | Situação | Dependentes | Dependentes c/ deficiência | Titular c/ deficiência (s/n)
      | Cônjuge c/ deficiência (s/n) | Tabela (fórmula) | Nota

A row applies from its month until the next row of the same person. The IRS of a month (salary
form, recalculation) uses the situation in force in that month and the official tables of that
period (irs_tables.json). Months before the first official period can't be recomputed: the sheet
keeps its own table there.
"""

from __future__ import annotations

from pathlib import Path

from . import accounts as acc
from . import irs
from .parsing import normalize, parse_number
from .xlsx_writer import cell_ref

SHEET = "Situação IRS"
HEADER = ["Ano", "Mês", "Pessoa", "Situação", "Dependentes", "Dependentes c/ deficiência",
          "Titular c/ deficiência (s/n)", "Cônjuge c/ deficiência (s/n)", "Tabela", "Nota"]
LABELS = {"nao_casado": "Não casado", "casado_dois_titulares": "Casado, dois titulares",
          "casado_unico_titular": "Casado, único titular"}
_CODES = {normalize(v): k for k, v in LABELS.items()} | {k: k for k in LABELS} | {"solteiro": "nao_casado"}


def _ops():
    from . import workbook_ops
    return workbook_ops


def _yes(v) -> bool:
    return normalize(str(v or "")) in ("s", "sim", "y", "yes", "1", "true")


def read(values) -> list[dict]:
    out = []
    for r, row in acc._rows(values, SHEET):
        y, m = parse_number(acc._cell(row, 0)), parse_number(acc._cell(row, 1))
        person = acc._cell(row, 2)
        code = _CODES.get(normalize(str(acc._cell(row, 3) or "")))
        if not y or not m or person in (None, "") or not code:
            continue
        dep = int(parse_number(acc._cell(row, 4)) or 0)
        e = {"row": r, "year": int(y), "month": int(m), "person": str(person).strip(), "situacao": code,
             "dependentes": dep, "dependentes_deficiencia": min(dep, int(parse_number(acc._cell(row, 5)) or 0)),
             "deficiencia": _yes(acc._cell(row, 6)), "conjuge_deficiencia": _yes(acc._cell(row, 7)),
             "note": acc._cell(row, 9)}
        e["table"] = irs.resolve_table(code, dep, e["deficiencia"])
        out.append(e)
    return sorted(out, key=lambda e: (normalize(e["person"]), e["year"], e["month"]))


def normalized(entries: list[dict]) -> list[dict]:
    """Entries as read() returns them (clamped counts, resolved table, sorted), for a list
    that was just written and not yet saved."""
    out = []
    for e in entries:
        dep = int(e.get("dependentes") or 0)
        x = dict(e, dependentes=dep, dependentes_deficiencia=min(dep, int(e.get("dependentes_deficiencia") or 0)),
                 deficiencia=bool(e.get("deficiencia")), conjuge_deficiencia=bool(e.get("conjuge_deficiencia")))
        x["table"] = irs.resolve_table(x["situacao"], dep, x["deficiencia"])
        out.append(x)
    return sorted(out, key=lambda e: (normalize(e["person"]), e["year"], e["month"]))


def at(entries: list[dict], person: str, year: int, month: int) -> dict | None:
    """The situation of `person` in force in (year, month): the latest change on or before it."""
    best = None
    for e in entries:
        if normalize(e["person"]) == normalize(person) and (e["year"], e["month"]) <= (year, month):
            if best is None or (e["year"], e["month"]) >= (best["year"], best["month"]):
                best = e
    return best


def _table_formula(r: int) -> str:
    return (f'=IF(D{r}="","",IF(G{r}="s",IF(D{r}="{LABELS["casado_unico_titular"]}","VII",IF(N(E{r})=0,"IV",'
            f'IF(D{r}="{LABELS["nao_casado"]}","V","VI"))),IF(D{r}="{LABELS["casado_unico_titular"]}","III",'
            f'IF(AND(D{r}="{LABELS["nao_casado"]}",N(E{r})>0),"II","I"))))')


def write(path: Path, entries: list[dict]) -> dict:
    """Replace the whole list of changes (sorted by person and month)."""
    seen = set()
    for e in entries:
        if e["situacao"] not in LABELS:
            raise _ops().OpError(f"Situação desconhecida: {e['situacao']}")
        key = (normalize(e["person"]), int(e["year"]), int(e["month"]))
        if key in seen:
            raise _ops().OpError(f"{e['person']} tem duas alterações em {e['month']:02d}/{e['year']}")
        seen.add(key)
    rows = sorted(entries, key=lambda e: (normalize(e["person"]), e["year"], e["month"]))

    def edit(doc, ctx):
        if SHEET not in doc.sheet_names():
            doc.add_sheet(SHEET)
            for i, h in enumerate(HEADER, 1):
                doc.set_value(SHEET, cell_ref(1, i), h)
            acc._set_widths(doc, SHEET, [8, 6, 18, 24, 12, 14, 14, 14, 8, 40])
        old = len(ctx.values.get(SHEET) or [])
        for i, e in enumerate(rows):
            r = i + 2
            dep = int(e.get("dependentes") or 0)
            vals = [int(e["year"]), int(e["month"]), e["person"], LABELS[e["situacao"]], dep,
                    min(dep, int(e.get("dependentes_deficiencia") or 0)),
                    "s" if e.get("deficiencia") else "n", "s" if e.get("conjuge_deficiencia") else "n"]
            for c, v in enumerate(vals, 1):
                doc.set_value(SHEET, cell_ref(r, c), v)
            doc.set_formula(SHEET, cell_ref(r, 9), _table_formula(r))
            doc.set_value(SHEET, cell_ref(r, 10), (e.get("note") or "").strip() or None)
        for r in range(len(rows) + 2, old + 1):  # rows left over from a longer list
            for c in range(1, len(HEADER) + 1):
                doc.set_value(SHEET, cell_ref(r, c), None)
        return {"entries": len(rows)}
    return _ops()._commit(path, edit)


def _expected(s, e, y, periods):
    return irs.withholding(s.base, year=y, month=s.month, table=e["table"], dependentes=e["dependentes"],
                           duodecimos=bool(s.duodecimos), taxa_ss=s.taxa_ss or 0.11, periods=periods,
                           situacao=e["situacao"], dependentes_deficiencia=e["dependentes_deficiencia"],
                           conjuge_deficiencia=e["conjuge_deficiencia"])


def check(repo, entries: list[dict], periods: dict) -> dict:
    """Every payslip with a gross base: the situation in force, and (where there are tables for
    that month) the withholding they give vs the one in the sheet.

    A recorded adjustment ("acerto": payslip − tables, in the cell as =-(tabela+SUM(acerto))) explains
    the difference: status 'acerto'. diff is what is still unexplained (sheet − acerto − tables) and
    suggested_acerto what would explain all of it (sheet − tables)."""
    out = []
    first = min(p["effective_from"] for p in periods.values())
    for y in sorted(repo._tabs("receitas")):
        inc = repo.income(y)
        if not inc:
            continue
        for s in inc.payslips:
            if not s.base:
                continue
            e = at(entries, s.person, y, s.month)
            sheet = None if s.retencao_irs is None else round(-s.retencao_irs, 2)
            row = {"year": y, "month": s.month, "person": s.person, "person_index": inc.people.index(s.person),
                   "situation": {k: e[k] for k in ("year", "month", "situacao", "dependentes", "dependentes_deficiencia",
                                                    "deficiencia", "conjuge_deficiencia", "table")} if e else None,
                   "sheet": {"taxa": s.taxa_irs, "retencao": sheet, "liquido": s.liquido},
                   "acerto": s.irs_acerto, "acerto_note": s.irs_acerto_note,
                   "expected": None, "diff": None, "suggested_acerto": None,
                   "status": "sem_situacao" if not e else "sem_tabela"}
            if e and f"{y:04d}-{s.month:02d}-01" >= first:
                w = _expected(s, e, y, periods)
                row["expected"] = {"taxa": w.taxa, "retencao": w.retencao, "table": w.table, "period": w.period}
                total = round((sheet or 0) - w.retencao, 2)
                diff = round(total - (s.irs_acerto or 0), 2)
                row["diff"], row["suggested_acerto"] = diff, total
                row["status"] = ("acerto" if s.irs_acerto else "ok") if abs(diff) < 0.005 \
                    else "arredondamento" if abs(diff) <= 1 else "diferente"
            out.append(row)
    return {"first_official": first, "months": out}


def recalc(path: Path, items: list[dict], entries: list[dict], periods: dict, mode: str = "acerto") -> dict:
    """Write the withholding of the given months (person_index, year, month) from the tables in
    force, for the situation of that month, as =-(tabela+SUM(acerto+N("Acerto IRS"))):

    mode 'acerto' (the sheet has the payslip's amount): the amount stays, the adjustment records
                  the difference to the tables; nothing else changes.
    mode 'tabela' (the tables are right): the amount becomes tables + the adjustment already there
                  (0 if none); the net, when it is a formula on this cell, follows.
    An item with "acerto" sets that adjustment (manual): amount = tables + acerto.
    The rate (taxa) is the tables' one in every case."""
    ops = _ops()
    from .parsing import IRS_ADJUST_NOTE, irs_adjust_formula, split_irs_adjust
    first = min(p["effective_from"] for p in periods.values())

    def edit(doc, ctx):
        done = []
        for it in items:
            y, m, p = int(it["year"]), int(it["month"]), int(it["person_index"])
            sheet = ops._tab(ctx, "Receitas", y)
            rows = ops._label_rows(ctx, sheet)
            col = ops._month_col(ctx, sheet, m) + p
            person = it["person"]
            e = at(entries, person, y, m)
            if not e:
                raise ops.OpError(f"{person} não tem situação IRS em {m:02d}/{y}", "precondition")
            if f"{y:04d}-{m:02d}-01" < first:
                raise ops.OpError(f"Não há tabelas de IRS para {m:02d}/{y}: cria uma em Definições → Tabelas de IRS", "irs_table_missing")
            num = lambda k: parse_number(ctx.cell(sheet, rows[k], col))  # noqa: E731
            base = num("base")
            if not base:
                continue
            w = irs.withholding(base, year=y, month=m, table=e["table"], dependentes=e["dependentes"],
                                duodecimos=bool(num("duodecimos")), taxa_ss=num("taxa_ss") or 0.11, periods=periods,
                                situacao=e["situacao"], dependentes_deficiencia=e["dependentes_deficiencia"],
                                conjuge_deficiencia=e["conjuge_deficiencia"])
            ref = cell_ref(rows["retencao_irs"], col)
            old = split_irs_adjust(ctx.cell(sheet, rows["retencao_irs"], col, formulas=True))
            note = (it.get("note") or (old[2] if old else None) or IRS_ADJUST_NOTE)
            if it.get("acerto") is not None:
                adj = round(float(it["acerto"]), 2)
            elif mode == "tabela":
                adj = old[1] if old else 0.0
            else:
                adj = round(-(num("retencao_irs") or 0) - w.retencao, 2)
            content = irs_adjust_formula(w.retencao, adj, note)
            doc.set_value(sheet, cell_ref(rows["taxa_irs"], col), w.taxa)
            if isinstance(content, str):
                doc.set_formula(sheet, ref, content)
            else:
                doc.set_value(sheet, ref, content)
            done.append({"year": y, "month": m, "person": person, "taxa": w.taxa, "tabela": w.retencao,
                         "acerto": adj, "retencao": round(w.retencao + adj, 2), "table": w.table, "period": w.period})
        return {"recalculated_months": done}
    return ops._commit(path, edit)
