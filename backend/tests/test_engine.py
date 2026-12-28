"""The engine service layer (app/engine.py) without FastAPI: what the browser runtime will call."""
import shutil
from datetime import date

import pytest

from app import app_settings, formula, storage, workbook_ops as ops
from app.engine import OpError, Workbook
from app.workbook_cache import forget

from tests.fixture_workbook import shared_path


@pytest.fixture
def wb(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    return Workbook(path, today=date(2026, 12, 3))


def backups(wb):
    return len(storage.list_backups(wb.path))


def test_net_salary_is_one_save_and_keeps_old_irs_settings(wb):
    """ADR-0009 (#225): keys of the old gross mode stay in '_app' untouched, like any unknown key."""
    old = {"salary_mode": "bruto", "irs_profiles": {"Ana": {"dependentes": 1}}, "irs_periods": {}}
    ops._commit(wb.path, lambda doc, ctx: app_settings.edit_settings(doc, ctx, old) or {})
    n = backups(wb)
    r = wb.set_salary({"year": 2026, "month": 11, "person_index": 0, "net": 2000, "until_year": None})
    assert r["backup"] and backups(wb) == n + 1 and "situation_changed" not in r
    slip = next(s for s in wb.repo.income(2026).payslips if s.month == 11 and s.person == "Ana")
    assert slip.liquido == 2000
    assert {k: wb.settings()[k] for k in old} == old
    with pytest.raises(OpError, match="Definição desconhecida"):
        wb.save_settings(salary_mode="liquido")  # the app no longer writes it


def test_statement_apply_learns_rules_in_the_same_save(wb):
    n = backups(wb)
    wb.apply_statement([{"date": "2026-12-02", "description": "PINGO DOCE LISBOA", "amount": -12.3,
                         "year": 2026, "month": 12, "category": "Supermercados"}])
    assert backups(wb) == n + 1
    assert any(v["category"] == "Supermercados" for v in wb.settings()["import_rules"].values())


def test_statement_income_needs_something(wb):
    with pytest.raises(OpError):
        wb.statement_income([], [])
    with pytest.raises(OpError):
        wb.apply_statement([])


def test_a_statement_debit_without_category_in_a_year_still_to_come(wb):
    """#327: the year and its category «Sem categoria» are created in the same save (P0-2)."""
    n = backups(wb)
    formula.TODAY_OVERRIDE = date(2026, 12, 31)
    try:
        wb.apply_statement([{"date": "2027-01-02", "description": "LOJA NOVA", "amount": -5, "year": 2027, "month": 1, "category": None}])
        rows = {(line.section, line.category): line.amount for line in wb.repo.expenses(2027).lines if line.month == 1 and line.amount}
    finally:
        formula.TODAY_OVERRIDE = None
    assert backups(wb) == n + 1
    assert rows[("temporaria", "Sem categoria")] == 5


def test_a_statement_describes_the_incomes_already_there_before_adding_others(wb):
    """The descriptions point at items by index, and an addition drops an empty item before them: written after it,
    the description of the 10 € already there would go to the 10 € just added."""
    def edit(doc, ctx):
        sheet, row, col = ops._other_cell(ctx, 2026, 11)
        ops._write_items(doc, sheet, row, col, [{"expr": "0"}, {"expr": "10", "note": "a"}])
        return {}
    ops._commit(wb.path, edit)
    wb.apply_statement([], income={
        "notes": [{"year": 2026, "month": 11, "index": 1, "expected": 10, "note": "descrita", "date": "2026-11-04"}],
        "add": [{"year": 2026, "month": 11, "amount": 10, "note": "nova", "date": "2026-11-05"}]})
    month = next(h for h in wb.repo.income(2026).household if h.month == 11)
    assert [(i["date"], i["description"]) for i in month.items if i["amount"]] == [("2026-11-04", "descrita"), ("2026-11-05", "nova")]


@pytest.mark.parametrize(("day", "to"), [("2026-12-31", (2027, 1)), ("2027-01-01", (2026, 12)), ("2026-10-15", (2026, 11))])
def test_a_movement_recorded_in_the_month_next_to_its_own_is_not_offered_again(wb, day, to):
    """#327: it was still «Por registar» after the save, selected, so a second click recorded it twice."""
    year, month = int(day[:4]), int(day[5:7])
    tx = {"date": day, "description": "LOJA NOVA DE EXEMPLO", "amount": -871.37, "year": year, "month": month}
    parsed = {"transactions": [tx], "period": [day, day], "assigned_period": {"year": year, "month": month}}
    formula.TODAY_OVERRIDE = date.fromisoformat(day)
    try:
        assert wb.reconcile_statement(parsed)["transactions"][0]["status"] == "em_falta"
        wb.apply_statement([tx | {"year": to[0], "month": to[1], "category": None}])
        row = wb.reconcile_statement(parsed)["transactions"][0]
    finally:
        formula.TODAY_OVERRIDE = None
    assert (row["status"], row["match"]["year"], row["match"]["month"], row["match"]["date"]) == ("registada", *to, day)


def test_category_rename_carries_colour_and_rules(wb):
    wb.set_color("categories", "Supermercados", "#AA0000")
    wb.apply_statement([{"date": "2026-12-02", "description": "PINGO DOCE", "amount": -1,
                         "year": 2026, "month": 12, "category": "Supermercados"}])
    n = backups(wb)
    wb.rename_category("Supermercados", "Mercearia")
    s = wb.settings()
    assert s["colors"]["categories"] == {"Mercearia": "#aa0000"}
    assert {v["category"] for v in s["import_rules"].values()} == {"Mercearia"}
    assert backups(wb) == n + 1


def test_person_rename_and_removal_follow_settings(wb):
    wb.set_color("people", "Bruno", "#00aa00")
    wb.rename_person("Bruno", "Carla")
    assert wb.settings()["colors"]["people"] == {"Carla": "#00aa00"}
    wb.remove_person("Carla")
    forget(wb.path)
    assert wb.settings()["colors"]["people"] == {}


@pytest.mark.parametrize("coloured", [True, False])
def test_person_removal_is_one_save_and_one_undo(wb, coloured):
    """#137 (F1.6): removing a person (a structural change) and dropping their colour is one action: one backup,
    and one Desfazer brings back both the person and the colour."""
    if coloured:
        wb.set_color("people", "Bruno", "#00aa00")
    before = wb.repo.people()
    colors = wb.settings().get("colors", {}).get("people", {})
    n = backups(wb)
    r = wb.remove_person("Bruno")
    assert r["removed"] == "Bruno" and r["backup"]
    assert backups(wb) == n + 1
    forget(wb.path)
    assert wb.repo.people() == [p for p in before if p != "Bruno"]
    assert "Bruno" not in wb.settings().get("colors", {}).get("people", {})
    wb.undo()
    forget(wb.path)
    assert wb.repo.people() == before
    assert wb.settings().get("colors", {}).get("people", {}) == colors


def test_person_removal_drops_the_colour_of_the_stored_name(wb):
    """#137: the person is found ignoring case and accents, so the colour dropped is the one of the stored name."""
    wb.set_color("people", "Bruno", "#00aa00")
    assert wb.remove_person("bruno")["removed"] == "Bruno"
    forget(wb.path)
    assert "Bruno" not in wb.settings().get("colors", {}).get("people", {})


def test_person_removal_failing_on_the_colour_leaves_the_file_as_it_was(wb, monkeypatch):
    """#137: if dropping the colour fails, the structural change is rolled back too: the file, the backups and the
    redo history are as they were, and the app still reads the person and the colour."""
    wb.set_color("people", "Bruno", "#00aa00")
    wb.set_color("people", "Ana", "#0000aa")
    wb.undo()  # one step to redo, which a failed action must not clear
    data = wb.path.read_bytes()
    n, redo = backups(wb), storage.list_redo(wb.path)
    assert redo

    def boom(*a, **k):
        raise RuntimeError("settings write failed")

    monkeypatch.setattr(app_settings, "write", boom)
    with pytest.raises(RuntimeError):
        wb.remove_person("Bruno")
    monkeypatch.undo()
    assert wb.path.read_bytes() == data and backups(wb) == n
    assert storage.list_redo(wb.path) == redo
    assert "Bruno" in wb.repo.people() and wb.settings()["colors"]["people"]["Bruno"] == "#00aa00"


def test_timeline_and_goals(wb):
    tl = wb.timeline()
    assert tl["rows"] and not any(r["extrapolated"] for r in tl["rows"])
    wb.set_projection({"until": 2030, "income_growth": 0, "expense_growth": 0, "return_savings": 0, "return_investments": 0})
    assert wb.timeline()["rows"][-1]["year"] == 2030
    assert wb.goals() == {"goals": []}
