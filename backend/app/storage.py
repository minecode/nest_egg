"""File mechanics for a workbook and its backups: the only place that copies, swaps or
deletes workbook files (start of the storage port, roadmap P0-3).

Every replacement of a live file is atomic: the new bytes go to a temp file in the same
folder, are flushed to disk, then swapped in with os.replace. A crash leaves either the old
file or the new one, never a half-written workbook.

Layout next to data.xlsx:
  backups/<stem>-<timestamp>.xlsx        state before each write (newest = what Desfazer restores)
  backups/redo/<stem>-<timestamp>.xlsx   state before each Desfazer (what Refazer restores)
  backups/anteriores/                    the copies of a file that was here before (set_aside)
  backups/danificados/                   files that do not open, when a copy took their place (put_back)

<timestamp> is always YYYYMMDD-HHMMSS-ffffff (fixed width, so names sort by time). Any other
file in these folders is the user's: never rotated, restored or deleted (#163).
"""

from __future__ import annotations

import filecmp
import logging
import os
import re
import shutil
import tempfile
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
from typing import Callable, TypeVar

KEEP_BACKUPS = 20
log = logging.getLogger(__name__)
T = TypeVar("T")


def is_intact(path: Path) -> bool:
    """True when every part of the .xlsx reads back and matches its checksum. Asked before a file takes the place of
    the user's (#74): the list of parts, all that zipfile.is_zipfile looks at, can be whole when a part is not."""
    try:
        with zipfile.ZipFile(path) as z:
            return z.testzip() is None
    except Exception:  # noqa: BLE001 - whatever stops it from being read (zlib, a bad directory) is a no
        return False


def atomic_copy(src: Path, dst: Path) -> Path:
    """Replace dst with a copy of src, atomically, once the copy reads back equal to it."""
    src, dst = Path(src), Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f".{dst.stem}-", suffix=".tmp", dir=dst.parent)
    try:
        with os.fdopen(fd, "wb") as out, open(src, "rb") as inp:
            shutil.copyfileobj(inp, out)
            out.flush()
            os.fsync(out.fileno())
        if not _same_bytes(src, Path(tmp)):  # bytes lost on the way without an error of their own (#74)
            raise OSError("A cópia do ficheiro não ficou igual ao original")
        shutil.copystat(src, tmp)
        os.replace(tmp, dst)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    return dst


def publish_new(src: Path, dst: Path) -> Path:
    """Put a copy of src at dst, which must not exist (a new workbook: never over the user's file).
    The check and the copy are not one atomic step: the engine runs one request at a time (the worker),
    so nothing else can create dst in between."""
    src, dst = Path(src), Path(dst)
    if dst.exists():
        raise FileExistsError(dst.name)
    return atomic_copy(src, dst)


def backups_dir(path: Path) -> Path:
    return Path(path).parent / "backups"


def redo_dir(path: Path) -> Path:
    return backups_dir(path) / "redo"


_STAMP = "%Y%m%d-%H%M%S-%f"


def _named(path: Path) -> re.Pattern[str]:
    return re.compile(rf"{re.escape(Path(path).stem)}-(\d{{8}}-\d{{6}}-\d{{6}})\.xlsx")


def _stamp(name: str, named: re.Pattern[str]) -> datetime | None:
    """The time in a snapshot's name, or None when the name is not one the app writes."""
    if not (m := named.fullmatch(name)):
        return None
    try:
        return datetime.strptime(m.group(1), _STAMP)
    except ValueError:  # the right shape but not a date (data-99991399-...): not ours
        return None


def made_at(copy: Path) -> datetime:
    """The local time in the name of one of the app's own snapshots."""
    return datetime.strptime(copy.stem[-len("YYYYMMDD-HHMMSS-ffffff"):], _STAMP)


def _snapshots(folder: Path, path: Path) -> list[Path]:
    """The app's own snapshots, oldest first. Only names the app writes count: a file the user
    put there by hand (data-copia.xlsx, data-1.xlsx) or a temp file is never rotated out,
    restored by Desfazer or cleared with redo (#163). Nor does an empty file: a window closed while the browser
    wrote a new copy leaves it created and empty (its content only lands when the write is committed), and it would
    block Desfazer as damaged (#164). It is left where it is, never deleted blindly."""
    if not folder.is_dir():
        return []
    named = _named(path)
    return sorted(p for p in folder.iterdir() if _stamp(p.name, named) and p.is_file() and p.stat().st_size > 0)


def _snapshot_name(path: Path, folder: Path) -> Path:
    """A name that sorts after every existing snapshot. Clocks can be coarse (browsers round
    to the millisecond or worse) or go back (local time when summer time ends), so a new
    snapshot must never share a name with an older one (it would replace it) nor sort before
    it (rotation would then delete the newest)."""
    stem = Path(path).stem
    existing = _snapshots(folder, path)
    ts = datetime.now()
    if existing:
        ts = max(ts, _stamp(existing[-1].name, _named(path)) + timedelta(microseconds=1))
    while (dest := folder / f"{stem}-{ts:{_STAMP}}.xlsx").exists():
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


def split_identical(path: Path, snapshots: list[Path]) -> tuple[list[Path], list[Path]]:
    """(the rest, the newest snapshots that are byte-identical to the live file). A save interrupted after its copy and
    before the file (#164) leaves one, and so does opening the newest copy (#322): restoring it would be a Desfazer that
    changes nothing. A save that wrote the same bytes as the one before it is skipped the same way, so that Desfazer
    goes back to the last copy that differs: it changes what the user sees. Left on top, they would come back out of
    order later, so whoever goes past them deletes them; that loses nothing, because the live file, which holds the
    same bytes, is saved first. With nothing to go back to they stay: the only copy is never deleted."""
    n = len(snapshots)
    while n and _same_bytes(path, snapshots[n - 1]):
        n -= 1
    return snapshots[:n], snapshots[n:]


def list_backups(path: Path, every: bool = False) -> list[Path]:
    """The file's own backups, oldest first: what Desfazer goes back to, and how many copies the app says there are.
    Not one that is also in backups/danificados/, byte for byte: put_back found that it does not open (#322). `every`:
    those too."""
    copies, aside = _snapshots(backups_dir(path), path), damaged_dir(path)
    damaged = [p for p in aside.iterdir() if p.is_file()] if aside.is_dir() and not every else []
    return [p for p in copies if not any(_same_bytes(p, d) for d in damaged)]


def list_redo(path: Path) -> list[Path]:
    return _snapshots(redo_dir(path), path)


def set_aside(path: Path) -> int:
    """Move the snapshots of a file that was here before into backups/anteriores/ (owner decision,
    2026-12-24, P0-1): a new workbook starts its own history, so Desfazer and the count of copies never reach
    the old file's, which stay in the folder for the user. That includes backups/redo/: after a Desfazer, the
    old file's latest version may be only there, and a Refazer must not bring it back. No content is ever
    lost: an existing name gets a suffix, unless it already holds the same bytes (a try that stopped halfway).
    Returns how many were set aside."""
    target = backups_dir(path) / "anteriores"
    moved = 0
    for snap in [*list_backups(path, every=True), *list_redo(path)]:
        target.mkdir(parents=True, exist_ok=True)
        dest = _aside(snap, target)
        if dest.exists():
            snap.unlink()  # already there, byte for byte
        else:
            os.replace(snap, dest)
        moved += 1
    return moved


def _aside(src: Path, target: Path) -> Path:
    """Where src goes in a folder of files set aside: under its own name, with a suffix when another file has it. A
    path that exists already holds the same bytes."""
    dest, n = target / src.name, 1
    while dest.exists() and not _same_bytes(src, dest):
        dest, n = target / f"{src.stem}-{n}{src.suffix}", n + 1
    return dest


def damaged_dir(path: Path) -> Path:
    return backups_dir(path) / "danificados"


def put_back(path: Path, copy: Path) -> Path:
    """Put `copy`, one of the file's own backups, in the place of a data file that cannot be read (owner decision,
    2026-12-28, #322). The damaged file is kept first in backups/danificados/, under the time it was set aside, and the
    app never deletes it nor goes back to it: Desfazer, Refazer, the count of copies and the rotation do not look
    there. The copies newer than `copy` do not open either, and the first Desfazer would stop at them: each is kept
    there too, and from then on it is no copy (list_backups). Nothing is moved or deleted, so a try that stops anywhere
    loses nothing and leaves nothing to finish, and a copy that another program repairs is one again.

    `copy` stays in backups/, where Desfazer skips it while the file is the same (split_identical). Returns the damaged
    file's new place."""
    path, target = Path(path), damaged_dir(path)
    newer = [p for p in list_backups(path) if p.name > copy.name]
    target.mkdir(parents=True, exist_ok=True)
    # a try that stopped halfway already kept it
    kept = next((p for p in sorted(target.iterdir()) if p.suffix == path.suffix and _same_bytes(path, p)), None)
    if kept is None:
        kept = atomic_copy(path, _snapshot_name(path, target))
    for p in newer:
        atomic_copy(p, _aside(p, target))
    atomic_copy(copy, path)
    return kept


def clear_redo(path: Path) -> None:
    """A new write starts a new branch of history: what was undone can't be redone."""
    for p in list_redo(path):
        p.unlink()
