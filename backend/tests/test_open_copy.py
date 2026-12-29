"""«Abrir a cópia mais recente» (#322): the data file cannot be read, and the newest backup that opens takes its place.
The damaged file is kept in backups/danificados/ and nothing goes back to it."""
import json
import shutil
import zipfile

import pytest

from app import storage, worker_api, workbook_ops
from tests.fixture_workbook import build_old, shared_path, spoil

BAD = b"PK\x03\x04 cut short"


@pytest.fixture
def folder(tmp_path, monkeypatch):
    """A folder with three saves: three copies, oldest first in _copies(), then a data file that is damaged."""
    from app import api
    monkeypatch.setattr(api, "_folder", None)
    api.store.cache_clear()
    home = tmp_path / "pasta"
    home.mkdir()
    shutil.copy2(shared_path(), home / "data.xlsx")
    assert "ws_id" in worker_api.boot(str(home), "Casa")
    for amount in (1.25, 2.25, 3.25):
        _add(amount)
    (home / "data.xlsx").write_bytes(BAD)
    yield home
    api.store.cache_clear()


def _add(amount):
    out = worker_api.handle("POST", "/api/w/pasta/expenses",
                            body=json.dumps({"year": 2026, "month": 12, "category": "Farmácia", "amount": amount}))
    assert out["status"] == 200, out


def _undo(step="undo"):
    return worker_api.handle("POST", f"/api/w/pasta/{step}")


def _copies(home):
    return storage.list_backups(home / "data.xlsx")


def _all(home):
    return {str(p.relative_to(home)): p.read_bytes() for p in home.rglob("*") if p.is_file()}


def _damaged(home):
    return sorted((home / "backups" / "danificados").iterdir())


def _offer(home):
    out = worker_api.boot(str(home), "Casa")
    assert out["code"] == "file_invalid"
    return out["params"]


def test_boot_says_how_many_copies_there_are_and_which_one_opens(folder):
    before = _all(folder)
    newest = _copies(folder)[-1]
    stamp = newest.stem.removeprefix("data-")
    at = f"{stamp[:4]}-{stamp[4:6]}-{stamp[6:8]}T{stamp[9:11]}:{stamp[11:13]}:{stamp[13:15]}"
    assert _offer(folder) == {"copies": 3, "copy": {"name": newest.name, "at": at, "skipped": 0}}
    assert _all(folder) == before  # asking writes nothing


def test_the_newest_copy_takes_the_place_of_the_damaged_file_which_is_kept(folder):
    copies = {p.name: p.read_bytes() for p in _copies(folder)}
    offer = _offer(folder)["copy"]["name"]
    assert worker_api.open_copy(str(folder), offer, "Casa") == {"ws_id": "pasta", "name": "Casa"}

    assert (folder / "data.xlsx").read_bytes() == copies[offer]
    [kept] = _damaged(folder)
    assert kept.read_bytes() == BAD and storage._stamp(kept.name, storage._named(folder / "data.xlsx"))
    assert {p.name: p.read_bytes() for p in _copies(folder)} == copies  # every copy stays, also the one opened
    assert worker_api.handle("GET", "/api/w/pasta/meta")["status"] == 200


def test_desfazer_goes_back_to_the_copy_before_and_never_to_the_damaged_file(folder):
    """Owner decision, 2026-12-28."""
    path = folder / "data.xlsx"
    oldest, middle, newest = [p.read_bytes() for p in _copies(folder)]
    worker_api.open_copy(str(folder), _offer(folder)["copy"]["name"], "Casa")

    assert _undo()["status"] == 200 and path.read_bytes() == middle
    assert _undo()["status"] == 200 and path.read_bytes() == oldest
    assert _undo()["status"] == 400
    assert _undo("redo")["status"] == 200 and path.read_bytes() == middle
    assert _undo("redo")["status"] == 200 and path.read_bytes() == newest
    assert _undo("redo")["status"] == 400  # there is nothing after it: the damaged file is no step
    assert [p.read_bytes() for p in _damaged(folder)] == [BAD]


def test_with_one_copy_there_is_nothing_to_undo_until_the_next_change(folder):
    path = folder / "data.xlsx"
    for p in _copies(folder)[:-1]:
        p.unlink()
    only = _copies(folder)[0].read_bytes()
    worker_api.open_copy(str(folder), _offer(folder)["copy"]["name"], "Casa")
    out = _undo()
    assert out["status"] == 400 and json.loads(out["body"])["code"] == "nothing_to_undo"
    assert path.read_bytes() == only and [p.read_bytes() for p in _copies(folder)] == [only]  # still in the folder
    _add(4.25)
    assert _undo()["status"] == 200 and path.read_bytes() == only


def test_the_rotation_and_a_new_start_leave_the_damaged_file_alone(folder, monkeypatch):
    path = folder / "data.xlsx"
    worker_api.open_copy(str(folder), _offer(folder)["copy"]["name"], "Casa")
    monkeypatch.setattr(storage, "KEEP_BACKUPS", 2)
    for amount in (5.25, 6.25, 7.25):
        _add(amount)
    assert len(_copies(folder)) == 2
    storage.set_aside(path)
    assert _copies(folder) == [] and [p.read_bytes() for p in _damaged(folder)] == [BAD]


def test_a_new_start_sets_aside_the_copies_that_do_not_open_too(folder):
    """Repaired later, one left in backups/ would join the new file's history, and Desfazer would bring the old one."""
    _, middle, newest = _copies(folder)
    _damage(newest)
    worker_api.open_copy(str(folder), middle.name, "Casa")
    assert storage.set_aside(folder / "data.xlsx") == 3
    assert not list((folder / "backups").glob("*.xlsx"))


def _damage(copy):
    copy.write_bytes(copy.read_bytes()[:-400])


def test_a_damaged_newest_copy_is_skipped_and_does_not_stop_desfazer(folder):
    """It stays where it was. It was made after the copy that is open, so no change is undone with it: «skipped» is 0."""
    path = folder / "data.xlsx"
    oldest, middle, newest = _copies(folder)
    _damage(newest)
    cut, opened, before = newest.read_bytes(), middle.read_bytes(), oldest.read_bytes()
    offer = _offer(folder)
    assert (offer["copies"], offer["copy"]["name"], offer["copy"]["skipped"]) == (3, middle.name, 1)

    assert "ws_id" in worker_api.open_copy(str(folder), middle.name, "Casa")
    assert path.read_bytes() == opened and _copies(folder) == [oldest, middle, newest]
    assert [p.read_bytes() for p in _damaged(folder)] == [BAD]
    assert "ws_id" in worker_api.boot(str(folder), "Casa")  # another visit
    _add(4.25)
    for expected in (opened, before):
        out = _undo()
        assert out["status"] == 200 and json.loads(out["body"])["skipped"] == 0
        assert path.read_bytes() == expected
    out = _undo()
    assert out["status"] == 400 and json.loads(out["body"])["code"] == "nothing_to_undo"
    assert newest.read_bytes() == cut


def test_the_copy_before_the_one_opened_is_damaged_too(folder):
    """Desfazer goes to the next whole one, and says that it passed one (#362)."""
    path = folder / "data.xlsx"
    oldest, middle, newest = _copies(folder)
    _damage(middle)
    before = oldest.read_bytes()
    worker_api.open_copy(str(folder), _offer(folder)["copy"]["name"], "Casa")
    out = _undo()
    assert out["status"] == 200 and json.loads(out["body"]) == {"restored": oldest.name, "skipped": 1}
    assert path.read_bytes() == before and middle in _copies(folder)


@pytest.mark.parametrize("other", ["old format", "not a workbook"])
def test_a_newer_copy_that_is_whole_but_not_ours_does_not_stop_desfazer(folder, other):
    """It was passed to open the one before it, so the first Desfazer goes to the copy before that one."""
    path = folder / "data.xlsx"
    oldest, middle, newest = _copies(folder)
    if other == "old format":
        build_old(newest)
    else:
        with zipfile.ZipFile(newest, "w") as z:
            z.writestr("notas.txt", "x")
    opened, before = middle.read_bytes(), oldest.read_bytes()
    assert "ws_id" in worker_api.open_copy(str(folder), middle.name, "Casa")
    _add(4.25)
    for expected in (opened, before):
        assert _undo()["status"] == 200 and path.read_bytes() == expected
    out = _undo()
    assert out["status"] == 400 and json.loads(out["body"])["code"] == "nothing_to_undo"
    assert newest.exists()


@pytest.mark.parametrize("part", ["xl/worksheets/sheet3.xml", "xl/charts/chart1.xml"])
def test_a_data_file_with_one_damaged_part_is_not_opened_and_a_copy_is_offered(folder, part):
    """#362: it would open, fail on the page that reads that part, and refuse every save."""
    path, newest = folder / "data.xlsx", _copies(folder)[-1]
    shutil.copy2(newest, path)
    assert "ws_id" in worker_api.boot(str(folder), "Casa")
    spoil(path, part)
    bad = path.read_bytes()
    out = worker_api.boot(str(folder), "Casa")
    assert (out["code"], out["reason"], out["params"]["copy"]["name"]) == ("file_invalid", "damaged", newest.name)
    assert "ws_id" in worker_api.open_copy(str(folder), newest.name, "Casa")
    assert path.read_bytes() == newest.read_bytes() and [p.read_bytes() for p in _damaged(folder)] == [bad]


def test_a_copy_with_one_damaged_part_or_in_another_format_is_never_put_in_place(folder):
    """Whole as a list of parts, but one of them does not read back (#74); and a copy from before the conversion."""
    oldest, middle, newest = _copies(folder)
    raw = bytearray(newest.read_bytes())
    at = raw.index(b"xl/worksheets/sheet1.xml") + 200
    raw[at:at + 40] = b"\0" * 40
    newest.write_bytes(raw)
    build_old(middle)
    offer = _offer(folder)["copy"]
    assert (offer["name"], offer["skipped"]) == (oldest.name, 2)


def test_no_copy_opens_or_there_is_none(folder):
    for p in _copies(folder):
        _damage(p)
    before = _all(folder)
    names = [p.name for p in _copies(folder)]
    assert _offer(folder) == {"copies": 3, "copy": None}
    assert worker_api.open_copy(str(folder), names[-1], "Casa")["code"] == "file_invalid"
    with pytest.raises(workbook_ops.OpError) as e:
        workbook_ops.open_copy(folder / "data.xlsx", names[-1])
    assert e.value.code == "conflict"
    assert _all(folder) == before

    shutil.rmtree(folder / "backups")
    assert _offer(folder) == {"copies": 0, "copy": None}


@pytest.mark.parametrize("now", ["opens", "gone", "old"])
def test_nothing_is_replaced_when_the_data_file_is_not_damaged_any_more(folder, now):
    path, name = folder / "data.xlsx", _offer(folder)["copy"]["name"]
    if now == "opens":
        shutil.copy2(shared_path(), path)
    elif now == "gone":
        path.unlink()
    else:
        build_old(path)
    before = _all(folder)
    out = worker_api.open_copy(str(folder), name, "Casa")
    assert out.get("code") == {"opens": None, "gone": "folder_empty", "old": "file_old_format"}[now]
    assert ("ws_id" in out) == (now == "opens")
    assert _all(folder) == before


def test_another_copy_than_the_one_on_screen_is_not_opened(folder):
    """The person said yes to a date: a copy that stopped opening meanwhile gives the new offer, and changes nothing."""
    oldest, middle, newest = _copies(folder)
    _damage(newest)
    before = _all(folder)
    out = worker_api.open_copy(str(folder), newest.name, "Casa")
    assert out["code"] == "file_invalid" and out["params"]["copy"]["name"] == middle.name
    assert _all(folder) == before


def test_a_failure_at_any_step_leaves_the_file_and_the_copies_as_they_were(folder, monkeypatch, capsys):
    """Every write goes through storage.atomic_copy: the damaged file, then the copy in its place."""
    _damage(_copies(folder)[-1])
    offer = _offer(folder)
    name = offer["copy"]["name"]
    def own():
        return {k: v for k, v in _all(folder).items() if "danificados" not in k}
    before, real = own(), storage.atomic_copy
    for step in (1, 2):
        calls = []
        def failing(src, dst):
            calls.append(dst)
            if len(calls) == step:
                raise OSError(28, "No space left on device")
            return real(src, dst)
        monkeypatch.setattr(storage, "atomic_copy", failing)
        # what an earlier try kept is not copied again: start each one without it
        shutil.rmtree(folder / "backups" / "danificados", ignore_errors=True)
        assert worker_api.open_copy(str(folder), name, "Casa")["code"] == "engine_crash", step
        assert len(calls) == step and own() == before, step
        assert _offer(folder) == offer, step  # the screen says the same as before the try
        assert "Farm" not in capsys.readouterr().err
    monkeypatch.setattr(storage, "atomic_copy", real)
    # the last try had kept the damaged file: trying again adds nothing
    kept = [p.name for p in _damaged(folder)]
    assert len(kept) == 1 and "ws_id" in worker_api.open_copy(str(folder), name, "Casa")
    assert [p.name for p in _damaged(folder)] == kept
