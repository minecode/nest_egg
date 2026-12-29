"""Single-folder mode: the browser app's storage model (roadmap ADR-003, step 2.2).

In the browser the user picks ONE folder. It holds data.xlsx and, next to it, backups/
(storage.py puts backups/ and backups/redo/ beside the workbook). The worker copies that
folder into Pyodide's in-memory file system before boot and syncs changes back after each
request, so the engine keeps using plain paths.

FolderStore answers the subset of WorkspaceStore that app/api.py uses, for that one folder,
under the fixed id FOLDER_ID. It keeps no registry: nothing is written outside the folder,
and the folder itself is only written by the normal write path (workbook_ops / storage).
The multi-workspace registry (workspaces.py) stays a development-harness feature.
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

from .storage import is_intact
from .workspaces import WorkspaceError, validate_template

FOLDER_ID = "pasta"
DATA_FILE = "data.xlsx"


class FolderError(Exception):
    """boot() could not open the folder. code and reason are from docs/design/mensagens.md §3."""

    def __init__(self, code: str, detail: str, reason: str | None = None):
        super().__init__(detail)
        self.code = code
        self.detail = detail
        self.reason = reason


def is_damaged(path: Path) -> bool:
    """An .xlsx (or any other zip file) that does not read back whole: cut short, or with a part that does not match
    its checksum. False for a file that never was one: what the person is told is not the same."""
    with open(path, "rb") as f:
        return f.read(4) == b"PK\x03\x04" and not is_intact(path)


class FolderStore:
    def __init__(self, folder: Path, name: str | None = None):
        self.folder = Path(folder)
        self.name = (name or "").strip() or self.folder.name or "Pasta"

    @property
    def path(self) -> Path:
        return self.folder / DATA_FILE

    def check(self) -> None:
        """Raise FolderError unless the folder holds an xlsx of the current format that reads back whole (#362): with
        only one damaged part it would open, fail on the page that reads that part, and refuse every save. Every part
        is read but only the '_app' sheet is parsed, so boot stays fast; a file that is an xlsx but
        not the template fails later on its first read."""
        if not self.path.is_file():
            raise FolderError("folder_empty", "A pasta não tem um ficheiro de dados")
        not_xlsx = FolderError("file_invalid", "O ficheiro de dados da pasta não é um .xlsx válido", reason="not_xlsx")
        if not is_intact(self.path):
            raise FolderError("file_invalid", "O ficheiro de dados da pasta está danificado", reason="damaged") if is_damaged(self.path) else not_xlsx
        from . import workbook_format

        try:
            kind = workbook_format.file_status(self.path)  # ADR-0007: one format, never converted here
        except Exception:  # noqa: BLE001 - an xlsx the reader cannot parse is not a workbook we can open
            raise not_xlsx from None
        if kind != workbook_format.CURRENT:
            raise FolderError(workbook_format.CODES[kind], workbook_format.TEXTS[kind])

    def _info(self) -> dict:
        stamp = datetime.fromtimestamp(self.path.stat().st_mtime).isoformat(timespec="seconds")
        return {"id": FOLDER_ID, "name": self.name, "created_at": stamp, "updated_at": stamp,
                "original_filename": DATA_FILE}

    # -- the WorkspaceStore interface app/api.py uses
    def list(self) -> list[dict]:
        return [self._info()] if self.path.is_file() else []

    def get(self, ws_id: str) -> dict:
        if ws_id != FOLDER_ID or not self.path.is_file():
            raise WorkspaceError(f"Workspace '{ws_id}' não existe", "not_found")
        return self._info()

    def file(self, ws_id: str, checked: bool = True) -> Path:
        """See WorkspaceStore.file: checked refuses a workbook that is not the current format."""
        self.get(ws_id)
        if checked:
            from .workbook_format import require_current
            require_current(self.path)
        return self.path

    def touch(self, ws_id: str) -> None:
        """updated_at is the file's modification time: nothing to record."""

    def rename(self, ws_id: str, name: str) -> dict:
        """The name is the folder's, owned by the browser: kept in memory for this session."""
        self.get(ws_id)
        name = (name or "").strip()
        if not name:
            raise WorkspaceError("O nome não pode ficar vazio")
        self.name = name
        return self._info()

    def replace_file(self, ws_id: str, source: Path, original_filename: str | None = None) -> dict:
        from . import workbook_ops

        self.get(ws_id)
        info = validate_template(source)
        workbook_ops.replace_file(self.path, source)
        return self._info() | {"validation": info}

    def create(self, name: str, source: Path, original_filename: str | None = None) -> dict:
        raise WorkspaceError("Esta pasta já tem um ficheiro de dados")

    def delete(self, ws_id: str) -> None:
        raise WorkspaceError("Não é possível apagar a pasta a partir da app")
