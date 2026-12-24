"""People (titulares de rendimentos): rename, add, remove.

Names live in the Sumário headers "Salário base (Nome)" / "Idade (Nome)". In every
'Receitas AA' tab (and 'Template receitas') each month has one column per person, in the same
order as the Sumário headers. Adding a person inserts a column at the end of each month's
block, only in the payslip rows (1..Total) so anything below them is untouched; removing one
deletes that column. The new column is empty, but for «Recebido»: nothing goes into the gross and IRS
rows an older workbook may still have (ADR-0009: the app only uses the net salary). Each month's Total is rebuilt for the new set of people.
"""

from __future__ import annotations

import re
from pathlib import Path

from .legacy_reader import find_month_header
from .parsing import normalize
from .xlsx_writer import cell_ref

SUMMARY = "Sumário"
_HEAD = re.compile(r"^\s*(sal[aá]rio base|idade)\s*\((.+)\)\s*$", re.I)


def _ops():
    from . import workbook_ops
    return workbook_ops


def _err(msg, code="validation"):
    return _ops().OpError(msg, code)


def _letter(c: int) -> str:
    return cell_ref(1, c)[:-1]


def summary_people(ctx) -> list[tuple[str, list[int]]]:
    """[(name, [header columns])] in the order of the 'Salário base (…)' headers."""
    header = ctx.values[SUMMARY][0] if SUMMARY in ctx.values else []
    order, cols = [], {}
    for c, v in enumerate(header, start=1):
        m = _HEAD.match(str(v or ""))
        if not m:
            continue
        name = m.group(2).strip()
        cols.setdefault(name, []).append(c)
        if m.group(1).lower().startswith("sal") and name not in order:
            order.append(name)
    return [(n, cols[n]) for n in order]


def _receitas_tabs(ctx) -> list[str]:
    tabs = [t for t in ctx.values.keys() if re.fullmatch(r"Receitas \d{2}", t)]
    if "Template receitas" in ctx.values:
        tabs.append("Template receitas")
    return tabs


def _layout(ctx, sheet):
    months = find_month_header(ctx.values[sheet])[1]  # [(month, 0-based col)]
    cols = [c + 1 for _, c in months]
    width = min((b - a for a, b in zip(cols, cols[1:])), default=None)
    total = next((r for r in range(1, ctx.max_row(sheet) + 1) if normalize(ctx.label(sheet, r)) == "total"), None)
    return months, cols, width, total


def _rows(ctx, sheet) -> dict[str, int]:
    return _ops()._label_rows(ctx, sheet)


def _total_formula(ctx, sheet, year: int | None, month: int, cols: list[int], rows: dict, upgraded: bool) -> str:
    terms = []
    for c in cols:
        L = _letter(c)
        rec, liq = f"{L}{rows['recebido']}", f"{L}{rows['liquido']}"
        if upgraded and year:
            terms.append(f'IF(AND({rec}="n",DATE({year},{month},1)<=TODAY()),0,{liq})')
        else:
            terms.append(f'IF({rec}="n",0,{liq})')
    extra = f"+{_letter(cols[0])}{rows['outras_receitas']}" if "outras_receitas" in rows else ""
    return f"=SUM({','.join(terms)}){extra}"


def rename_person(path: Path, *, old: str, new: str) -> dict:
    new = new.strip()
    if not new or "(" in new or ")" in new:
        raise _err("Nome inválido")

    def edit(doc, ctx):
        people = summary_people(ctx)
        if any(normalize(n) == normalize(new) for n, _ in people if normalize(n) != normalize(old)):
            raise _err(f"Já existe '{new}'")
        hit = next((cols for n, cols in people if normalize(n) == normalize(old)), None)
        if not hit:
            raise _err(f"'{old}' não existe", "not_found")
        for c in hit:
            label = str(ctx.cell(SUMMARY, 1, c))
            doc.set_value(SUMMARY, cell_ref(1, c), _HEAD.sub(lambda m: f"{m.group(1)} ({new})", label))
        return {"columns": len(hit)}
    return _ops()._commit(path, edit)


def add_person(path: Path, *, name: str) -> dict:
    from .structure import remap_cols

    name = name.strip()
    if not name or "(" in name or ")" in name:
        raise _err("Nome inválido")

    def edit(doc, ctx):
        people = summary_people(ctx)
        if any(normalize(n) == normalize(name) for n, _ in people):
            raise _err(f"Já existe '{name}'")
        n = len(people)
        tabs = _receitas_tabs(ctx)
        info = {}
        for t in tabs:
            months, cols, width, total = _layout(ctx, t)
            if not months or not total:
                continue
            if width is not None and width != n:
                raise _err(f"'{t}' tem {width} colunas por mês mas o Sumário tem {n} pessoas", "file_damaged")
            info[t] = (months, cols, total)
        if not info:
            raise _err("Não há separadores 'Receitas AA'", "file_damaged")
        max_rows = {i[2] for i in info.values()}
        if len(max_rows) != 1:
            raise _err("Os separadores de receitas não têm todos a mesma estrutura", "file_damaged")
        max_row = max_rows.pop()
        # remember each month's Total formula before moving
        before = {}
        for t, (months, cols, total) in info.items():
            for (m, _), c in zip(months, cols):
                before[(t, m, "total")] = ctx.cell(t, total, c, formulas=True)

        def col_map(c):
            if c < 2:
                return c
            block, off = divmod(c - 2, n)
            if block >= 12:
                return c + 12
            return 2 + block * (n + 1) + off

        remap_cols(doc, list(info), col_map, max_row)

        for t, (months, cols, total) in info.items():
            rows = _rows(ctx, t)
            year = 2000 + int(t[-2:]) if t[-2:].isdigit() else None
            for (m, _), c in zip(months, cols):
                first = col_map(c)
                newc = first + n
                if "recebido" in rows and year:
                    doc.set_value(t, f"{_letter(newc)}{rows['recebido']}", "n" if _ops()._is_future(year, m) else "y")
                tf = before[(t, m, "total")]
                if year and isinstance(tf, str) and tf.startswith("=") and {"recebido", "liquido"} <= rows.keys():
                    person_cols = [first + i for i in range(n + 1)]
                    doc.set_formula(t, cell_ref(total, first), _total_formula(ctx, t, year, m, person_cols, rows, "TODAY()" in tf.upper()))
        # Sumário header (its own column at the end, so nothing else moves)
        header = ctx.values[SUMMARY][0]
        last = max(c for c, v in enumerate(header, 1) if v not in (None, ""))
        doc.set_value(SUMMARY, cell_ref(1, last + 1), f"Salário base ({name})")
        return {"person_index": n}
    return _ops()._commit_structural(path, edit)


def remove_person(path: Path, *, name: str, then=None) -> dict:
    """Remove a person's columns (structural). `then(result)` runs in the same save (see _commit_structural)."""
    from .structure import remap_cols

    def edit(doc, ctx):
        people = summary_people(ctx)
        idx = next((i for i, (n, _) in enumerate(people) if normalize(n) == normalize(name)), None)
        if idx is None:
            raise _err(f"'{name}' não existe", "not_found")
        n = len(people)
        if n < 2:
            raise _err("Tem de ficar pelo menos uma pessoa")
        info = {}
        for t in _receitas_tabs(ctx):
            months, cols, width, total = _layout(ctx, t)
            if not months or not total:
                continue
            if width is not None and width != n:
                raise _err(f"'{t}' tem {width} colunas por mês mas o Sumário tem {n} pessoas", "file_damaged")
            info[t] = (months, cols, total)
        max_row = max(i[2] for i in info.values())
        keep = {}
        if idx == 0:  # the month label, "Outras receitas" and Total live in the first column
            for t, (months, cols, total) in info.items():
                rows = _rows(ctx, t)
                for (m, _), c in zip(months, cols):
                    keep[(t, m)] = {
                        "header": ctx.cell(t, 1, c),
                        "outras": (ctx.cell(t, rows["outras_receitas"], c, formulas=True) if "outras_receitas" in rows else None),
                    }

        def col_map(c):
            if c < 2:
                return c
            block, off = divmod(c - 2, n)
            if block >= 12:
                return c - 12
            if off == idx:
                return None
            return 2 + block * (n - 1) + (off if off < idx else off - 1)

        totals_before = {(t, m): ctx.cell(t, total, c, formulas=True)
                         for t, (months, cols, total) in info.items() for (m, _), c in zip(months, cols)}
        remap_cols(doc, list(info), col_map, max_row)
        for t, (months, cols, total) in info.items():
            rows = _rows(ctx, t)
            year = 2000 + int(t[-2:]) if t[-2:].isdigit() else None
            for (m, _), c in zip(months, cols):
                first = 2 + (c - 2) // n * (n - 1)
                if idx == 0:
                    k = keep[(t, m)]
                    doc.set_value(t, cell_ref(1, first), k["header"])
                    o = k["outras"]
                    if "outras_receitas" in rows:
                        if isinstance(o, str) and o.startswith("="):
                            doc.set_formula(t, cell_ref(rows["outras_receitas"], first), o)
                        else:
                            doc.set_value(t, cell_ref(rows["outras_receitas"], first), o)
                tf = totals_before[(t, m)]
                if year and isinstance(tf, str) and tf.startswith("=") and {"recebido", "liquido"} <= rows.keys():
                    person_cols = [first + i for i in range(n - 1)]
                    doc.set_formula(t, cell_ref(total, first), _total_formula(ctx, t, year, m, person_cols, rows, "TODAY()" in tf.upper()))
        # Sumário: forget the person's headers (their values stay, unused)
        for c in people[idx][1]:
            doc.set_value(SUMMARY, cell_ref(1, c), None)
        return {"removed": people[idx][0]}
    return _ops()._commit_structural(path, edit, then)
