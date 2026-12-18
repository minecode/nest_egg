from app.legacy_reader import read_expense_tab, read_income_tab, read_summary_tab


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
    assert exp.lines[0].items == [{"expr": "500", "amount": 500, "note": None, "date": None},
                                  {"expr": "300", "amount": 300, "note": None, "date": None}]
    assert exp.sheet_totals == {1: 810.0, 2: 775.0}
    assert [c["category"] for c in exp.categories] == ["Renda", "Hospital", "Vet", "Férias"]


def test_expense_tab_extraordinary_category_without_amounts():
    """#200: below the Total every labelled row is an extraordinary category, also before it has any amount
    (one just created); a regular row without numbers is still a group title."""
    rows = [["Categoria/Mês", "janeiro", "fevereiro", "total"],
            ["Casa", None, None, None],
            ["Renda", 800.0, 800.0, 1600.0],
            ["Total", 800.0, 800.0, 1600.0],
            ["Despesas temporárias", None, None, None],
            ["Férias", 0.0, 300.0, 300.0],
            ["Obras", None, None, None]]
    exp = read_expense_tab("Despesas 26", rows)
    assert [(c["section"], c["group"], c["category"]) for c in exp.categories] == [
        ("regular", "Casa", "Renda"), ("temporaria", "Despesas temporárias", "Férias"), ("temporaria", "Despesas temporárias", "Obras")]
    assert not [l for l in exp.lines if l.category == "Obras"]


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
