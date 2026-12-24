"""A framework-free route table for the API (roadmap ADR-003).

The same handlers serve two transports:
  * app/main.py registers them on FastAPI (development server and tests);
  * app/worker_api.py calls dispatch() inside the browser's Web Worker under Pyodide, where
    FastAPI would add ~850 ms to start-up and ~2 MB to download (measured in the ADR-002 spike).

Handlers are plain functions with FastAPI-style signatures: path parameters by name, one
pydantic body model, uploads typed as Upload, form fields typed as FormField, other simple
parameters from the query string. dispatch() reproduces FastAPI's behaviour for those: the
same status codes and the same {"detail": ..., "code": ...} error bodies, so the frontend cannot tell the
two transports apart.
"""

from __future__ import annotations

import functools
import inspect
import json
import re
import types
import typing
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
from typing import Any, Callable

from pydantic import BaseModel, TypeAdapter, ValidationError


# Stable error codes (docs/design/mensagens.md §3; frontend/src/transport/errors.ts). Every
# error body is {"detail": ..., "code": <one of these>}: the frontend picks its text by code,
# detail is kept for "Detalhes para o suporte" and the screens that still show it.
ERROR_CODES = frozenset({
    "validation", "conflict", "not_found", "precondition", "year_missing", "permission_lost",
    "external_change", "locked_elsewhere", "read_only", "writes_paused", "write_failed",
    "write_refused", "file_invalid", "file_damaged", "cell_not_editable", "too_large",
    "pdf_protected", "pdf_no_text", "pdf_unreadable", "pdf_unrecognized",
    "nothing_to_undo", "offline", "session_expired", "unsupported_browser", "engine_crash",
    "unknown",
    # not in the catalogue yet (proposed): boot() found no data.xlsx in the folder
    "folder_empty",
    # ADR-0007 (mensagens.md §3, 2026-12-19): a workbook in an old format, or one written by a newer app
    "file_old_format", "file_newer_format",
})

_STATUS_CODES = {400: "validation", 404: "not_found", 409: "conflict", 413: "too_large",
                 422: "validation", 500: "engine_crash"}


def error_body(status: int, detail: Any, code: str | None = None, params: dict | None = None) -> dict:
    """The one shape of every error answer, on both transports. params (what failed, for the app to word it)
    only when the error has them."""
    code = code or _STATUS_CODES.get(status, "unknown")
    body = {"detail": detail, "code": code if code in ERROR_CODES else "unknown"}
    if params:
        body["params"] = params
    return body


class ApiError(Exception):
    """An HTTP-style error with a status and a detail (FastAPI's HTTPException equivalent).
    code defaults from the status (404 → not_found, 422 → validation…)."""

    def __init__(self, status: int, detail: Any, code: str | None = None):
        super().__init__(detail)
        self.status = status
        self.detail = detail
        self.code = code


@dataclass(frozen=True)
class Upload:
    """An uploaded file: its name and bytes."""
    filename: str
    data: bytes
    content_type: str = "application/octet-stream"


class FormField(str):
    """Marks a handler parameter that comes from a multipart form field, not the query."""


@dataclass(frozen=True)
class FileResult:
    """A file to send back (a download). Exactly one of path / data is set."""
    filename: str
    media_type: str
    path: Path | None = None
    data: bytes | None = None

    def read(self) -> bytes:
        return self.data if self.data is not None else Path(self.path).read_bytes()


@dataclass
class Route:
    method: str
    path: str
    func: Callable
    pattern: re.Pattern = field(init=False)
    params: list[tuple[str, Any, Any]] = field(init=False)  # (name, annotation, default)

    def __post_init__(self):
        self.pattern = re.compile("^" + re.sub(r"\{(\w+)\}", r"(?P<\1>[^/]+)", self.path) + "$")
        hints = typing.get_type_hints(self.func)
        self.params = [(p.name, hints.get(p.name, str), p.default)
                       for p in inspect.signature(self.func).parameters.values()]


class Router:
    def __init__(self):
        self.routes: list[Route] = []
        self.error_handlers: list[tuple[tuple[type, ...], int]] = []

    def route(self, method: str, path: str):
        def register(func):
            self.routes.append(Route(method.upper(), path, func))
            return func
        return register

    def get(self, path: str):
        return self.route("GET", path)

    def post(self, path: str):
        return self.route("POST", path)

    def put(self, path: str):
        return self.route("PUT", path)

    def patch(self, path: str):
        return self.route("PATCH", path)

    def delete(self, path: str):
        return self.route("DELETE", path)

    def user_errors(self, *types: type, status: int = 400):
        """Exceptions whose message is meant for the user, answered with {"detail": str(exc),
        "code": exc.code} (code "validation" when the exception has none)."""
        self.error_handlers.append((types, status))

    # ------------------------------------------------------------------ dispatch
    def match(self, method: str, path: str) -> tuple[Route, dict[str, str]]:
        allowed = False
        for r in self.routes:
            m = r.pattern.match(path)
            if m:
                if r.method == method.upper():
                    return r, m.groupdict()
                allowed = True
        raise ApiError(405 if allowed else 404, "Method Not Allowed" if allowed else "Not Found")

    def dispatch(self, method: str, path: str, *, query: dict[str, str] | None = None, body: Any = None,
                 files: dict[str, Upload] | None = None, fields: dict[str, str] | None = None
                 ) -> tuple[int, Any]:
        """(status, payload). payload is JSON-ready data or a FileResult."""
        try:
            route, path_args = self.match(method, path)
            kwargs = _bind(route, path_args, query or {}, body, files or {}, fields or {})
            return 200, route.func(**kwargs)
        except ApiError as exc:
            return exc.status, error_body(exc.status, exc.detail, exc.code)
        except _Invalid as exc:
            return 422, error_body(422, exc.errors)
        except ValidationError as exc:  # raised inside a handler (a model built there)
            return 422, error_body(422, validation_detail(exc.errors()))
        except Exception as exc:
            for types, status in self.error_handlers:
                if isinstance(exc, types):
                    return status, user_error_body(exc)
            raise


def user_error_body(exc: Exception) -> dict:
    return error_body(400, str(exc), getattr(exc, "code", None) or "validation", getattr(exc, "params", None))


class _Invalid(Exception):
    def __init__(self, errors: list[dict]):
        self.errors = errors


def validation_detail(errors) -> list[dict]:
    """FastAPI's 422 shape without echoing the submitted values: they can be NaN/Infinity
    (which JSON cannot encode) and may carry financial data."""
    return [{"loc": list(e.get("loc", ())), "msg": e.get("msg", ""), "type": e.get("type", "")} for e in errors]


@functools.lru_cache(maxsize=None)
def _adapter(annotation) -> TypeAdapter:
    return TypeAdapter(annotation)


def _scalar(name: str, raw: str, annotation, where: str):
    """Convert a path/query string exactly as FastAPI does: pydantic's lax validation."""
    try:
        return _adapter(annotation).validate_python(raw)
    except ValidationError as exc:
        raise _Invalid(validation_detail([e | {"loc": (where, name, *e.get("loc", ()))} for e in exc.errors()]))


def _bind(route: Route, path_args, query, body, files, fields) -> dict:
    kwargs = {}
    missing = []
    for name, annotation, default in route.params:
        if name in path_args:
            kwargs[name] = _scalar(name, path_args[name], annotation, "path")
        elif inspect.isclass(annotation) and issubclass(annotation, BaseModel):
            if body is None:
                missing.append({"loc": ["body"], "msg": "Field required", "type": "missing"})
                continue
            try:
                kwargs[name] = annotation.model_validate(body)
            except ValidationError as exc:
                raise _Invalid(validation_detail([e | {"loc": ("body", *e.get("loc", ()))} for e in exc.errors()]))
        elif annotation is Upload:
            if name in files:
                kwargs[name] = files[name]
            else:
                missing.append({"loc": ["body", name], "msg": "Field required", "type": "missing"})
        elif annotation is FormField or (typing.get_origin(annotation) is not None and FormField in typing.get_args(annotation)):
            if name in fields:
                kwargs[name] = fields[name]
            elif default is inspect.Parameter.empty:
                missing.append({"loc": ["body", name], "msg": "Field required", "type": "missing"})
            else:
                kwargs[name] = default
        elif name in query:
            kwargs[name] = _scalar(name, query[name], annotation, "query")
        elif default is not inspect.Parameter.empty:
            kwargs[name] = default
        else:
            missing.append({"loc": ["query", name], "msg": "Field required", "type": "missing"})
    if missing:
        raise _Invalid(missing)
    return kwargs


# ------------------------------------------------------------------ JSON
def jsonable(value):
    """What FastAPI's encoder produces for the values the handlers return."""
    if isinstance(value, dict):
        return {str(k): jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [jsonable(v) for v in value]
    if isinstance(value, BaseModel):
        return value.model_dump(mode="json")
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, Path):
        return str(value)
    return value


def to_json(value) -> str:
    """Like Starlette's JSONResponse: NaN/Infinity are refused rather than sent as invalid JSON."""
    return json.dumps(jsonable(value), ensure_ascii=False, allow_nan=False, separators=(",", ":"))
