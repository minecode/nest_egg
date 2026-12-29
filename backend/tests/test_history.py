"""Undo, redo, replace and rollback (roadmap P0-4): every swap is atomic, reversible and
leaves the cache consistent with the file."""
import shutil
import zipfile
from pathlib import Path
from datetime import date, timedelta

import pytest

from app import storage
from app import workbook_ops as ops
from app.repository import LegacyRepository, build_summary
from app.sources import XlsxSource
from app.workbook_cache import forget, workbook_grids
from app.xlsx_writer import FileProblem, XlsxDoc

from tests.fixture_workbook import build_old, lose_bytes_on_save, shared_path, spoil


@pytest.fixture
def book(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    return path


def event(path, month=12):
    """Read through the cache, as the app does (no forget())."""
    repo = LegacyRepository(XlsxSource(path), today=date(2026, 12, 3))
    s = build_summary(2026, repo.income(2026), repo.expenses(2026), repo.summary_sheet(), repo.today)
    return s["months"][month - 1]["event"]


def no_temp_files(path):
    return [p.name for p in path.parent.rglob(".*") if p.is_file()] == []


def test_undo_then_redo_round_trip(book):
    original = event(book)
    ops.set_event(book, year=2026, month=12, text="Natal")
    assert event(book) == "Natal"
    ops.undo(book)
    assert event(book) == original
    assert len(storage.list_redo(book)) == 1
    ops.redo(book)
    assert event(book) == "Natal"
    assert storage.list_redo(book) == []
    ops.undo(book)  # the redo made a backup, so it can be undone again
    assert event(book) == original
    assert no_temp_files(book)


def _left_behind(folder: Path, book: Path, content: bytes) -> Path:
    """A copy with a name the app writes, newer than every other, as an interrupted save leaves it (#164)."""
    newest = storage._snapshot_name(book, folder)
    folder.mkdir(parents=True, exist_ok=True)
    newest.write_bytes(content)
    return newest


def test_an_empty_copy_is_not_a_copy(book):
    """#164 (QA-D7): a window closed while the browser writes a new copy leaves the file created but empty. It is not
    counted, never restored, never rotated out: Desfazer undoes the last real save."""
    original = event(book)
    ops.set_event(book, year=2026, month=12, text="A")
    empty = _left_behind(storage.backups_dir(book), book, b"")
    assert empty not in storage.list_backups(book) and len(storage.list_backups(book)) == 1
    ops.undo(book)
    assert event(book) == original
    assert empty.exists() and empty.read_bytes() == b""  # left as it is: nothing in the folder is deleted blindly
    empty_redo = _left_behind(storage.redo_dir(book), book, b"")
    assert storage.list_redo(book) and empty_redo not in storage.list_redo(book)
    ops.redo(book)
    assert event(book) == "A"


def test_undo_skips_a_copy_identical_to_the_file(book):
    """#164: a window closed after the copy and before data.xlsx leaves a copy identical to the file. Desfazer drops
    it (no information is lost) and undoes the last real save, so the user never sees an undo that changes nothing."""
    original = event(book)
    ops.set_event(book, year=2026, month=12, text="A")
    real = storage.list_backups(book)
    twin = _left_behind(storage.backups_dir(book), book, book.read_bytes())
    assert storage.list_backups(book) == real + [twin]
    ops.undo(book)
    assert event(book) == original
    assert not twin.exists() and storage.list_backups(book) == []
    assert len(storage.list_redo(book)) == 1


def test_redo_skips_a_copy_identical_to_the_file(book):
    """#164: the same for redo (an undo interrupted after saving the current state into backups/redo/)."""
    ops.set_event(book, year=2026, month=12, text="A")
    ops.undo(book)
    original = event(book)
    twin = _left_behind(storage.redo_dir(book), book, book.read_bytes())
    ops.redo(book)
    assert event(book) == "A" and event(book) != original
    assert not twin.exists() and storage.list_redo(book) == []


def test_only_identical_copies_left_means_nothing_to_undo(book):
    """And the copy stays: it may be the only one in the folder (owner decision, 2026-12-28, #322)."""
    twin = _left_behind(storage.backups_dir(book), book, book.read_bytes())
    data = book.read_bytes()
    with pytest.raises(ops.OpError) as err:
        ops.undo(book)
    assert err.value.code == "nothing_to_undo"
    assert book.read_bytes() == data and twin.read_bytes() == data


def test_a_refused_undo_deletes_no_copy(book):
    """The newest copy holds what the file holds, and the one before it is damaged: the whole one must not go."""
    ops.set_event(book, year=2026, month=12, text="A")
    storage.list_backups(book)[-1].write_bytes(b"PK\x03\x04 cut short")
    twin = _left_behind(storage.backups_dir(book), book, book.read_bytes())
    before = storage.list_backups(book)
    with pytest.raises(ops.OpError, match="danificada"):
        ops.undo(book)
    assert storage.list_backups(book) == before and twin.read_bytes() == book.read_bytes()


def test_new_write_clears_redo(book):
    ops.set_event(book, year=2026, month=12, text="A")
    ops.undo(book)
    ops.set_event(book, year=2026, month=11, text="B")
    assert storage.list_redo(book) == []
    with pytest.raises(ops.OpError, match="refazer") as err:
        ops.redo(book)
    assert err.value.code == "nothing_to_undo"


def test_nothing_to_undo(book):
    with pytest.raises(ops.OpError, match="desfazer") as err:
        ops.undo(book)
    assert err.value.code == "nothing_to_undo"


def _state(book):
    return book.read_bytes(), sorted(p.relative_to(book.parent) for p in book.parent.rglob("*") if p.is_file())


def _structural(book):
    return ops._commit_structural(book, lambda doc, ctx: doc.set_value(next(iter(ctx.values)), "Z99", "x"))


@pytest.mark.parametrize("act, when", [
    (lambda b: ops.set_event(b, year=2026, month=12, text="Falhou"), lambda n: True),
    (_structural, lambda n: n == 1), (_structural, lambda n: n == 2),
], ids=["save", "structural, first save", "structural, second save"])
def test_a_save_that_does_not_read_back_is_refused_and_leaves_nothing_behind(book, monkeypatch, act, when):
    """#74: the file, its copies and the redo as they were, and the same action works once the fault is gone."""
    ops.set_event(book, year=2026, month=11, text="A")
    ops.set_event(book, year=2026, month=11, text="B")
    ops.undo(book)
    before, inode = _state(book), book.stat().st_ino
    with monkeypatch.context() as m:
        lose_bytes_on_save(m, when)
        with pytest.raises(FileProblem) as err:
            act(book)
    assert err.value.code == "write_refused"
    assert _state(book) == before
    if when(1):
        assert book.stat().st_ino == inode, "refused before the swap: nothing to put back"
    assert event(book, 11) == "A"
    act(book)
    ops.undo(book)
    assert event(book, 11) == "A"


def _copies_lose_bytes(monkeypatch, when):
    copy, count = shutil.copyfileobj, [0]

    def losing(src, dst, *a):
        copy(src, dst, *a)
        count[0] += 1
        if when(count[0]):
            dst.seek(60)
            dst.write(bytes(16))
    monkeypatch.setattr(storage.shutil, "copyfileobj", losing)


@pytest.mark.parametrize("n", [1, 2], ids=["the copy of the current file", "the copy put back"])
def test_an_undo_whose_copy_is_not_equal_changes_nothing(book, monkeypatch, n):
    """#74: the copy restored is deleted afterwards, so one that lost bytes on the way would be the only one left."""
    ops.set_event(book, year=2026, month=11, text="A")
    before = _state(book)
    with monkeypatch.context() as m:
        _copies_lose_bytes(m, lambda k: k == n)
        with pytest.raises(OSError):
            ops.undo(book)
    assert _state(book) == before
    ops.undo(book)
    assert event(book, 11) != "A"


@pytest.mark.parametrize("step", ["undo", "redo"])
def test_a_copy_damaged_inside_is_refused_and_file_kept(book, step):
    """#74: it still looks like an .xlsx, and the '_app' sheet the format check reads is whole, but a part of it
    cannot be read. Swapped in, it would be the user's file."""
    ops.add_expense(book, year=2026, month=12, category="Ginásio", amount=5, note="cópia")
    if step == "redo":
        ops.undo(book)
    [copy] = (storage.list_redo if step == "redo" else storage.list_backups)(book)
    spoil(copy, "xl/worksheets/sheet1.xml")
    assert zipfile.is_zipfile(copy)
    before, names = book.read_bytes(), sorted(p.name for p in book.parent.rglob("*.xlsx"))
    with pytest.raises(ops.OpError, match="danificada") as err:
        getattr(ops, step)(book)
    assert err.value.code == "file_damaged"
    assert (book.read_bytes(), sorted(p.name for p in book.parent.rglob("*.xlsx"))) == (before, names)


def _three_texts(book) -> tuple:
    """Saves «A», «B» and «C» and returns (the event before them, the copies oldest first)."""
    original = event(book)
    for text in "ABC":
        ops.set_event(book, year=2026, month=12, text=text)
    return original, storage.list_backups(book)


def test_undo_passes_a_damaged_copy_and_says_so(book):
    """#362 (owner, 2026-12-29): it stopped there, and the whole copies before it could not be reached from the app."""
    original, [before_a, before_b, before_c] = _three_texts(book)
    spoil(before_c, "xl/worksheets/sheet1.xml")
    cut = before_c.read_bytes()
    assert ops.undo(book) == {"restored": before_b.name, "skipped": 1}
    assert event(book) == "A"
    # the damaged one is not deleted, and the one restored stays under it: it marks what is no step back any more
    assert storage.list_backups(book) == [before_a, before_b, before_c] and before_c.read_bytes() == cut
    assert ops.redo(book)["skipped"] == 0 and event(book) == "C"  # nothing is lost: Refazer brings back where it was
    assert ops.undo(book)["skipped"] == 0 and event(book) == "A"  # now there is a whole copy of it
    assert ops.undo(book)["skipped"] == 0 and event(book) == original
    with pytest.raises(ops.OpError) as err:
        ops.undo(book)
    assert err.value.code == "nothing_to_undo" and before_c.read_bytes() == cut


def test_the_notice_is_only_for_the_undo_that_passes_the_damaged_copy(book):
    original, [_, _, before_c] = _three_texts(book)
    before_c.write_bytes(b"PK\x03\x04 cut short")
    assert ops.undo(book)["skipped"] == 1
    assert ops.undo(book)["skipped"] == 0 and event(book) == original
    ops.set_event(book, year=2026, month=12, text="D")
    assert ops.undo(book)["skipped"] == 0 and event(book) == original
    with pytest.raises(ops.OpError) as err:
        ops.undo(book)
    assert err.value.code == "nothing_to_undo"


def test_redo_passes_a_damaged_copy_too(book):
    _three_texts(book)
    for _ in range(3):
        ops.undo(book)
    after_a = storage.list_redo(book)[-1]
    after_a.write_bytes(b"PK\x03\x04 cut short")
    assert ops.redo(book)["skipped"] == 1 and event(book) == "B" and after_a.exists()


def test_a_copy_in_another_format_is_refused_not_passed(book):
    """It is whole, so going past it would hide it: the person is told instead (ADR-0007), with a whole one below."""
    _, copies = _three_texts(book)
    build_old(copies[-1])
    before = _state(book)
    with pytest.raises(ops.OpError) as err:
        ops.undo(book)
    assert err.value.code == "file_old_format" and _state(book) == before


def test_no_whole_copy_left_is_refused_and_a_copy_like_the_file_is_kept(book):
    _three_texts(book)
    for copy in storage.list_backups(book):
        copy.write_bytes(b"PK\x03\x04 cut short")
    twin = _left_behind(storage.backups_dir(book), book, book.read_bytes())
    before = _state(book)
    newest_damaged = storage.list_backups(book)[-2]
    with pytest.raises(ops.OpError, match=f"{newest_damaged.name} está danificada") as err:  # not the good one
        ops.undo(book)
    assert err.value.code == "file_damaged" and _state(book) == before and twin.exists()


def test_damaged_backup_is_refused_and_file_kept(book):
    ops.set_event(book, year=2026, month=12, text="Natal")
    storage.list_backups(book)[-1].write_bytes(b"not a zip")
    before = book.read_bytes()
    with pytest.raises(ops.OpError, match="danificada") as err:
        ops.undo(book)
    assert err.value.code == "file_damaged"
    assert book.read_bytes() == before
    assert storage.list_redo(book) == []


def test_replace_file_backs_up_swaps_and_refreshes_cache(book, tmp_path):
    other = tmp_path / "other.xlsx"
    shutil.copy2(book, other)
    ops.set_event(other, year=2026, month=12, text="Do outro ficheiro")
    original = event(book)  # warm the cache of `book`
    ops.replace_file(book, other)
    assert event(book) == "Do outro ficheiro"  # no stale cache
    ops.undo(book)
    assert event(book) == original
    assert no_temp_files(book)


def test_failed_structural_change_rolls_back(book, monkeypatch):
    before = book.read_bytes()
    n = len(storage.list_backups(book))

    def boom(*a, **k):
        raise RuntimeError("falha a meio")

    monkeypatch.setattr(ops, "_commit", boom)
    with pytest.raises(RuntimeError):
        ops._commit_structural(book, lambda doc, ctx: doc.set_value(next(iter(ctx.values)), "Z99", "x"))
    assert book.read_bytes() == before
    assert len(storage.list_backups(book)) == n  # no backup of a change that never happened
    forget(book)
    assert workbook_grids(book)  # still opens


def _save_fails(error):
    def save(self, path=None):
        raise error
    return save


@pytest.mark.parametrize("error", [OSError(28, "No space left on device"), ValueError("XML inválido")],
                         ids=["enospc", "check_xml"])
def test_failed_save_leaves_no_backup_and_undo_still_undoes_the_last_action(book, monkeypatch, error):
    """QA-D2: one action = one save = one backup = one Desfazer, also when the save fails."""
    original = event(book, 11)
    for _ in range(storage.KEEP_BACKUPS - 3):
        storage.backup(book)
    for text in ("A", "B", "C"):  # rotation is now full
        ops.set_event(book, year=2026, month=11, text=text)
    backups = [p.name for p in storage.list_backups(book)]
    before = book.read_bytes()

    monkeypatch.setattr(XlsxDoc, "save", _save_fails(error))
    with pytest.raises(type(error)):
        ops.set_event(book, year=2026, month=12, text="Falhou")
    monkeypatch.undo()  # XlsxDoc.save back

    assert book.read_bytes() == before
    assert [p.name for p in storage.list_backups(book)] == backups  # none added, the oldest not rotated out
    assert no_temp_files(book)
    ops.undo(book)  # undoes "C", not the failed action
    assert event(book, 11) == "B"
    ops.undo(book)
    ops.undo(book)
    assert event(book, 11) == original


def test_failed_structural_change_does_not_rotate_backups_out(book, monkeypatch):
    for _ in range(storage.KEEP_BACKUPS - 3):
        storage.backup(book)
    for text in ("A", "B", "C"):  # rotation is now full
        ops.set_event(book, year=2026, month=11, text=text)
    backups = [p.name for p in storage.list_backups(book)]
    monkeypatch.setattr(ops, "_commit", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("falha a meio")))
    with pytest.raises(RuntimeError):
        ops._commit_structural(book, lambda doc, ctx: doc.set_value(next(iter(ctx.values)), "Z99", "x"))
    assert [p.name for p in storage.list_backups(book)] == backups


def _boom(*a, **k):
    raise RuntimeError("falha a meio")


def test_failed_structural_rollback_keeps_the_backup(book, monkeypatch):
    """If the structural change was saved and the rollback fails too, the backup is the only
    copy of the previous state: it must survive."""
    before = book.read_bytes()
    n = len(storage.list_backups(book))
    copy = storage.atomic_copy
    calls = []

    def copy_once(src, dst):  # the backup itself works, the rollback copy fails
        calls.append(dst)
        if len(calls) > 1:
            raise OSError(5, "I/O error")
        return copy(src, dst)

    monkeypatch.setattr(ops, "_commit", _boom)
    monkeypatch.setattr(storage, "atomic_copy", copy_once)
    with pytest.raises(OSError):
        ops._commit_structural(book, lambda doc, ctx: doc.set_value(next(iter(ctx.values)), "Z99", "x"))
    monkeypatch.undo()
    assert book.read_bytes() != before  # the half-done change is on disk
    backups = storage.list_backups(book)
    assert len(backups) == n + 1 and backups[-1].read_bytes() == before
    ops.undo(book)
    assert book.read_bytes() == before


def test_interrupt_after_a_structural_save_keeps_the_backup(book, monkeypatch):
    before = book.read_bytes()

    def interrupt(*a, **k):
        raise KeyboardInterrupt

    monkeypatch.setattr(ops, "_commit", interrupt)
    with pytest.raises(KeyboardInterrupt):
        ops._commit_structural(book, lambda doc, ctx: doc.set_value(next(iter(ctx.values)), "Z99", "x"))
    monkeypatch.undo()
    assert storage.list_backups(book)[-1].read_bytes() == before
    ops.undo(book)
    assert book.read_bytes() == before


def test_structural_follow_up_joins_the_same_save(book):
    """#137: `then(result)` runs after the structural save, in the same save: one backup, one Desfazer for both."""
    from app import app_settings

    before = book.read_bytes()
    n = len(storage.list_backups(book))
    seen = []

    def then(result):
        seen.append(result)
        app_settings.write(book, colors={"people": {"Ana": "#123456"}})

    r = ops._commit_structural(book, lambda doc, ctx: doc.set_value(next(iter(ctx.values)), "Z99", "x") or {"k": 1}, then)
    assert seen == [{"k": 1}] and r["k"] == 1 and r["backup"]
    assert len(storage.list_backups(book)) == n + 1
    assert app_settings.read(workbook_grids(book)[0])["colors"] == {"people": {"Ana": "#123456"}}
    ops.undo(book)
    assert book.read_bytes() == before


def test_failed_structural_follow_up_rolls_everything_back(book):
    """#137: if `then` raises, the structural change is rolled back too; no backup is added and redo is kept."""
    ops.set_event(book, year=2026, month=12, text="A")
    ops.undo(book)
    before, backups, redo = book.read_bytes(), storage.list_backups(book), storage.list_redo(book)
    with pytest.raises(RuntimeError):
        ops._commit_structural(book, lambda doc, ctx: doc.set_value(next(iter(ctx.values)), "Z99", "x"), _boom)
    assert book.read_bytes() == before
    assert storage.list_backups(book) == backups and storage.list_redo(book) == redo
    assert no_temp_files(book)


def test_failed_rotation_does_not_fail_the_saved_action(book, monkeypatch):
    ops.set_event(book, year=2026, month=12, text="A")
    ops.undo(book)
    assert storage.list_redo(book)

    def locked(*a, **k):
        raise PermissionError(13, "Permission denied")

    monkeypatch.setattr(storage, "_rotate", locked)
    result = ops.set_event(book, year=2026, month=12, text="B")  # must not raise
    assert result["backup"]
    assert storage.list_redo(book) == []  # the redo branch is gone, as after any write
    assert event(book) == "B"  # cache refreshed


def test_backup_then_honours_an_explicit_keep(book):
    for _ in range(3):
        storage.backup(book)
    saved, _ = storage.backup_then(book, lambda b: None, keep=1)
    assert storage.list_backups(book) == [saved]


def test_backup_rotation_keeps_newest(book):
    for _ in range(4):
        storage.backup(book, keep=3)
    assert len(storage.list_backups(book)) == 3
    assert no_temp_files(book)


class _FrozenClock(storage.datetime):
    """A clock that can stand still or go back, like a browser's coarse clock or the end
    of summer time."""
    at = storage.datetime(2026, 10, 25, 1, 30)

    @classmethod
    def now(cls, tz=None):
        return cls.at


@pytest.mark.parametrize("step", [timedelta(0), timedelta(hours=-1)])
def test_backups_never_share_a_name_or_sort_backwards(book, monkeypatch, step):
    monkeypatch.setattr(storage, "datetime", _FrozenClock)
    made = []
    for i in range(4):
        made.append(storage.backup(book, keep=3).name)
        _FrozenClock.at = _FrozenClock.at + step
    assert len(set(made)) == 4, "a backup replaced another"
    assert made == sorted(made), "a newer backup sorts before an older one"
    assert [p.name for p in storage.list_backups(book)] == made[-3:], "rotation kept the wrong ones"


def test_transaction_saves_once_and_undoes_as_one(book):
    original = (event(book, 11), event(book, 12))
    n = len(storage.list_backups(book))
    with ops.transaction(book) as tx:
        a = ops.set_event(book, year=2026, month=11, text="A")
        ops.set_event(book, year=2026, month=12, text="B")
        assert "backup" not in a  # not saved yet
    assert tx.result["backup"] and len(storage.list_backups(book)) == n + 1
    assert (event(book, 11), event(book, 12)) == ("A", "B")
    ops.undo(book)
    assert (event(book, 11), event(book, 12)) == original


def test_failed_transaction_writes_nothing(book):
    before = book.read_bytes()
    n = len(storage.list_backups(book))
    with pytest.raises(ops.OpError):
        with ops.transaction(book):
            ops.set_event(book, year=2026, month=12, text="A")
            ops.add_expense(book, year=2026, month=12, category="Não existe", amount=1)
    assert book.read_bytes() == before and len(storage.list_backups(book)) == n
    assert event(book) != "A"  # the cache was not touched either


def test_transaction_refuses_structural_changes_and_other_files(book, tmp_path):
    other = tmp_path / "other.xlsx"
    shutil.copy2(book, other)
    with pytest.raises(RuntimeError):
        with ops.transaction(book):
            ops._commit_structural(book, lambda doc, ctx: {})
    with pytest.raises(RuntimeError):
        with ops.transaction(book):
            ops.set_event(other, year=2026, month=12, text="x")


def test_a_hand_named_file_in_backups_does_not_disable_the_ordering(book, monkeypatch):
    storage.backups_dir(book).mkdir(exist_ok=True)
    (storage.backups_dir(book) / "data-copia.xlsx").write_bytes(book.read_bytes())
    monkeypatch.setattr(storage, "datetime", _FrozenClock)
    _FrozenClock.at = storage.datetime(2026, 10, 25, 1, 30)
    first = storage.backup(book).name
    _FrozenClock.at = _FrozenClock.at - timedelta(hours=1)
    assert storage.backup(book).name > first


# ------------------------------------------------------------------ E2 (#160): the swap of undo/redo fails

def _swap_fails(book, monkeypatch):
    """storage.atomic_copy raises when it would replace the live file (the swap); the snapshot copies still work."""
    real = storage.atomic_copy

    def copy(src, dst):
        if Path(dst).resolve() == Path(book).resolve():
            raise OSError(28, "No space left on device")
        return real(src, dst)

    monkeypatch.setattr(storage, "atomic_copy", copy)


def _state(book):
    return book.read_bytes(), [p.name for p in storage.list_backups(book)], [p.name for p in storage.list_redo(book)]


def test_failed_undo_swap_leaves_file_backups_and_redo_as_they_were(book, monkeypatch):
    """#160: _restore saves the current state into backups/redo/ before the swap. If the swap fails, that redo entry would
    'redo' to the state the file is already in: it must go, and the backup Desfazer restores must stay."""
    ops.set_event(book, year=2026, month=12, text="Natal")
    before = _state(book)
    _swap_fails(book, monkeypatch)
    with pytest.raises(OSError):
        ops.undo(book)
    assert _state(book) == before
    assert event(book) == "Natal"
    monkeypatch.undo()
    ops.undo(book)  # the step is still there and works once the disk is back
    assert event(book) != "Natal" and len(storage.list_redo(book)) == 1
    assert no_temp_files(book)


def test_failed_redo_swap_leaves_no_orphan_backup(book, monkeypatch):
    """The same in redo: the backup of the current state taken before the swap would make the next Desfazer a step
    that changes nothing (QA-D2's kind of defect)."""
    original = event(book)
    ops.set_event(book, year=2026, month=12, text="Natal")
    ops.undo(book)
    before = _state(book)
    _swap_fails(book, monkeypatch)
    with pytest.raises(OSError):
        ops.redo(book)
    assert _state(book) == before
    monkeypatch.undo()
    ops.redo(book)
    assert event(book) == "Natal"
    ops.undo(book)
    assert event(book) == original


@pytest.mark.parametrize("step, undos", [("undo", 2), ("redo", 1)])
def test_failed_swap_rotates_nothing_out(book, monkeypatch, step, undos):
    """With the folder the step saves into already full, a failed undo (into backups/redo/) or redo (into backups/)
    must not delete its oldest entry: rotation only after the swap (storage.backup_then reads KEEP_BACKUPS when
    called). Against the code before #160 it failed on the leftover copy, not on rotation: its `keep` was fixed
    at 20 when the module loaded."""
    for m in (10, 11, 12):
        ops.set_event(book, year=2026, month=m, text=f"E{m}")
    for _ in range(undos):
        ops.undo(book)
    # undo: 1 backup and 2 redo entries; redo: 2 backups and 1 redo entry. The limit drops to 2: the target is full
    assert len(storage.list_redo(book) if step == "undo" else storage.list_backups(book)) == 2
    monkeypatch.setattr(storage, "KEEP_BACKUPS", 2)
    before = _state(book)
    _swap_fails(book, monkeypatch)
    with pytest.raises(OSError):
        getattr(ops, step)(book)
    assert _state(book) == before


# ------------------------------------------------------------------ E5 (#163): overflow and foreign files in backups/

_FOREIGN = {  # under backups/; None = a valid copy of the workbook (the most tempting one to restore)
    "data-copia.xlsx": None,
    "data-1.xlsx": b"not a workbook",
    "data-20261223.xlsx": None,
    "data-99991399-000000-000000.xlsx": None,  # the right shape, not a date
    "data-20261223-120000-000000.xlsx\n": None,
    "data-antes.xlsx.tmp": b"x",
    ".data-20261223-120000-000000.tmp": b"x",
    "notas.txt": b"x",
    "redo/data-copia.xlsx": None,
    "redo/data-zzz.xlsx": b"x",
    "redo/.data-x.tmp": b"x",
}


def _plant_foreign_files(book):
    planted = {}
    for rel, data in _FOREIGN.items():
        p = storage.backups_dir(book) / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(book.read_bytes() if data is None else data)
        planted[p] = p.read_bytes()
    return planted


def _foreign(book):
    ours = set(storage.list_backups(book)) | set(storage.list_redo(book))
    return {p: p.read_bytes() for p in storage.backups_dir(book).rglob("*") if p.is_file() and p not in ours}


def test_overflow_keeps_the_newest_backups_and_never_touches_foreign_files(book):
    """25 actions with the default KEEP_BACKUPS=20, backups/redo/ full from an older branch of history, and files
    the user put in backups/ by hand. Exactly the 20 newest backups stay; Desfazer works 20 times, then says there is
    nothing to undo; Refazer brings all 20 back. Hand-named and temp files are never rotated out, cleared or
    restored. Reads go through the cache, interleaved with undo and redo."""
    keep = storage.KEEP_BACKUPS
    assert keep == 20
    planted = _plant_foreign_files(book)
    for _ in range(keep):
        storage.backup_then(book, lambda _saved: None, folder=storage.redo_dir(book))
    assert len(storage.list_redo(book)) == keep

    made = []
    for i in range(25):
        ops.set_event(book, year=2026, month=12, text=f"Ação {i}")
        made.append(storage.list_backups(book)[-1].name)
        assert event(book) == f"Ação {i}"
    assert len(set(made)) == 25
    assert [p.name for p in storage.list_backups(book)] == made[-keep:]
    assert storage.list_redo(book) == []  # the first write cleared the old branch, and only that

    for k in range(1, keep + 1):
        ops.undo(book)
        assert event(book) == f"Ação {24 - k}"
    assert storage.list_backups(book) == []
    with pytest.raises(ops.OpError) as err:
        ops.undo(book)
    assert err.value.code == "nothing_to_undo"
    assert event(book) == "Ação 4"

    for k in range(1, keep + 1):
        ops.redo(book)
        assert event(book) == f"Ação {4 + k}"
    with pytest.raises(ops.OpError) as err:
        ops.redo(book)
    assert err.value.code == "nothing_to_undo"
    assert len(storage.list_backups(book)) == keep

    assert _foreign(book) == planted


def test_hand_named_files_are_not_backups(book):
    """#163: names the app never writes are not part of the history, however they sort."""
    _plant_foreign_files(book)
    assert storage.list_backups(book) == [] and storage.list_redo(book) == []
    with pytest.raises(ops.OpError) as err:
        ops.undo(book)
    assert err.value.code == "nothing_to_undo"
