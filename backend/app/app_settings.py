"""Settings that belong to the data live inside the workbook, in a hidden sheet '_app'
(roadmap P0-5): they travel with the file and its backups, and Desfazer restores them
together with the numbers.

  A        | B                    | C, D, …
  Chave    | Valor (JSON)         | continuation of a long value
  colors   | {"Ana": "#2563eb"}   |

A value longer than one cell allows is split across the following columns. The sheet is
created hidden on the first write; people can unhide it in Excel, but the app owns it.
Keys the app doesn't know are kept untouched (written by a newer version).

The row `template_version` marks the workbook's format (ADR-0007, roadmap P0-8): the app opens only
TEMPLATE_VERSION (workbook_format.py). Only the migration script (scripts/migrate_workbook.py) writes it.
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path

from .xlsx_writer import cell_ref

SHEET = "_app"
HEADER = ["Chave", "Valor (JSON)"]
CHUNK = 30000  # Excel allows 32,767 characters per cell
# keys the app writes. Older ones it no longer uses (salary_mode, irs_profiles, irs_periods: ADR-0009) stay in
# the sheet like any unknown key
KEYS = ("colors", "projection", "income_rules", "import_rules", "income_categories", "emergency_fund", "year_horizon",
        "household")
VERSION_KEY = "template_version"
TEMPLATE_VERSION = 2  # the one format the app opens (ADR-0007); 2: no Google Sheets formulas (#230, ADR-0008)
_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")

log = logging.getLogger(__name__)


def _ops():
    from . import workbook_ops
    return workbook_ops


def _rows(values) -> list[tuple[int, str, str]]:
    """(row number, key, JSON text) for every non-empty key row."""
    out = []
    for r, row in enumerate((values.get(SHEET) or [])[1:], start=2):
        key = row[0] if row else None
        if key in (None, ""):
            continue
        text = "".join("" if v is None else str(v) for v in row[1:])
        out.append((r, str(key).strip(), text))
    return out


def _clean(key: str, value):
    """Values come from a file the user can edit: keep only what is safe to hand to the UI."""
    if key == "colors":
        if not isinstance(value, dict):
            return {}
        return {str(kind): {str(n): c for n, c in bucket.items() if isinstance(c, str) and _COLOR.match(c)}
                for kind, bucket in value.items() if isinstance(bucket, dict)}
    if key == "year_horizon":
        from . import years
        return years.clean_horizon(value)
    if key == "household":  # the household's name (the setup of a new workbook, P0-1)
        return " ".join(str(value).split())[:60] if isinstance(value, str) else None
    if key == "emergency_fund":
        from . import emergency_fund
        return emergency_fund.clean(value)
    return value


def present(values) -> bool:
    return SHEET in values


def version(values):
    """The `template_version` row as written (any JSON value), or None without one."""
    for _, key, text in _rows(values):
        if key == VERSION_KEY:
            try:
                return json.loads(text)
            except ValueError:
                return text
    return None


def read(values) -> dict:
    out = {}
    for _, key, text in _rows(values):
        if key == VERSION_KEY:  # the format, not a setting (workbook_format.py)
            continue
        try:
            value = _clean(key, json.loads(text))
            if value is not None:
                out[key] = value
        except (ValueError, TypeError, ArithmeticError):  # a hand-edited value never breaks the settings
            log.warning("Definição '%s' ilegível na folha %s; ignorada", key, SHEET)
    return out


def _chunks(value) -> list[str]:
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    return [text[i:i + CHUNK] for i in range(0, len(text), CHUNK)] or [""]


def edit_settings(doc, ctx, changes: dict) -> None:
    """Apply {key: value} (None deletes the key) to the '_app' sheet inside a commit. Lookups go
    through ctx, so earlier edits of the same transaction are seen."""
    if SHEET not in doc.sheet_names():
        doc.add_sheet(SHEET, hidden=True)
        for i, h in enumerate(HEADER, 1):
            doc.set_value(SHEET, cell_ref(1, i), h)
    for key, value in changes.items():
        last = ctx.max_row(SHEET)
        row = next((r for r in range(2, last + 1) if ctx.label(SHEET, r).strip() == key), None)
        if row is None:
            if value is None:
                continue
            row = max(last + 1, 2)
        chunks = [] if value is None else _chunks(value)
        doc.set_value(SHEET, cell_ref(row, 1), None if value is None else key)
        for i, text in enumerate(chunks):
            doc.set_value(SHEET, cell_ref(row, 2 + i), text)
        c = 2 + len(chunks)
        while ctx.cell(SHEET, row, c) not in (None, ""):  # leftovers of a longer value
            doc.set_value(SHEET, cell_ref(row, c), None)
            c += 1


def edit_version(doc, ctx) -> None:
    """Inside a commit: mark the workbook as the current format (only the migration does this)."""
    edit_settings(doc, ctx, {VERSION_KEY: TEMPLATE_VERSION})


def write(path: Path, **changes) -> dict:
    """Set settings (None deletes). Joins the current transaction when there is one."""
    unknown = set(changes) - set(KEYS)
    if unknown:
        raise _ops().OpError(f"Definição desconhecida: {', '.join(sorted(unknown))}")
    return _ops()._commit(path, lambda doc, ctx: edit_settings(doc, ctx, changes) or {})
