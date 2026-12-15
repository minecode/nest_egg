"""Entry point for the browser's Web Worker (roadmap ADR-003): one request in, one response out.

The worker's JavaScript turns each message from the page into a call to handle() and posts the
result back. Bodies cross the boundary as JSON text, so what the page receives is exactly what
the FastAPI harness would have sent. Files cross as bytes.
"""

from __future__ import annotations

import json
import sys
import traceback

from .api import router
from .router import FileResult, Upload, to_json


def handle(method: str, path: str, query: dict | None = None, body: str | None = None,
           files: dict | None = None, fields: dict | None = None) -> dict:
    """files: {name: {"name", "type", "bytes"}}. Returns {"status", "body"} with body as JSON
    text, or {"status", "file": {"name", "type", "bytes"}} for a download."""
    try:
        parsed = json.loads(body) if body else None
    except json.JSONDecodeError as exc:  # FastAPI's answer to a malformed body
        return {"status": 422, "body": to_json({"detail": [
            {"loc": ["body", exc.pos], "msg": "JSON decode error", "type": "json_invalid"}]})}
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
        return {"status": 500, "body": to_json({"detail": "Erro interno do motor", "code": "engine_crash"})}
