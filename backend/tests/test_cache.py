"""Write cache: repeated commits must not build an ever-deeper Overlay chain."""
from app.workbook_cache import Overlay


def test_flatten_shares_unpatched_grids_and_keeps_patches():
    base = {"A": [[1, 2]], "B": [[3]]}
    o = Overlay(base)
    o.patch("A", 1, 2, 20)
    o.patch("C", 2, 1, "new")
    flat = o.flatten()
    assert type(flat) is dict
    assert flat == {"A": [[1, 20]], "B": [[3]], "C": [[], ["new"]]}
    assert flat["B"] is base["B"]          # unpatched: shared, no copy
    assert base["A"] == [[1, 2]]           # base never mutated


def test_overlay_on_flattened_snapshot_stays_one_level_deep():
    grids = {"S": [[0]]}
    for i in range(1, 501):
        o = Overlay(grids)
        o.patch("S", 1, 1, i)
        grids = o.flatten()
        assert type(grids) is dict
    assert grids["S"] == [[500]]


# ------------------------------------------------------------------ E3 (#161): a file changed outside the app

import os
import shutil
import zipfile

import pytest

from app import workbook_ops as ops
from app.workbook_cache import _sig, forget, workbook_grids
from tests.fixture_workbook import shared_path
from tests.test_history import event


def _external(tmp_path):
    """The bytes another program would leave: the synthetic book with another event and an expense in November (the
    totals and the Sumário move), made cold."""
    other = tmp_path / "outro" / "data.xlsx"
    other.parent.mkdir()
    shutil.copy2(shared_path(), other)
    ops.set_event(other, year=2026, month=11, text="Externo")
    ops.add_expense(other, year=2026, month=11, category="Supermercados", amount=1234.5)  # moves the totals
    forget(other)
    return other.read_bytes()


def _same_length(a: bytes, b: bytes) -> tuple[bytes, bytes]:
    """Pad the shorter zip's comment so both have the same size (an edit no size check can see)."""
    import io

    def pad(data: bytes, n: int) -> bytes:
        buf = io.BytesIO(data)
        with zipfile.ZipFile(buf, "a") as z:
            z.comment = b" " * n
        return buf.getvalue()

    a, b = pad(a, 0), pad(b, 0)
    if len(a) < len(b):
        a = pad(a, len(b) - len(a))
    elif len(b) < len(a):
        b = pad(b, len(a) - len(b))
    assert len(a) == len(b)
    return a, b


def _write(path):
    """The app's write: the same cell the other program changed (an expense in the same category and month) and
    an event."""
    with ops.transaction(path):
        ops.add_expense(path, year=2026, month=11, category="Supermercados", amount=7)
        ops.set_event(path, year=2026, month=12, text="Natal")


def _supermercados_nov(path) -> float:
    from app.repository import LegacyRepository
    from app.sources import XlsxSource
    from datetime import date

    forget(path)
    year = LegacyRepository(XlsxSource(path), today=date(2026, 12, 3)).expenses(2026)
    return sum(x.amount for x in year.lines if x.category == "Supermercados" and x.month == 11)


def _grids(path):
    forget(path)
    values, formulas = workbook_grids(path, refresh=False)
    return ({k: [list(r) for r in values[k]] for k in values.keys()},
            {k: [list(r) for r in formulas[k]] for k in formulas.keys()})


@pytest.mark.parametrize("how", ["new mtime", "old mtime", "same size, in place, old mtime"])
def test_a_write_after_an_external_change_is_based_on_the_new_bytes(tmp_path, how):
    """#161: warm the cache, let another program rewrite data.xlsx, then write. The result is the write applied to
    the new bytes, exactly as with a cold cache: never the new file's cells with values computed from the old
    grids. Coarse clocks and folder copies can leave the old mtime; an in-place edit of the same size even keeps
    the inode."""
    book = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), book)
    shutil.copy2(shared_path(), tmp_path / "base.xlsx")
    new = _external(tmp_path)
    assert event(book, 11) != "Externo"
    ops.set_event(book, year=2026, month=10, text="App")  # an app write: the cache holds its grids, fully loaded
    st = book.stat()
    if how == "new mtime":
        tmp = book.with_name("novo.xlsx")
        tmp.write_bytes(new)
        os.replace(tmp, book)
    elif how == "old mtime":
        tmp = book.with_name("novo.xlsx")
        tmp.write_bytes(new)
        os.replace(tmp, book)
        os.utime(book, ns=(st.st_atime_ns, st.st_mtime_ns))
    else:
        old, new = _same_length(book.read_bytes(), new)
        with open(book, "r+b") as fh:  # the app's bytes, padded (the same cells)
            fh.truncate(0)
            fh.write(old)
        forget(book)
        workbook_grids(book)  # the cache stamped with these bytes (XlsxGrids keeps them in memory)
        stamped = _sig(book)
        with open(book, "r+b") as fh:  # the same inode, the same size
            fh.write(new)
        os.utime(book, ns=(stamped[0], stamped[0]))
        assert _sig(book) == stamped  # mtime, size and inode alike: only the content's hash sees the change
    _write(book)

    expected = tmp_path / "esperado" / "data.xlsx"
    expected.parent.mkdir()
    expected.write_bytes(new)
    _write(expected)  # the same write with a cold cache
    assert _grids(book) == _grids(expected)
    assert event(book, 11) == "Externo" and event(book, 12) == "Natal"
    assert _supermercados_nov(book) == pytest.approx(_supermercados_nov(tmp_path / "base.xlsx") + 1234.5 + 7)


def _warm(path):
    values, formulas = workbook_grids(path, refresh=False)
    return ({k: [list(r) for r in values[k]] for k in values.keys()},
            {k: [list(r) for r in formulas[k]] for k in formulas.keys()})


def test_the_cache_follows_writes_interleaved_with_undo_and_redo(tmp_path):
    """E5 (#163): after every write, undo and redo, the grids the cache holds (no forget()) are the grids a fresh
    read of the file gives."""
    book = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), book)
    fresh = tmp_path / "fresh" / "data.xlsx"
    fresh.parent.mkdir()

    def add(amount):
        return lambda: ops.add_expense(book, year=2026, month=11, category="Supermercados", amount=amount)

    steps = [add(7), lambda: ops.undo(book), lambda: _write(book), lambda: ops.undo(book), lambda: ops.redo(book),
             add(9), lambda: ops.undo(book), lambda: ops.undo(book), lambda: ops.redo(book), add(11)]
    workbook_grids(book)  # warm before the first step
    for step in steps:
        step()
        shutil.copy2(book, fresh)
        assert _warm(book) == _grids(fresh)
    assert event(book, 12) == "Natal"
