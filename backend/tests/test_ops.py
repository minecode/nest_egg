"""Write operations on a copy of the synthetic workbook (tests/fixture_workbook.py)."""
import shutil
import zipfile
import xml.dom.minidom
from datetime import date
from pathlib import Path

import pytest

from app import workbook_ops as ops
from app.repository import LegacyRepository, build_summary
from app.sources import XlsxSource
from app.workbook_cache import forget

from tests.fixture_workbook import CHARTS, shared_path

XLSX = shared_path()  # synthetic workbook (tests/fixture_workbook.py), never the real one

@pytest.fixture(scope="module")
def book(tmp_path_factory):
    path = tmp_path_factory.mktemp("ws") / "data.xlsx"
    shutil.copy2(XLSX, path)
    return path


def view(path):
    repo = LegacyRepository(XlsxSource(path), today=date(2026, 12, 3))
    return build_summary(2026, repo.income(2026), repo.expenses(2026), repo.summary_sheet(), repo.today)


def test_add_expense_appends_to_sum_and_recalculates(book):
    before = view(book)["months"][11]
    r = ops.add_expense(book, year=2026, month=12, category="Supermercados", amount=42.5, note="Pingo Doce")
    assert r["formula"] == '=SUM(7.15,38.95,42.5+N("Pingo Doce"))'
    after = view(book)
    m = after["months"][11]
    assert m["expenses_regular"] == pytest.approx(before["expenses_regular"] + 42.5)
    assert after["warnings"] == []  # the sheet's own Total row was recalculated too
    assert m["sheet"]["total"] == pytest.approx(before["sheet"]["total"] - 42.5)


def test_salary_gross_and_net(book):
    r = ops.set_salary(book, year=2026, month=12, person_index=0, mode="bruto", gross=3200,
                       table="I", duodecimos=True, outros=10)
    s = view(book)
    assert s["months"][11]["income_by_person_expected"][s["people"][0]] == pytest.approx(r["irs"]["liquido"], abs=0.011)
    ops.set_salary(book, year=2026, month=12, person_index=1, mode="liquido", net=1500)
    assert view(book)["months"][11]["income_by_person_expected"][s["people"][1]] == 1500


def test_event_goal_undo_and_file_integrity(book):
    ops.set_event(book, year=2026, month=12, text="Natal")
    assert view(book)["months"][11]["event"] == "Natal"
    ops.add_goal(book, name="Casa", value=150000, when="2028-06", metric="total")
    from app.workbook_cache import workbook_grids
    assert ops.read_goals(workbook_grids(book)[0])[0]["target_date"] == "2028-06-30"
    ops.undo(book)  # removes the goal again
    forget(book)
    assert ops.read_goals(workbook_grids(book)[0]) == []
    # in-memory state equals a fresh parse of the file
    a = view(book)
    forget(book)
    assert view(book) == a
    with zipfile.ZipFile(book) as z:
        assert sum("charts/" in n for n in z.namelist()) == CHARTS
        for n in z.namelist():
            if n.endswith((".xml", ".rels")):
                xml.dom.minidom.parseString(z.read(n))
    import openpyxl
    openpyxl.load_workbook(book)  # full (non read-only) load also works


def test_rejects_unknown_category(book):
    with pytest.raises(ops.OpError) as err:
        ops.add_expense(book, year=2026, month=12, category="Não existe", amount=1)
    assert err.value.code == "not_found"


def test_writing_a_year_without_tabs_is_year_missing(book):
    with pytest.raises(ops.OpError) as err:
        ops.add_expense(book, year=1999, month=12, category="Supermercados", amount=1)
    assert err.value.code == "year_missing"


def _cell_items(book, category, month, year=2026, section="regular"):
    repo = LegacyRepository(XlsxSource(book), today=date(2026, 12, 3))
    line = next((x for x in repo.expenses(year).lines
                 if x.category == category and x.month == month and x.section == section), None)
    return line.items if line else []


def test_edit_move_and_delete_expense_item(book):
    ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=12.34, note="Lidl")
    items = _cell_items(book, "Supermercados", 11)
    i = len(items) - 1
    assert items[i] == {"expr": "12.34", "amount": 12.34, "note": "Lidl", "date": None}
    ops.edit_expense_item(book, year=2026, month=11, section="regular", category="Supermercados",
                          index=i, expected=12.34, amount=13, note="Lidl (corrigido)")
    assert _cell_items(book, "Supermercados", 11)[i] == {"expr": "13", "amount": 13, "note": "Lidl (corrigido)", "date": None}
    with pytest.raises(ops.OpError, match="mudou") as err:  # stale screen
        ops.edit_expense_item(book, year=2026, month=11, section="regular", category="Supermercados",
                              index=i, expected=12.34, delete=True)
    assert err.value.code == "conflict"
    n_dec = len(_cell_items(book, "Supermercados", 12))
    ops.edit_expense_item(book, year=2026, month=11, section="regular", category="Supermercados",
                          index=i, expected=13, to_month=12)
    assert len(_cell_items(book, "Supermercados", 11)) == len(items) - 1
    dec = _cell_items(book, "Supermercados", 12)
    assert len(dec) == n_dec + 1 and dec[-1]["note"] == "Lidl (corrigido)"
    ops.edit_expense_item(book, year=2026, month=12, section="regular", category="Supermercados",
                          index=len(dec) - 1, expected=13, delete=True)
    assert len(_cell_items(book, "Supermercados", 12)) == n_dec
    assert view(book)["warnings"] == []


def test_batch_add_same_cell_and_new_category(book):
    before = len(_cell_items(book, "Supermercados", 10))
    r = ops.add_expenses(book, [
        {"year": 2026, "month": 10, "category": "Supermercados", "amount": 1.5, "note": "a"},
        {"year": 2026, "month": 10, "category": "Supermercados", "amount": 2.5, "note": "b"},
        {"year": 2026, "month": 10, "category": "Teste lote", "amount": 7, "section": "temporaria", "new_category": True},
        {"year": 2026, "month": 11, "category": "Teste lote", "amount": 8, "section": "temporaria"},
    ])
    assert len(r["added"]) == 4
    assert len(_cell_items(book, "Supermercados", 10)) == before + 2
    assert [i["amount"] for i in _cell_items(book, "Teste lote", 10, section="temporaria")] == [7]
    assert [i["amount"] for i in _cell_items(book, "Teste lote", 11, section="temporaria")] == [8]
    ops.undo(book)
    forget(book)
    assert len(_cell_items(book, "Supermercados", 10)) == before


def test_salary_from_month_onward(book):
    r = ops.set_salary(book, year=2026, month=10, person_index=1, mode="liquido", net=1777, scope="a_partir",
                       until=(2027, 3))
    assert [(m["year"], m["month"]) for m in r["months"]] == [(2026, 10), (2026, 11), (2026, 12),
                                                            (2027, 1), (2027, 2), (2027, 3)]
    repo = LegacyRepository(XlsxSource(book), today=date(2026, 12, 3))
    people = repo.people()
    for y, ms in ((2026, (10, 11, 12)), (2027, (1, 2, 3))):
        inc = repo.income(y)
        for m in ms:
            p = next(p for p in inc.payslips if p.month == m and p.person == people[1])
            assert p.liquido == 1777
    r = ops.set_salary(book, year=2027, month=1, person_index=0, mode="bruto", gross=3000, scope="a_partir")
    assert r["months"][0]["year"] == 2027 and r["months"][-1]["month"] == 12
    nov = next(m for m in r["months"] if m["year"] == 2027 and m["month"] == 11)
    assert all(m["irs"] for m in r["months"]) and nov["irs"]["retencao"] > 0
    ops.undo(book); ops.undo(book)


def test_received_toggle_and_status(book):
    from app.repository import income_detail, payslip_status
    today = date(2026, 12, 3)
    assert payslip_status(2026, 12, True, today) == "recebido"
    assert payslip_status(2026, 12, False, today) == "por_receber"
    assert payslip_status(2027, 1, False, today) == "por_receber"
    assert payslip_status(2026, 5, None, today) == "recebido"
    repo = LegacyRepository(XlsxSource(book), today=today)
    person = repo.people()[0]
    ops.set_received(book, year=2026, month=12, person_index=0, recebido=True)
    slip = next(p for p in income_detail(repo.income(2026), today)["payslips"] if p["month"] == 12 and p["person"] == person)
    assert slip["recebido"] is True and slip["status"] == "recebido"
    ops.set_received(book, year=2026, month=12, person_index=0, recebido=False)
    slip = next(p for p in income_detail(repo.income(2026), today)["payslips"] if p["month"] == 12 and p["person"] == person)
    assert slip["status"] == "por_receber"


def test_received_rule_future_months_always_count(book):
    from app import formula
    from app.workbook_cache import workbook_grids
    formula.TODAY_OVERRIDE = date(2026, 12, 3)
    try:
        ops.set_received(book, year=2027, month=3, person_index=0, recebido=False)  # future: still a projection
        ops.set_received(book, year=2026, month=12, person_index=1, recebido=False)  # current month: real
        forget(book)
        v, f = workbook_grids(book)
        total = next(r for r, row in enumerate(f.get("Receitas 27"), 1) if row and str(v.get("Receitas 27")[r - 1][0]).strip().lower() == "total")
        assert "TODAY()" in f.get("Receitas 27")[total - 1][5]  # March 2027 column F
        repo = LegacyRepository(XlsxSource(book), today=date(2026, 12, 3))
        s27 = build_summary(2027, repo.income(2027), repo.expenses(2027), repo.summary_sheet(), repo.today)
        mar = s27["months"][2]
        assert mar["income_expected"] == pytest.approx(sum(mar["income_by_person_expected"].values()) + mar["other_income"])
        assert s27["warnings"] == []
        # the sheet's own March 2027 total still includes the salary marked "n"
        inc = repo.income(2027)
        hh = next(h for h in inc.household if h.month == 3)
        assert hh.total_sheet == pytest.approx(mar["income_expected"], abs=0.01)
        # December 2026 (current month) marked n: not counted
        dec = build_summary(2026, repo.income(2026), repo.expenses(2026), repo.summary_sheet(), repo.today)["months"][11]
        assert dec["income_by_person"][repo.people()[1]] == 0
        # future months count the expected income as a forecast
        assert mar["income"] == mar["income_forecast"] == mar["income_expected"] and mar["pending"] == 0
    finally:
        formula.TODAY_OVERRIDE = None
        ops.undo(book); ops.undo(book)
        forget(book)


def test_categories_add_and_rename(tmp_path):
    from app.workbook_cache import workbook_grids
    p = tmp_path / "c.xlsx"
    shutil.copy2(XLSX, p)
    before = [list(r) for r in workbook_grids(p)[0].get("Sumário")]
    ops.add_category(p, name="Educação", group="Saúde e bem-estar")
    ops.add_category(p, name="Creche", new_group="Filhos")
    ops.rename_category(p, old="Ginásio", new="Ginásio e piscina")
    ops.add_temporary_category(p, year=2026, name="Obras")
    ops.rename_category(p, old="Obras", new="Obras cozinha", section="temporaria", year=2026)
    forget(p)
    v, f = workbook_grids(p)
    after = [list(r) for r in v.get("Sumário")]
    assert all(a == b or (isinstance(a, float) and isinstance(b, float) and abs(a - b) < 1e-6)
               for ra, rb in zip(before, after) for a, b in zip(ra, rb))
    cats = ops.list_categories(v, f)
    groups = {g["name"]: [c["name"] for c in g["categories"]] for g in cats["groups"]}
    assert groups["Saúde e bem-estar"][-1] == "Educação" and "Ginásio e piscina" in groups["Saúde e bem-estar"]
    assert groups["Filhos"] == ["Creche"]
    assert "Obras cozinha" in cats["temporary"][2026]
    repo = LegacyRepository(XlsxSource(p), today=date(2026, 12, 3))
    for y in (2025, 2026, 2027):
        names = [c["category"] for c in repo.expenses(y).categories]
        assert "Educação" in names and "Creche" in names and "Ginásio e piscina" in names
        assert build_summary(y, repo.income(y), repo.expenses(y), repo.summary_sheet(), repo.today)["warnings"] == []
    ops.add_expense(p, year=2026, month=12, category="Creche", amount=300)
    s = build_summary(2026, *(lambda r: (r.income(2026), r.expenses(2026), r.summary_sheet(), r.today))(LegacyRepository(XlsxSource(p), today=date(2026, 12, 3))))
    assert s["warnings"] == [] and any(c["category"] == "Creche" and c["amount"] == 300 for c in s["expenses_by_category"])
    with zipfile.ZipFile(p) as z:
        assert sum("charts/" in n for n in z.namelist()) == CHARTS
    import openpyxl
    openpyxl.load_workbook(p)
    with pytest.raises(ops.OpError, match="Já existe"):
        ops.add_category(p, name="Creche", group="Filhos")


def test_future_payslips_become_pending(tmp_path):
    import shutil
    from datetime import date
    from app import formula, workbook_ops as ops
    from app.repository import LegacyRepository, timeline
    from app.sources import XlsxSource
    p = tmp_path / "w.xlsx"
    shutil.copy(XLSX, p)
    formula.TODAY_OVERRIDE = date(2026, 12, 3)
    try:
        before = [(r["year"], r["month"], r["income"]) for r in timeline(LegacyRepository(XlsxSource(p), today=date(2026, 12, 3)).summary_sheet(), date(2026, 12, 3))["rows"]]
        res = ops.mark_future_pending(p)
        assert res["changed"] > 0
        r = LegacyRepository(XlsxSource(p), today=date(2026, 12, 3))
        inc = r.income(2027)
        assert all(s.recebido is False for s in inc.payslips if s.liquido)
        assert all(s.recebido is not False for s in r.income(2026).payslips if s.month < 12 and s.liquido)
        after = [(x["year"], x["month"], x["income"]) for x in timeline(r.summary_sheet(), date(2026, 12, 3))["rows"]]
        assert after == before  # projections unchanged
        assert ops.mark_future_pending(p)["changed"] == 0
    finally:
        formula.TODAY_OVERRIDE = None


def test_salary_extras_live_in_the_net_formula(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(XLSX, path)
    repo = lambda: LegacyRepository(XlsxSource(path), today=date(2026, 12, 3))  # noqa: E731
    slip = lambda: next(s for s in repo().income(2026).payslips if s.month == 2 and s.person == repo().people()[1])  # noqa: E731
    before = slip()
    core = before.liquido - before.extra_total
    ops.set_salary_extras(path, year=2026, month=2, person_index=1,
                          extras=[{"amount": 150, "note": "Subsídio de refeição"}, {"amount": 25.5, "note": "Prémio"}])
    after = slip()
    assert after.liquido == pytest.approx(core + 175.5)
    assert [(i["amount"], i["note"]) for i in after.extra_items] == [(150, "Subsídio de refeição"), (25.5, "Prémio")]
    # recomputing from the gross keeps the month's extras; a range only touches the first month's
    r = ops.set_salary(path, year=2026, month=2, person_index=1, mode="bruto", gross=1300)
    assert slip().extra_total == pytest.approx(175.5)
    assert slip().liquido == pytest.approx(r["irs"]["liquido"], abs=0.011)
    ops.set_salary_extras(path, year=2026, month=2, person_index=1, extras=[])
    assert slip().extra_items == []


def test_other_income_items_with_category(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(XLSX, path)
    hh = lambda m, y=2026: next(h for h in LegacyRepository(XlsxSource(path)).income(y).household if h.month == m)  # noqa: E731
    before = hh(5).outras_receitas
    r = ops.add_other_income(path, year=2026, month=5, amount=40, category="Vendas", note="OLX bicicleta")
    assert r["formula"].endswith('40+N("[Vendas] OLX bicicleta"))')
    h = hh(5)
    assert h.outras_receitas == pytest.approx(before + 40)
    it = h.items[-1]
    assert (it["category"], it["description"]) == ("Vendas", "OLX bicicleta")
    # recategorise keeping the description, then move it to June
    ops.edit_other_income_item(path, year=2026, month=5, index=it["index"], expected=40, category="Ofertas")
    assert hh(5).items[-1]["note"] == "[Ofertas] OLX bicicleta"
    ops.edit_other_income_item(path, year=2026, month=5, index=it["index"], expected=40, to_month=6)
    assert hh(5).outras_receitas == pytest.approx(before)
    assert hh(6).items[-1]["note"] == "[Ofertas] OLX bicicleta"
    # notes on existing items (statement), stale amount is skipped
    first = hh(5).items[0]
    res = ops.set_other_income_notes(path, [
        {"year": 2026, "month": 5, "index": first["index"], "expected": first["amount"], "note": "05/05 MB WAY", "category": "Reembolsos"},
        {"year": 2026, "month": 5, "index": first["index"], "expected": first["amount"] + 1, "note": "x", "category": None}])
    assert res["updated"] == 1 and len(res["skipped"]) == 1
    assert hh(5).items[0]["note"] == "[Reembolsos] 05/05 MB WAY"
    last = hh(6).items[-1]
    ops.edit_other_income_item(path, year=2026, month=6, index=last["index"], expected=40, delete=True)
    assert all(i["note"] != "[Ofertas] OLX bicicleta" for i in hh(6).items)


def test_move_negative_expenses_to_income(tmp_path):
    p = tmp_path / "data.xlsx"
    shutil.copy2(XLSX, p)
    repo = LegacyRepository(XlsxSource(p), today=date(2026, 12, 3))
    before = build_summary(2026, repo.income(2026), repo.expenses(2026), repo.summary_sheet(), repo.today)["months"][10]
    base = dict(year=2026, month=11, section="regular", category="Hospital/Dentista")
    r = ops.move_expenses_to_income(p, [base | {"index": 1, "expected": -41.2, "note": "Reembolso seguro", "income_category": "Reembolsos"},
                                        base | {"index": 3, "expected": -61.0}])
    assert len(r["moved"]) == 2
    repo = LegacyRepository(XlsxSource(p), today=date(2026, 12, 3))
    line = next(x for x in repo.expenses(2026).lines if x.month == 11 and x.category == "Hospital/Dentista")
    assert [i["amount"] for i in line.items] == [52.0, 88.0]
    hh = next(h for h in repo.income(2026).household if h.month == 11)
    assert [i["amount"] for i in hh.items][-2:] == [61.0, 41.2] or [i["amount"] for i in hh.items][-2:] == [41.2, 61.0]
    after = build_summary(2026, repo.income(2026), repo.expenses(2026), repo.summary_sheet(), repo.today)["months"][10]
    assert after["balance"] == pytest.approx(before["balance"], abs=0.005)
    assert after["expenses"] - before["expenses"] == pytest.approx(102.2)
    with pytest.raises(ops.OpError):  # stale index
        ops.move_expenses_to_income(p, [base | {"index": 1, "expected": -41.2}])


def test_repeated_writes_keep_cache_flat_and_consistent(tmp_path):
    """Regression: each commit used to wrap the cached grids in another Overlay (depth = number
    of writes in the session), so writes got slower and memory grew until a restart."""
    import time
    from app.workbook_cache import workbook_grids

    p = tmp_path / "data.xlsx"
    shutil.copy2(XLSX, p)
    timings = []
    for i in range(30):
        t = time.perf_counter()
        ops.set_event(p, year=2026, month=12, text=f"Evento {i}")
        timings.append(time.perf_counter() - t)
        values, formulas = workbook_grids(p)
        assert type(values) is dict and type(formulas) is dict
    assert view(p)["months"][11]["event"] == "Evento 29"
    # no growth trend: the last writes are not meaningfully slower than the early ones
    early, late = sorted(timings[2:7])[2], sorted(timings[-5:])[2]
    assert late < early * 1.5 + 0.05
    # in-memory state equals a fresh parse of the file
    a = view(p)
    forget(p)
    assert view(p) == a


def test_net_salary_keeps_the_extras_the_sheet_has(tmp_path):
    """Regression: saving a net salary 'deste mês em diante' replaced every month's net with a
    plain value, wiping extras such as a June 'Subsídio de férias'."""
    from app.parsing import split_net_extras
    from app.workbook_cache import workbook_grids

    p = tmp_path / "data.xlsx"
    shutil.copy2(XLSX, p)
    ops.set_salary_extras(p, year=2026, month=6, person_index=0, extras=[{"amount": 1500, "note": "Subsídio de férias"}])
    r = ops.set_salary(p, year=2026, month=1, person_index=0, mode="liquido", net=2000, scope="a_partir")
    june = next(m for m in r["months"] if m["month"] == 6)
    sheet, ref = june["sheet"], june["cell"]
    from app.xlsx_writer import split_cell
    row, col = split_cell(ref)
    formula = workbook_grids(p)[1][sheet][row - 1][col - 1]
    extras = split_net_extras(formula)[1]
    assert [(e["amount"], e["note"]) for e in extras] == [(1500, "Subsídio de férias")]
    s = view(p)
    assert s["months"][5]["income_by_person_expected"][s["people"][0]] == pytest.approx(2000)  # net is the total
    assert s["months"][2]["income_by_person_expected"][s["people"][0]] == pytest.approx(2000)
