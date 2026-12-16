"""Undo, redo, replace and rollback (roadmap P0-4): every swap is atomic, reversible and
leaves the cache consistent with the file."""
import shutil
from datetime import date, timedelta

import pytest

from app import storage
from app import workbook_ops as ops
from app.repository import LegacyRepository, build_summary
from app.sources import XlsxSource
from app.workbook_cache import forget, workbook_grids

from tests.fixture_workbook import shared_path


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
