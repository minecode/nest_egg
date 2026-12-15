"""Settings inside the workbook's hidden '_app' sheet (roadmap P0-5)."""
import json
import shutil
import zipfile

import pytest

from app import app_settings, storage
from app import workbook_ops as ops
from app.workbook_cache import forget, workbook_grids

from tests.fixture_workbook import shared_path


@pytest.fixture
def book(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    return path


def settings(path, fresh=False):
    if fresh:
        forget(path)
    return app_settings.read(workbook_grids(path)[0])


def test_round_trip_survives_reopen_and_sheet_is_hidden(book):
    assert not app_settings.present(workbook_grids(book)[0])
    app_settings.write(book, colors={"people": {"Ana": "#2563eb"}}, import_rules={"pingo doce": {"category": "Supermercados"}})
    expected = {"colors": {"people": {"Ana": "#2563eb"}}, "import_rules": {"pingo doce": {"category": "Supermercados"}}}
    assert settings(book) == expected
    assert settings(book, fresh=True) == expected  # parsed back from the file, not only the cache
    wb = zipfile.ZipFile(book).read("xl/workbook.xml").decode()
    assert 'state="hidden" name="_app"' in wb


def test_update_and_delete_keep_other_keys(book):
    app_settings.write(book, colors={"people": {"Ana": "#2563eb"}}, projection={"until": 2040})
    app_settings.write(book, projection={"until": 2050})
    app_settings.write(book, colors=None)
    assert settings(book, fresh=True) == {"projection": {"until": 2050}}


def test_long_values_span_cells_and_shrink(book):
    big = {f"merchant {i}": {"category": "Supermercados" * 3} for i in range(2000)}
    assert len(json.dumps(big)) > 2 * app_settings.CHUNK
    app_settings.write(book, import_rules=big)
    assert settings(book, fresh=True)["import_rules"] == big
    app_settings.write(book, import_rules={"a": {"category": "B"}})
    assert settings(book, fresh=True)["import_rules"] == {"a": {"category": "B"}}
    row = workbook_grids(book)[0][app_settings.SHEET][1]
    assert all(v in (None, "") for v in row[2:])  # continuation cells cleared


def test_values_from_the_file_are_checked(book):
    app_settings.write(book, colors={"people": {"Ana": "#2563eb", "Bruno": "red;background:url(x)"}, "bad": "x"})
    with ops.transaction(book) as tx:  # a hand-edited cell with broken JSON
        tx.doc.set_value(app_settings.SHEET, "A3", "projection")
        tx.doc.set_value(app_settings.SHEET, "B3", "{not json")
    s = settings(book, fresh=True)
    assert s == {"colors": {"people": {"Ana": "#2563eb"}}}


def test_unknown_key_refused(book):
    with pytest.raises(ops.OpError):
        app_settings.write(book, whatever=1)


def test_settings_join_the_action_and_undo_with_it(book):
    n = len(storage.list_backups(book))
    with ops.transaction(book):
        ops.set_event(book, year=2026, month=12, text="Natal")
        app_settings.write(book, income_rules={"cashback": "Cashback"})
        app_settings.write(book, income_rules={"cashback": "Reembolsos"})  # same key twice: one row
    assert len(storage.list_backups(book)) == n + 1
    assert settings(book, fresh=True) == {"income_rules": {"cashback": "Reembolsos"}}
    assert len(workbook_grids(book)[0][app_settings.SHEET]) == 2
    ops.undo(book)
    assert settings(book) == {}
