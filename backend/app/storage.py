"""File mechanics for a workbook and its backups: the only place that copies, swaps or
deletes workbook files (start of the storage port, roadmap P0-3).

Every replacement of a live file is atomic: the new bytes go to a temp file in the same
folder, are flushed to disk, then swapped in with os.replace. A crash leaves either the old
file or the new one, never a half-written workbook.

Layout next to data.xlsx:
  backups/<stem>-<timestamp>.xlsx        state before each write (newest = what Desfazer restores)
  backups/redo/<stem>-<timestamp>.xlsx   state before each Desfazer (what Refazer restores)
"""

from __future__ import annotations

import filecmp
import logging
import os
import re
import shutil
import tempfile
from datetime import datetime, timedelta
from pathlib import Path
from typing import Callable, TypeVar

KEEP_BACKUPS = 20
log = logging.getLogger(__name__)
T = TypeVar("T")


def atomic_copy(src: Path, dst: Path) -> Path:
    """Replace dst with a copy of src, atomically."""
    src, dst = Path(src), Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f".{dst.stem}-", suffix=".tmp", dir=dst.parent)
    try:
        with os.fdopen(fd, "wb") as out, open(src, "rb") as inp:
            shutil.copyfileobj(inp, out)
            out.flush()
            os.fsync(out.fileno())
        shutil.copystat(src, tmp)
        os.replace(tmp, dst)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    return dst


def backups_dir(path: Path) -> Path:
    return Path(path).parent / "backups"


def redo_dir(path: Path) -> Path:
    return backups_dir(path) / "redo"


def _snapshots(folder: Path, path: Path) -> list[Path]:
    """Oldest first. Temp files start with '.' and never match."""
    return sorted(folder.glob(f"{Path(path).stem}-*.xlsx")) if folder.is_dir() else []


def _snapshot_name(path: Path, folder: Path) -> Path:
    """A name that sorts after every existing snapshot. Clocks can be coarse (browsers round
    to the millisecond or worse) or go back (local time when summer time ends), so a new
    snapshot must never share a name with an older one (it would replace it) nor sort before
    it (rotation would then delete the newest)."""
    stem = Path(path).stem
    named = re.compile(rf"^{re.escape(stem)}-(\d{{8}}-\d{{6}}-\d{{6}})\.xlsx$")
    stamps = [m.group(1) for p in _snapshots(folder, path) if (m := named.match(p.name))]
    ts = datetime.now()
    if stamps:  # hand-named files in the folder are ignored here
        ts = max(ts, datetime.strptime(max(stamps), "%Y%m%d-%H%M%S-%f") + timedelta(microseconds=1))
    while (dest := folder / f"{stem}-{ts:%Y%m%d-%H%M%S-%f}.xlsx").exists():
        ts += timedelta(microseconds=1)
    return dest


def _rotate(folder: Path, path: Path, keep: int) -> None:
    for old in _snapshots(folder, path)[:-keep]:
        old.unlink()


def _snapshot(path: Path, folder: Path, keep: int) -> Path:
    dest = _snapshot_name(path, folder)
    atomic_copy(path, dest)
    _rotate(folder, path, keep)
    return dest


def backup(path: Path, keep: int = KEEP_BACKUPS) -> Path:
    """Copy the current file into backups/ and keep the newest `keep`."""
    return _snapshot(path, backups_dir(path), keep)


def backup_then(path: Path, write: Callable[[Path], T], keep: int | None = None,
                folder: Path | None = None) -> tuple[Path, T]:
    """Back the file up, then run write(backup). One user action = one backup = one Desfazer,
    so a backup of a write that failed is deleted (it would be an undo step that changes
    nothing), but only when the live file is provably unchanged: byte-identical to the backup.
    If write left the file changed (a failed rollback, an interrupt halfway), the backup is the
    only copy of the previous state and is kept. Old backups are rotated only after a
    successful write, and best-effort: the write already happened, so a rotation error must not
    turn it into a failure. `folder`: where the copy goes (backups/ by default; undo saves the current state
    into backups/redo/ the same way, #160). Returns (backup, write's result)."""
    folder = backups_dir(path) if folder is None else folder
    dest = _snapshot_name(path, folder)
    atomic_copy(path, dest)
    try:
        result = write(dest)
    except BaseException:
        if _same_bytes(path, dest):
            dest.unlink(missing_ok=True)
        raise
    try:
        _rotate(folder, path, KEEP_BACKUPS if keep is None else keep)
    except OSError as exc:
        log.warning("backup rotation failed: %s", type(exc).__name__)
    return dest, result


def _same_bytes(a: Path, b: Path) -> bool:
    """True only when both files can be read and are identical; any doubt keeps the backup."""
    try:
        return filecmp.cmp(a, b, shallow=False)
    except OSError:
        return False


def list_backups(path: Path) -> list[Path]:
    return _snapshots(backups_dir(path), path)


def list_redo(path: Path) -> list[Path]:
    return _snapshots(redo_dir(path), path)


def clear_redo(path: Path) -> None:
    """A new write starts a new branch of history: what was undone can't be redone."""
    for p in list_redo(path):
        p.unlink()
