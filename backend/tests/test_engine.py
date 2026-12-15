"""The engine service layer (app/engine.py) without FastAPI: what the browser runtime will call."""
import shutil
from datetime import date

import pytest

from app import irs, storage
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


def test_salary_with_new_situation_and_profile_is_one_save(wb):
    n = backups(wb)
    r = wb.set_salary({"year": 2026, "month": 11, "person_index": 0, "mode": "bruto", "gross": 3000,
                       "situacao": "nao_casado", "dependentes": 1, "profile_person": "Ana", "duodecimos": True})
    assert r["situation_changed"] and r["backup"] and backups(wb) == n + 1
    assert [(e["year"], e["month"], e["dependentes"]) for e in wb.situations()] == [(2026, 11, 1)]
    assert wb.settings()["irs_profiles"]["Ana"]["dependentes"] == 1
    wb.undo()
    assert wb.situations() == [] and wb.settings() == {}


def test_statement_apply_learns_rules_in_the_same_save(wb):
    n = backups(wb)
    wb.apply_statement([{"date": "2026-12-02", "description": "PINGO DOCE LISBOA", "amount": -12.3,
                         "year": 2026, "month": 12, "category": "Supermercados"}])
    assert backups(wb) == n + 1
    assert any(v["category"] == "Supermercados" for v in wb.settings()["import_rules"].values())


def test_statement_income_needs_something(wb):
    with pytest.raises(OpError):
        wb.statement_income([], [])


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


def test_irs_period_crud(wb):
    official = next(iter(irs.load_tables()))
    pid = wb.add_irs_period(name="Ajuste", effective_from="2026-09-01", copy_from=official)["id"]
    assert wb.periods()[pid]["custom"]
    wb.update_irs_period(pid, name="Ajuste 2", effective_from="2026-09-01", factor=0.9)
    assert wb.custom_periods()[pid]["name"] == "Ajuste 2"
    with pytest.raises(OpError):
        wb.update_irs_period(pid, name="x", effective_from="2026-09-01", tables={"I": {"brackets": [{"ate": 100, "taxa": 0.1}]}})
    with pytest.raises(LookupError):
        wb.update_irs_period("nope", name="x", effective_from="2026-01-01")
    wb.delete_irs_period(pid)
    assert pid not in wb.custom_periods()


def test_legacy_settings_are_copied_in_once(wb):
    legacy = Workbook(wb.path, legacy_settings={"colors": {"people": {"Ana": "#123456"}}, "unknown": 1})
    assert legacy.settings() == {"colors": {"people": {"Ana": "#123456"}}}
    n = backups(wb)
    assert legacy.settings() == {"colors": {"people": {"Ana": "#123456"}}}
    assert backups(wb) == n  # the second read writes nothing


def test_timeline_and_goals(wb):
    tl = wb.timeline()
    assert tl["rows"] and not any(r["extrapolated"] for r in tl["rows"])
    wb.set_projection({"until": 2030, "income_growth": 0, "expense_growth": 0, "return_savings": 0, "return_investments": 0})
    assert wb.timeline()["rows"][-1]["year"] == 2030
    assert wb.goals() == {"goals": []}
