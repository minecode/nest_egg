"""FastAPI harness over the framework-free API (app/api.py). Run: uvicorn app.main:app --port 8765
(from backend/).

The development server and the tests use it; the browser app calls the same handlers through
app/router.py inside a Web Worker instead (roadmap ADR-003). Every JSON route is registered
straight from the route table; only uploads and downloads need a small FastAPI wrapper.
"""

from __future__ import annotations

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import ValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import api
from .api import router, store  # noqa: F401  (store: tests reset its cache)
from .router import ApiError, FileResult, FormField, Upload, error_body, user_error_body, validation_detail

app = FastAPI(title="Financial tool")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5180", "http://127.0.0.1:5180"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(ApiError)
async def _api_error(_: Request, exc: ApiError):
    return JSONResponse(status_code=exc.status, content=error_body(exc.status, exc.detail, exc.code))


@app.exception_handler(StarletteHTTPException)
async def _http_error(_: Request, exc: StarletteHTTPException):
    """No such route (404) or wrong method (405): same body as app/router.py's."""
    return JSONResponse(status_code=exc.status_code, content=error_body(exc.status_code, exc.detail),
                        headers=getattr(exc, "headers", None))


for _types, _status in router.error_handlers:
    async def _user_error(_: Request, exc: Exception, status=_status):
        return JSONResponse(status_code=status, content=user_error_body(exc))

    for _t in _types:
        app.add_exception_handler(_t, _user_error)


@app.exception_handler(RequestValidationError)
async def _validation_error(_: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content=error_body(422, validation_detail(exc.errors())))


@app.exception_handler(ValidationError)
async def _handler_validation_error(_: Request, exc: ValidationError):
    """A model built inside a handler: same answer as app/router.py gives."""
    return JSONResponse(status_code=422, content=error_body(422, validation_detail(exc.errors())))


async def _upload(file: UploadFile) -> Upload:
    return Upload(file.filename or "", await file.read(), file.content_type or "application/octet-stream")


def _file_response(result: FileResult):
    if result.path is not None:
        return FileResponse(result.path, filename=result.filename, media_type=result.media_type)
    return Response(result.data, media_type=result.media_type,
                    headers={"Content-Disposition": f'attachment; filename="{result.filename}"'})


# ------------------------------------------------------------------ uploads and downloads

@app.post("/api/workspaces")
async def create_workspace(name: str = Form(...), file: UploadFile = File(...)):
    return api.create_workspace(FormField(name), await _upload(file))


@app.put("/api/workspaces/{ws_id}/file")
async def replace_workspace_file(ws_id: str, file: UploadFile = File(...)):
    return api.replace_workspace_file(ws_id, await _upload(file))


@app.get("/api/workspaces/{ws_id}/file")
def download_workspace_file(ws_id: str):
    return _file_response(api.download_workspace_file(ws_id))


@app.post("/api/w/{ws_id}/statement")
async def read_statement(ws_id: str, file: UploadFile = File(...), password: str | None = Form(None),
                         year: str | None = Form(None), month: str | None = Form(None), account: str | None = Form(None)):
    def field(v):
        return FormField(v) if v is not None else None
    return api.read_statement(ws_id, await _upload(file), field(password), field(year), field(month), field(account))


_WRAPPED = {(r.methods and next(iter(r.methods)), r.path) for r in app.routes if hasattr(r, "methods")}

# ------------------------------------------------------------------ every JSON route, from the table

for _route in router.routes:
    if (_route.method, _route.path) not in _WRAPPED:
        app.add_api_route(_route.path, _route.func, methods=[_route.method])
