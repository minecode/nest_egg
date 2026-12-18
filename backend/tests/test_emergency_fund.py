"""The emergency fund in '_app' (#182, ADR-0006 decision 2): one fund, one commit per action."""
import shutil
from datetime import date

import pytest

from app import accounts as acc
from app import app_settings, emergency_fund, formula, storage
from app import workbook_ops as ops
from app.engine import OpError, Workbook
from app.workbook_cache import forget, workbook_grids

from tests.fixture_workbook import shared_path

MONTHS6_SAVINGS = {"target": {"kind": "months", "value": 6}, "source": {"kind": "savings"}}


@pytest.fixture
def wb(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    return Workbook(path, today=date(2026, 12, 3))


@pytest.fixture
def wb_accounts(wb):
    acc.enable_accounts(wb.path)
    return wb


def backups(wb):
    return len(storage.list_backups(wb.path))


def raw(wb):
    """The '_app' settings parsed back from the file itself, not from the cache."""
    forget(wb.path)
    return app_settings.read(workbook_grids(wb.path)[0])


def savings_account(wb):
    data = acc.read_accounts(wb.values())
    return next(a["name"] for a in data["accounts"] if a["bucket"] == "Poupança")


# ------------------------------------------------------------------ the shape

@pytest.mark.parametrize("value, expected", [
    (MONTHS6_SAVINGS, MONTHS6_SAVINGS),
    ({"target": {"kind": "months", "value": 6.0}, "source": {"kind": "available"}},
     {"target": {"kind": "months", "value": 6}, "source": {"kind": "available"}}),
    ({"target": {"kind": "amount", "value": 9000.004}, "source": {"kind": "account", "name": "  Conta  "}},
     {"target": {"kind": "amount", "value": 9000.0}, "source": {"kind": "account", "name": "Conta"}}),
    ({"target": {"kind": "amount", "value": 1}, "source": {"kind": "investments", "extra": 1}, "later": True},
     {"target": {"kind": "amount", "value": 1.0}, "source": {"kind": "investments"}}),
])
def test_clean_keeps_a_well_formed_fund(value, expected):
    assert emergency_fund.clean(value) == expected


@pytest.mark.parametrize("value", [
    None, [], "x", {}, {"target": {"kind": "months", "value": 6}},
    {"target": {"kind": "months", "value": 0}, "source": {"kind": "available"}},
    {"target": {"kind": "months", "value": 61}, "source": {"kind": "available"}},
    {"target": {"kind": "months", "value": 2.5}, "source": {"kind": "available"}},
    {"target": {"kind": "amount", "value": -5}, "source": {"kind": "available"}},
    {"target": {"kind": "amount", "value": float("nan")}, "source": {"kind": "available"}},
    {"target": {"kind": "amount", "value": float("inf")}, "source": {"kind": "available"}},
    {"target": {"kind": "amount", "value": True}, "source": {"kind": "available"}},
    {"target": {"kind": "amount", "value": "9000"}, "source": {"kind": "available"}},
    {"target": {"kind": "years", "value": 1}, "source": {"kind": "available"}},
    {"target": {"kind": "amount", "value": 10}, "source": {"kind": "bank"}},
    {"target": {"kind": "amount", "value": 10}, "source": {"kind": "account"}},
    {"target": {"kind": "amount", "value": 10}, "source": {"kind": "account", "name": "  "}},
    # a huge integer edited by hand: no OverflowError, just «no fund» (#182 review)
    {"target": {"kind": "amount", "value": int("1" * 400)}, "source": {"kind": "available"}},
    {"target": {"kind": "months", "value": int("1" * 400)}, "source": {"kind": "available"}},
])
def test_clean_refuses_anything_else(value):
    assert emergency_fund.clean(value) is None


# ------------------------------------------------------------------ set, edit, remove, Desfazer

def test_old_workbook_without_the_key_has_no_fund(wb):
    assert not app_settings.present(wb.values())  # the synthetic workbook has no '_app' at all
    assert wb.emergency_fund() == {"fund": None, "missing": False}
    assert not app_settings.present(wb.values())  # reading never writes


def test_set_edit_remove_each_one_commit_and_undo(wb):
    n = backups(wb)
    r = wb.set_emergency_fund(MONTHS6_SAVINGS)
    assert r["fund"] == MONTHS6_SAVINGS and r["backup"] and backups(wb) == n + 1
    assert raw(wb)["emergency_fund"] == MONTHS6_SAVINGS
    edited = {"target": {"kind": "amount", "value": 9000}, "source": {"kind": "available"}}
    wb.set_emergency_fund(edited)
    assert backups(wb) == n + 2
    assert wb.emergency_fund() == {"fund": {"target": {"kind": "amount", "value": 9000.0}, "source": {"kind": "available"}}, "missing": False}
    r = wb.remove_emergency_fund()
    assert r["fund"] is None and backups(wb) == n + 3
    assert "emergency_fund" not in raw(wb)
    wb.undo()  # back to the edit
    assert wb.emergency_fund()["fund"]["target"] == {"kind": "amount", "value": 9000.0}
    wb.undo()  # back to the first fund
    assert wb.emergency_fund()["fund"] == MONTHS6_SAVINGS
    wb.undo()  # back to no fund
    assert wb.emergency_fund()["fund"] is None
    wb.redo()
    assert wb.emergency_fund()["fund"] == MONTHS6_SAVINGS


def test_remove_without_a_fund_writes_nothing(wb):
    n = backups(wb)
    with pytest.raises(OpError) as e:
        wb.remove_emergency_fund()
    assert e.value.code == "not_found" and backups(wb) == n


@pytest.mark.parametrize("bad", [
    {"target": {"kind": "months", "value": 61}, "source": {"kind": "savings"}},
    {"target": {"kind": "months", "value": 1.5}, "source": {"kind": "savings"}},
    {"target": {"kind": "amount", "value": 0}, "source": {"kind": "savings"}},
    {"target": {"kind": "amount", "value": 10}, "source": {"kind": "account"}},
])
def test_invalid_funds_are_refused_without_values_in_detail(wb, bad):
    n = backups(wb)
    with pytest.raises(OpError) as e:
        wb.set_emergency_fund(bad)
    assert e.value.code == "validation" and backups(wb) == n
    assert str(bad["target"]["value"]) not in str(e.value).replace("60", "")


def test_unknown_keys_of_app_are_preserved(wb):
    with ops.transaction(wb.path) as tx:  # a key a newer version wrote
        app_settings.edit_settings(tx.doc, tx.ctx, {})
        tx.doc.set_value(app_settings.SHEET, "A2", "from_the_future")
        tx.doc.set_value(app_settings.SHEET, "B2", '{"x":1}')
    app_settings.write(wb.path, colors={"people": {"Ana": "#2563eb"}})
    wb.set_emergency_fund(MONTHS6_SAVINGS)
    wb.remove_emergency_fund()
    s = raw(wb)
    assert s["from_the_future"] == {"x": 1} and s["colors"] == {"people": {"Ana": "#2563eb"}}
    assert "emergency_fund" not in s


def test_hand_edited_fund_reads_as_no_fund(wb):
    wb.set_emergency_fund(MONTHS6_SAVINGS)
    grid = workbook_grids(wb.path)[0][app_settings.SHEET]
    row = next(i for i, r in enumerate(grid, 1) if r and r[0] == "emergency_fund")
    with ops.transaction(wb.path) as tx:
        tx.doc.set_value(app_settings.SHEET, f"B{row}", '{"target":{"kind":"months","value":600},"source":{"kind":"savings"}}')
    assert wb.emergency_fund() == {"fund": None, "missing": False}


# ------------------------------------------------------------------ accounts

def test_account_source_must_exist(wb, wb_accounts):
    name = savings_account(wb)
    r = wb.set_emergency_fund({"target": {"kind": "amount", "value": 5000}, "source": {"kind": "account", "name": name.upper()}})
    assert r["fund"]["source"] == {"kind": "account", "name": name}  # as the sheet spells it
    n = backups(wb)
    with pytest.raises(OpError) as e:
        wb.set_emergency_fund({"target": {"kind": "amount", "value": 5000}, "source": {"kind": "account", "name": "Conta inventada"}})
    assert e.value.code == "not_found" and backups(wb) == n


def test_account_source_needs_the_accounts_sheet(wb):
    with pytest.raises(OpError) as e:
        wb.set_emergency_fund({"target": {"kind": "amount", "value": 5000}, "source": {"kind": "account", "name": "Poupança"}})
    assert e.value.code == "not_found"


def test_account_in_other_accounts_is_not_a_source(wb_accounts):
    wb = wb_accounts
    wb_add = acc.add_account(wb.path, name="Conta corrente", type="Conta à ordem")
    assert wb_add["backup"]
    with pytest.raises(OpError):
        wb.set_emergency_fund({"target": {"kind": "amount", "value": 100}, "source": {"kind": "account", "name": "Conta corrente"}})


def test_renaming_the_account_follows_in_the_same_commit(wb_accounts):
    wb = wb_accounts
    name = savings_account(wb)
    wb.set_emergency_fund({"target": {"kind": "months", "value": 3}, "source": {"kind": "account", "name": name}})
    wb.set_color("accounts", name, "#123456")
    n = backups(wb)
    wb.update_account(old=name, name="Reserva")
    assert backups(wb) == n + 1  # account, colour and fund: one save, one Desfazer
    assert wb.emergency_fund() == {"fund": {"target": {"kind": "months", "value": 3}, "source": {"kind": "account", "name": "Reserva"}}, "missing": False}
    assert wb.settings()["colors"]["accounts"] == {"Reserva": "#123456"}
    wb.undo()
    assert wb.emergency_fund()["fund"]["source"]["name"] == name
    assert acc.read_accounts(wb.values())["accounts"] and savings_account(wb) == name


def test_renaming_another_account_leaves_the_fund_alone(wb_accounts):
    wb = wb_accounts
    wb.set_emergency_fund(MONTHS6_SAVINGS)
    wb.update_account(old="XTB", name="Corretora")
    assert raw(wb)["emergency_fund"] == MONTHS6_SAVINGS


def test_deleting_the_account_leaves_the_source_missing(wb_accounts):
    wb = wb_accounts
    name = savings_account(wb)
    fund = {"target": {"kind": "amount", "value": 5000.0}, "source": {"kind": "account", "name": name}}
    wb.set_emergency_fund(fund)
    acc.delete_account(wb.path, name=name)
    assert wb.emergency_fund() == {"fund": fund, "missing": True}
    r = wb.set_emergency_fund({**fund, "source": {"kind": "investments"}})  # the user picks another source
    assert r["missing"] is False and wb.emergency_fund()["missing"] is False


# ------------------------------------------------------------------ the year turn

@pytest.mark.parametrize("before, after", [(date(2026, 12, 31), date(2027, 1, 1)), (date(2027, 12, 31), date(2028, 1, 1))])
def test_fund_survives_the_year_turn(tmp_path, before, after):
    """The fund has no dates: setting it on 31 Dec and reading it on 1 Jan (also into a year the
    workbook does not have yet) gives the same fund, and the recalculation of the save keeps the
    Sumário's numbers."""
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    formula.TODAY_OVERRIDE = before
    try:
        old = Workbook(path, today=before)
        totals = old.timeline()["rows"]
        old.set_emergency_fund(MONTHS6_SAVINGS)
        assert old.timeline()["rows"] == totals
    finally:
        formula.TODAY_OVERRIDE = None
    formula.TODAY_OVERRIDE = after
    try:
        new = Workbook(path, today=after)
        assert new.emergency_fund() == {"fund": MONTHS6_SAVINGS, "missing": False}
    finally:
        formula.TODAY_OVERRIDE = None
