"""worker_api.boot(): the browser's single-folder mode (data.xlsx + backups/ in one folder)."""
import json
import os
import shutil

import pytest

from tests.fixture_workbook import shared_path


@pytest.fixture
def isolated(tmp_path, monkeypatch):
    """The harness registry must never be used in folder mode: point it at paths that must
    stay untouched, and undo the boot afterwards so other tests get the harness store."""
    from app import api
    seed = tmp_path / "seed.xlsx"
    shutil.copy2(shared_path(), seed)
    monkeypatch.setenv("WORKSPACES_DIR", str(tmp_path / "registry"))
    monkeypatch.setenv("SEED_XLSX", str(seed))
    monkeypatch.setattr(api, "_folder", None)
    api.store.cache_clear()
    yield tmp_path
    api.store.cache_clear()


def _folder(root, with_data=True):
    folder = root / "pasta-real"
    folder.mkdir()
    if with_data:
        shutil.copy2(shared_path(), folder / "data.xlsx")
    return folder


def _files(root):
    return sorted(str(p.relative_to(root)) for p in root.rglob("*") if p.is_file())


def test_boot_serves_the_folder_and_writes_only_inside_it(isolated):
    from app import worker_api
    folder = _folder(isolated)
    before_outside = [f for f in _files(isolated) if not f.startswith("pasta-real")]

    assert worker_api.boot(str(folder), "Casa") == {"ws_id": "pasta", "name": "Casa"}
    listed = json.loads(worker_api.handle("GET", "/api/workspaces")["body"])["workspaces"]
    assert [w["id"] for w in listed] == ["pasta"] and listed[0]["name"] == "Casa"
    meta = worker_api.handle("GET", "/api/w/pasta/meta")
    assert meta["status"] == 200 and 2026 in json.loads(meta["body"])["years"]

    added = worker_api.handle("POST", "/api/w/pasta/expenses",
                              body=json.dumps({"year": 2026, "month": 12, "category": "Farmácia", "amount": 8.75}))
    assert added["status"] == 200, added
    assert len(list((folder / "backups").glob("data-*.xlsx"))) == 1
    assert worker_api.handle("POST", "/api/w/pasta/undo")["status"] == 200
    assert len(list((folder / "backups" / "redo").glob("data-*.xlsx"))) == 1

    # nothing outside the folder: no registry, no seeded workspace
    assert not (isolated / "registry").exists()
    assert [f for f in _files(isolated) if not f.startswith("pasta-real")] == before_outside
    down = worker_api.handle("GET", "/api/workspaces/pasta/file")
    assert down["status"] == 200 and down["file"]["name"] == "Casa.xlsx"


def test_boot_name_defaults_to_the_folder_name(isolated):
    from app import worker_api
    assert worker_api.boot(str(_folder(isolated)))["name"] == "pasta-real"


def test_boot_answers_folder_empty_and_file_invalid(isolated):
    from app import worker_api
    folder = _folder(isolated, with_data=False)
    assert worker_api.boot(str(folder))["code"] == "folder_empty"
    assert worker_api.boot(str(isolated / "nao-existe"))["code"] == "folder_empty"
    (folder / "data.xlsx").write_bytes(b"not a zip")
    bad = worker_api.boot(str(folder))
    assert bad["code"] == "file_invalid" and set(bad) == {"code", "detail", "reason", "params"}
    assert bad["reason"] == "not_xlsx"  # what the person is told is not the same for a damaged file (#362)
    assert bad["params"] == {"copies": 0, "copy": None}  # what there is to go back to (test_open_copy.py)
    # nothing was pinned: the harness store is still in use
    from app import api
    assert api._folder is None
    assert not (folder / "backups").exists()


def test_folder_mode_rejects_other_ids_and_registry_changes(isolated):
    from app import worker_api
    worker_api.boot(str(_folder(isolated)))
    assert worker_api.handle("GET", "/api/w/outra/meta")["status"] == 404
    assert worker_api.handle("DELETE", "/api/workspaces/pasta")["status"] == 400
    created = worker_api.handle("POST", "/api/workspaces", fields={"name": "X"},
                                files={"file": {"name": "x.xlsx", "type": "", "bytes": shared_path().read_bytes()}})
    assert created["status"] == 400
    assert not (isolated / "registry").exists()


def test_boot_again_drops_cached_grids_of_a_replaced_file(isolated):
    """The worker may replace data.xlsx from the real folder (changed in Excel) and boot again;
    a file system with coarse timestamps can give the new file the old mtime."""
    from app import workbook_cache, worker_api
    folder = _folder(isolated)
    path = folder / "data.xlsx"
    worker_api.boot(str(folder))
    assert worker_api.handle("GET", "/api/w/pasta/meta")["status"] == 200
    workbook_cache.workbook_grids(path)
    key = str(path.resolve())
    assert key in workbook_cache._cache
    stat = path.stat()
    shutil.copy2(shared_path(), path)
    os.utime(path, (stat.st_atime, stat.st_mtime))
    worker_api.boot(str(folder))
    assert key not in workbook_cache._cache


@pytest.mark.parametrize("which", ["old", "newer"])
def test_boot_refuses_a_workbook_of_another_format(isolated, which):
    """ADR-0007: the folder's data.xlsx must be the current format. An old one (no version) or one written by a newer
    app is refused at boot with its code, and nothing is written (the app never converts)."""
    import json as _json
    from app import app_settings, worker_api
    from app import workbook_ops as ops
    from tests.fixture_workbook import shared_old_path

    folder = _folder(isolated, with_data=False)
    if which == "old":
        shutil.copy2(shared_old_path(), folder / "data.xlsx")
    else:
        shutil.copy2(shared_path(), folder / "data.xlsx")
        ops._commit(folder / "data.xlsx", lambda doc, ctx: doc.set_value(app_settings.SHEET, "B2", _json.dumps(99)) or {},
                    make_backup=False)
    before = _files(isolated)
    raw = (folder / "data.xlsx").read_bytes()
    r = worker_api.boot(str(folder), "Casa")
    assert r["code"] == ("file_old_format" if which == "old" else "file_newer_format") and "ws_id" not in r
    assert _files(isolated) == before and (folder / "data.xlsx").read_bytes() == raw
