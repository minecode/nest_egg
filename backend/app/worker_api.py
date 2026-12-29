"""Entry point for the browser's Web Worker (roadmap ADR-003): one request in, one response out.

The worker's JavaScript turns each message from the page into a call to handle() and posts the
result back. Bodies cross the boundary as JSON text, so what the page receives is exactly what
the FastAPI harness would have sent. Files cross as bytes.
"""

from __future__ import annotations

import json
import sys
import traceback
from pathlib import Path

from . import api
from .api import router
from .router import FileResult, Upload, error_body, to_json


def boot(folder: str, name: str | None = None) -> dict:
    """Serve the single workbook at <folder>/data.xlsx (the browser's folder model).

    Returns {"ws_id", "name"}: the existing /api/w/{ws_id}/... routes then work unchanged
    through handle(). On failure returns {"code", "detail"} instead (codes: folder_empty,
    file_invalid) and the previous state is kept; with file_invalid, also "reason" ("damaged", a file that does not
    read back whole, #362, or "not_xlsx") and "params": what the folder has to go back to (_copies, #322). Writes nothing; may be called again (a new
    folder, or the same one after the worker replaced data.xlsx from outside): cached grids
    of that file are dropped so the next read sees the current bytes."""
    from .folder import FOLDER_ID, FolderError, FolderStore
    from .workbook_cache import forget

    fs = FolderStore(Path(folder), name)
    try:
        fs.check()
    except FolderError as exc:
        out = {"code": exc.code, "detail": exc.detail}
        return out | {"reason": exc.reason, "params": _copies(fs.path)} if exc.code == "file_invalid" else out
    forget(fs.path)
    api._folder = fs
    api.store.cache_clear()
    return {"ws_id": FOLDER_ID, "name": fs.name}


def _copies(path: Path) -> dict:
    """What the screen says when the data file cannot be read (ligar-pasta.md §3, 3d): {"copies": how many backups the
    folder has, "copy": the newest one that opens, or None}. In "copy": "name"; "at", the local time it was made, which
    is before the change it was made for; "skipped", how many newer ones do not open."""
    from . import storage, workbook_ops

    copies = storage.list_backups(path)
    copy = workbook_ops.newest_copy(path)
    if copy is None:
        return {"copies": len(copies), "copy": None}
    return {"copies": len(copies), "copy": {"name": copy.name, "at": storage.made_at(copy).isoformat(timespec="seconds"),
                                            "skipped": sum(c.name > copy.name for c in copies)}}


def open_copy(folder: str, copy: str, name: str | None = None) -> dict:
    """«Abrir a cópia mais recente» (#322): put the newest backup that opens in the place of <folder>/data.xlsx, which
    cannot be read and is kept in backups/danificados/, then serve it like boot().

    Nothing is replaced when the data file is not damaged (it opens now, it is gone, or it is of another format): the
    answer is then boot()'s. `copy` is the name in boot()'s params; when another one would be opened, the answer is
    boot()'s error, with what there is now. Any other failure returns {"code", "detail"} and changes no file."""
    from .folder import DATA_FILE
    from .workbook_ops import OpError, open_copy as put_in_place

    now = boot(folder, name)
    if now.get("code") != "file_invalid" or (now["params"]["copy"] or {}).get("name") != copy:
        return now
    try:
        put_in_place(Path(folder) / DATA_FILE, copy)
    except OpError as exc:
        return {"code": exc.code, "detail": str(exc)}
    except Exception as exc:  # noqa: BLE001 - where it failed, never the values: the type and the frames only
        frames = "".join(traceback.format_list(traceback.extract_tb(exc.__traceback__)))
        print(f"engine error {type(exc).__name__} on open_copy\n{frames}", file=sys.stderr)
        return {"code": "engine_crash", "detail": "Não foi possível abrir a cópia de segurança"}
    return boot(folder, name)


def create(folder: str, body: str, name: str | None = None) -> dict:
    """Start from nothing (P0-1, #274): create <folder>/data.xlsx from the setup's answers (JSON text, see
    blank_workbook.clean), then serve it like boot(). Never over an existing data.xlsx.

    Returns boot()'s {"ws_id", "name"} plus "household" (the name given) and "previous_backups" (how many copies
    of a file that was here before were set aside in backups/anteriores/). On failure returns {"code", "detail"}
    plus "params" ({"field", "rule", ...}) when the engine knows which answer failed (validation, conflict), and
    the folder is left as it was."""
    from . import blank_workbook
    from .folder import DATA_FILE
    from .workbook_ops import OpError

    try:
        params = json.loads(body) if body else None
    except json.JSONDecodeError:
        params = None
    if not isinstance(params, dict):
        return {"code": "validation", "detail": "Faltam os dados para criar o ficheiro"}
    try:
        made = blank_workbook.create(Path(folder) / DATA_FILE, params)
    except OpError as exc:
        out = {"code": exc.code, "detail": str(exc)}
        if exc.params:
            out["params"] = exc.params
        return out
    except FileExistsError:
        return {"code": "conflict", "detail": "A pasta já tem um ficheiro de dados"}
    except Exception as exc:  # noqa: BLE001 - never the answers in the log: the type and the frames only
        frames = "".join(traceback.format_list(traceback.extract_tb(exc.__traceback__)))
        print(f"engine error {type(exc).__name__} on create\n{frames}", file=sys.stderr)
        return {"code": "engine_crash", "detail": "Não foi possível criar o ficheiro de dados"}
    out = boot(folder, name)
    if "ws_id" in out:
        out |= {"household": made["household"], "previous_backups": made["previous_backups"]}
    return out


def handle(method: str, path: str, query: dict | None = None, body: str | None = None,
           files: dict | None = None, fields: dict | None = None) -> dict:
    """files: {name: {"name", "type", "bytes"}}. Returns {"status", "body"} with body as JSON
    text, or {"status", "file": {"name", "type", "bytes"}} for a download."""
    try:
        parsed = json.loads(body) if body else None
    except json.JSONDecodeError as exc:  # FastAPI's answer to a malformed body
        return {"status": 422, "body": to_json(error_body(422, [
            {"loc": ["body", exc.pos], "msg": "JSON decode error", "type": "json_invalid"}]))}
    try:
        uploads = {k: Upload(f["name"], bytes(f["bytes"]), f.get("type") or "application/octet-stream")
                   for k, f in (files or {}).items()}
        status, payload = router.dispatch(method, path, query=query or {},
                                          body=parsed,
                                          files=uploads, fields=fields or {})
        if isinstance(payload, FileResult):
            return {"status": status, "file": {"name": payload.filename, "type": payload.media_type,
                                               "bytes": payload.read()}}
        return {"status": status, "body": to_json(payload)}
    except Exception as exc:
        # Engine crash. Report where, never the values involved (they can be financial data):
        # exception type and stack frames only, no message.
        frames = "".join(traceback.format_list(traceback.extract_tb(exc.__traceback__)))
        print(f"engine error {type(exc).__name__} on {method} {path}\n{frames}", file=sys.stderr)
        return {"status": 500, "body": to_json(error_body(500, "Erro interno do motor", "engine_crash"))}
