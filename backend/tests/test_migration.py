"""scripts/migrate_workbook.py (#212, ADR-0007): an old workbook becomes the one format the app opens.

Synthetic OLD workbooks only (tests/fixture_workbook.py build_old and its variants). "Today" fixed through
formula.TODAY_OVERRIDE, reset in a finally (today_is).
"""
import re
import shutil
import zipfile
from datetime import date

import pytest

from app import accounts, app_settings, migration, savings_rule, workbook_format
from app import workbook_ops as ops
from app.workbook_cache import forget, workbook_grids
from scripts import migrate_workbook

from tests import fixture_workbook as fx
from tests.test_year_rollover import today_is

TODAY = date(2026, 12, 18)


def _grids(path):
    forget(path)
    return workbook_grids(path)


def _run(args, capsys, today=TODAY):
    with today_is(today):
        code = migrate_workbook.main([str(a) for a in args])
    out = capsys.readouterr()
    return code, out.out, out.err


@pytest.fixture
def old(tmp_path):
    path = tmp_path / "antigo.xlsx"
    shutil.copy2(fx.shared_old_path(), path)
    return path


def _summary_by_month(values) -> dict:
    """{(year, month): {header: value}} of every Sumário column (the computed values)."""
    grid = values["Sumário"]
    head = grid[0]
    mes = head.index("Mês")
    return {(r[mes].year, r[mes].month): {h: (r[i] if i < len(r) else None) for i, h in enumerate(head) if h}
            for r in grid[1:] if r and hasattr(r[mes], "year")}


@pytest.mark.parametrize("rule", list(fx.RULES))
def test_the_script_converts_each_form_of_the_rule(tmp_path, capsys, rule):
    """The classic rule, with spaces, and with an unquoted reference (as Excel writes it), plus the user's extra
    Sumário columns and sheets: OUT is the current format, every monthly total is equal, the user's columns and
    sheets are as they were, the charts are kept, and IN is not touched."""
    src = fx.build_old(tmp_path / "antigo.xlsx", rule=rule, extra_columns=True, extra_sheets=True)
    raw = src.read_bytes()
    before, _ = _grids(src)
    before_sum = _summary_by_month(before)
    extra = {name: [list(r) for r in before[name]] for name in fx.EXTRA_SHEETS}
    out = tmp_path / "novo.xlsx"

    code, text, err = _run([src, "--out", out], capsys)
    assert code == 0, err
    assert src.read_bytes() == raw  # never changed, not even its cached values
    assert "totais iguais em 37/37 meses" in text and "Resultado: tudo certo" in text

    after, formulas = _grids(out)
    assert workbook_format.status(after) == workbook_format.CURRENT
    assert app_settings.version(after) == app_settings.TEMPLATE_VERSION
    data = accounts.read_accounts(after)
    assert [(a["name"], a["bucket"]) for a in data["accounts"]] == [("Investimentos", "Investimento"), ("Poupanças", "Poupança")]
    # «Poupança» lost the rule in every form
    assert not savings_rule.legacy(ops.Context(after, formulas))
    after_sum = _summary_by_month(after)
    assert after_sum.keys() == before_sum.keys()
    for ym, row in before_sum.items():
        for h in ("Total", "Total (previsto)", "Total (sem investimentos)"):
            assert after_sum[ym][h] == pytest.approx(row[h], abs=0.005), (ym, h)
        # the user's own columns: a note kept as text, a formula recalculated to the same value
        assert after_sum[ym]["Notas do mês"] == row["Notas do mês"]
        assert after_sum[ym]["Poupança + investimento"] == pytest.approx(row["Poupança + investimento"], abs=0.005) \
            or ym >= (TODAY.year, TODAY.month)  # it adds the savings, which lose the dropped transfers
    head = after["Sumário"][0]
    assert head[:len(fx.SUMMARY_COLS) + 2] == fx.SUMMARY_COLS + [h for h, _ in fx.EXTRA_COLUMNS]
    assert head[len(fx.SUMMARY_COLS) + 2:] == list(migration.NEW_SUMMARY_COLUMNS)  # after the user's columns
    for name, rows in extra.items():
        assert [list(r) for r in after[name]] == rows
    with zipfile.ZipFile(out) as z:
        assert len([n for n in z.namelist() if n.startswith("xl/charts/chart")]) == fx.CHARTS
    assert sorted(p.name for p in tmp_path.iterdir()) == ["antigo.xlsx", "novo.xlsx"]  # no backups/ left around


@pytest.mark.parametrize("today, kept, cut", [(date(2026, 12, 31), (2026, 11), (2026, 12)),
                                               (date(2027, 1, 1), (2026, 12), (2027, 1))], ids=["31dec", "1jan"])
def test_the_script_at_the_turn_of_the_year(old, tmp_path, capsys, today, kept, cut):
    out = tmp_path / "novo.xlsx"
    code, text, err = _run([old, "--out", out], capsys, today)
    assert code == 0, err
    moves = [m for m in accounts.read_accounts(_grids(out)[0])["movements"] if m["note"] == savings_rule.NOTE]
    assert max((m["year"], m["month"]) for m in moves) == kept
    past = len([k for k in _summary_by_month(_grids(old)[0]) if k < cut])
    assert f"iguais nos {past} antes do mês atual" in text and "certos em 37/37 meses" in text


@pytest.mark.parametrize("today", [date(2026, 12, 3), date(2027, 1, 5)], ids=["dec", "jan"])
def test_a_limit_the_old_forecast_crosses_and_the_new_one_does_not(old, tmp_path, capsys, today):
    """The check compares the formulas of the file with the formulas of the result, so the transfers that stop are the
    ones those formulas make: the forecast the app shows is another (#371), and with this limit it makes none."""
    def limit(value):
        with today_is(today):
            ops._commit(old, lambda doc, ctx: doc.set_value("Configurações", "A5", value), make_backup=False)

    limit(10 ** 9)  # no transfer: the Disponível of each month, as the app shows it and by the formulas alone
    with today_is(today):
        values, formulas = _grids(old)
        by_formula = migration.computed_summary(values, formulas)
        month = sorted(_summary_by_month(values))[-2]
        shown, plain = (_summary_by_month(v)[month]["Disponível"] for v in (values, by_formula))
        highest = max(r["Disponível"] for k, r in _summary_by_month(values).items() if k <= month)
    assert plain > highest == shown
    limit(round((plain + shown) / 2))
    code, text, err = _run([old, "--dry-run"], capsys, today)
    assert code == 0, err
    assert "Resultado: tudo certo" in text and "totais iguais em 37/37 meses" in text


def _counts(path, today) -> set[int]:
    """Every count the report may print, computed on a copy with the engine directly."""
    work = path.parent / "contagem" / "data.xlsx"
    work.parent.mkdir()
    shutil.copy2(path, work)
    with today_is(today):
        ops._commit(work, lambda doc, ctx: {}, make_backup=False)
        v, f = _grids(work)
        plan = migration.report(ops.Context(v, f))
        before = {"Sumário": [list(r) for r in v["Sumário"]]}
        kept, dropped = migration.transfer_plan(ops.Context(v, f))
        done = migration.migrate(work, make_backup=False, savings="Poupanças", investments="Investimentos")
        check = migration.check(before, _grids(work)[0], (today.year, today.month), kept, dropped)
    numbers = [x for d in (plan, done, check) for x in d.values() if isinstance(x, int) and not isinstance(x, bool)]
    return set(numbers) | {plan["rule_classic"] + plan["rule_today"] + plan["rule_frozen"]}


def test_dry_run_prints_only_structure_and_writes_nothing(tmp_path, capsys):
    """Privacy (#212): the dry run can be pasted anywhere. Only counts and check results: every number printed is
    one of the counts, and none of the workbook's names, notes, events, categories or sheet names appears."""
    src = fx.build_old(tmp_path / "antigo.xlsx", extra_columns=True, extra_sheets=True)
    raw = src.read_bytes()
    out = tmp_path / "novo.xlsx"
    code, text, err = _run([src, "--out", out, "--dry-run"], capsys)
    assert code == 0, err
    assert not out.exists() and src.read_bytes() == raw
    assert sorted(p.name for p in tmp_path.iterdir()) == ["antigo.xlsx"]
    assert "totais iguais em 37/37 meses" in text and "Nada foi escrito" in text

    allowed = _counts(src, TODAY)
    printed = re.findall(r"\d+(?:[.,]\d+)?", text + err)
    assert printed and all("." not in n and "," not in n and int(n) in allowed for n in printed), (printed, allowed)
    secrets = [*fx.PEOPLE, *fx.EXTRA_SHEETS, "Férias de verão", "Hotel", "MB WAY", "Mesa", "Aniversário", "Vendas",
               "Ofertas", "rever seguros", "Mudar de tarifário", "Cadeira", "Notas do mês", "Poupança + investimento",
               "Poupanças", "Investimentos", *(c for _, cats in fx.GROUPS for c in cats), *fx.TEMPORARY, "€"]
    lower = (text + err).lower()
    assert not [s for s in secrets if s.lower() in lower]


def test_never_overwrites(old, tmp_path, capsys):
    raw = old.read_bytes()
    code, _, err = _run([old, "--out", old], capsys)
    assert code == 1 and "não pode ser o ficheiro de entrada" in err and old.read_bytes() == raw
    taken = tmp_path / "ocupado.xlsx"
    taken.write_bytes(b"do utilizador")
    code, _, err = _run([old, "--out", taken], capsys)
    assert code == 1 and "já existe" in err and taken.read_bytes() == b"do utilizador"
    code, _, err = _run([tmp_path / "nao-existe.xlsx", "--out", tmp_path / "x.xlsx"], capsys)
    assert code == 1 and not (tmp_path / "x.xlsx").exists()
    # a file already in the current format: nothing to do
    current = tmp_path / "atual.xlsx"
    shutil.copy2(fx.shared_path(), current)
    code, _, err = _run([current, "--out", tmp_path / "y.xlsx"], capsys)
    assert code == 1 and "formato atual" in err and not (tmp_path / "y.xlsx").exists()
    with pytest.raises(SystemExit):  # neither --out nor --dry-run
        migrate_workbook.main([str(old)])


def test_a_failed_check_writes_nothing(old, tmp_path, capsys, monkeypatch):
    """If the totals or the past balances differ (here: the kept transfers are lost), the script stops with 1 and
    OUT does not exist."""
    monkeypatch.setattr(savings_rule, "past_transfers", lambda ctx: [])
    out = tmp_path / "novo.xlsx"
    code, text, _ = _run([old, "--out", out], capsys)
    assert code == 1 and "a verificação falhou" in text and not out.exists()


def _with_accounts(path, savings="Poupança", extra_savings=None):
    """An old workbook whose accounts were turned on in the app before #212 (the rule still live, no '_app')."""
    def edit(doc, ctx):
        migration._create_accounts(doc, ctx, savings=savings, investments="Corretora", transfers=[])
        if extra_savings:
            doc.set_value(accounts.ACCOUNTS, "A4", extra_savings)
            doc.set_value(accounts.ACCOUNTS, "B4", "Conta poupança")
            doc.set_value(accounts.ACCOUNTS, "C4", 0)
            doc.set_formula(accounts.ACCOUNTS, "F4", accounts._bucket_formula(4))
        return {}
    ops._commit(path, edit, make_backup=False)
    forget(path)


def test_an_old_workbook_with_the_accounts_already_on(old, tmp_path, capsys):
    """The owner's workbook already in the app may have the accounts on: the transfers go to its savings account
    (the only one), nothing is created, and the totals stay."""
    _with_accounts(old)
    out = tmp_path / "novo.xlsx"
    code, text, err = _run([old, "--out", out], capsys)
    assert code == 0, err
    assert "Contas a criar: 0" in text and "Folhas a criar: «_app»" in text
    data = accounts.read_accounts(_grids(out)[0])
    assert [a["name"] for a in data["accounts"]] == ["Corretora", "Poupança"]
    assert {m["account"] for m in data["movements"] if m["note"] == savings_rule.NOTE} == {"Poupança"}


def test_two_savings_accounts_need_a_name(old, tmp_path, capsys):
    _with_accounts(old, extra_savings="Depósito")
    out = tmp_path / "novo.xlsx"
    code, _, err = _run([old, "--out", out], capsys)
    assert code == 1 and "--conta-poupanca" in err and not out.exists()
    code, _, err = _run([old, "--out", out, "--conta-poupanca", "Depósito"], capsys)
    assert code == 0, err
    data = accounts.read_accounts(_grids(out)[0])
    assert {m["account"] for m in data["movements"] if m["note"] == savings_rule.NOTE} == {"Depósito"}


def test_the_accounts_names_come_from_the_caller(old, tmp_path, capsys):
    out = tmp_path / "novo.xlsx"
    code, _, err = _run([old, "--out", out, "--conta-poupanca", "Reserva", "--conta-investimento", "Bolsa"], capsys)
    assert code == 0, err
    assert [a["name"] for a in accounts.read_accounts(_grids(out)[0])["accounts"]] == ["Bolsa", "Reserva"]
    code, _, err = _run([old, "--out", tmp_path / "z.xlsx", "--conta-poupanca", "X", "--conta-investimento", "x"], capsys)
    assert code == 1 and not (tmp_path / "z.xlsx").exists()


# ------------------------------------------------------------------ review of #212

def _row(y, m):
    """The Sumário row of a month in the synthetic workbook (baseline Dec 2024 in row 2)."""
    return 3 + (y - 2025) * 12 + (m - 1)


def _set_cells(path, cells: dict[str, str], sheet="Sumário"):
    def edit(doc, ctx):
        for ref, f in cells.items():
            (doc.set_formula if str(f).startswith("=") else doc.set_value)(sheet, ref, f)
        return {}
    ops._commit(path, edit, make_backup=False)
    forget(path)


def test_reference_formulas_in_open_months_are_refused(old, tmp_path, capsys):
    """Review of #212 (HIGH): a reforço typed as a formula with references was copied verbatim into «Movimentos
    contas», where its references point at another sheet (`=ABS(M27)*0.2+50` read the movements' M27). The totals
    hid it. In the current or a future month the script cannot know the value: it refuses, with a count only."""
    _set_cells(old, {f"P{_row(*ym)}": f"=ABS(M{_row(*ym)})*0.2+50" for ym in ((2026, 12), (2027, 1), (2027, 2))})
    out = tmp_path / "novo.xlsx"
    code, text, err = _run([old, "--out", out], capsys)
    assert code == 1 and not out.exists()
    assert "3 valores" in err and "o script não os converte" in err
    assert not re.findall(r"\d+", err.replace("3 valores", ""))  # the count, nothing else


def test_reference_formulas_in_closed_months_become_their_values(old, tmp_path, capsys):
    """Before the current month the value is closed: the movement gets the recalculated value (and the note, if the
    formula had one); a formula of constants is copied as it is; the flows of every month match."""
    nov, oct_, sep = _row(2026, 11), _row(2026, 10), _row(2026, 9)
    _set_cells(old, {f"P{nov}": f'=ABS(M{nov})*0.2+50+N("nota do banco")', f"Q{oct_}": f"=P{oct_}*0+12.5",
                     f"P{sep}": '=SUM(100,N("prémio"))'})
    before = _summary_by_month(_grids(old)[0])
    out = tmp_path / "novo.xlsx"
    code, text, err = _run([old, "--out", out], capsys)
    assert code == 0, err
    values, formulas = _grids(out)
    moves = {(m["year"], m["month"]): m for m in accounts.read_accounts(values)["movements"]
             if m["account"] == "Poupanças" and m["note"] != savings_rule.NOTE}
    grid = {r[0:3] and (r[0], r[1]): i for i, r in enumerate(formulas["Movimentos contas"]) if r and isinstance(r[0], int)
            and r[2] == "Poupanças" and (len(r) < 7 or r[6] != savings_rule.NOTE)}
    f_nov = formulas["Movimentos contas"][grid[(2026, 11)]][4]
    assert moves[(2026, 11)]["reforco"] == pytest.approx(before[(2026, 11)]["Reforço Poupança (mensal)"], abs=0.005)
    assert "M" not in f_nov.replace("N(", "") and 'N("nota do banco")' in f_nov
    assert moves[(2026, 10)]["rendimento"] == 12.5 and formulas["Movimentos contas"][grid[(2026, 10)]][5] == 12.5
    assert formulas["Movimentos contas"][grid[(2026, 9)]][4] == '=SUM(100,N("prémio"))'


def test_check_compares_the_flows_and_the_dropped_transfers(old):
    """Review of #212: the check compared only the totals in every month, so a reforço moved against the Disponível
    in a future month passed. It now compares Investimento in every month, the reforços and juros (with the kept
    transfers), and Poupança and Disponível adjusted by exactly the transfers that stop."""
    with today_is(TODAY):
        v, f = _grids(old)
        ctx = ops.Context(v, f)
        before = {"Sumário": [list(r) for r in v["Sumário"]]}
        plan = migration.transfer_plan(ctx)
        migration.migrate(old, make_backup=False, savings="Poupanças", investments="Investimentos")
    after = {"Sumário": [list(r) for r in _grids(old)[0]["Sumário"]]}
    cut = (TODAY.year, TODAY.month)
    assert migration.check(before, after, cut, *plan)["ok"]
    head = after["Sumário"][0]
    p, d = head.index("Reforço Poupança (mensal)"), head.index("Disponível")
    r = _row(2027, 3) - 1
    after["Sumário"][r][p] += 50  # money moved from the Disponível into savings: the totals do not see it
    after["Sumário"][r][d] -= 50
    c = migration.check(before, after, cut, *plan)
    assert not c["ok"] and c["totals_equal"] == c["months"]
    # without the dropped transfers, Poupança and Disponível from the current month on do not add up
    after["Sumário"][r][p] -= 50
    after["Sumário"][r][d] += 50
    assert not migration.check(before, after, cut, plan[0], {})["ok"]


def test_a_total_header_that_is_not_exact(tmp_path, capsys):
    """Review of #212 (MEDIUM): `check` used exact headers and the migration a tolerant resolver, so with «Total (€)»
    nothing was compared and the check passed. Both use the same resolver now, and a missing column is refused with
    its (template) name."""
    src = tmp_path / "antigo.xlsx"
    shutil.copy2(fx.shared_old_path(), src)
    col = fx.SUMMARY_COLS.index("Total") + 1
    _set_cells(src, {f"{fx._letter(col)}1": "Total (€)"})
    code, text, err = _run([src, "--out", tmp_path / "a.xlsx"], capsys)
    assert code == 0, err
    assert "totais iguais em 37/37 meses" in text
    with today_is(TODAY):
        assert migration.check(_grids(src)[0], _grids(tmp_path / "a.xlsx")[0], (2026, 12), {}, {})["total_columns"] == 3
    _set_cells(src, {f"{fx._letter(col)}1": "Soma"})
    code, _, err = _run([src, "--out", tmp_path / "b.xlsx"], capsys)
    assert code == 1 and "«total»" in err and not (tmp_path / "b.xlsx").exists()


def test_an_investment_growth_formula(old, tmp_path, capsys):
    """Review of #212 (LOW): `=R16*1.004+S17` became the rendimento `=*1.004`. Only a rest that starts with + or −
    is a rendimento; otherwise the value difference before the current month, and a refusal from it on."""
    r = _row(2026, 6)
    _set_cells(old, {f"R{r}": f"=R{r - 1}*1.004+S{r}"})
    before = _summary_by_month(_grids(old)[0])
    out = tmp_path / "novo.xlsx"
    code, _, err = _run([old, "--out", out], capsys)
    assert code == 0, err
    m = next(m for m in accounts.read_accounts(_grids(out)[0])["movements"] if (m["year"], m["month"]) == (2026, 6)
             and m["account"] == "Investimentos")
    gain = before[(2026, 6)]["Investimento"] - before[(2026, 5)]["Investimento"] - before[(2026, 6)]["Reforço Investimento (mensal)"]
    assert m["rendimento"] == pytest.approx(gain, abs=0.005)
    r = _row(2027, 2)
    _set_cells(old, {f"R{r}": f"=R{r - 1}*1.004+S{r}"})
    code, _, err = _run([old, "--out", tmp_path / "x.xlsx"], capsys)
    assert code == 1 and "1 valor de reforço" in err and "é uma fórmula" in err and not (tmp_path / "x.xlsx").exists()


def test_a_failed_write_leaves_no_partial_file(old, tmp_path, capsys, monkeypatch):
    """Review of #212 (LOW): an error while copying OUT left a partial file. Now nothing is left, and only the
    error's type is printed."""
    def broken(src, dst, *a, **k):
        dst.write(b"meio")
        raise OSError("disco cheio")
    monkeypatch.setattr(migrate_workbook, "_copy_bytes", broken)
    out = tmp_path / "novo.xlsx"
    code, _, err = _run([old, "--out", out], capsys)
    assert code == 1 and "OSError" in err and "disco cheio" not in err
    assert sorted(p.name for p in tmp_path.iterdir()) == ["antigo.xlsx"]


def test_migrate_refuses_anything_that_is_not_old(tmp_path):
    """Review of #212 (LOW): a workbook of a newer version went through `migrate`."""
    import json
    path = tmp_path / "data.xlsx"
    shutil.copy2(fx.shared_path(), path)
    _set_cells(path, {"B2": json.dumps(99)}, app_settings.SHEET)
    with pytest.raises(ops.OpError) as e:
        migration.migrate(path, make_backup=False, savings="A", investments="B")
    assert e.value.code == "conflict"


@pytest.mark.parametrize("form", ["frozen", "today"])
def test_the_other_forms_of_the_rule_through_the_script(old, tmp_path, capsys, form):
    """The #216 frozen past and the old «só no futuro» variant, through the script: OUT current, checks ok."""
    with today_is(TODAY):
        fired = {(x["year"], x["month"]) for x in savings_rule.transfers(ops.Context(*_grids(old)), (2026, 11))}
    rows = {k: v for k, v in _summary_by_month(_grids(old)[0]).items()}
    cells = {}
    for (y, m) in rows:
        r = _row(y, m)
        if r < 3:
            continue
        if form == "frozen":
            cells[f"O{r}"] = (f'=O{r - 1}+300+P{r}+Q{r}+N("{savings_rule.NOTE}")' if (y, m) in fired
                              else f"=O{r - 1}+P{r}+Q{r}")
        else:
            c = "'Configurações'"
            cells[f"O{r}"] = (f'=IF(AND($E{r}>TODAY(),{c}!$C$5<>"n",U{r - 1}>={c}!$A$5),O{r - 1}+{c}!$B$5,O{r - 1})'
                              f"+P{r}+Q{r}")
    with today_is(TODAY):
        _set_cells(old, cells)
    out = tmp_path / "novo.xlsx"
    code, text, err = _run([old, "--out", out], capsys)
    assert code == 0, err
    assert ("já convertidas" in text) and workbook_format.status(_grids(out)[0]) == workbook_format.CURRENT
    kept = [m for m in accounts.read_accounts(_grids(out)[0])["movements"] if m["note"] == savings_rule.NOTE]
    assert (len(kept) == len(fired)) if form == "frozen" else kept == []


def test_accounts_sheets_deleted_by_hand(tmp_path):
    """The current format always has the accounts tabs, but the workbook is the user's: deleted in Excel, /accounts
    is empty, an account write answers file_damaged, and an emergency fund in an account finds none."""
    import openpyxl
    from app import api  # noqa: F401
    from app.engine import Workbook

    path = tmp_path / "data.xlsx"
    shutil.copy2(fx.shared_path(), path)
    wb = openpyxl.load_workbook(path)
    for name in (accounts.TYPES, accounts.ACCOUNTS, accounts.MOVES):
        del wb[name]
    wb.save(path)  # a test fixture only: the app itself never saves with openpyxl
    forget(path)
    ops._commit(path, lambda doc, ctx: {}, make_backup=False)
    values = _grids(path)[0]
    assert workbook_format.status(values) == workbook_format.CURRENT
    assert accounts.read_accounts(values) == {"types": [], "accounts": [], "movements": [], "buckets": accounts.BUCKETS}
    with pytest.raises(ops.OpError) as e:
        accounts.add_account(path, name="Nova", type="Conta poupança")
    assert e.value.code == "file_damaged"
    with pytest.raises(ops.OpError) as e:
        Workbook(path, today=date(2026, 12, 3)).set_emergency_fund(
            {"target": {"kind": "amount", "value": 100}, "source": {"kind": "account", "name": "Poupanças"}})
    assert e.value.code == "not_found"


def test_the_report_says_the_accounts_hold_every_euro_of_the_sumario(old, tmp_path, capsys):
    """#231: the app counts only the accounts in the reserve. After the conversion the savings and investment
    accounts hold the Sumário's Poupança and Investimento in every month, and the report says so."""
    code, text, err = _run([old, "--dry-run"], capsys)
    assert code == 0, err
    assert "Contas: a poupança e o investimento do Sumário batem com as contas em todos os meses" in text
    assert "Aviso:" not in text


def test_account_gaps_counts_the_months_the_sumario_has_money_no_account_holds(old, tmp_path, capsys):
    """A value typed into the Sumário by hand: Poupança no longer equals the savings accounts in that month, and the
    report warns that it stops counting in the reserve (counts only, never the amount)."""
    out = tmp_path / "novo.xlsx"
    assert _run([old, "--out", out], capsys)[0] == 0
    values = _grids(out)[0]
    assert migration.account_gaps(values) == {"Poupança": 0, "Investimento": 0}
    cols = migration.summary_columns(values)
    row = next(r for r in values["Sumário"][1:] if hasattr(r[cols["mes"] - 1], "year"))
    row[cols["poupanca"] - 1] = (row[cols["poupanca"] - 1] or 0) + 123.45
    gaps = migration.account_gaps(values)
    assert gaps == {"Poupança": 1, "Investimento": 0}
    line = migrate_workbook._gaps_line(gaps)
    assert line.startswith("Aviso: o Sumário não bate com as contas (a poupança em 1 mês)")
    assert "123" not in line
    assert migrate_workbook._gaps_line({"Poupança": 2, "Investimento": 3}).startswith(
        "Aviso: o Sumário não bate com as contas (a poupança em 2 meses e o investimento em 3 meses)")
