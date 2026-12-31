"""A blank workbook for someone who starts from nothing (P0-1, #274; ADR-0010).

Built by the engine, in the browser, always at the current TEMPLATE_VERSION: no template file, no network.
openpyxl writes only the skeleton of this new file (it never opens nor saves a workbook that exists); a normal
`workbook_ops` commit on it then computes every formula's cached value and checks the XML, like any save.

The workbook is the current format (the one `scripts/migrate_workbook.py` produces), with one year, the start
year, and no amounts:

- 'Configurações': the initial capital (savings and investments, read from the accounts; the total also has the
  main account's opening balance, #298) and the Disponível's limit (A5, empty);
- 'Template despesas' and 'Despesas YY': the groups and categories, in order; every month of a category at 0
  (a row without numbers reads as a group title), the Total row and the «Despesas temporárias» section, empty;
- 'Template receitas' and 'Receitas YY': net salary only (ADR-0009), one column per person in each month; from the
  start month on, each person's net salary (when given) not received yet («n»);
- 'Sumário': December of the year before (the opening balances; the Disponível opens at the main account's) and
  the twelve months of the start year;
- 'Tipos de conta', 'Contas', 'Movimentos contas': the starting account types, the accounts, no movements;
- '_app': template_version and the household's name.

The years after the start year are created by their first write (years.py).
"""

from __future__ import annotations

import math
import tempfile
from datetime import date, datetime
from pathlib import Path

from . import accounts as acc
from . import app_settings
from .parsing import normalize

# The base groups and categories the setup offers for editing (the only place they live)
DEFAULT_GROUPS: list[tuple[str, list[str]]] = [
    ("Casa", ["Renda ou prestação", "Supermercado", "Água, luz e gás", "Internet e telemóvel"]),
    ("Transportes", ["Combustível", "Transportes públicos", "Manutenção do carro"]),
    ("Saúde", ["Consultas e exames", "Farmácia"]),
    ("Lazer", ["Restaurantes", "Viagens", "Subscrições"]),
    ("Outras", ["Roupa", "Educação", "Seguros", "Outras despesas"]),
]
# (type, «Agrega em» in the Sumário): the starting account types, as the migration creates them
ACCOUNT_TYPES: list[tuple[str, str]] = [("Investimento", "Investimento"), ("Conta poupança", "Poupança"),
                                        ("Conta à ordem", "Outras contas")]
HOUSEHOLD_KEY = "household"
MAX_PEOPLE = 6
MAX_NAME = 60
FIRST_YEAR = 2000  # the year tabs name the year with two digits ('Despesas 26'): 20YY
MAX_GROUPS = 30
MAX_CATEGORIES = 200
MAX_ACCOUNTS = 100  # the formulas read 'Contas' rows 2..500

MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro",
          "novembro", "dezembro"]
_RESERVED = {"total", "despesas temporarias", "categoria/mes", "outras receitas", "vencimento liquido",
             "recebido (s/n)"}
FORBIDDEN_FIRST = "=+-@"  # a name starting so would be a formula in a spreadsheet
RESERVED_PREFIX = "despesas temporarias"  # any label starting like the extraordinary section's title
# the Sumário's columns after the per-person ones, in order (the format of migration.py)
SUMMARY_COLUMNS = (
    "Mês", "Eventos", "Receita (mensal)", "Despesa total (prevista mensal)", "Despesa (mensal)",
    "Despesa temporária (mensal)", "Despesa total (mensal)", "Delta despesa (mensal)", "Balanço (mensal)",
    "Delta total", "Poupança", "Reforço Poupança (mensal)", "Juros Poupança", "Investimento",
    "Reforço Investimento (mensal)", "Lucro Investimento (mensal)", "Disponível", "Total (previsto)",
    "Total (sem investimentos)", "Total", "Lucro (mensal)", "Lucro (total)", "Outras contas", "Reforço outras contas")
TEMP_ROWS = 59  # rows the Sumário sums for the extraordinary categories (the template's 19..77)
CONF = "Configurações"
TPL_D, TPL_R = "Template despesas", "Template receitas"


def _err(msg: str, code: str = "validation", *, field: str | None = None, rule: str | None = None, **extra):
    """An OpError whose params say the field (a dot path into the answers, 0-based indices) and the rule that
    failed, plus the rule's limits: the app words the message (owner decision 2026-12-24, mensagens.md); msg
    is only the support detail."""
    from .workbook_ops import OpError
    params = None if field is None else {"field": field, "rule": rule, **extra}
    return OpError(msg, code, params=params)


# ------------------------------------------------------------------ input

def _name(value, what: str, field: str) -> str:
    from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

    if value is not None and not isinstance(value, str):
        raise _err(f"O nome {what} tem de ser texto", field=field, rule="not_text")
    text = " ".join((value or "").split())
    try:
        text.encode("utf-8")
    except UnicodeEncodeError:
        text = "\ufffd"
    if ILLEGAL_CHARACTERS_RE.search(text) or "\ufffd" in text:
        raise _err(f"O nome {what} tem caracteres que não se podem guardar", field=field, rule="invalid_chars")
    if not text:
        raise _err(f"Falta o nome {what}", field=field, rule="required")
    if len(text) > MAX_NAME:
        raise _err(f"O nome {what} «{text[:MAX_NAME]}…» é demasiado longo (máximo {MAX_NAME} caracteres)",
                   field=field, rule="too_long", max=MAX_NAME)
    if text[0] in FORBIDDEN_FIRST:
        raise _err(f"O nome {what} «{text}» não pode começar por «{text[0]}»", field=field, rule="leading_char",
                   char=text[0])
    return text


def _amount(value, what: str, field: str, *, negative: bool = False) -> float | None:
    if value is None or value == "":
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise _err(f"O valor {what} não é um número", field=field, rule="not_number")
    if value < 0 and not negative:
        raise _err(f"O valor {what} não pode ser negativo", field=field, rule="negative")
    return round(float(value), 2)


def _unique(names: list[tuple[str, str]], what: str) -> None:
    """names: (name, field) in the order the user sees them; a repeat points to the later one."""
    seen = set()
    for n, field in names:
        if normalize(n) in seen:
            raise _err(f"Há {what} repetidos: «{n}»", "conflict", field=field, rule="duplicate")
        seen.add(normalize(n))


def _list(value, what: str, field: str) -> list:
    if value is None:
        return []
    if not isinstance(value, list):
        raise _err(f"{what} têm de ser uma lista", field=field, rule="invalid")
    return value


def _obj(value, what: str, field: str) -> dict:
    if not isinstance(value, dict):
        raise _err(f"Cada {what} tem de ter os seus campos", field=field, rule="invalid")
    return value


def _whole(value) -> bool:
    return not isinstance(value, bool) and isinstance(value, int)


def clean(params: dict, today: date) -> dict:
    """The setup's answers, checked: household, people [{name, net}], start year and month, groups
    [{name, categories}], opening_available (the main account's balance when the start month begins: the Disponível
    opens at it; none = 0), accounts [{name, type, balance}]. Raises OpError (validation / conflict) whose params are
    {"field", "rule", ...} (see _err)."""
    household = _name(params.get("household"), "da casa", "household")
    people = []
    for i, p in enumerate(_list(params.get("people"), "As pessoas", "people")):
        p = _obj(p, "pessoa", f"people.{i}")
        name = _name(p.get("name"), "da pessoa", f"people.{i}.name")
        if "(" in name or ")" in name:
            raise _err(f"O nome da pessoa «{name}» não pode ter parênteses", field=f"people.{i}.name",
                       rule="parentheses")
        people.append({"name": name, "net": _amount(p.get("net"), f"do vencimento de {name}", f"people.{i}.net")})
    if not people:
        raise _err("Falta pelo menos uma pessoa", field="people", rule="required")
    if len(people) > MAX_PEOPLE:
        raise _err(f"No máximo {MAX_PEOPLE} pessoas", field="people", rule="too_many", max=MAX_PEOPLE)
    _unique([(p["name"], f"people.{i}.name") for i, p in enumerate(people)], "nomes de pessoas")

    year, month = params.get("start_year"), params.get("start_month")
    years = {"min": FIRST_YEAR, "max": today.year + 1}
    if not _whole(year) or not FIRST_YEAR <= year <= today.year + 1:
        raise _err(f"O ano de início tem de ser entre {FIRST_YEAR} e {today.year + 1}", field="start_year",
                   rule="out_of_range" if _whole(year) else "invalid", **years)
    if not _whole(month) or not 1 <= month <= 12:
        raise _err("O mês de início tem de ser entre 1 e 12", field="start_month",
                   rule="out_of_range" if _whole(month) else "invalid", min=1, max=12)

    groups, labels = [], []  # labels: (name, field) of every group and category, in the order the user sees them
    raw_groups = params.get("groups")
    for i, g in enumerate(DEFAULT_GROUPS if raw_groups is None else _list(raw_groups, "Os grupos", "groups")):
        if not isinstance(g, tuple):
            g = _obj(g, "grupo", f"groups.{i}")
            g = (g.get("name"), _list(g.get("categories"), "As categorias", f"groups.{i}.categories"))
        name, cats = g
        name = _name(name, "do grupo", f"groups.{i}.name")
        labels.append((name, f"groups.{i}.name"))
        cats = [_name(c, "da categoria", f"groups.{i}.categories.{j}") for j, c in enumerate(cats)]
        labels += [(c, f"groups.{i}.categories.{j}") for j, c in enumerate(cats)]
        if not cats:
            raise _err(f"O grupo «{name}» não tem categorias", field=f"groups.{i}.categories", rule="required")
        groups.append((name, cats))
    if not groups:
        raise _err("Falta pelo menos um grupo de despesas", field="groups", rule="required")
    limit = f"No máximo {MAX_GROUPS} grupos e {MAX_CATEGORIES} categorias"
    if len(groups) > MAX_GROUPS:
        raise _err(limit, field="groups", rule="too_many", max=MAX_GROUPS, items="groups")
    if sum(len(c) for _, c in groups) > MAX_CATEGORIES:
        raise _err(limit, field="groups", rule="too_many", max=MAX_CATEGORIES, items="categories")
    _unique(labels, "nomes de grupos ou categorias")
    reserved = next(((n, f) for n, f in labels if normalize(n) in _RESERVED  # a label the reader takes as a section
                     or normalize(n).startswith(RESERVED_PREFIX)), None)
    if reserved:
        raise _err(f"«{reserved[0]}» é um nome reservado: escolhe outro", field=reserved[1], rule="reserved")

    opening = _amount(params.get("opening_available"), "do saldo da conta principal", "opening_available",
                      negative=True) or 0.0

    types = {normalize(t): t for t, _ in ACCOUNT_TYPES}
    accounts = []
    raw_accounts = _list(params.get("accounts"), "As contas", "accounts")
    if len(raw_accounts) > MAX_ACCOUNTS:
        raise _err(f"No máximo {MAX_ACCOUNTS} contas", field="accounts", rule="too_many", max=MAX_ACCOUNTS)
    for i, a in enumerate(raw_accounts):
        a = _obj(a, "conta", f"accounts.{i}")
        name = _name(a.get("name"), "da conta", f"accounts.{i}.name")
        kind = types.get(normalize(str(a.get("type") or "")))
        if not kind:
            raise _err(f"O tipo da conta «{name}» não existe", field=f"accounts.{i}.type", rule="invalid")
        accounts.append({"name": name, "type": kind,
                         "balance": _amount(a.get("balance"), f"do saldo de {name}", f"accounts.{i}.balance",
                                            negative=True) or 0.0})
    _unique([(a["name"], f"accounts.{i}.name") for i, a in enumerate(accounts)], "nomes de contas")
    return {"household": household, "people": people, "start_year": year, "start_month": month,
            "groups": groups, "opening_available": opening, "accounts": accounts}


# ------------------------------------------------------------------ the skeleton (openpyxl, a new file only)

def _L(c: int) -> str:
    from openpyxl.utils import get_column_letter
    return get_column_letter(c)


def _q(sheet: str) -> str:
    return "'" + sheet.replace("'", "''") + "'"


def _term(amount: float) -> str:
    """An amount as the last term of a formula: '+1234.5', '-50.25', or nothing for 0."""
    return f"{amount:+.2f}" if amount else ""


def _tab(prefix: str, year: int) -> str:
    return f"{prefix} {year % 100:02d}"


def _expenses_layout(groups) -> dict:
    """Rows of 'Despesas YY' (and its template): header 1, then each group title and its categories."""
    rows, r = [], 2
    for g, cats in groups:
        rows.append((r, g, False))
        r += 1
        for c in cats:
            rows.append((r, c, True))
            r += 1
    total = r + 1  # an empty row before the Total, as in the template
    return {"rows": rows, "first": 2, "total": total, "temp_head": total + 1, "temp_first": total + 2}


def _income_layout(people: int) -> dict:
    return {"liquido": 2, "recebido": 3, "outras": 4, "total": 5, "width": people,
            "col": {m: 2 + (m - 1) * people for m in range(1, 13)}}


def _skeleton(path: Path, p: dict) -> None:
    import openpyxl

    year, start = p["start_year"], p["start_month"]
    people = [x["name"] for x in p["people"]]
    D, R = _tab("Despesas", year), _tab("Receitas", year)
    exp, inc = _expenses_layout(p["groups"]), _income_layout(len(people))

    wb = openpyxl.Workbook()
    conf = wb.active
    conf.title = CONF
    td, tr, rc, d = (wb.create_sheet(n) for n in (TPL_D, TPL_R, R, D))  # the template's order
    accounts_rng = f"{acc.ACCOUNTS}!$C$2:$C$500"
    agrega_rng = f"{acc.ACCOUNTS}!$F$2:$F$500"
    conf.append(["Capital inicial total", "Capital inicial em poupanças", "Capital inicial em investimentos"])
    # the main account is not one of 'Contas': its opening balance is only in the total, and the Sumário's opening
    # Disponível is the total less the rest
    conf.append([f'=B2+C2+SUMIFS({accounts_rng},{agrega_rng},"Outras contas"){_term(p["opening_available"])}',
                 f'=SUMIFS({accounts_rng},{agrega_rng},"Poupança")',
                 f'=SUMIFS({accounts_rng},{agrega_rng},"Investimento")'])
    conf["A4"] = "Limite do Disponível"

    # expenses: the template holds the labels, the year tab refers to them
    td.append(["Categoria/Mês", *MONTHS, "Total"])
    for c in range(1, 15):
        d.cell(1, c, f"={_q(TPL_D)}!{_L(c)}1")
    for r, label, is_category in exp["rows"]:
        td.cell(r, 1, label)
        d.cell(r, 1, f"={_q(TPL_D)}!A{r}")
        if is_category:
            for c in range(2, 14):
                d.cell(r, c, 0)
            d.cell(r, 14, f"=SUM(B{r}:M{r})")
    for sheet in (td, d):
        sheet.cell(exp["total"], 1, "Total" if sheet is td else f"={_q(TPL_D)}!A{exp['total']}")
        sheet.cell(exp["temp_head"], 1, "Despesas temporárias" if sheet is td else f"={_q(TPL_D)}!A{exp['temp_head']}")
    for c in range(2, 15):
        d.cell(exp["total"], c, f"=SUM({_L(c)}{exp['first'] + 1}:{_L(c)}{exp['total'] - 1})")

    # income: net salary only (ADR-0009), one column per person in each month
    labels = {inc["liquido"]: "Vencimento líquido", inc["recebido"]: "Recebido (s/n)",
              inc["outras"]: "Outras receitas", inc["total"]: "Total"}
    tr.cell(1, 1, "Receitas/Mês")
    rc.cell(1, 1, f"={_q(TPL_R)}!A1")
    for r, label in labels.items():
        tr.cell(r, 1, label)
        rc.cell(r, 1, f"={_q(TPL_R)}!A{r}")
    for m, c0 in inc["col"].items():
        tr.cell(1, c0, MONTHS[m - 1])
        rc.cell(1, c0, f"={_q(TPL_R)}!{_L(c0)}1")
        cols = list(range(c0, c0 + inc["width"]))
        for i, c in enumerate(cols):
            net = p["people"][i]["net"]
            if m >= start and net is not None:
                rc.cell(inc["liquido"], c, net)
            if m >= start:
                rc.cell(inc["recebido"], c, "n")
        rc.cell(inc["outras"], c0, 0)
        terms = [f'IF(AND({_L(c)}{inc["recebido"]}="n",DATE({year},{m},1)<=TODAY()),0,{_L(c)}{inc["liquido"]})'
                 for c in cols]  # the rule of people._total_formula (upgraded)
        rc.cell(inc["total"], c0, f"=SUM({','.join(terms)})+{_L(c0)}{inc['outras']}")

    _summary(wb.create_sheet(acc.SUMMARY), p, D, R, exp, inc)

    types = wb.create_sheet(acc.TYPES)
    types.append(["Tipo", "Agrega em (Sumário)", "Nota"])
    types["E1"] = "Valores possíveis em «Agrega em»: Investimento, Poupança, Outras contas"
    for t, agg in ACCOUNT_TYPES:
        types.append([t, agg])
    contas = wb.create_sheet(acc.ACCOUNTS)
    contas.append(["Conta", "Tipo", "Saldo inicial", "Ativa (s/n)", "Nota", "Agrega em"])
    for r, a in enumerate(p["accounts"], 2):
        contas.append([a["name"], a["type"], a["balance"], "s", None,
                       f'=IFERROR(VLOOKUP(B{r},{_q(acc.TYPES)}!$A$2:$B$100,2,FALSE),"")'])
    moves = wb.create_sheet(acc.MOVES)
    moves.append(["Ano", "Mês", "Conta", "Agrega em", "Reforço", "Rendimento (juros/valorização)", "Nota"])

    import json
    app = wb.create_sheet(app_settings.SHEET)
    app.sheet_state = "hidden"
    app.append(app_settings.HEADER)
    app.append([app_settings.VERSION_KEY, json.dumps(app_settings.TEMPLATE_VERSION)])
    app.append([HOUSEHOLD_KEY, json.dumps(p["household"], ensure_ascii=False)])
    wb.active = wb.sheetnames.index(acc.SUMMARY)
    wb.save(path)


def _summary(ws, p: dict, D: str, R: str, exp: dict, inc: dict) -> None:
    year, start = p["start_year"], p["start_month"]
    head = []
    for person in (x["name"] for x in p["people"]):
        head += [f"Idade ({person})", f"Salário base ({person})"]
    head += list(SUMMARY_COLUMNS)
    ws.append(head)
    col = {h: _L(i) for i, h in enumerate(head, 1)}
    E, M, O, R_, U, V, X, AA, AB = (col[h] for h in (
        "Mês", "Balanço (mensal)", "Poupança", "Investimento", "Disponível", "Total (previsto)", "Total",
        "Outras contas", "Reforço outras contas"))
    G, H, I, J, K = (col[h] for h in ("Receita (mensal)", "Despesa total (prevista mensal)", "Despesa (mensal)",
                                      "Despesa temporária (mensal)", "Despesa total (mensal)"))
    P, Q, S = col["Reforço Poupança (mensal)"], col["Juros Poupança"], col["Reforço Investimento (mensal)"]
    conf = _q(CONF)
    moves = _q(acc.MOVES)

    def sumifs(value_col: str, r: int, agg: str) -> str:
        return (f"SUMIFS({moves}!${value_col}$2:${value_col}$5000,{moves}!$A$2:$A$5000,YEAR(${E}{r}),"
                f"{moves}!$B$2:$B$5000,MONTH(${E}{r}),{moves}!$D$2:$D$5000,\"{agg}\")")

    def put(r: int, name: str, value) -> None:
        ws[f"{col[name]}{r}"] = value

    # the opening balances: December of the year before
    put(2, "Mês", datetime(year - 1, 12, 1))
    put(2, "Eventos", "-")
    put(2, "Poupança", f"={conf}!B2")
    put(2, "Investimento", f"={conf}!C2")
    put(2, "Disponível", f"={conf}!A2-{conf}!B2-{conf}!C2-{AA}2")
    put(2, "Total (previsto)", f"={X}2")
    put(2, "Total (sem investimentos)", f"={O}2+{U}2+{AA}2")
    put(2, "Total", f"={O}2+{R_}2+{U}2+{AA}2")
    put(2, "Outras contas", f'=SUMIFS({acc.ACCOUNTS}!$C$2:$C$500,{acc.ACCOUNTS}!$F$2:$F$500,"Outras contas")')
    put(2, "Reforço outras contas", 0)
    for m in range(1, 13):
        r, b = m + 2, m + 1
        c = _L(1 + m)  # the month's column in 'Despesas YY'
        put(r, "Mês", datetime(year, m, 1))
        put(r, "Eventos", "-")
        put(r, "Receita (mensal)", f"={_q(R)}!{_L(inc['col'][m])}{inc['total']}")
        # the mean of the months before it, from the person's first month on (#368); the app works out the current
        # month and the ones to come by its own rule (forecast.py). A new year copies December's (years.py)
        put(r, "Despesa total (prevista mensal)", f"={K}{r}" if m == 1 else f"=IF({K}{r}>0,{K}{r},AVERAGE({K}{min(start + 2, b)}:{K}{b}))")
        put(r, "Despesa (mensal)", f"={_q(D)}!{c}{exp['total']}")
        put(r, "Despesa temporária (mensal)",
            f"=SUM({_q(D)}!{c}{exp['temp_first']}:{c}{exp['temp_first'] + TEMP_ROWS - 1})")
        put(r, "Despesa total (mensal)", f"={I}{r}+{J}{r}")
        put(r, "Delta despesa (mensal)", f"={H}{r}-{K}{r}")
        put(r, "Balanço (mensal)", f"=IF(AND({I}{r}=0,{J}{r}=0),{G}{r}-{H}{r},{G}{r}-{K}{r})")
        put(r, "Delta total", f"={X}{r}-{V}{r}")
        put(r, "Poupança", f"={O}{b}+{P}{r}+{Q}{r}")
        put(r, "Reforço Poupança (mensal)", "=" + sumifs("E", r, "Poupança"))
        put(r, "Juros Poupança", "=" + sumifs("F", r, "Poupança"))
        put(r, "Investimento", f"={R_}{b}+{S}{r}+" + sumifs("F", r, "Investimento"))
        put(r, "Reforço Investimento (mensal)", "=" + sumifs("E", r, "Investimento"))
        put(r, "Lucro Investimento (mensal)", f"={R_}{r}-{R_}{b}-{S}{r}")
        put(r, "Disponível", f"={U}{b}+{M}{r}-({O}{r}-{O}{b}-{Q}{r})-{S}{r}-{AB}{r}")
        put(r, "Total (previsto)", f"={V}{b}+{G}{r}-{H}{r}")
        put(r, "Total (sem investimentos)", f"={O}{r}+{U}{r}+{AA}{r}")
        put(r, "Total", f"={O}{r}+{R_}{r}+{U}{r}+{AA}{r}")
        put(r, "Lucro (mensal)", f"={X}{r}-{X}{b}")
        put(r, "Lucro (total)", f"={X}{r}-{conf}!$A$2")
        put(r, "Outras contas", f"={AA}{b}+{AB}{r}+" + sumifs("F", r, "Outras contas"))
        put(r, "Reforço outras contas", "=" + sumifs("E", r, "Outras contas"))
    for r in range(2, 15):
        ws[f"{E}{r}"].number_format = "mmm yyyy"


# ------------------------------------------------------------------ the file

def create(path: Path, params: dict, today: date | None = None) -> dict:
    """Create the blank workbook at `path` (never over an existing file). Returns {"years", "people", "household",
    "previous_backups"} (previous_backups: the copies of a file that was here before, set aside)."""
    from . import storage, workbook_ops
    from .workbook_cache import forget

    path = Path(path)
    p = clean(params, today or workbook_ops._today())
    if path.exists():
        raise _err("A pasta já tem um ficheiro de dados", "conflict")
    with tempfile.TemporaryDirectory() as tmp:  # outside the folder: nothing half-made is ever synced to it
        draft = Path(tmp) / path.name
        _skeleton(draft, p)
        try:
            workbook_ops._commit(draft, lambda doc, ctx: None, make_backup=False)  # the cached values, the XML check
        finally:
            forget(draft)
        storage.publish_new(draft, path)
    # the history of a file that was here before (deleted to start again) is not this one's: its copies, the
    # undone ones included, are set aside, never deleted
    previous = storage.set_aside(path)
    return {"years": [p["start_year"]], "people": [x["name"] for x in p["people"]], "household": p["household"],
            "previous_backups": previous}
