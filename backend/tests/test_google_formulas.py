"""#230 (S5 of ADR-0008): Sumário columns exported from Google Sheets as IFERROR(__xludf.DUMMYFUNCTION("…"), literal).
The synthetic workbook gets them with tests/fixture_workbook.googlify; real numbers never come from the literal."""
import re
import shutil

import pytest

from app import app_settings, workbook_format
from app import workbook_ops as ops
from app.workbook_cache import forget, workbook_grids

from tests.fixture_workbook import GOOGLE_COLUMNS, GOOGLE_STALE, googlify, shared_old_path, shared_path
from tests.fixture_workbook import _letter as _col
from tests.test_migration import TODAY, _run
from tests.test_year_rollover import today_is


def _columns(path) -> dict[str, list]:
    forget(path)
    values, _ = workbook_grids(path, refresh=False)
    grid = values["Sumário"]
    head = [str(v or "") for v in grid[0]]
    return {name: [row[head.index(name)] if head.index(name) < len(row) else None for row in grid[1:]]
            for name in (*GOOGLE_COLUMNS, "Salário base (Ana)", "Mês")}


@pytest.fixture
def plain(tmp_path):
    path = tmp_path / "plain.xlsx"
    shutil.copy2(shared_path(), path)
    yield path
    forget(path)


@pytest.fixture
def google(tmp_path):
    path = tmp_path / "google.xlsx"
    shutil.copy2(shared_path(), path)
    googlify(path)
    yield path
    forget(path)


def test_the_google_formulas_are_there(google):
    forget(google)
    _, formulas = workbook_grids(google)
    cells = [f for row in formulas["Sumário"] for f in row if isinstance(f, str) and "__xludf.DUMMYFUNCTION" in f]
    months = sum(1 for d in _columns(google)["Mês"] if d is not None) - 1  # the first row is the starting balance
    assert len(cells) == 3 * months


def test_the_google_variant_reads_like_the_plain_workbook(plain, google):
    p, g = _columns(plain), _columns(google)
    assert g["Receita (mensal)"] == p["Receita (mensal)"]
    assert g["Despesa temporária (mensal)"] == p["Despesa temporária (mensal)"]
    # Google's version falls back to another cell (fixture: «Salário base (Ana)») in a month with no expenses yet
    expected = [x if x else fb for x, fb in zip(p["Despesa (mensal)"], p["Salário base (Ana)"])]
    assert g["Despesa (mensal)"][1:] == pytest.approx(expected[1:])
    assert GOOGLE_STALE not in [v for name in GOOGLE_COLUMNS for v in g[name]]
    assert any(not x for x in p["Despesa (mensal)"][1:])  # the fallback is exercised


@pytest.fixture
def old_google(tmp_path):
    """The OLD format (before ADR-0007) as exported from Google Sheets."""
    path = tmp_path / "antigo.xlsx"
    shutil.copy2(shared_old_path(), path)
    googlify(path)
    yield path
    forget(path)


def test_the_script_converts_an_old_google_workbook_with_the_same_numbers(old_google, tmp_path, capsys):
    before = _columns(old_google)
    out = tmp_path / "novo.xlsx"
    code, text, err = _run([old_google, "--out", out], capsys)
    assert code == 0, err
    after = _columns(out)
    for name in GOOGLE_COLUMNS:
        assert after[name] == pytest.approx(before[name])
    forget(out)


def _dummies(path) -> int:
    forget(path)
    _, formulas = workbook_grids(path)
    return sum(1 for s in formulas for row in formulas[s] for f in row if isinstance(f, str) and "DUMMYFUNCTION" in f.upper())


def test_after_the_script_no_google_formula_is_left_and_the_formulas_are_plain(old_google, tmp_path, capsys):
    out = tmp_path / "novo.xlsx"
    code, text, err = _run([old_google, "--out", out], capsys)
    assert code == 0, err
    assert _dummies(out) == 0
    assert "108 passam a fórmulas normais com o mesmo cálculo, 0 passam ao valor que tinham" in text
    assert "receita, despesa e despesa temporária iguais em 37/37 meses" in text
    forget(out)
    values, formulas = workbook_grids(out)
    assert app_settings.version(values) == app_settings.TEMPLATE_VERSION == 2
    head = [str(v or "") for v in formulas["Sumário"][0]]
    row = next(r for r in formulas["Sumário"][1:] if isinstance(r[head.index("Receita (mensal)")], str)
               and "'Receitas 26'" in r[head.index("Receita (mensal)")])
    assert re.fullmatch(r"='Receitas 26'!\$?[A-Z]+\$?11", row[head.index("Receita (mensal)")])
    assert re.fullmatch(r"=IF\('Despesas 26'!\$?[A-Z]+\$?\d+=0,[A-Z]+\d+,'Despesas 26'!\$?[A-Z]+\$?\d+\)",
                        row[head.index("Despesa (mensal)")])
    assert re.fullmatch(r"=SUM\('Despesas 26'!\$?[A-Z]+\$?\d+:[A-Z]+999\)", row[head.index("Despesa temporária (mensal)")])
    forget(out)


def test_a_workbook_converted_before_230_is_converted_again(tmp_path, capsys):
    """The owner's workbook: format 1 (ADR-0007) still with the Google Sheets formulas. The app refuses it
    (file_old_format) until the script runs again; the steps already done find nothing to do."""
    v1 = tmp_path / "v1.xlsx"
    shutil.copy2(shared_path(), v1)
    googlify(v1, version=1)
    forget(v1)
    assert workbook_format.status(workbook_grids(v1)[0]) == workbook_format.OLD
    before = _columns(v1)
    out = tmp_path / "novo.xlsx"
    code, text, err = _run([v1, "--out", out], capsys)
    assert code == 0, err
    assert "Formato de origem: versão 1 da app" in text and "Contas a criar: 0" in text and "Movimentos a criar: 0" in text
    after = _columns(out)
    for name in GOOGLE_COLUMNS:
        assert after[name] == pytest.approx(before[name])
    assert _dummies(out) == 0
    forget(out)
    assert workbook_format.status(workbook_grids(out)[0]) == workbook_format.CURRENT
    forget(v1)


def test_an_unknown_google_formula_becomes_its_value(old_google, tmp_path, capsys):
    """A Google Sheets-only formula the step does not recognise keeps what the app showed (its cached value), and the
    report counts it."""
    def edit(doc, ctx):
        head = [str(v or "") for v in ctx.values["Sumário"][0]]
        c = head.index("Eventos") + 1
        doc.set_formula("Sumário", f"{_col(c)}5", '=IFERROR(__xludf.DUMMYFUNCTION("JOIN("" "",A1:A3)"),"x")')
        doc.set_cached("Sumário", f"{_col(c)}5", "Evento")
    ops._commit(old_google, edit, make_backup=False)
    forget(old_google)
    out = tmp_path / "novo.xlsx"
    code, text, err = _run([old_google, "--out", out], capsys)
    assert code == 0, err
    assert "108 passam a fórmulas normais com o mesmo cálculo, 1 passa ao valor que tinha" in text
    assert _dummies(out) == 0
    values, _ = workbook_grids(out)
    head = [str(v or "") for v in values["Sumário"][0]]
    assert values["Sumário"][4][head.index("Eventos")] == "Evento"
    forget(out)


@pytest.fixture
def converted(old_google, tmp_path, capsys):
    out = tmp_path / "novo.xlsx"
    code, _, err = _run([old_google, "--out", out], capsys)
    assert code == 0, err
    yield out
    forget(out)


def test_after_the_script_a_new_category_keeps_the_sumario(converted):
    """structure.py no longer shifts DUMMYFUNCTION text: plain references move like any other."""
    before = _columns(converted)
    with today_is(TODAY):
        ops.add_category(converted, name="Categoria nova", new_group="Grupo novo")
    after = _columns(converted)
    for name in GOOGLE_COLUMNS:
        assert after[name] == pytest.approx(before[name])


def test_after_the_script_a_new_extraordinary_category_counts(converted):
    before = _columns(converted)["Despesa temporária (mensal)"]
    with today_is(TODAY):
        ops.add_expense(converted, year=2026, month=11, category="Categoria extra", amount=123.45,
                        section="temporaria", new_category=True)
    after = _columns(converted)["Despesa temporária (mensal)"]
    changed = [i for i, (a, b) in enumerate(zip(before, after)) if a != b]
    assert len(changed) == 1 and (after[changed[0]] or 0) - (before[changed[0]] or 0) == pytest.approx(123.45)


def test_a_frozen_google_formula_keeps_a_true_or_false(old_google, tmp_path, capsys):
    """Review of #230 (LOW): a frozen cell whose value is TRUE/FALSE was written empty."""
    def edit(doc, ctx):
        head = [str(v or "") for v in ctx.values["Sumário"][0]]
        c = head.index("Eventos") + 1
        doc.set_formula("Sumário", f"{_col(c)}6", '=IFERROR(__xludf.DUMMYFUNCTION("ISBLANK(A1)"),FALSE)')
        doc.set_cached("Sumário", f"{_col(c)}6", True)
    ops._commit(old_google, edit, make_backup=False)
    forget(old_google)
    out = tmp_path / "novo.xlsx"
    code, _, err = _run([old_google, "--out", out], capsys)
    assert code == 0, err
    values, _ = workbook_grids(out)
    head = [str(v or "") for v in values["Sumário"][0]]
    assert values["Sumário"][5][head.index("Eventos")] is True
    forget(out)


def test_a_failed_check_says_where_without_values(old_google, tmp_path, capsys, monkeypatch):
    """The owner's run failed the check: the diagnostic names the template columns that differ, with counts and
    Sumário rows only (no values, no names the user wrote)."""
    from app import migration

    real = migration.migrate

    def wrong(path, **kw):  # break one month's income after the conversion
        r = real(path, **kw)

        def edit(doc, ctx):
            head = [str(v or "") for v in ctx.values["Sumário"][0]]
            doc.set_formula("Sumário", f"{_col(head.index('Receita (mensal)') + 1)}20", "=1")
        ops._commit(path, edit, make_backup=False)
        return r
    monkeypatch.setattr(migration, "migrate", wrong)
    code, text, _ = _run([old_google, "--dry-run"], capsys)
    assert code == 1
    lines = [x for x in text.splitlines() if x.startswith("Diagnóstico")]
    assert "«receita (mensal)»: 36" in lines[0] and "«despesa (mensal)»: 36" in lines[0]
    assert any(x.startswith("Diagnóstico: «receita (mensal)» difere em 1 mês, a partir da linha 20") for x in lines), lines
    assert not re.findall(r"\d+[.,]\d", "\n".join(lines))  # counts and rows, never amounts


@pytest.mark.parametrize("source", ["old", "v1"])
def test_cached_values_a_fraction_of_a_cent_off_do_not_fail_the_check(tmp_path, capsys, source):
    """The owner's run (#230): the cached Google Sheets values came from an older calculation, under a cent off in
    most months; the Disponível added them up past the check's margin. The baseline is what the app showed (the
    formulas by their meaning); the cached values still check the translation, month by month."""
    old = tmp_path / "antigo.xlsx"
    shutil.copy2(shared_old_path() if source == "old" else shared_path(), old)
    googlify(old, drift=0.004, version=None if source == "old" else 1)  # v1: accounts, no rule, as the owner's
    out = tmp_path / "novo.xlsx"
    code, text, err = _run([old, "--out", out], capsys)
    assert code == 0, text + err
    assert "receita, despesa e despesa temporária iguais em 37/37 meses" in text
    forget(out)
    forget(old)


def test_a_wrong_translation_still_fails_against_the_cached_values(tmp_path, capsys):
    """The other side: a cached value a cent or more away from the translation is a failed check, not rounding."""
    old = tmp_path / "antigo.xlsx"
    shutil.copy2(shared_old_path(), old)
    googlify(old, drift=0.5)
    code, text, _ = _run([old, "--dry-run"], capsys)
    assert code == 1 and "receita, despesa e despesa temporária iguais em 1/37 meses" in text
    forget(old)
