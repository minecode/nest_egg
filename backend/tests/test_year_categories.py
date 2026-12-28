"""Expense categories that are not the same in every year, or without the template sheet (#183): each year is read and
changed by its own rows, never by the rows of another one. On copies of the synthetic workbook, changed by hand."""
import re
import shutil
import zipfile
from datetime import date

import pytest

from app import workbook_ops as ops
from app.repository import LegacyRepository, build_summary
from app.sources import XlsxSource
from app.workbook_cache import forget, workbook_grids
from app.xlsx_writer import XlsxDoc

from tests.fixture_workbook import CHARTS, shared_path

TODAY = date(2026, 12, 3)
TABS = ["Despesas 25", "Despesas 26", "Despesas 27"]


@pytest.fixture
def book(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    return path


def labels(book, tab) -> dict[int, str]:
    return {r: row[0] for r, row in enumerate(workbook_grids(book)[0][tab], 1) if row and row[0]}


def write_labels(book, tab, change=None):
    """The tab's labels written in it (no reference to the template), some of them other ones: {old: new}."""
    now = labels(book, tab)

    def edit(doc, ctx):
        for r, label in now.items():
            doc.set_value(tab, f"A{r}", (change or {}).get(label, label))
        return {}
    ops._commit(book, edit, make_backup=False)


def without_template(book):
    """The same workbook without a 'Template despesas' sheet the app can find."""
    for tab in TABS:
        write_labels(book, tab)
    doc = XlsxDoc(book)
    for part in list(doc.parts):
        if part.startswith("xl/") and part.endswith(".xml"):
            doc.set_text(part, doc.text(part).replace("Template despesas", "Folha velha"))
    doc.save()
    forget(book)


def swapped(book):
    """2025 has «Supermercados» and «Ginásio» in each other's rows, and «Casa antiga» where the others have «Casa»."""
    write_labels(book, "Despesas 25", {"Supermercados": "Ginásio", "Ginásio": "Supermercados", "Casa": "Casa antiga"})


def clear_amounts(book, tab, *names):
    """No amount in those categories (all of them without names): empty cells, as in a sheet written by hand."""
    rows = [r for r, x in labels(book, tab).items() if (x in names if names else 1 < r < total_row(book, tab))]

    def edit(doc, ctx):
        for r in rows:
            for col in "BCDEFGHIJKLM":
                doc.set_value(tab, f"{col}{r}", None)
        return {}
    ops._commit(book, edit, make_backup=False)


def total_row(book, tab) -> int:
    return next(r for r, x in labels(book, tab).items() if x == "Total")


def groups(book) -> dict[str, dict[str, list[int]]]:
    got = ops.list_categories(*workbook_grids(book))
    assert got["managed"]
    return {g["name"]: {c["name"]: c["years"] for c in g["categories"]} for g in got["groups"]}


def amounts(book) -> dict:
    """{(year, month, category): amount} of the regular expenses, as the app reads them."""
    repo = LegacyRepository(XlsxSource(book), today=TODAY)
    return {(y, x.month, x.category): x.amount for y in (2025, 2026, 2027) for x in repo.expenses(y).lines if x.section == "regular"}


def healthy(book):
    """Each year adds up as the Sumário says, the charts are there and Excel's reader opens it."""
    import openpyxl
    forget(book)
    repo = LegacyRepository(XlsxSource(book), today=TODAY)
    for y in (2025, 2026, 2027):
        assert build_summary(y, repo.income(y), repo.expenses(y), repo.summary_sheet(), repo.today)["warnings"] == []
    with zipfile.ZipFile(book) as z:
        assert sum("charts/" in n for n in z.namelist()) == CHARTS
    openpyxl.load_workbook(book)


def test_the_list_says_which_years_have_each_category(book):
    all_years = [2025, 2026, 2027]
    assert groups(book)["Casa"] == {"Supermercados": all_years, "Água/Luz/Gás": all_years, "Telemóvel": all_years}
    swapped(book)
    got = groups(book)
    assert list(got)[:2] == ["Casa", "Saúde e bem-estar"] and list(got)[-1] == "Casa antiga", "the latest year's order first"
    assert got["Casa"]["Supermercados"] == [2026, 2027] and got["Casa antiga"]["Ginásio"] == [2025]
    assert got["Saúde e bem-estar"] == {"Hospital/Dentista": all_years, "Farmácia": all_years, "Ginásio": [2026, 2027], "Supermercados": [2025]}


def test_a_rename_reaches_the_category_in_every_year_and_no_other_one(book):
    """The row «Ginásio» has in the latest year is «Supermercados» in 2025: it was renamed instead."""
    swapped(book)
    before = amounts(book)
    r = ops.rename_category(book, old="Ginásio", new="Desporto")
    assert r["years"] == [2025, 2026, 2027]
    assert amounts(book) == {(y, m, "Desporto" if c == "Ginásio" else c): v for (y, m, c), v in before.items()}
    healthy(book)


def test_a_category_or_group_of_an_older_year_alone_can_be_renamed(book):
    swapped(book)
    assert ops.rename_category(book, old="Casa antiga", new="Casa")["years"] == [2025]  # the name the other years have
    assert "Casa antiga" not in groups(book) and groups(book)["Casa"]["Telemóvel"] == [2025, 2026, 2027]
    with pytest.raises(ops.OpError, match="Já existe"):
        ops.rename_category(book, old="Ginásio", new="Supermercados")


@pytest.mark.parametrize("group, years", [("Casa", [2026, 2027]), ("Casa antiga", [2025]), ("Lazer", [2025, 2026, 2027])])
def test_a_new_category_goes_to_the_years_that_have_its_group(book, group, years):
    swapped(book)
    before, had = amounts(book), {t: list(labels(book, t).values()) for t in TABS}
    assert ops.add_category(book, name="Creche", group=group)["years"] == years
    assert groups(book)[group]["Creche"] == years
    for tab in TABS:
        now = list(labels(book, tab).values())
        assert [x for x in now if x != "Creche"] == had[tab]
        assert ("Creche" in now) == (2000 + int(tab[-2:]) in years)
    assert amounts(book) == before
    ops.add_expense(book, year=years[-1], month=12, category="Creche", amount=300)
    assert amounts(book) == before | {(years[-1], 12, "Creche"): 300}
    healthy(book)


def test_years_with_another_number_of_rows(book):
    """2025 gets two categories of its own first: from there on its rows are not those of the other years."""
    swapped(book)
    for name in ("Quintal", "Jardim"):
        ops.add_category(book, name=name, group="Casa antiga")
    before = amounts(book)
    assert ops.add_category(book, name="Filhos", new_group="Família")["years"] == [2025, 2026, 2027]
    ops.add_category(book, name="Cinema", group="Lazer")
    ops.rename_category(book, old="Viagens", new="Passeios")
    got = groups(book)
    assert got["Família"] == {"Filhos": [2025, 2026, 2027]}
    assert list(got["Lazer"]) == ["Restauração", "Passeios", "Cinema"] and got["Lazer"]["Cinema"] == [2025, 2026, 2027]
    assert amounts(book) == {(y, m, "Passeios" if c == "Viagens" else c): v for (y, m, c), v in before.items()}
    for y in (2025, 2027):
        ops.add_expense(book, year=y, month=1, category="Filhos", amount=10)
        assert amounts(book)[(y, 1, "Filhos")] == 10
    healthy(book)


def test_a_category_one_year_already_has_is_added_to_the_others(book):
    write_labels(book, "Despesas 25", {"Viagens": "Cinema"})
    assert ops.add_category(book, name="Cinema", group="Lazer")["years"] == [2026, 2027]
    assert groups(book)["Lazer"]["Cinema"] == [2025, 2026, 2027]
    with pytest.raises(ops.OpError, match="Já existe"):
        ops.add_category(book, name="Cinema", group="Lazer")
    healthy(book)


def test_a_category_a_year_never_used_is_not_a_group(book):
    """Its cells are empty in 2025, as in a sheet written by hand: only a group title looks the same."""
    clear_amounts(book, "Despesas 25", "Telemóvel", "Ginásio")
    got = groups(book)
    assert list(got) == ["Casa", "Saúde e bem-estar", "Lazer", "Transportes"]
    assert got["Casa"]["Telemóvel"] == [2025, 2026, 2027]
    ops.add_category(book, name="Internet", group="Casa")  # right after «Telemóvel»
    assert groups(book)["Casa"]["Internet"] == [2025, 2026, 2027]
    ops.add_expense(book, year=2025, month=2, category="Internet", amount=7)
    assert amounts(book)[(2025, 2, "Internet")] == 7
    healthy(book)


def test_a_rename_to_a_name_that_only_an_older_year_has_is_refused(book):
    """Both would have the same name in 2025. Nothing changes in any year."""
    write_labels(book, "Despesas 25", {"Viagens": "Cinema"})
    before = book.read_bytes()
    with pytest.raises(ops.OpError, match="Já existe"):
        ops.rename_category(book, old="Ginásio", new="Cinema")
    assert book.read_bytes() == before


def test_a_new_category_starts_at_zero_whatever_the_row_it_copies_has(book):
    """The last one of «Lazer» has a formula that is not a list of purchases in 2026, and not even the cells in 2027."""
    clear_amounts(book, "Despesas 27", "Viagens")
    doc = XlsxDoc(book)
    part = doc.sheet_part("Despesas 27")
    row = next(r for r, x in labels(book, "Despesas 27").items() if x == "Viagens")
    xml, n = re.subn(r'<c r="[B-M]%d"[^>]*?(/>|></c>)' % row, "", doc.text(part))
    assert n == 12
    doc.set_text(part, xml)
    doc.save()
    forget(book)

    def edit(doc, ctx):
        row = next(r for r, x in labels(book, "Despesas 26").items() if x == "Viagens")
        doc.set_formula("Despesas 26", f"D{row}", "=$B$3*2")
        return {}
    ops._commit(book, edit)
    before = amounts(book)
    ops.add_category(book, name="Cinema", group="Lazer")
    assert amounts(book) == before
    for tab in TABS:
        row = next(r for r, x in labels(book, tab).items() if x == "Cinema")
        assert workbook_grids(book)[0][tab][row - 1][1:13] == [0] * 12, tab
    healthy(book)


def test_a_new_group_without_other_titles_to_copy_has_no_amounts(book):
    for tab in TABS:
        titles = {r for r, x in labels(book, tab).items() if x in ("Casa", "Saúde e bem-estar", "Lazer", "Transportes")}

        def edit(doc, ctx, tab=tab, titles=titles):
            for r in titles:
                doc.set_value(tab, f"A{r}", None)
            last = next(r for r, x in labels(book, tab).items() if x == "Portagens/Passes")
            doc.set_formula(tab, f"C{last}", f"=B{last - 1}*2")
            return {}
        ops._commit(book, edit, make_backup=False)
    before = amounts(book)
    ops.add_category(book, name="Creche", new_group="Filhos")
    assert groups(book)["Filhos"] == {"Creche": [2025, 2026, 2027]}
    assert amounts(book) == before
    healthy(book)


def test_the_latest_year_without_amounts_is_not_left_out_in_silence(book):
    """It has the labels alone. Through the template they are known to be categories; written in it, nothing tells."""
    clear_amounts(book, "Despesas 27")
    assert ops.add_category(book, name="Internet", group="Casa")["years"] == [2025, 2026, 2027]
    ops.add_expense(book, year=2027, month=1, category="Internet", amount=5)
    assert amounts(book)[(2027, 1, "Internet")] == 5
    clear_amounts(book, "Despesas 27")
    write_labels(book, "Despesas 27")
    before = book.read_bytes()
    for where in ({"group": "Casa"}, {"new_group": "Filhos"}):
        with pytest.raises(ops.OpError, match="Não há nenhuma categoria"):
            ops.add_category(book, name="Creche", **where)
    assert book.read_bytes() == before


def test_a_group_called_as_the_last_category_of_the_group_before(book):
    """In every year: «Lazer» ends with «Viagens» and then comes a group «Viagens». It is still a group."""
    all_years = [2025, 2026, 2027]
    ops.rename_category(book, old="Portagens/Passes", new="Portagens")
    row = next(r for r, x in labels(book, "Template despesas").items() if x == "Transportes")
    ops._commit(book, lambda doc, ctx: doc.set_value("Template despesas", f"A{row}", "Viagens") or {})
    assert groups(book)["Viagens"] == {"Combustível": all_years, "Portagens": all_years}
    ops.add_category(book, name="Cinema", group="Lazer")
    ops.add_category(book, name="Hotéis", group="Viagens")
    got = groups(book)
    assert list(got["Lazer"]) == ["Restauração", "Viagens", "Cinema"] and list(got["Viagens"]) == ["Combustível", "Portagens", "Hotéis"]
    healthy(book)


def test_a_new_group_cannot_have_the_name_of_a_category_of_an_older_year(book):
    write_labels(book, "Despesas 25", {"Portagens/Passes": "Carro velho"})
    before = book.read_bytes()
    with pytest.raises(ops.OpError, match="Já existe"):
        ops.add_category(book, name="Seguro", new_group="Carro velho")
    assert book.read_bytes() == before


def test_a_group_title_is_not_a_category_because_another_year_has_that_name(book):
    """2025: «Transportes» is a category of «Lazer». In the others it is the group that comes after «Lazer»."""
    write_labels(book, "Despesas 25", {"Viagens": "Transportes", "Transportes": "Carros"})
    assert ops.add_category(book, name="Cinema", group="Lazer")["years"] == [2025, 2026, 2027]
    got = groups(book)
    assert got["Lazer"]["Cinema"] == [2025, 2026, 2027] and got["Transportes"]["Combustível"] == [2026, 2027]
    assert got["Lazer"]["Transportes"] == [2025]
    healthy(book)


def test_a_rename_does_not_cross_from_a_category_to_a_group(book):
    """«Ginásio» is a group in 2025 and a category in the other years: two things in the list, each with its own name."""
    write_labels(book, "Despesas 25", {"Lazer": "Ginásio", "Ginásio": "Natação"})
    assert ops.rename_category(book, old="Ginásio", new="Desporto", kind="category", group="Saúde e bem-estar")["years"] == [2026, 2027]
    assert "Ginásio" in groups(book)
    assert ops.rename_category(book, old="Ginásio", new="Clube", kind="group")["years"] == [2025]
    assert "Clube" in groups(book) and groups(book)["Saúde e bem-estar"]["Desporto"] == [2026, 2027]
    with pytest.raises(ops.OpError, match="não existe"):
        ops.rename_category(book, old="Clube", new="X", kind="category")


def test_a_rename_without_a_kind_follows_the_latest_year(book):
    write_labels(book, "Despesas 25", {"Lazer": "Ginásio", "Ginásio": "Natação"})
    assert ops.rename_category(book, old="Ginásio", new="Desporto")["years"] == [2026, 2027]


def test_two_groups_with_a_category_of_the_same_name(book):
    """«Seguro» in «Casa» and in «Transportes», in the opposite order in 2025: only the one of that group is renamed."""
    for tab in TABS:
        write_labels(book, tab, {"Telemóvel": "Seguro", "Portagens/Passes": "Seguro"}
                     | ({"Casa": "Transportes", "Transportes": "Casa"} if tab == "Despesas 25" else {}))
    assert ops.rename_category(book, old="Seguro", new="Seguro da casa", kind="category", group="Casa")["years"] == [2025, 2026, 2027]
    got = groups(book)
    assert got["Casa"]["Seguro da casa"] == [2025, 2026, 2027] and got["Transportes"]["Seguro"] == [2025, 2026, 2027]


def test_the_same_category_in_another_group_of_another_year_is_renamed_too(book):
    """No year has two, so the group does not matter: «Ginásio» is in «Casa antiga» in 2025."""
    swapped(book)
    r = ops.rename_category(book, old="Ginásio", new="Desporto", kind="category", group="Saúde e bem-estar")
    assert r["years"] == [2025, 2026, 2027] and groups(book)["Casa antiga"]["Desporto"] == [2025]


@pytest.mark.parametrize("shared, years", [(False, [2026, 2027]), (True, [2025, 2026, 2027])])
def test_a_name_that_is_in_two_groups_of_other_years(book, shared, years):
    """2025 has one «Seguro», in «Casa antiga»: nothing says that it is the one of «Casa», unless both take their label
    from the same row of the template (then it changes with it, and the answer has to say so)."""
    rows = {x: r for r, x in labels(book, "Template despesas").items()}

    def edit(doc, ctx):
        doc.set_value("Despesas 25", f"A{rows['Casa']}", "Casa antiga")
        doc.set_value("Despesas 25", f"A{rows['Portagens/Passes']}", "Portagens")
        if not shared:
            doc.set_value("Despesas 25", f"A{rows['Telemóvel']}", "Seguro")
        for old in ("Telemóvel", "Portagens/Passes"):
            doc.set_value("Template despesas", f"A{rows[old]}", "Seguro")
        return {}
    ops._commit(book, edit)
    assert groups(book)["Casa antiga"]["Seguro"] == [2025]
    assert ops.rename_category(book, old="Seguro", new="Seguro da casa", kind="category", group="Casa")["years"] == years
    got = groups(book)
    assert got["Casa"]["Seguro da casa"] == [2026, 2027] and got["Transportes"]["Seguro"] == [2026, 2027]
    assert ("Seguro da casa" in got["Casa antiga"]) == shared


def test_a_category_missing_in_an_older_year_can_be_added_there(book):
    write_labels(book, "Despesas 25", {"Viagens": "Passeios"})
    with pytest.raises(ops.OpError, match="Já existe"):
        ops.add_category(book, name="Viagens", group="Casa")  # it has another group
    assert ops.add_category(book, name="Viagens", group="Lazer")["years"] == [2025]
    assert groups(book)["Lazer"]["Viagens"] == [2025, 2026, 2027]
    healthy(book)


@pytest.mark.parametrize("tab, colour", [("Despesas 25", "#222222"), ("Despesas 27", "#111111")])
def test_a_rename_into_the_name_of_another_year_keeps_the_colour_of_the_latest(book, tab, colour):
    """«Casa antiga» of one year becomes «Casa», as the others."""
    from app.engine import Workbook
    write_labels(book, tab, {"Casa": "Casa antiga"})
    wb = Workbook(book, today=TODAY)
    wb.save_settings(colors={"groups": {"Casa antiga": "#111111", "Casa": "#222222"}, "categories": {"Casa antiga": "#333333"}})
    r = wb.rename_category(old="Casa antiga", new="Casa", kind="group")
    assert r["years"] == [2000 + int(tab[-2:])] and "joined" not in r
    assert Workbook(book, today=TODAY).settings()["colors"] == {"groups": {"Casa": colour}, "categories": {"Casa antiga": "#333333"}}


@pytest.mark.parametrize("where", [{"group": "Transportes"}, {"new_group": "Filhos"}])
def test_the_total_counts_a_category_added_right_above_it(book, where):
    """The total's range ends at the last category here, with no empty row in it: the new row would be left out."""
    swapped(book)
    ops.add_category(book, name="Quintal", group="Casa antiga")  # the total is not in the same row in every year

    def edit(doc, ctx):
        for tab in TABS:
            for col in "BCDEFGHIJKLM":
                doc.set_formula(tab, f"{col}{total_row(book, tab)}", f"=SUM({col}3:{col}{total_row(book, tab) - 2})")
        return {}
    ops._commit(book, edit)
    healthy(book)
    before = {tab: workbook_grids(book)[0][tab][total_row(book, tab) - 1][1] for tab in TABS}
    ops.add_category(book, name="Creche", **where)
    for tab in TABS:
        ops.add_expense(book, year=2000 + int(tab[-2:]), month=1, category="Creche", amount=300)
        assert workbook_grids(book)[0][tab][total_row(book, tab) - 1][1] == pytest.approx(before[tab] + 300)
    healthy(book)


def test_a_workbook_without_the_template_sheet_can_be_managed(book):
    without_template(book)
    assert "Template despesas" not in workbook_grids(book)[0]
    before = amounts(book)
    assert ops.rename_category(book, old="Ginásio", new="Desporto")["years"] == [2025, 2026, 2027]
    ops.add_category(book, name="Creche", new_group="Filhos")
    ops.add_category(book, name="Explicações", group="Filhos")
    assert groups(book)["Filhos"] == {"Creche": [2025, 2026, 2027], "Explicações": [2025, 2026, 2027]}
    assert amounts(book) == {(y, m, "Desporto" if c == "Ginásio" else c): v for (y, m, c), v in before.items()}
    healthy(book)


def test_a_new_year_has_the_categories_of_the_one_before(book):
    """#49: the year is a copy of the last one, so categories added to some years only do not come back."""
    from app import formula
    swapped(book)
    ops.add_category(book, name="Quintal", group="Casa antiga")
    try:
        formula.TODAY_OVERRIDE = date(2028, 1, 1)
        ops.add_expense(book, year=2028, month=1, category="Supermercados", amount=9)
        assert groups(book)["Casa"]["Supermercados"] == [2026, 2027, 2028] and groups(book)["Casa antiga"]["Quintal"] == [2025]
    finally:
        formula.TODAY_OVERRIDE = None


def test_the_same_rows_in_every_year_still_go_through_the_template(book):
    """The normal workbook: one label in the template, and every year refers to it."""
    ops.add_category(book, name="Creche", new_group="Filhos")
    formulas = workbook_grids(book)[1]
    row = next(r for r, x in labels(book, "Template despesas").items() if x == "Creche")
    for tab in TABS:
        assert re.fullmatch(r"='Template despesas'!A%d" % row, formulas[tab][row - 1][0])
    assert ops.rename_category(book, old="Creche", new="Escola")["changed"] == [f"Template despesas!A{row}"]
    healthy(book)
