"""One workbook format (ADR-0007): the app opens only workbooks whose '_app' sheet says
`template_version` = app_settings.TEMPLATE_VERSION.

Anything else is refused with a stable code (docs/design/mensagens.md §3) and is never converted
by the app: an old workbook is converted once, outside the app, by scripts/migrate_workbook.py
(which writes a new file and leaves the original as it is).

  current  `template_version` == TEMPLATE_VERSION
  newer    an integer above it (written by a newer app): file_newer_format
  old      no '_app', no version, or anything else: file_old_format
"""

from __future__ import annotations

from pathlib import Path

from . import app_settings

CURRENT, OLD, NEWER = "current", "old", "newer"
CODES = {OLD: "file_old_format", NEWER: "file_newer_format"}
TEXTS = {
    OLD: "Este ficheiro está num formato antigo que o Pé-de-meia já não abre. "
         "Converte-o primeiro para o formato atual. Não alterámos nada.",
    NEWER: "Este ficheiro precisa de uma versão mais recente da app. Recarrega a página para a atualizar.",
}

# Desfazer / Refazer onto a copy from before the conversion (backups/ next to a converted file)
RESTORE_TEXTS = {
    OLD: "Esta cópia de segurança está num formato antigo e não pode ser reposta. Não alterámos nada.",
    NEWER: "Esta cópia de segurança precisa de uma versão mais recente da app. Não alterámos nada.",
}


def status(values) -> str:
    """CURRENT, OLD or NEWER for a workbook's value grids (dict-like: sheet name → rows)."""
    if not app_settings.present(values):
        return OLD
    v = app_settings.version(values)
    if isinstance(v, bool) or not isinstance(v, int):
        return OLD
    if v == app_settings.TEMPLATE_VERSION:
        return CURRENT
    return NEWER if v > app_settings.TEMPLATE_VERSION else OLD


def file_status(path: Path) -> str:
    """status() of a file read straight from disk (not through the cache): an upload, a backup."""
    from .xlsx_reader import XlsxGrids

    grids = XlsxGrids(Path(path))
    try:
        names = grids.sheet_names()
        return status({app_settings.SHEET: grids.values(app_settings.SHEET)} if app_settings.SHEET in names else {})
    finally:
        grids.close()


def error(kind: str):
    """The user error for a workbook that is not the current format."""
    from .workspaces import WorkspaceError

    return WorkspaceError(TEXTS[kind], CODES[kind])


def require_current(path: Path) -> None:
    """Raise the format error unless the workbook at `path` is the current format. Cheap: the
    cached grids, and only the '_app' sheet is parsed."""
    from .workbook_cache import workbook_grids

    values, _ = workbook_grids(Path(path), refresh=False)  # '_app' only: no TODAY() refresh
    kind = status(values)
    if kind != CURRENT:
        raise error(kind)
