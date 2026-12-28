"""Synthetic "Balanço financeiro" workbook for tests (and the start of a blank template).

Generated from code only — never derived from a real workbook — so it can live in the repo and
run in CI. `build_old()` writes the OLD format (before ADR-0007: no '_app', no accounts tabs, the
automatic savings rule in the Sumário's «Poupança»); `build()` converts it with the migration
(app/migration.py, as scripts/migrate_workbook.py does) into the one format the app opens:

  Configurações       initial capital (A2 total, B2 savings, C2 investments), savings rule (A5/B5)
  Template despesas   category labels (year tabs reference them, so a rename hits every year)
  Template receitas   payslip labels
  Receitas AA         2 people per month (Ana, Bruno): payslip rows, Outras receitas, Total,
                      IRS withholding table at 'a partir'
  Despesas AA         groups + categories (=SUM(items) per month), Total, Despesas temporárias
  Sumário             one row per month (baseline Dec 2024, then Jan 2025 .. Dec 2027)
  (current format)    + 'Tipos de conta', 'Contas' (ACCOUNTS: one savings, one investment account),
                      'Movimentos contas', '_app' with the template version; converted as of MIGRATED_ON

openpyxl writes formulas without cached values, so `build()` finishes with the app's own full
recalculation (workbook_ops._commit), which also exercises the formula engine.
Values are deterministic: tests may assert on them.
"""

from __future__ import annotations

import re
import zipfile
from datetime import date, datetime
from pathlib import Path

PEOPLE = ["Ana", "Bruno"]
BIRTH = {"Ana": (1990, 5, 14), "Bruno": (1988, 10, 2)}
YEARS = [2025, 2026, 2027]
LAST_ACTUAL = (2026, 12)  # months after this are projection (no expenses, salaries not received)
MIGRATED_ON = date(2026, 12, 3)  # build(): the automatic transfers before Dec 2026 become reforços, the rest go
ACCOUNTS = {"savings": "Poupanças", "investments": "Investimentos"}  # the two accounts the migration creates
MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro",
          "outubro", "novembro", "dezembro"]

GROUPS = [
    ("Casa", ["Supermercados", "Água/Luz/Gás", "Telemóvel"]),
    ("Saúde e bem-estar", ["Hospital/Dentista", "Farmácia", "Ginásio"]),
    ("Lazer", ["Restauração", "Viagens"]),
    ("Transportes", ["Combustível", "Portagens/Passes"]),
]
TEMPORARY = ["Carro", "Férias"]
BASE_AMOUNT = {"Supermercados": 180, "Água/Luz/Gás": 95, "Telemóvel": 30, "Hospital/Dentista": 40, "Farmácia": 15,
               "Ginásio": 35, "Restauração": 60, "Viagens": 0, "Combustível": 70, "Portagens/Passes": 40}

# Specific cells some tests rely on: (year, month, category) -> =SUM arguments
SPECIAL_EXPENSES = {
    (2026, 12, "Supermercados"): "7.15,38.95",
    (2026, 11, "Hospital/Dentista"): "52,-41.2,88,-61",
}
SALARY = {"Ana": 2500.0, "Bruno": 1800.0}
# 'Outras receitas' per month (year, month) -> =SUM arguments
OTHER_INCOME = {
    (2026, 5): '15+N("05/05 MB WAY"),135+N("[Vendas] Mesa")',
    (2026, 6): '40+N("[Ofertas] Aniversário"),25',
}
# Simplified withholding table (synthetic, not an official one): limite | taxa | parcela a abater
IRS_TABLE = [(920, 0.0, 0.0), (1050, 0.13, 119.6), (1350, 0.18, 172.1), (1800, 0.26, 280.1), (2500, 0.32, 388.1),
             (3300, 0.37, 513.1), (5500, 0.4, 612.1), (20000, 0.45, 887.1), (999999, 0.48, 1487.1)]

SUMMARY_COLS = [
    "Idade (Ana)", "Salário base (Ana)", "Idade (Bruno)", "Salário base (Bruno)", "Mês", "Eventos",
    "Receita (mensal)", "Despesa total (prevista mensal)", "Despesa (mensal)", "Despesa temporária (mensal)",
    "Despesa total (mensal)", "Delta despesa (mensal)", "Balanço (mensal)", "Delta total", "Poupança",
    "Reforço Poupança (mensal)", "Juros Poupança", "Investimento", "Reforço Investimento (mensal)",
    "Lucro Investimento (mensal)", "Disponível", "Total (previsto)", "Total (sem investimentos)", "Total",
    "Lucro (mensal)", "Lucro (total)",
]


def _letter(c: int) -> str:
    s = ""
    while c:
        c, r = divmod(c - 1, 26)
        s = chr(65 + r) + s
    return s


def _actual(y: int, m: int) -> bool:
    return (y, m) <= LAST_ACTUAL


# ------------------------------------------------------------------ sheets

def _configuracoes(wb):
    ws = wb.create_sheet("Configurações")
    ws.append(["Capital inicial total", "Capital inicial em poupanças", "Capital inicial em investimentos"])
    ws.append(["=B2+C2+2000", 15000, 3000])
    ws.append([])
    ws.append(["Alerta de reforço poupança", "Reforço poupança"])
    ws.append([6000, 300])


def _template_despesas(wb):
    ws = wb.create_sheet("Template despesas")
    ws.append(["Categoria/Mês"] + MONTHS + ["Total"])
    rows = []
    for group, cats in GROUPS:
        rows.append(group)
        rows.extend(cats)
    for label in rows:
        ws.append([label])
    ws.append([])
    ws.append(["Total"])
    ws.append(["Despesas temporárias"])
    return len(rows)


def _template_receitas(wb):
    ws = wb.create_sheet("Template receitas")
    ws.append([">"] + sum(([m, None] for m in MONTHS), []))
    for label in ["Ordenado base", "Taxa retenção irs (rendimentos)", "Retenção irs (rendimentos)",
                  "Taxa de contribuição para Segurança Social", "Contribuição para Segurança Social",
                  "Vencimento líquido", "Duodécimos", "Recebido (s/n)", "Outras receitas", "Total"]:
        ws.append([label])


def _receitas(wb, year: int):
    ws = wb.create_sheet(f"Receitas {year % 100:02d}")
    t = "'Template receitas'"
    ws["A1"] = f"={t}!A1"
    for r in range(2, 12):
        ws.cell(r, 1, f"={t}!A{r}")
    irs_top = 26
    ws.cell(irs_top, 1, "a partir")
    for i, (limite, taxa, parcela) in enumerate(IRS_TABLE):
        ws.cell(irs_top + i, 2, limite)
        ws.cell(irs_top + i, 3, taxa)
        ws.cell(irs_top + i, 4, parcela)
    irs_end = irs_top + len(IRS_TABLE) - 1
    for m in range(1, 13):
        c0 = 2 + 2 * (m - 1)
        ws.cell(1, c0, f"={t}!{_letter(c0)}1")
        for p, person in enumerate(PEOPLE):
            c = c0 + p
            L = _letter(c)
            ws.cell(2, c, SALARY[person])
            ws.cell(3, c, f"=VLOOKUP({L}2,$B${irs_top}:$C${irs_end},2)")
            ws.cell(4, c, f"=-ROUNDDOWN({L}2*{L}3-VLOOKUP({L}2,$B${irs_top}:$D${irs_end},3),0)")
            ws.cell(5, c, 0.11)
            ws.cell(6, c, f"=-ROUNDDOWN({L}2*{L}5,0)")
            ws.cell(7, c, f"=ROUND({L}2+{L}2/6*{L}8+{L}4+{L}6,2)")
            ws.cell(8, c, 0)
            ws.cell(9, c, "y")  # like legacy sheets copied from the template: "y" even in future months
        a, b = _letter(c0), _letter(c0 + 1)
        other = OTHER_INCOME.get((year, m), "0")
        ws.cell(10, c0, f"=SUM({other})")
        ws.cell(11, c0, f'=SUM(IF({a}9="n",0,{a}7),IF({b}9="n",0,{b}7))+{a}10')


def _despesas(wb, year: int, n_rows: int):
    ws = wb.create_sheet(f"Despesas {year % 100:02d}")
    t = "'Template despesas'"
    for c in range(1, 15):
        ws.cell(1, c, f"={t}!{_letter(c)}1")
    r = 2
    for group, cats in GROUPS:
        ws.cell(r, 1, f"={t}!A{r}")
        r += 1
        for cat in cats:
            ws.cell(r, 1, f"={t}!A{r}")
            for m in range(1, 13):
                ws.cell(r, 1 + m, _expense(year, m, cat))
            ws.cell(r, 14, f"=SUM(B{r}:M{r})")
            r += 1
    assert r == n_rows + 2
    total = r + 1
    ws.cell(total, 1, f"={t}!A{total}")
    for c in range(2, 15):
        L = _letter(c)
        ws.cell(total, c, f"=SUM({L}3:{L}{total - 1})")
    ws.cell(total + 1, 1, f"={t}!A{total + 1}")
    for i, cat in enumerate(TEMPORARY, total + 2):
        ws.cell(i, 1, cat)
        for m in range(1, 13):
            ws.cell(i, 1 + m, _temporary(year, m, cat))
    return total


def _expense(year: int, month: int, cat: str):
    special = SPECIAL_EXPENSES.get((year, month, cat))
    if special:
        return f"=SUM({special})"
    if not _actual(year, month):
        return 0
    base = BASE_AMOUNT[cat]
    if not base:
        return 0
    a = round(base * 0.6 + month * 1.25 + (year - 2025) * 3, 2)
    b = round(base * 0.4 + (month % 3) * 2.5, 2)
    return f"=SUM({a:g},{b:g})"


def _temporary(year: int, month: int, cat: str):
    if not _actual(year, month):
        return 0
    if cat == "Carro" and month in (3, 9):
        return "=SUM(250,35.5)"
    if cat == "Férias" and month == 8:
        return '=SUM(600+N("Hotel"),120)'
    return 0


# the old automatic savings rule, as old workbooks spell it ({V}/{O} previous row, {P}/{Q} this row)
RULES = {
    "classic": "=IF({V}{p}>={conf}!$A$5,{O}{p}+{conf}!$B$5,{O}{p})+{P}{r}+{Q}{r}",
    "spaces": "=IF( {V}{p} >= {conf}!$A$5 , {O}{p} + {conf}!$B$5 , {O}{p} ) + {P}{r} + {Q}{r}",
    "unquoted": "=IF({V}{p}>=Configurações!$A$5,{O}{p}+Configurações!B5,{O}{p})+{P}{r}+{Q}{r}",
}
# columns a user added after the template's (an old workbook may have any): header, formula of row r
EXTRA_COLUMNS = [("Notas do mês", None), ("Poupança + investimento", "={O}{r}+{R}{r}")]
EXTRA_SHEETS = {"Rascunho": [["Ideias", "Estado"], ["Mudar de tarifário", "por ver"]], "Lista de compras": [["Item"], ["Cadeira"]]}


def _sumario(wb, total_rows: dict[int, int], rule: str = "classic", extra_columns: bool = False):
    ws = wb.create_sheet("Sumário")
    ws.append(SUMMARY_COLS + ([h for h, _ in EXTRA_COLUMNS] if extra_columns else []))
    col = {name: i for i, name in enumerate(SUMMARY_COLS, 1)}
    L = {name: _letter(i) for name, i in col.items()}
    E, G, H, I, J, K, M, O, P, Q, R, S, V, W, X, Y = (L[n] for n in [
        "Mês", "Receita (mensal)", "Despesa total (prevista mensal)", "Despesa (mensal)", "Despesa temporária (mensal)",
        "Despesa total (mensal)", "Balanço (mensal)", "Poupança", "Reforço Poupança (mensal)", "Juros Poupança",
        "Investimento", "Reforço Investimento (mensal)", "Disponível", "Total (previsto)", "Total (sem investimentos)",
        "Total"])
    conf = "'Configurações'"

    # baseline row (the month before the first one): initial capital
    r = 2
    ws.cell(r, col["Mês"], datetime(2024, 12, 1))
    ws.cell(r, col["Eventos"], "-")
    ws.cell(r, col["Poupança"], f"={conf}!B2")
    ws.cell(r, col["Investimento"], f"={conf}!C2")
    ws.cell(r, col["Disponível"], f"={conf}!A2-{conf}!B2-{conf}!C2")
    ws.cell(r, col["Total (sem investimentos)"], f"={O}{r}+{V}{r}")
    ws.cell(r, col["Total"], f"={O}{r}+{R}{r}+{V}{r}")
    ws.cell(r, col["Total (previsto)"], f"={Y}{r}")

    for year in YEARS:
        yy = f"{year % 100:02d}"
        tr = total_rows[year]
        for m in range(1, 13):
            r += 1
            p = r - 1
            mc = _letter(2 + 2 * (m - 1))
            ws.cell(r, col["Mês"], datetime(year, m, 1))
            ws.cell(r, col["Eventos"], "Férias de verão" if (year, m) == (2026, 8) else "-")
            for person in PEOPLE:
                by, bm, bd = BIRTH[person]
                ws.cell(r, col[f"Idade ({person})"], f'=DATEDIF(DATE({by},{bm},{bd}),{E}{r},"Y")')
            ws.cell(r, col["Receita (mensal)"], f"='Receitas {yy}'!{mc}11")
            ws.cell(r, col["Despesa (mensal)"], f"='Despesas {yy}'!{_letter(1 + m)}{tr}")
            ws.cell(r, col["Despesa temporária (mensal)"], f"=SUM('Despesas {yy}'!{_letter(1 + m)}{tr + 2}:{_letter(1 + m)}{tr + 60})")
            ws.cell(r, col["Despesa total (mensal)"], f"={I}{r}+{J}{r}")
            first = max(3, r - 12)
            ws.cell(r, col["Despesa total (prevista mensal)"],
                    f"=IF({K}{r}>0,{K}{r},AVERAGE({K}{first}:{K}{p}))" if r > 3 else f"={K}{r}")
            ws.cell(r, col["Delta despesa (mensal)"], f"={H}{r}-{K}{r}")
            ws.cell(r, col["Balanço (mensal)"], f"=IF(AND({I}{r}=0,{J}{r}=0),{G}{r}-{H}{r},{G}{r}-{K}{r})")
            ws.cell(r, col["Delta total"], f"={Y}{r}-{W}{r}")
            ws.cell(r, col["Poupança"], RULES[rule].format(V=V, O=O, P=P, Q=Q, p=p, r=r, conf=conf))
            actual = _actual(year, m)
            ws.cell(r, col["Reforço Poupança (mensal)"], 200 if actual and m % 4 == 0 else 0)
            ws.cell(r, col["Juros Poupança"], round(10 + m * 0.5, 2) if actual and m in (6, 12) else 0)
            gain = f"+{round(8 + m * 0.75, 2):g}" if actual else ""
            ws.cell(r, col["Investimento"], f"={R}{p}+{S}{r}{gain}")
            ws.cell(r, col["Reforço Investimento (mensal)"], 150 if actual else 0)
            ws.cell(r, col["Lucro Investimento (mensal)"], f"={R}{r}-{R}{p}-{S}{r}")
            ws.cell(r, col["Disponível"], f"={V}{p}+{M}{r}-({O}{r}-{O}{p}-{Q}{r})-{S}{r}")
            ws.cell(r, col["Total (previsto)"], f"={W}{p}+{G}{r}-{H}{r}")
            ws.cell(r, col["Total (sem investimentos)"], f"={O}{r}+{V}{r}")
            ws.cell(r, col["Total"], f"={O}{r}+{R}{r}+{V}{r}")
            ws.cell(r, col["Lucro (mensal)"], f"={Y}{r}-{Y}{p}")
            ws.cell(r, col["Lucro (total)"], f"={Y}{r}-{conf}!$A$2")
            for i, (_, f) in enumerate(EXTRA_COLUMNS if extra_columns else [], len(SUMMARY_COLS) + 1):
                if f:
                    ws.cell(r, i, f.format(O=O, R=R, r=r))
                elif m == 6:
                    ws.cell(r, i, "rever seguros")


CHARTS = 2  # surgical writes must keep every chart (tests count them)


def _charts(wb, totals: dict[int, int]):
    from openpyxl.chart import BarChart, LineChart, Reference

    ws = wb["Sumário"]
    total_col = SUMMARY_COLS.index("Total") + 1
    line = LineChart()
    line.title = "Património"
    line.add_data(Reference(ws, min_col=total_col, min_row=1, max_row=ws.max_row), titles_from_data=True)
    line.set_categories(Reference(ws, min_col=SUMMARY_COLS.index("Mês") + 1, min_row=2, max_row=ws.max_row))
    ws.add_chart(line, "AC2")
    d = wb["Despesas 26"]
    bar = BarChart()
    bar.title = "Despesas 2026"
    bar.add_data(Reference(d, min_col=2, max_col=13, min_row=totals[2026]), from_rows=True)
    d.add_chart(bar, "P2")


def build_old(path: Path, *, rule: str = "classic", extra_columns: bool = False, extra_sheets: bool = False) -> Path:
    """Write the synthetic workbook in the OLD format (no '_app', no accounts tabs, the automatic savings rule)
    to `path`, with every formula's cached value computed. Variants: `rule` (RULES), the user's extra Sumário
    columns (EXTRA_COLUMNS) and extra sheets (EXTRA_SHEETS)."""
    import openpyxl

    from app import workbook_ops as ops
    from app.workbook_cache import forget

    path = Path(path)
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    _configuracoes(wb)
    n_rows = _template_despesas(wb)
    _template_receitas(wb)
    for y in YEARS:
        _receitas(wb, y)
    totals = {y: _despesas(wb, y, n_rows) for y in YEARS}
    _sumario(wb, totals, rule, extra_columns)
    _charts(wb, totals)
    for name in ("Configurações", "Template despesas", "Template receitas"):
        wb[name].sheet_state = "hidden"
    if extra_sheets:
        for name, rows in EXTRA_SHEETS.items():
            ws = wb.create_sheet(name)
            for row in rows:
                ws.append(row)
    wb.save(path)
    forget(path)
    ops._commit(path, lambda doc, ctx: {}, make_backup=False)  # cache every formula's value
    forget(path)
    return path


def build(path: Path) -> Path:
    """Write the synthetic workbook in the current format (ADR-0007) to `path`: the old one, converted by the
    migration as of MIGRATED_ON (no backup next to `path`)."""
    from app import formula, migration
    from app.workbook_cache import forget

    path = build_old(path)
    before, formula.TODAY_OVERRIDE = formula.TODAY_OVERRIDE, MIGRATED_ON
    try:
        migration.migrate(path, make_backup=False, **ACCOUNTS)
    finally:
        formula.TODAY_OVERRIDE = before
    forget(path)
    return path


if __name__ == "__main__":  # python -m tests.fixture_workbook out.xlsx
    import sys

    print(build(Path(sys.argv[1] if len(sys.argv) > 1 else "fixture.xlsx")))


_shared: Path | None = None


def shared_path() -> Path:
    """The synthetic workbook, built once per test session in a temp folder. Tests must copy it
    before writing (like they did with the real one)."""
    global _shared
    if _shared is None:
        import tempfile

        _shared = build(Path(tempfile.mkdtemp(prefix="pdm-fixture-")) / "data.xlsx")
    return _shared


_shared_old: Path | None = None


def shared_old_path() -> Path:
    """The synthetic workbook in the OLD format (build_old, classic rule), built once per test session. Copy it
    before writing."""
    global _shared_old
    if _shared_old is None:
        import tempfile

        _shared_old = build_old(Path(tempfile.mkdtemp(prefix="pdm-fixture-old-")) / "data.xlsx")
    return _shared_old


# ---- Google Sheets variant (#230, S5 of ADR-0008): the Sumário as exported from Google Sheets

GOOGLE_STALE = 9_999.99  # the literal Google Sheets leaves after IFERROR: never a value the app may show


def google_formulas(month_ref: str, plain: str, fallback_ref: str) -> str | None:
    """The Google Sheets export of one of the three month lookups, from the plain formula this workbook uses
    (='Receitas 26'!C11, ='Despesas 26'!B30, =SUM('Despesas 26'!B32:B90)). Shapes as the engine resolved them
    before #230 (now app/migration.py): the month comes from SPLIT(<Mês cell>), the target tab from its year."""
    split = f'INDEX(SPLIT({month_ref},""/""),1)'
    m = re.fullmatch(r"='Receitas (\d\d)'!\$?[A-Z]+\$?11", plain)
    if m:
        inner = f"HLOOKUP({split},INDIRECT(\"\"'Receitas {m[1]}'!$B$1:$Z$11\"\"),11,FALSE)"
    elif m := re.fullmatch(r"=SUM\('Despesas (\d\d)'!\$?[A-Z]+\$?(\d+):\$?[A-Z]+\$?\d+\)", plain):
        inner = (f"SUM(FILTER(INDIRECT(\"\"'Despesas {m[1]}'!$B${m[2]}:$Z\"\"),"
                 f"INDIRECT(\"\"'Despesas {m[1]}'!$B$1:$Z$1\"\")={split}))")
    elif m := re.fullmatch(r"='Despesas (\d\d)'!\$?[A-Z]+\$?(\d+)", plain):
        look = f"HLOOKUP({split},INDIRECT(\"\"'Despesas {m[1]}'!$B$1:$Z${m[2]}\"\"),{m[2]},FALSE)"
        inner = f"IF({look}=0,{fallback_ref},{look})"
    else:
        return None
    return f'=IFERROR(__xludf.DUMMYFUNCTION("{inner}"),{GOOGLE_STALE})'


GOOGLE_COLUMNS = ("Receita (mensal)", "Despesa (mensal)", "Despesa temporária (mensal)")


def googlify(path: Path, *, version: int | None = None, drift: float = 0.0) -> Path:
    """Rewrite the Sumário's month income, month expenses and temporary expenses as Google Sheets exports
    them (IFERROR(__xludf.DUMMYFUNCTION("…"), stale literal)), through the app's commit; `version` also sets
    '_app' template_version (1: the format before #230, as the owner's converted workbook). `drift` is added to
    the cached month income: values from an older calculation, a fraction of a cent off (the owner's workbook)."""
    from app import app_settings
    from app import workbook_ops as ops
    from app.workbook_cache import forget

    def edit(doc, ctx):
        grid = ctx.values["Sumário"]
        head = [str(v or "") for v in grid[0]]
        mes = head.index("Mês") + 1
        # the fallback: any cell that does not depend on the month's expenses (the template's planned amount
        # does, here: a cycle), so the cached values below stay consistent
        fallback = head.index("Salário base (Ana)") + 1
        changed = 0
        for r in range(2, len(grid) + 1):
            for name in GOOGLE_COLUMNS:
                c = head.index(name) + 1
                plain = ctx.cell("Sumário", r, c, formulas=True)
                new = google_formulas(f"${_letter(mes)}{r}", str(plain or ""), f"${_letter(fallback)}{r}")
                if new:
                    # the value Google Sheets computed (cached in the export), not the stale literal
                    v = ctx.cell("Sumário", r, c)
                    if name == "Despesa (mensal)" and not v:
                        v = ctx.cell("Sumário", r, fallback)
                    if name == "Receita (mensal)" and drift:
                        v = (v or 0) + drift
                    doc.set_formula("Sumário", f"{_letter(c)}{r}", new)
                    doc.set_cached("Sumário", f"{_letter(c)}{r}", v)
                    changed += 1
        if version is not None:
            app_settings.edit_settings(doc, ctx, {app_settings.VERSION_KEY: version})
        return {"google_cells": changed}
    forget(path)
    ops._commit(path, edit, make_backup=False)
    forget(path)
    # the engine does not evaluate them (they keep their cached value): recalculate what depends on them
    ops._commit(path, lambda doc, ctx: {}, make_backup=False)
    forget(path)
    return path


def spoil(path, part: str) -> None:
    """Change bytes in the middle of one part, as a disk or a sync program can: the list of parts stays whole, so
    the file still looks like an .xlsx (#74)."""
    with zipfile.ZipFile(path) as z:
        info = z.getinfo(part)
    data = bytearray(Path(path).read_bytes())
    start = info.header_offset + 30 + len(part) + info.compress_size // 2
    data[start:start + 8] = bytes(b ^ 0xFF for b in data[start:start + 8])
    Path(path).write_bytes(data)


def lose_bytes_on_save(monkeypatch, when=lambda n: True) -> None:
    """From now on, the n-th .xlsx written (from 1) for which when(n) holds is left with a hole in it and no error."""
    close, count = zipfile.ZipFile.close, [0]

    def losing(self):
        writing = self.mode == "w" and self.fp is not None
        close(self)
        if writing:
            count[0] += 1
            if when(count[0]):
                with open(self.filename, "r+b") as fh:
                    fh.seek(60)
                    fh.write(bytes(16))
    monkeypatch.setattr(zipfile.ZipFile, "close", losing)
