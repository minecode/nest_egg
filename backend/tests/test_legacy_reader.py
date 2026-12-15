from datetime import date
from pathlib import Path

import pytest

from app.legacy_reader import read_expense_tab, read_income_tab, read_summary_tab
from app.repository import LegacyRepository, build_summary
from app.sources import CsvDirSource

DATA = Path(__file__).resolve().parents[2] / "data"
needs_csv = pytest.mark.skipif(not any(DATA.glob("*Receitas 26.csv")), reason="sample CSV missing")


@pytest.fixture
def repo():
    return LegacyRepository(CsvDirSource(DATA), ["Ana", "Bruno"])


@needs_csv
def test_income_tab(repo):
    inc = repo.income(2026)
    assert inc.people == ["Ana", "Bruno"]
    jan_a, jan_b = [s for s in inc.payslips if s.month == 1]
    assert jan_a.base == 3150 and jan_a.taxa_irs == pytest.approx(0.3836)
    assert jan_a.retencao_irs == -839 and jan_a.liquido == pytest.approx(2417.86)
    assert jan_a.duodecimos is True and jan_b.duodecimos is False
    assert jan_b.liquido == pytest.approx(1492.65)
    may = next(h for h in inc.household if h.month == 5)
    assert may.outras_receitas == pytest.approx(11204.37)
    assert len(inc.irs_table) == 11
    assert inc.irs_table[0].limite == 920 and inc.irs_table[-1].taxa == pytest.approx(0.4717)


@needs_csv
def test_summary_matches_sheet_totals(repo):
    s = build_summary(2026, repo.income(2026), None, today=date(2026, 12, 3))
    assert s["warnings"] == []  # every month matches the sheet's own Total row
    jan, dec = s["months"][0], s["months"][11]
    assert jan["income"] == pytest.approx(3320.40)
    assert dec["income"] == 0 and dec["income_expected"] == pytest.approx(2390.55 + 2105.10)
    assert s["totals"]["pending"] == pytest.approx(2390.55 + 2105.10)


def test_unknown_people_get_default_names():
    rows = [[">", "janeiro", "", "", "fevereiro", "", "", "março", "", "", "abril", "", "", "maio", "", "", "junho", "", ""],
            ["Vencimento líquido"] + ["100"] * 18]
    inc = read_income_tab("Receitas 25", rows)
    assert inc.year == 2025 and inc.people == ["Pessoa 1", "Pessoa 2", "Pessoa 3"]


def test_expense_tab_sections_signs_and_items():
    months = ["janeiro", "fevereiro"]
    rows = [["Categoria/Mês"] + months + ["total"],
            ["Casa", None, None, None],
            ["Renda", 800.0, 800.0, 1600.0],
            ["Hospital", 10.0, -30.0, -20.0],
            ["Animais", "\\", None, None],
            ["Vet", 0.0, 5.0, 5.0],
            [None],
            ["Total", 810.0, 775.0, 1585.0],
            ["Despesas temporárias", None, None, None],
            ["Férias", 0.0, 300.0, 300.0]]
    formulas = [[None] * 4 for _ in rows]
    formulas[3][1] = "=SUM(40-30)"
    formulas[2][1] = "=SUM(500,300)"
    exp = read_expense_tab("Despesas 26", rows, formulas)
    got = [(l.month, l.section, l.group, l.category, l.amount) for l in exp.lines]
    assert got == [
        (1, "regular", "Casa", "Renda", 800), (2, "regular", "Casa", "Renda", 800),
        (1, "regular", "Casa", "Hospital", 10), (2, "regular", "Casa", "Hospital", -30),  # refund keeps sign
        (2, "regular", "Animais", "Vet", 5),
        (2, "temporaria", "Despesas temporárias", "Férias", 300),
    ]
    assert exp.lines[0].items == [{"expr": "500", "amount": 500, "note": None}, {"expr": "300", "amount": 300, "note": None}]
    assert exp.sheet_totals == {1: 810.0, 2: 775.0}
    assert [c["category"] for c in exp.categories] == ["Renda", "Hospital", "Vet", "Férias"]


def test_income_tab_starting_mid_year():
    rows = [[">", "novembro", None, "dezembro", None],
            ["Vencimento líquido", 1000.0, 500.0, 1000.0, 500.0]]
    inc = read_income_tab("Receitas 22", rows, ["A", "B"])
    assert [(s.month, s.person, s.liquido) for s in inc.payslips] == [
        (11, "A", 1000), (11, "B", 500), (12, "A", 1000), (12, "B", 500)]


def test_summary_tab():
    from datetime import datetime
    rows = [["Idade (X)", "Salário base (Ana)", "Salário base (Bruno)", "Mês", "Eventos", "Receita (mensal)", "Poupança"],
            [31, 1900, 886, datetime(2022, 11, 1), "-", 4350.5, 24000],
            [31, 1900, 886, datetime(2022, 12, 1), "Mudança de casa", 2231.5, 27500],
            [None] * 7]
    s = read_summary_tab("Sumário", rows)
    assert s.people == ["Ana", "Bruno"]
    assert [(r.year, r.month, r.values["receita_mensal"], r.values["eventos"]) for r in s.rows] == [
        (2022, 11, 4350.5, "-"), (2022, 12, 2231.5, "Mudança de casa")]
