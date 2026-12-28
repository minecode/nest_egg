"""Workspaces: named workbooks that follow the 'Balanço financeiro' template.

Layout on disk (WORKSPACES_DIR, default <project>/workspaces):
    workspaces.json          registry [{id, name, created_at, updated_at, original_filename}]
                             (a 'settings' entry is legacy: settings now live in the workbook, app/app_settings.py)
    <id>/data.xlsx           the workbook the app reads and writes
    <id>/backups/            copies taken before every write / file replacement
    .trash/<id>-<timestamp>/ deleted workspaces (recoverable by hand)
"""

from __future__ import annotations

import json
import shutil
import threading
import uuid
from datetime import datetime
from pathlib import Path

from .legacy_reader import find_month_header, read_summary_tab, year_from_tab
from .parsing import normalize
from .storage import atomic_copy, is_intact


class WorkspaceError(ValueError):
    """A message for the user; code is the stable error code (docs/design/mensagens.md §3)."""

    def __init__(self, message: str = "", code: str = "validation"):
        super().__init__(message)
        self.code = code


def validate_template(path: Path, check_format: bool = True) -> dict:
    """Check that a workbook follows the template and, with check_format, that it is the one format
    the app opens (ADR-0007; workbook_format.py). Returns {years, people, warnings}."""
    import openpyxl

    from . import workbook_format

    if not is_intact(path):  # a damaged part the checks below do not read would only show up at the first save
        raise WorkspaceError("Não é um ficheiro .xlsx válido", "file_invalid")
    try:
        wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    except Exception as exc:  # noqa: BLE001 - any parse failure means "not an xlsx"
        raise WorkspaceError(f"Não é um ficheiro .xlsx válido ({exc.__class__.__name__})", "file_invalid")
    try:
        names = wb.sheetnames
        errors, warnings = [], []
        summary = next((n for n in names if normalize(n) == "sumario"), None)
        people: list[str] = []
        if not summary:
            errors.append("falta o separador 'Sumário'")
        else:
            rows = [list(r) for r in wb[summary].iter_rows(max_row=3, values_only=True)]
            try:
                people = read_summary_tab(summary, rows).people
            except ValueError:
                errors.append("o 'Sumário' não tem a coluna 'Mês' na primeira linha")
        income = [n for n in names if normalize(n).startswith("receitas") and year_from_tab(n)]
        expenses = [n for n in names if normalize(n).startswith("despesas") and year_from_tab(n)]
        if not income:
            errors.append("não há separadores 'Receitas AA'")
        if not expenses:
            errors.append("não há separadores 'Despesas AA'")
        for name in income + expenses:
            head = [list(r) for r in wb[name].iter_rows(max_row=5, values_only=True)]
            if not find_month_header(head):
                warnings.append(f"'{name}' não tem cabeçalho de meses e será ignorado")
        if errors:
            raise WorkspaceError("O ficheiro não segue o template: " + "; ".join(errors), "file_invalid")
        if check_format:
            kind = workbook_format.file_status(path)
            if kind != workbook_format.CURRENT:
                raise workbook_format.error(kind)
        years = sorted({year_from_tab(n) for n in income + expenses})
        return {"years": years, "people": people, "warnings": warnings}
    finally:
        wb.close()


class WorkspaceStore:
    def __init__(self, root: Path):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.registry = self.root / "workspaces.json"
        self._lock = threading.RLock()

    # -- registry
    def _load(self) -> list[dict]:
        if not self.registry.exists():
            return []
        return json.loads(self.registry.read_text(encoding="utf-8"))["workspaces"]

    def _save(self, items: list[dict]) -> None:
        tmp = self.registry.with_suffix(".tmp")
        tmp.write_text(json.dumps({"workspaces": items}, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self.registry)

    def list(self) -> list[dict]:
        with self._lock:
            return self._load()

    def get(self, ws_id: str) -> dict:
        ws = next((w for w in self.list() if w["id"] == ws_id), None)
        if not ws:
            raise WorkspaceError(f"Workspace '{ws_id}' não existe", "not_found")
        return ws

    def file(self, ws_id: str, checked: bool = True) -> Path:
        """The workspace's workbook. checked: refuse one that is not the current format (ADR-0007);
        only the download of the file itself skips it."""
        self.get(ws_id)
        path = self.root / ws_id / "data.xlsx"
        if checked:
            from .workbook_format import require_current
            require_current(path)
        return path

    # -- mutations
    def create(self, name: str, source: Path, original_filename: str | None = None, check_format: bool = True) -> dict:
        name = (name or "").strip()
        if not name:
            raise WorkspaceError("Dá um nome ao workspace")
        with self._lock:
            items = self._load()
            if any(normalize(w["name"]) == normalize(name) for w in items):
                raise WorkspaceError(f"Já existe um workspace chamado '{name}'")
            info = validate_template(source, check_format)
            ws_id = uuid.uuid4().hex[:10]
            folder = self.root / ws_id
            folder.mkdir(parents=True)
            atomic_copy(source, folder / "data.xlsx")
            now = datetime.now().isoformat(timespec="seconds")
            ws = {"id": ws_id, "name": name, "created_at": now, "updated_at": now,
                  "original_filename": original_filename}
            items.append(ws)
            self._save(items)
            return ws | {"validation": info}

    def rename(self, ws_id: str, name: str) -> dict:
        name = (name or "").strip()
        if not name:
            raise WorkspaceError("O nome não pode ficar vazio")
        with self._lock:
            items = self._load()
            if any(normalize(w["name"]) == normalize(name) and w["id"] != ws_id for w in items):
                raise WorkspaceError(f"Já existe um workspace chamado '{name}'")
            ws = next((w for w in items if w["id"] == ws_id), None)
            if not ws:
                raise WorkspaceError(f"Workspace '{ws_id}' não existe", "not_found")
            ws["name"] = name
            ws["updated_at"] = datetime.now().isoformat(timespec="seconds")
            self._save(items)
            return ws

    def replace_file(self, ws_id: str, source: Path, original_filename: str | None = None) -> dict:
        from . import workbook_ops

        info = validate_template(source)
        with self._lock:
            items = self._load()
            ws = next((w for w in items if w["id"] == ws_id), None)
            if not ws:
                raise WorkspaceError(f"Workspace '{ws_id}' não existe", "not_found")
            workbook_ops.replace_file(self.root / ws_id / "data.xlsx", source)
            ws["updated_at"] = datetime.now().isoformat(timespec="seconds")
            ws["original_filename"] = original_filename or ws.get("original_filename")
            self._save(items)
            return ws | {"validation": info}

    def touch(self, ws_id: str) -> None:
        with self._lock:
            items = self._load()
            for w in items:
                if w["id"] == ws_id:
                    w["updated_at"] = datetime.now().isoformat(timespec="seconds")
            self._save(items)

    def delete(self, ws_id: str) -> None:
        with self._lock:
            items = self._load()
            if not any(w["id"] == ws_id for w in items):
                raise WorkspaceError(f"Workspace '{ws_id}' não existe", "not_found")
            folder = self.root / ws_id
            if folder.exists():
                trash = self.root / ".trash"
                trash.mkdir(exist_ok=True)
                shutil.move(str(folder), trash / f"{ws_id}-{datetime.now():%Y%m%d-%H%M%S}")
            self._save([w for w in items if w["id"] != ws_id])

    def seed(self, name: str, source: Path) -> None:
        """Create a first workspace from an existing file when the registry is empty. The format is
        not checked here: an old file is still registered, and opening it says what is wrong."""
        with self._lock:
            if not self._load() and Path(source).exists():
                self.create(name, Path(source), Path(source).name, check_format=False)
