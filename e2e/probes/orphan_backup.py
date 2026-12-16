"""Does a failed save leave a backup behind (and so consume one Desfazer)? Synthetic workbook only."""
import shutil, sys, tempfile
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from app import storage, workbook_ops as ops
from app.xlsx_writer import XlsxDoc
from tests.fixture_workbook import shared_path

d = Path(tempfile.mkdtemp()); book = d / "data.xlsx"; shutil.copy2(shared_path(), book)
ops.set_event(book, year=2026, month=11, text="A")          # action 1 (one backup)
before = book.read_bytes(); n = len(storage.list_backups(book))
orig = XlsxDoc.save
def boom(self, path=None): raise OSError(28, "No space left on device")
XlsxDoc.save = boom
try:
    ops.set_event(book, year=2026, month=12, text="B")      # action 2 fails while saving
except OSError as e:
    print("save failed as simulated:", e.strerror)
XlsxDoc.save = orig
print("file unchanged:", book.read_bytes() == before)
print("backups before/after failed save:", n, len(storage.list_backups(book)))
ops.undo(book)                                               # user presses Desfazer once, expecting to undo action 1
from app.workbook_cache import forget; forget(book)
print("after one Desfazer, file still has action 1 (undo was a no-op):", book.read_bytes() == before)
