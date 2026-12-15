"""A test client with FastAPI TestClient's interface that calls app/router.py directly, the way
the browser's Web Worker does. test_api.py runs every test through both clients, so the two
transports are proven to answer alike (roadmap ADR-003)."""
from __future__ import annotations

import json
from urllib.parse import parse_qsl, urlsplit

from app.router import FileResult, Upload, to_json


class RouterResponse:
    def __init__(self, status: int, payload):
        self.status_code = status
        if isinstance(payload, FileResult):
            self.content = payload.read()
            self.headers = {"content-type": payload.media_type,
                            "content-disposition": f'attachment; filename="{payload.filename}"'}
        else:
            # through JSON text, as the worker sends it: proves the payload is serialisable
            self.content = to_json(payload).encode()
            self.headers = {"content-type": "application/json"}

    @property
    def text(self) -> str:
        return self.content.decode("utf-8", "replace")

    def json(self):
        return json.loads(self.content)


class RouterClient:
    def __init__(self, router):
        self.router = router

    def request(self, method: str, url: str, *, json=None, data=None, files=None, content=None,
                params=None, headers=None) -> RouterResponse:
        parts = urlsplit(url)
        query = dict(parse_qsl(parts.query))
        query.update({k: str(v) for k, v in (params or {}).items()})
        body = json
        if content is not None:
            import json as _json
            body = _json.loads(content)
        uploads = {}
        for name, spec in (files or {}).items():
            filename, src = spec[0], spec[1]
            raw = src.read() if hasattr(src, "read") else bytes(src)
            uploads[name] = Upload(filename, raw, spec[2] if len(spec) > 2 else "application/octet-stream")
        fields = {k: str(v) for k, v in (data or {}).items()}
        status, payload = self.router.dispatch(method, parts.path, query=query, body=body,
                                               files=uploads, fields=fields)
        return RouterResponse(status, payload)

    def get(self, url, **kw):
        return self.request("GET", url, **kw)

    def post(self, url, **kw):
        return self.request("POST", url, **kw)

    def put(self, url, **kw):
        return self.request("PUT", url, **kw)

    def patch(self, url, **kw):
        return self.request("PATCH", url, **kw)

    def delete(self, url, **kw):
        return self.request("DELETE", url, **kw)
