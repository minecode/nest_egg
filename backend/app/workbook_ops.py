"""Template-aware write operations on a workspace workbook.

Every operation:
  1. backs the file up (workspaces/<id>/backups/),
  2. edits the input cells surgically (xlsx_writer.XlsxDoc),
  3. recalculates every formula with app/formula.py and writes the new cached values.
The app reads those cached values (the Sumário, each category's total), so the recalculation is
the app's own calculation, not a service to Excel (ADR-0008): never skip it.

Expense/other-income cells keep the workbook's convention =SUM(a,b,c): a new value is appended
as another argument. An optional note travels inside the formula as +N("nota"), which is 0, so
the note travels with the value without changing totals (ADR-0008, workbook format).
"""

from __future__ import annotations

import math
import re
import threading
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

from .legacy_reader import PAYSLIP_LABELS, find_month_header
from .parsing import (MONTHS_PT, date_in_window, formula_items, join_item_note, month_number, normalize,
                      parse_number, split_item_note, split_net_extras)
from . import storage
from .workbook_cache import Overlay, forget, store_grids, write_grids
from .xlsx_writer import XlsxDoc, cell_ref

GOALS_SHEET = "Objetivos"
GOALS_HEADER = ["Nome", "Valor", "Data", "Métrica", "Nota", "Criado em"]
GOAL_METRICS = {"total": "Património total", "poupanca": "Poupança", "investimento": "Investimento", "disponivel": "Disponível",
                "outras_contas": "Outras contas"}

_locks: dict[str, threading.Lock] = {}


class OpError(ValueError):
    """A message for the user; code is the stable error code (docs/design/mensagens.md §3). params, when given,
    says what failed in a form the app can word itself (e.g. {"field": "people.0.name", "rule": "too_long",
    "max": 60}): the message is then only a support detail. Never values the user did not type."""

    def __init__(self, message: str = "", code: str = "validation", *, params: dict | None = None):
        super().__init__(message)
        self.code = code
        self.params = params


def _lock(path: Path) -> threading.RLock:
    return _locks.setdefault(str(path.resolve()), threading.RLock())


@dataclass
class Context:
    """Current grids of the workbook, used to locate rows/columns before editing.

    Lookups see the edits already made in this commit (doc.edits), so several operations in
    one batch can touch the same cell or category.
    """
    values: dict[str, list[list]]
    formulas: dict[str, list[list]]
    doc: XlsxDoc | None = None

    def _pending(self, sheet, row, col):
        if self.doc is None:
            return None, None
        ref = cell_ref(row, col)
        for s, r, kind, payload in reversed(self.doc.edits):
            if s == sheet and r == ref:
                return kind, payload
        return None, None

    def cell(self, sheet, row, col, formulas=False):
        kind, payload = self._pending(sheet, row, col)
        if kind == "value":
            return payload
        if kind == "formula":
            return payload if formulas else None
        grid = (self.formulas if formulas else self.values).get(sheet) or []
        if row - 1 < len(grid) and col - 1 < len(grid[row - 1]):
            return grid[row - 1][col - 1]
        return None

    def label(self, sheet, row) -> str:
        v = self.cell(sheet, row, 1)
        return "" if v is None else str(v)

    def max_row(self, sheet) -> int:
        n = len(self.values.get(sheet) or [])
        if self.doc:
            from .xlsx_writer import split_cell

            n = max([n] + [split_cell(r)[0] for s, r, _, _ in self.doc.edits if s == sheet])
        return n


@dataclass
class Transaction:
    """One unit of work on a workbook: every operation run inside it edits the same document,
    and the block ends with one recalculation, one save and one backup (one Desfazer).
    result gets 'recalculated' and 'backup' when the block saves."""
    path: Path
    doc: XlsxDoc
    ctx: Context
    result: dict = field(default_factory=dict)


_current: ContextVar[Transaction | None] = ContextVar("workbook_transaction", default=None)


@contextmanager
def transaction(path: Path, make_backup: bool = True):
    """with transaction(path) as tx: op1(path, ...); op2(path, ...)  → saved once at the end.

    If the block raises, nothing is written. Nested blocks on the same file join the outer one."""
    path = Path(path)
    outer = _current.get()
    if outer is not None:
        if outer.path.resolve() != path.resolve():
            raise RuntimeError("Uma transação não pode abranger dois ficheiros")
        yield outer
        return
    with _lock(path):
        values, disk, formulas = write_grids(path)
        doc = XlsxDoc(path)
        tx = Transaction(path, doc, Context(values, formulas, doc))
        token = _current.set(tx)
        try:
            yield tx
        finally:
            _current.reset(token)
        tx.result = _save(path, disk, formulas, doc, make_backup)


def _save(path: Path, values, formulas, doc: XlsxDoc, make_backup: bool) -> dict:
    """Recalculate after doc.edits, write the cached values, save atomically, refresh the cache.
    `values` are the cached values as they are in the file (not the ones refreshed in memory for
    today), so a value that went stale since the last save (TODAY()) is among the changes written."""
    from .workbook_calc import WorkbookCalc
    from .xlsx_writer import split_cell

    day = _today()  # the day the values below are computed for (store_grids)
    doc.request_full_recalc()
    new_values, new_formulas = Overlay(values), Overlay(formulas)
    for sheet, (vgrid, fgrid) in doc.created_grids.items():  # a year created in this commit (years.py)
        # every formula of the new tab without a cached value, so the recalculation writes all of them into
        # the file (the XML copied holds the source's cached values, the grid the ones refreshed for today)
        new_formulas.sheets[sheet] = [list(r) for r in fgrid]
        new_values.sheets[sheet] = [[None if c < len(f) and isinstance(f[c], str) and f[c].startswith("=") else v
                                     for c, v in enumerate(vr)] for vr, f in zip(vgrid, fgrid + [[]] * len(vgrid))]
    for sheet, ref, kind, payload in doc.edits:
        row, col = split_cell(ref)
        new_formulas.patch(sheet, row, col, payload)
        new_values.patch(sheet, row, col, None if kind == "formula" else payload)
    calc = WorkbookCalc(new_values, new_formulas)
    changes = calc.recalc(list(new_formulas.keys()))
    for (sheet, r, c), v in changes.items():
        doc.set_cached(sheet, cell_ref(r, c), v)
        new_values.patch(sheet, r, c, v)
    for grids in (values, formulas):  # materialise before the file under them changes
        if hasattr(grids, "load_all"):
            grids.load_all()
            grids.close()
    saved = None
    if make_backup:  # a failed save leaves no backup behind (QA-D2)
        saved, _ = storage.backup_then(path, lambda _backup: doc.save(path))
        storage.clear_redo(path)
    else:
        doc.save(path)
    store_grids(path, new_values.flatten(), new_formulas.flatten(), day)
    return {"recalculated": len(changes), "backup": saved.name if saved else None}


def _commit(path: Path, edit, make_backup: bool = True) -> dict:
    """Run edit(doc, ctx), recalculate, save. Returns {'recalculated': n, 'backup': name, ...}.
    Inside a transaction() the edit joins it and the save happens when the block ends."""
    tx = _current.get()
    if tx is not None:
        if tx.path.resolve() != Path(path).resolve():
            raise RuntimeError("Uma transação não pode abranger dois ficheiros")
        return edit(tx.doc, tx.ctx) or {}
    with transaction(path, make_backup) as tx:
        result = edit(tx.doc, tx.ctx) or {}
    return {**tx.result, **result}


def _commit_structural(path: Path, edit, then=None) -> dict:
    """For edits that move rows: apply edit(doc, ctx) to the raw file, save, then reload the
    grids from disk and recalculate everything (one backup, so Desfazer restores the original).
    Can't join a transaction: it needs the file saved and re-read halfway. `then(result)`, when given,
    runs in the transaction of that recalculation, after the reload: the follow-up writes of the
    same action (a colour in '_app', #137) go into the same save and the same backup, and if it
    raises, the structural change is rolled back with it."""
    path = Path(path)
    if _current.get() is not None:
        raise RuntimeError("Alterações estruturais não podem correr dentro de uma transação")
    with _lock(path):
        values, disk, formulas = write_grids(path)
        doc = XlsxDoc(path)
        ctx = Context(values, formulas, None)
        result = edit(doc, ctx) or {}
        doc.request_full_recalc()
        for grids in (values, disk, formulas):
            if hasattr(grids, "load_all"):
                grids.load_all()
                grids.close()
        def follow_up(_doc, _ctx) -> dict:  # inside the recalculation's transaction: then's writes join it
            if then is not None:
                then(result)
            return {}

        def write(saved: Path) -> dict:
            try:
                doc.save(path)
            except Exception:
                forget(path)
                raise  # refused before the swap: the file is as it was, with nothing to put back
            try:
                forget(path)
                return _commit(path, follow_up, make_backup=False)
            except Exception:
                storage.atomic_copy(saved, path)  # never leave a half-done structural change behind
                forget(path)
                raise  # backup_then deletes the backup only if the rollback left the file unchanged

        saved, r = storage.backup_then(path, write)
        storage.clear_redo(path)
        return result | {"recalculated": r["recalculated"], "backup": saved.name}


def _kind(snapshot: Path) -> str | None:
    """The format of a snapshot (workbook_format), or None when it is damaged: a part does not read back, or it is not a
    workbook at all."""
    from . import workbook_format as fmt

    try:
        return fmt.file_status(snapshot) if storage.is_intact(snapshot) else None
    except Exception:  # noqa: BLE001 - whatever stops it from being read, it cannot take the file's place
        return None


def _way_back(path: Path, snapshots: list[Path], nothing: str) -> tuple[Path, list[Path], int]:
    """(the newest snapshot that can take the live file's place, the ones passed that hold what the file holds, how
    many damaged ones were passed). Refuses when there is none; `nothing`: said when none differs from the file.

    Byte-identical to the live file: a save interrupted after its copy and before the file (#164) leaves one, a save
    that wrote the same bytes makes one, and so does opening the newest copy (#322). Restoring it would be a Desfazer
    that changes nothing.
    Damaged: passed too (#362). In another format: refused, never passed (ADR-0007), or the app could not open its own
    file. But whatever is newer than a snapshot identical to the file was made after the state the file is in: it is no
    step back from here, so it neither counts nor stops anything."""
    from . import workbook_format as fmt

    same: list[Path] = []
    damaged: list[Path] = []
    refused: str | None = None  # the format of the newest one that cannot be passed
    for snap in reversed(snapshots):
        if storage.same_bytes(path, snap):
            same.append(snap)
            damaged, refused = [], None
        elif refused is None:
            kind = _kind(snap)
            if kind == fmt.CURRENT:
                return snap, same, len(damaged)
            if kind is None:
                damaged.append(snap)
            else:
                refused = kind
    if refused is not None:
        raise OpError(fmt.RESTORE_TEXTS[refused], fmt.CODES[refused])
    if damaged:
        raise OpError(f"A cópia {damaged[0].name} está danificada; o ficheiro atual não foi alterado", "file_damaged")
    raise OpError(nothing, "nothing_to_undo")


def _restore(path: Path, snapshots: list[Path], into: Path, nothing: str) -> dict:
    """Swap the snapshot that _way_back chooses in as the live file, first saving the current state into `into`
    (backups/redo/ for undo, backups/ for redo) so the step can be reversed. Through storage.backup_then (#160): if the
    swap fails, that copy is deleted while the file is unchanged (it would undo or redo to the state the file is already
    in) and nothing is rotated out.

    Only after the swap, the snapshot and the passed ones that held what the file held are deleted, or they would come
    back out of order later; nothing is lost, because their bytes are in the file and in `into`. A damaged one is never
    deleted. While one that was passed is still there, the snapshot stays too: identical to the file, it marks that the
    newer ones are no step back from here (_way_back).

    Returns {"restored": its name, "skipped": how many damaged ones were passed, so more than one change may be undone}."""
    snapshot, same, skipped = _way_back(path, snapshots, nothing)
    storage.backup_then(path, lambda _saved: storage.atomic_copy(snapshot, path), folder=into)
    forget(path)
    newer_left = any(p.name > snapshot.name and p not in same for p in snapshots)
    for done in same if newer_left else [*same, snapshot]:
        done.unlink(missing_ok=True)
    return {"restored": snapshot.name, "skipped": skipped}


def undo(path: Path) -> dict:
    """Restore the most recent backup that is whole (the state before the last write). See _restore for the answer. The current state
    goes to backups/redo/, so redo() can bring it back."""
    path = Path(path)
    with _lock(path):
        return _restore(path, storage.list_backups(path), storage.redo_dir(path), "Não há alterações para desfazer")


def redo(path: Path) -> dict:
    """Reapply the last undone write. Any new write clears the redo history."""
    path = Path(path)
    with _lock(path):
        return _restore(path, storage.list_redo(path), storage.backups_dir(path), "Não há alterações para refazer")


def newest_copy(path: Path) -> Path | None:
    """The newest backup that the app can open: whole, a workbook, of the current format (ADR-0007). None without one.
    Reads only as many copies as it takes to find it."""
    from .workspaces import WorkspaceError, validate_template

    for copy in reversed(storage.list_backups(Path(path))):
        try:
            validate_template(copy)
        except WorkspaceError:
            continue
        except Exception:  # noqa: BLE001 - whatever stops it from being read, it is not a copy to put in place
            continue
        return copy
    return None


def open_copy(path: Path, name: str) -> str:
    """«Abrir a cópia mais recente» (#322): the newest backup that opens takes the place of a data file that cannot be
    read, which is kept (storage.put_back). `name`: the copy whose date the person saw; if it is not the one to open any
    more, nothing changes. The caller has checked that the data file does not open (worker_api.open_copy)."""
    path = Path(path)
    with _lock(path):
        copy = newest_copy(path)
        if copy is None or copy.name != name:
            raise OpError(CONFLICT_TEXT, "conflict")
        storage.put_back(path, copy)
        forget(path)
        return copy.name


def replace_file(path: Path, source: Path) -> str:
    """Replace the workbook with `source` (already validated): backup, atomic swap, fresh
    cache. Desfazer brings the previous file back."""
    path = Path(path)
    with _lock(path):
        saved = storage.backup(path) if path.exists() else None
        storage.atomic_copy(source, path)
        forget(path)
        storage.clear_redo(path)
        return saved.name if saved else None


# ------------------------------------------------------------------ helpers

def _yy(year: int) -> str:
    return f"{year % 100:02d}"


def _find_tab(ctx: Context, prefix: str, year: int) -> str | None:
    return next((n for n in ctx.values if normalize(n) == normalize(f"{prefix} {_yy(year)}")), None)


def _tab(ctx: Context, prefix: str, year: int) -> str:
    """The year's tab. In a write, a year still to come is created first (years.py, P0-2)."""
    name = _find_tab(ctx, prefix, year)
    if name is None and ctx.doc is not None:
        from . import years
        if years.ensure_year(ctx.doc, ctx, year):
            name = _find_tab(ctx, prefix, year)
    if name:
        return name
    raise OpError(f"O ficheiro não tem {prefix.lower()} de {year}", "year_missing")


def _month_col(ctx: Context, sheet: str, month: int) -> int:
    header = find_month_header(ctx.values[sheet])
    if not header:
        raise OpError(f"'{sheet}' não tem cabeçalho de meses", "file_damaged")
    for m, col in header[1]:
        if m == month:
            return col + 1  # header columns are 0-based
    raise OpError(f"'{sheet}' não tem o mês {month}", "file_damaged")


def _format_amount(amount: float) -> str:
    if not math.isfinite(amount):
        raise OpError(f"Valor inválido: {amount}")
    text = f"{amount:.2f}".rstrip("0").rstrip(".")
    return text if text not in ("", "-0") else "0"


def _item(amount: float, note: str | None) -> str:
    text = _format_amount(amount)
    if note and note.strip():
        clean = note.strip().replace('"', '""')
        text += f'+N("{clean}")'
    return text


# copy: docs/design/mensagens.md (cell_not_editable, #229)
NOT_EDITABLE_TEXT = ("Este valor foi escrito à mão no ficheiro. Abre {where} em Despesas e usa «Transformar em despesa» "
                     "para o poderes alterar. Não alterámos nada.")
NOT_EDITABLE_OTHER_TEXT = "Este valor foi escrito à mão no ficheiro e a app não o consegue alterar. Não alterámos nada."
CONFLICT_TEXT = "Isto mudou entretanto. Mostramos agora a versão mais recente. Tenta outra vez."
NO_VALUE_TEXT = "Este valor não é um número e não dá para o transformar numa despesa. Não alterámos nada."


def _where(ctx: Context, sheet: str, row: int, col: int) -> str:
    """«Supermercados · dezembro 2026»: the category (a name the user wrote) and the month, never values."""
    month = next((m for m, c in (find_month_header(ctx.values[sheet]) or (None, []))[1] if c + 1 == col), None)
    year = 2000 + int(sheet[-2:]) if sheet[-2:].isdigit() else None
    when = f"{MONTHS_PT[month - 1]} {year}" if month and year else ""
    return " · ".join(x for x in (ctx.label(sheet, row).strip(), when) if x) or "este valor"


def _cell_items(ctx: Context, sheet: str, row: int, col: int) -> list[dict]:
    """Items of an expense/income cell: =SUM(...) arguments, or the plain number as one item."""
    formula = ctx.cell(sheet, row, col, formulas=True)
    if isinstance(formula, str) and formula.startswith("="):
        items = formula_items(formula)
        if items is None:
            text = (NOT_EDITABLE_TEXT.format(where=_where(ctx, sheet, row, col)) if normalize(sheet).startswith("despesas")
                    else NOT_EDITABLE_OTHER_TEXT)  # the action exists only in Despesas
            raise OpError(text, "cell_not_editable")  # never the formula or values
        return items
    value = parse_number(ctx.cell(sheet, row, col))
    return [{"expr": _format_amount(value), "amount": value, "note": None}] if value else []


def _write_items(doc: XlsxDoc, sheet: str, row: int, col: int, items: list[dict]) -> str:
    ref = cell_ref(row, col)
    if not items:
        doc.set_value(sheet, ref, 0)
        return "0"
    args = ",".join(_item_text(i["expr"], i.get("note")) for i in items)
    formula = f"=SUM({args})"
    doc.set_formula(sheet, ref, formula)
    return formula


def _item_text(expr: str, note: str | None) -> str:
    if note and note.strip():
        return f'{expr}+N("{note.strip().replace(chr(34), chr(34) * 2)}")'
    return expr


def _append_to_sum(doc: XlsxDoc, ctx: Context, sheet: str, row: int, col: int, amount: float, note: str | None):
    items = _cell_items(ctx, sheet, row, col)
    items.append({"expr": _format_amount(amount), "amount": amount, "note": note})
    return cell_ref(row, col), _write_items(doc, sheet, row, col, items)


KEEP = object()  # an edit that leaves the item's date as it is (the request did not send one)


def _parse_date(value) -> date | None:
    """An item's date from the API: "YYYY-MM-DD", a date, or None/"" (no date)."""
    if value is None or value == "":
        return None
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        raise OpError("A data não é válida") from None


def _dated_note(category: str | None, when: date | None, description: str | None, year: int, month: int,
                strict: bool = True) -> str | None:
    """The item's note text, «[Categoria] dd/mm descrição» (ADR-0006). `strict`: the date must
    belong to the month column (± 1 month, the turn of the year included). Imports skip the check:
    a date outside the window is then written as it always was and read back as description."""
    if when is not None and strict and not date_in_window(when, year, month):
        raise OpError("A data tem de ser deste mês ou de um mês ao lado")
    return join_item_note(category, when, description)


def _label_rows(ctx: Context, sheet: str) -> dict[str, int]:
    rows = {}
    for r, row in enumerate(ctx.values[sheet], start=1):
        label = normalize(row[0]) if row and row[0] else ""
        for prefix, name in PAYSLIP_LABELS:
            if label.startswith(prefix) and name not in rows:
                rows[name] = r
                break
        if label.startswith("outras receitas") and "outras_receitas" not in rows:
            rows["outras_receitas"] = r
    return rows


# ------------------------------------------------------------------ expenses

def _expense_row(doc: XlsxDoc, ctx: Context, sheet: str, category: str, section: str, create: bool) -> int:
    n = ctx.max_row(sheet)
    total_row = next((r for r in range(1, n + 1) if normalize(ctx.label(sheet, r)) == "total"), None)
    if total_row is None:
        raise OpError(f"'{sheet}' não tem linha 'Total'", "file_damaged")
    candidates = range(2, total_row) if section == "regular" else range(total_row + 1, n + 1)
    row = next((r for r in candidates if normalize(ctx.label(sheet, r)) == normalize(category)), None)
    if row is not None:
        return row
    if section != "temporaria" or not create:
        raise OpError(f"Categoria '{category}' não existe em {sheet}", "not_found")
    last = max((r for r in candidates if ctx.label(sheet, r).strip()), default=total_row + 1)
    row = last + 1
    doc.set_value(sheet, cell_ref(row, 1), category.strip())
    header = ctx.values[sheet][0]
    total_col = next((c for c, v in enumerate(header, 1) if normalize(v or "") == "total"), None)
    if total_col:
        doc.set_formula(sheet, cell_ref(row, total_col), f"=SUM(B{row}:M{row})")
    return row


def _add_expense(doc, ctx, *, year, month, category, amount, section="regular", note=None, new_category=False,
                 date=None, strict_date=True):
    if not amount:
        raise OpError("O valor não pode ser 0")
    text = _dated_note(None, _parse_date(date), note, year, month, strict_date)
    sheet = _tab(ctx, "Despesas", year)
    col = _month_col(ctx, sheet, month)
    row = _expense_row(doc, ctx, sheet, category, section, new_category)
    ref, formula = _append_to_sum(doc, ctx, sheet, row, col, amount, text)
    return {"sheet": sheet, "cell": ref, "formula": formula}


def add_expense(path: Path, **kwargs) -> dict:
    return _commit(path, lambda doc, ctx: _add_expense(doc, ctx, **kwargs))


def add_expenses(path: Path, items: list[dict]) -> dict:
    """Add several expenses in one write (one backup, one recalculation)."""
    if not items:
        raise OpError("Nada para adicionar")

    def edit(doc, ctx):
        return {"added": [_add_expense(doc, ctx, **it) for it in items]}
    return _commit(path, edit)


def edit_expense_item(path: Path, *, year: int, month: int, section: str, category: str, index: int,
                      expected: float, delete: bool = False, amount: float | None = None,
                      note: str | None = None, to_year: int | None = None, to_month: int | None = None,
                      to_category: str | None = None, to_section: str | None = None, date=KEEP) -> dict:
    """Edit, move or delete one item (argument) of an expense cell.

    `expected` is the item's current amount, checked so a stale screen cannot change the
    wrong item after the sheet was edited elsewhere. `note` None keeps the description ("" clears
    it); `date` KEEP keeps the item's date, None or "" clears it. Moving to a month whose window
    does not hold the kept date clears it, and the answer says so (`date_cleared`).
    """
    def edit(doc, ctx):
        sheet = _tab(ctx, "Despesas", year)
        col = _month_col(ctx, sheet, month)
        row = _expense_row(doc, ctx, sheet, category, section, False)
        items = _cell_items(ctx, sheet, row, col)
        if not 0 <= index < len(items) or abs(items[index]["amount"] - expected) > 0.005:
            raise OpError("A despesa mudou entretanto na folha — atualiza a página e tenta de novo", "conflict")
        item = items.pop(index)
        moving = any(v is not None for v in (to_year, to_month, to_category, to_section)) and not delete
        dest = (to_year or year, to_month or month, to_category or category, to_section or section)
        if delete:
            formula = _write_items(doc, sheet, row, col, items)
            return {"deleted": item, "cell": cell_ref(row, col), "formula": formula}
        _, cur_when, cur_desc = split_item_note(item["note"], year, month)
        description = cur_desc if note is None else (note or None)
        when = cur_when if date is KEEP else _parse_date(date)
        new_amount = amount if amount is not None else item["amount"]
        if not new_amount:
            raise OpError("O valor não pode ser 0 (usa Remover)")
        cleared = _clear_moved_date(when, date is KEEP, dest[0], dest[1])
        if cleared:
            when = None
        new_item = {
            "expr": _format_amount(amount) if amount is not None else item["expr"],
            "amount": new_amount,
            "note": _dated_note(None, when, description, dest[0], dest[1]),
        }
        if moving and dest != (year, month, category, section):
            _write_items(doc, sheet, row, col, items)
            return _add_expense(doc, ctx, year=dest[0], month=dest[1], category=dest[2], section=dest[3],
                                amount=new_amount, note=description, date=when) \
                | {"moved_from": cell_ref(row, col)} | _cleared(cleared)
        items.insert(index, new_item)
        return {"cell": cell_ref(row, col), "formula": _write_items(doc, sheet, row, col, items)}
    return _commit(path, edit)


def _clear_moved_date(when: date | None, kept: bool, year: int, month: int) -> bool:
    """Owner decision 3 (ADR-0006): an item moved to a month whose window does not hold the date
    it kept loses it (True). A date sent with the edit is checked instead (an error)."""
    return when is not None and kept and not date_in_window(when, year, month)


def _cleared(cleared: bool) -> dict:
    return {"date_cleared": True, "warnings": ["date_cleared"]} if cleared else {}


def replace_expense_cell_with_value(path: Path, *, year: int, month: int, section: str, category: str,
                                    expected: float) -> dict:
    """S4 of ADR-0008 (#229): a category cell the app cannot split into items (a hand-written
    formula, `cell_not_editable`) becomes one item with the same amount and no description, so the
    app can edit it. The hand-written formula is lost; Desfazer brings it back (one commit).

    `expected` is the amount the screen showed; a different current value is a conflict."""
    def edit(doc, ctx):
        sheet = _tab(ctx, "Despesas", year)
        col = _month_col(ctx, sheet, month)
        row = _expense_row(doc, ctx, sheet, category, section, False)
        formula = ctx.cell(sheet, row, col, formulas=True)
        if not (isinstance(formula, str) and formula.startswith("=")) or formula_items(formula) is not None:
            raise OpError(CONFLICT_TEXT, "conflict")  # already readable: the screen is out of date
        value = ctx.cell(sheet, row, col)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            raise OpError(NO_VALUE_TEXT, "validation")
        # the screen shows the amount rounded to cents, so it can be half a cent away; a little more
        # than that, or a value on a half cent (=0.25/2) would be a conflict on every try
        if not math.isfinite(expected) or abs(value - expected) > 0.0051:
            raise OpError(CONFLICT_TEXT, "conflict")
        expr = _exact_amount(value)
        _write_items(doc, sheet, row, col, [{"expr": expr, "note": None}] if value else [])
        return {"sheet": sheet, "amount": value}
    return _commit(path, edit)


def _exact_amount(value: float) -> str:
    """The amount as written, without rounding to cents: replacing a formula must not move the total."""
    text = f"{value:.10f}".rstrip("0").rstrip(".")
    return text if text not in ("", "-0") else "0"


def set_expense_notes(path: Path, items: list[dict]) -> dict:
    """Write the note of several existing expense items (e.g. the bank description of the
    movements a statement matched). items: {year, month, section, category, index, expected, note,
    date?}; without "date" the item keeps its own. An item whose amount changed in the meantime is
    skipped, not guessed."""
    if not items:
        raise OpError("Nada para gravar")

    def edit(doc, ctx):
        cells: dict[tuple, list[dict]] = {}
        for it in items:
            cells.setdefault((it["year"], it["month"], it["section"], it["category"]), []).append(it)
        updated, skipped = 0, []
        for (year, month, section, category), its in cells.items():
            sheet = _tab(ctx, "Despesas", year)
            col = _month_col(ctx, sheet, month)
            row = _expense_row(doc, ctx, sheet, category, section, False)
            cur = _cell_items(ctx, sheet, row, col)
            changed = False
            for it in its:
                i = it["index"]
                if not 0 <= i < len(cur) or abs(cur[i]["amount"] - it["expected"]) > 0.005:
                    skipped.append(f"{category} {month:02d}/{year}")
                    continue
                _, cur_when, _ = split_item_note(cur[i]["note"], year, month)
                when = _parse_date(it["date"]) if it.get("date") is not None else cur_when
                cur[i]["note"] = _dated_note(None, when, (it.get("note") or "").strip() or None, year, month, strict=False)
                changed = True
                updated += 1
            if changed:
                _write_items(doc, sheet, row, col, cur)
        return {"updated": updated, "skipped": skipped}
    return _commit(path, edit)


# ------------------------------------------------------------------ income

def _other_cell(ctx: Context, year: int, month: int) -> tuple[str, int, int]:
    sheet = _tab(ctx, "Receitas", year)
    rows = _label_rows(ctx, sheet)
    if "outras_receitas" not in rows:
        raise OpError(f"'{sheet}' não tem a linha 'Outras receitas'", "file_damaged")
    return sheet, rows["outras_receitas"], _month_col(ctx, sheet, month)


def _add_other(doc, ctx, *, year, month, amount, note=None, category=None, date=None, strict_date=True):
    if not amount:
        raise OpError("O valor não pode ser 0")
    text = _dated_note(category, _parse_date(date), note, year, month, strict_date)
    sheet, row, col = _other_cell(ctx, year, month)
    items = [i for i in _cell_items(ctx, sheet, row, col) if i["amount"] or i.get("note")]  # drop =SUM(0)
    items.append({"expr": _format_amount(amount), "amount": amount, "note": text})
    formula = _write_items(doc, sheet, row, col, items)
    return {"sheet": sheet, "cell": cell_ref(row, col), "formula": formula}


def add_other_income(path: Path, *, year: int, month: int, amount: float, note: str | None = None,
                     category: str | None = None, date=None) -> dict:
    """Append one amount to the month's "Outras receitas" =SUM(...); the category and the date go
    in the note as N("[Categoria] dd/mm descrição")."""
    return _commit(path, lambda doc, ctx: _add_other(doc, ctx, year=year, month=month, amount=amount, note=note,
                                                     category=category, date=date))


def move_expenses_to_income(path: Path, items: list[dict]) -> dict:
    """Negative expense items (money that came in, written as −X in an expense category) moved
    to the month's "Outras receitas" as +X. items: {year, month, section, category, index,
    expected (the negative amount), note, income_category, date?}; the item keeps its date when the
    request sends none. One write; an item that changed in the meantime stops everything (nothing
    is written)."""
    if not items:
        raise OpError("Nada para mover")

    def edit(doc, ctx):
        cells: dict[tuple, list[dict]] = {}
        for it in items:
            if it["expected"] >= 0:
                raise OpError("Só despesas negativas passam a receita")
            cells.setdefault((it["year"], it["month"], it["section"], it["category"]), []).append(it)
        moved = []
        for (year, month, section, category), its in cells.items():
            sheet = _tab(ctx, "Despesas", year)
            col = _month_col(ctx, sheet, month)
            row = _expense_row(doc, ctx, sheet, category, section, False)
            cur = _cell_items(ctx, sheet, row, col)
            for it in sorted(its, key=lambda x: -x["index"]):  # pop from the end: indexes stay valid
                i = it["index"]
                if not 0 <= i < len(cur) or abs(cur[i]["amount"] - it["expected"]) > 0.005:
                    raise OpError(f"{category} {month:02d}/{year} mudou entretanto na folha — atualiza e tenta de novo", "conflict")
                item = cur.pop(i)
                _, cur_when, cur_desc = split_item_note(item.get("note"), year, month)
                moved.append(_add_other(doc, ctx, year=year, month=month, amount=round(-item["amount"], 2),
                                        note=(it.get("note") or cur_desc), category=it.get("income_category"),
                                        date=it.get("date") or cur_when, strict_date=False)
                             | {"from": f"{category} {month:02d}/{year}"})
            _write_items(doc, sheet, row, col, cur)
        return {"moved": moved}
    return _commit(path, edit)


def add_other_incomes(path: Path, items: list[dict]) -> dict:
    """Several other incomes in one step (e.g. the credits of a bank statement)."""
    if not items:
        raise OpError("Nada para gravar")

    def edit(doc, ctx):
        return {"added": [_add_other(doc, ctx, **i) for i in items]}
    return _commit(path, edit)


def edit_other_income_item(path: Path, *, year: int, month: int, index: int, expected: float,
                           delete: bool = False, amount: float | None = None, note: str | None = None,
                           category: str | None = None, to_year: int | None = None, to_month: int | None = None,
                           date=KEEP) -> dict:
    """Edit, move or delete one argument of a month's "Outras receitas". `note`/`category` None keep
    the current ones ("" clears); `date` as in edit_expense_item. `expected` guards against a sheet
    edited elsewhere."""
    def edit(doc, ctx):
        sheet, row, col = _other_cell(ctx, year, month)
        items = _cell_items(ctx, sheet, row, col)
        if not 0 <= index < len(items) or abs(items[index]["amount"] - expected) > 0.005:
            raise OpError("A receita mudou entretanto na folha — atualiza a página e tenta de novo", "conflict")
        item = items.pop(index)
        if delete:
            return {"deleted": item, "cell": cell_ref(row, col), "formula": _write_items(doc, sheet, row, col, items)}
        cur_cat, cur_when, cur_desc = split_item_note(item.get("note"), year, month, with_category=True)
        dest = (to_year or year, to_month or month)
        when = cur_when if date is KEEP else _parse_date(date)
        cleared = _clear_moved_date(when, date is KEEP, *dest)
        if cleared:
            when = None
        new_note = _dated_note(cur_cat if category is None else category, when, cur_desc if note is None else note, *dest)
        new_amount = amount if amount is not None else item["amount"]
        if not new_amount:
            raise OpError("O valor não pode ser 0 (usa Remover)")
        new_item = {"expr": _format_amount(amount) if amount is not None else item["expr"], "amount": new_amount, "note": new_note}
        if dest != (year, month):
            _write_items(doc, sheet, row, col, items)
            sheet2, row2, col2 = _other_cell(ctx, *dest)
            moved = [i for i in _cell_items(ctx, sheet2, row2, col2) if i["amount"] or i.get("note")] + [new_item]
            return {"cell": cell_ref(row2, col2), "formula": _write_items(doc, sheet2, row2, col2, moved),
                    "moved_from": cell_ref(row, col)} | _cleared(cleared)
        items.insert(index, new_item)
        return {"cell": cell_ref(row, col), "formula": _write_items(doc, sheet, row, col, items)}
    return _commit(path, edit)


def set_other_income_notes(path: Path, items: list[dict]) -> dict:
    """Category/description of existing other-income items (e.g. from a bank statement).
    items: {year, month, index, expected, note, category, date?}; without "date" the item keeps its
    own. Items whose amount changed are skipped."""
    if not items:
        raise OpError("Nada para gravar")

    def edit(doc, ctx):
        cells: dict[tuple, list[dict]] = {}
        for it in items:
            cells.setdefault((it["year"], it["month"]), []).append(it)
        updated, skipped = 0, []
        for (year, month), its in cells.items():
            sheet, row, col = _other_cell(ctx, year, month)
            cur = _cell_items(ctx, sheet, row, col)
            for it in its:
                i = it["index"]
                if not 0 <= i < len(cur) or abs(cur[i]["amount"] - it["expected"]) > 0.005:
                    skipped.append(it)
                    continue
                cat, cur_when, desc = split_item_note(cur[i].get("note"), year, month, with_category=True)
                when = _parse_date(it["date"]) if it.get("date") is not None else cur_when
                cur[i] = cur[i] | {"note": _dated_note(it.get("category") if it.get("category") is not None else cat, when,
                                                       it.get("note") if it.get("note") is not None else desc,
                                                       year, month, strict=False)}
                updated += 1
            _write_items(doc, sheet, row, col, cur)
        return {"updated": updated, "skipped": skipped}
    return _commit(path, edit)


def _receitas_months(ctx: Context, year: int, month: int, scope: str, until: tuple[int, int] | None):
    """(year, month) pairs a salary change applies to."""
    if scope == "mes":
        return [(year, month)]
    if scope != "a_partir":
        raise OpError("Âmbito inválido (usa 'mes' ou 'a_partir')")
    _tab(ctx, "Receitas", until[0] if until and until[0] > year else year)  # years still to come: created first (P0-2)
    years = sorted(int("20" + t.split()[-1]) for t in ctx.values if re.fullmatch(r"Receitas \d{2}", t))
    out = []
    for y in (y for y in years if y >= year):
        sheet = _tab(ctx, "Receitas", y)
        for m, _ in find_month_header(ctx.values[sheet])[1]:
            if (y, m) < (year, month) or (until and (y, m) > until):
                continue
            out.append((y, m))
    if not out:
        raise OpError("Não há meses para atualizar nesse intervalo")
    return out


def set_salary(path: Path, *, year: int, month: int, person_index: int, net: float,
               outros: float = 0.0, recebido: bool = True, scope: str = "mes",
               until: tuple[int, int] | None = None,
               extras: list[dict] | None = None, extras_all_months: bool = False) -> dict:
    """Write the net salary (ADR-0009: the app has no gross salary and no IRS).

    scope 'mes' changes one month; 'a_partir' writes the same salary into every month from
    (year, month) up to `until` (or the last month of the last Receitas tab). 'Recebido' is only
    set on the first month. Only the 'Vencimento líquido' cell is written: in a workbook that
    still has gross rows, a gross formula there becomes the net value and the gross, IRS and
    Segurança Social cells stay as they are, unused. The Sumário's "Salário base" columns are
    left untouched.

    `extras` (subsídios, prémios: net amounts with an optional note) are added at the end of the
    net formula as +SUM(valor+N("nota"),...). They go into the first month (every month with
    `extras_all_months`); other months keep the extras they already had. None keeps them all.

    `net` is the first month's total, its extras included. The rest of it (the salary without that
    month's extras) is what every later month of a range gets, and each later month's own extras
    add on top: a June «Subsídio de férias» still counts in a «deste mês em diante» range (#225).
    """
    if net is None or not math.isfinite(net):
        raise OpError("Indica o vencimento líquido")
    base: dict[str, float] = {}  # the salary without extras, set by the first month

    def write_month(doc, ctx, y, m, first):
        sheet = _tab(ctx, "Receitas", y)
        rows = _label_rows(ctx, sheet)
        header = find_month_header(ctx.values[sheet])
        cols = [c for _, c in header[1]]
        width = min((b - a for a, b in zip(cols, cols[1:])), default=1)
        if not 0 <= person_index < width:
            raise OpError(f"Pessoa {person_index + 1} não existe em {sheet}")
        col = _month_col(ctx, sheet, m) + person_index
        c = cell_ref(1, col)[:-1]
        if "liquido" not in rows:
            raise OpError(f"'{sheet}' não tem a linha 'Vencimento líquido'", "file_damaged")

        net_ref = cell_ref(rows["liquido"], col)
        current = _net_extras(ctx, sheet, rows["liquido"], col)
        items = current if extras is None or not (first or extras_all_months) else _extra_items(extras)
        if extras is None and outros:  # legacy: one recurring amount in every month
            items = [i for i in current if i.get("note") != OUTROS_NOTE] + _extra_items([{"amount": outros, "note": OUTROS_NOTE}])
        # With extras=None the month keeps the ones the sheet already has (they used to be wiped, e.g.
        # a June "Subsídio de férias", in every month of a "deste mês em diante" range)
        if first:
            base["core"] = round(net - sum(i["amount"] for i in items), 2)
        core = base["core"]
        if items:
            doc.set_formula(sheet, net_ref, f"={_format_amount(core)}" + _extras_text(items))
        else:
            doc.set_value(sheet, net_ref, core)
        if "recebido" in rows:
            if first:
                doc.set_value(sheet, cell_ref(rows["recebido"], col), "y" if recebido else "n")
            elif _is_future(y, m):  # later months of a range: not received yet (they still count as projection)
                doc.set_value(sheet, cell_ref(rows["recebido"], col), "n")
        return {"year": y, "month": m, "sheet": sheet, "cell": f"{c}{rows['liquido']}"}

    def edit(doc, ctx):
        months = _receitas_months(ctx, year, month, scope, until)
        written = [write_month(doc, ctx, y, m, i == 0) for i, (y, m) in enumerate(months)]
        _upgrade_received_rule(doc, ctx)
        return {"months": written, "sheet": written[0]["sheet"]}
    return _commit(path, edit)


OUTROS_NOTE = "Outros abonos"


def _extra_items(extras: list[dict]) -> list[dict]:
    out = []
    for e in extras:
        amount = float(e.get("amount") or 0)
        if abs(amount) >= 0.005:
            out.append({"expr": _format_amount(round(amount, 2)), "amount": round(amount, 2), "note": (e.get("note") or "").strip() or None})
    return out


def _extras_text(items: list[dict]) -> str:
    return f"+SUM({','.join(_item_text(i['expr'], i.get('note')) for i in items)})" if items else ""


def _net_extras(ctx: Context, sheet: str, r: int, c: int) -> list[dict]:
    split = split_net_extras(ctx.cell(sheet, r, c, formulas=True))
    return split[1] if split else []


def round_net_formula(formula) -> str | None:
    """'=IF(B8<>1,…,B2+B2/6*B8+B4+B6-0.01)+212.4' → '=ROUND(IF(…),2)+212.4': the net to the cent,
    as the bank pays it (with duodécimos, base/6 leaves thirds of a cent). The extras at the end
    stay as they are. None when there is nothing to change."""
    split = split_net_extras(formula)
    if not split:
        return None
    core = split[0]
    f = formula.strip() if formula.strip().startswith(core) else formula.replace(" ", "")
    tail = f[len(core):]
    if re.match(r"^=\s*ROUND\(", core, re.I) or re.fullmatch(r"\s*-?\d+(?:\.\d+)?\s*", core[1:]):
        return None  # already rounded, or a plain amount
    return f"=ROUND({core[1:]},2){tail}"


def round_net_salaries(path: Path, since: tuple[int, int] = (1900, 1)) -> dict:
    """Round the 'Vencimento líquido' formulas to the cent from `since` (year, month) on, in one
    write. Months before stay as they are (their balance was already reconciled)."""
    def edit(doc, ctx):
        changed = []
        for sheet in sorted(n for n in ctx.formulas if re.fullmatch(r"Receitas \d{2}", n)):
            year = int("20" + sheet[-2:])
            rows = _label_rows(ctx, sheet)
            head = find_month_header(ctx.values[sheet])
            if "liquido" not in rows or not head:
                continue
            cols = [c for _, c in head[1]]
            width = min((b - a for a, b in zip(cols, cols[1:])), default=1)
            r = rows["liquido"]
            for month, c0 in head[1]:
                if (year, month) < since:
                    continue
                for c in range(c0 + 1, c0 + 1 + width):  # 0-based column index → 1-based
                    new = round_net_formula(ctx.cell(sheet, r, c, formulas=True))
                    if new:
                        doc.set_formula(sheet, cell_ref(r, c), new)
                        changed.append(f"{sheet}!{cell_ref(r, c)}")
        if not changed:
            raise OpError("Os vencimentos líquidos já estão arredondados ao cêntimo")
        return {"rounded": changed}
    return _commit(path, edit)


def set_salary_extras(path: Path, *, year: int, month: int, person_index: int, extras: list[dict]) -> dict:
    """Replace the extra amounts (subsídios, prémios) at the end of one month's net-salary formula."""
    def edit(doc, ctx):
        sheet = _tab(ctx, "Receitas", year)
        rows = _label_rows(ctx, sheet)
        if "liquido" not in rows:
            raise OpError(f"'{sheet}' não tem a linha 'Vencimento líquido'", "file_damaged")
        cols = [c for _, c in find_month_header(ctx.values[sheet])[1]]
        width = min((b - a for a, b in zip(cols, cols[1:])), default=1)
        if not 0 <= person_index < width:
            raise OpError(f"Pessoa {person_index + 1} não existe em {sheet}")
        row, col = rows["liquido"], _month_col(ctx, sheet, month) + person_index
        ref = cell_ref(row, col)
        formula = ctx.cell(sheet, row, col, formulas=True)
        split = split_net_extras(formula)
        if split:
            core = split[0]
        else:
            value = parse_number(ctx.cell(sheet, row, col))
            if value is None:
                raise OpError("Este mês ainda não tem vencimento líquido", "precondition")
            core = f"={_format_amount(round(value, 2))}"
        items = _extra_items(extras)
        if core.startswith("=") and parse_number(core[1:]) is not None and not items:
            doc.set_value(sheet, ref, parse_number(core[1:]))
        else:
            doc.set_formula(sheet, ref, core + _extras_text(items))
        return {"sheet": sheet, "cell": ref, "extras": items}
    return _commit(path, edit)


def set_received(path: Path, *, year: int, month: int, person_index: int, recebido: bool) -> dict:
    """Flip the 'Recebido (s/n)' cell of one person's month (y/n)."""
    def edit(doc, ctx):
        sheet = _tab(ctx, "Receitas", year)
        rows = _label_rows(ctx, sheet)
        if "recebido" not in rows:
            raise OpError(f"'{sheet}' não tem a linha 'Recebido'", "file_damaged")
        cols = [c for _, c in find_month_header(ctx.values[sheet])[1]]
        width = min((b - a for a, b in zip(cols, cols[1:])), default=1)
        if not 0 <= person_index < width:
            raise OpError(f"Pessoa {person_index + 1} não existe em {sheet}")
        ref = cell_ref(rows["recebido"], _month_col(ctx, sheet, month) + person_index)
        doc.set_value(sheet, ref, "y" if recebido else "n")
        return {"sheet": sheet, "cell": ref, "upgraded": _upgrade_received_rule(doc, ctx)}
    return _commit(path, edit)


# ------------------------------------------------------------------ events

def _summary_row(ctx: Context, year: int, month: int) -> tuple[str, int, int]:
    from datetime import datetime as dt

    sheet = next((n for n in ctx.values if normalize(n) == "sumario"), None)
    if not sheet:
        raise OpError("O ficheiro não tem o separador Sumário", "file_damaged")
    header = ctx.values[sheet][0]
    date_col = next((i for i, v in enumerate(header, 1) if normalize(v or "") == "mes"), None)
    if not date_col:
        raise OpError("O Sumário não tem a coluna 'Mês'", "file_damaged")
    event_col = next((i for i, v in enumerate(header, 1) if normalize(v or "") == "eventos"), None)
    if not event_col:
        raise OpError("O Sumário não tem a coluna 'Eventos'", "file_damaged")
    found = _month_row(ctx, sheet, date_col, year, month)
    if found:
        return sheet, found, event_col
    if ctx.doc is not None and not _has_year_tab(ctx, year):
        from . import years
        years.ensure_year(ctx.doc, ctx, year)  # a year still to come is created first (P0-2)
    year_rows = False
    for r, row in enumerate(ctx.values[sheet], 1):
        d = row[date_col - 1] if len(row) >= date_col else None
        if isinstance(d, (dt, date)) and d.year == year:
            year_rows = True
            if d.month == month:
                return sheet, r, event_col
    if not year_rows and not _has_year_tab(ctx, year):
        # Neither Sumário rows nor tabs for that year: the file does not have it.
        raise OpError(f"O ficheiro não tem o ano {year}", "year_missing")
    # The year exists but the month row is gone (or its date is text): the Sumário is damaged.
    raise OpError(f"O Sumário não tem a linha de {month:02d}/{year}", "file_damaged")


def _month_row(ctx: Context, sheet: str, date_col: int, year: int, month: int) -> int | None:
    from datetime import datetime as dt
    for r, row in enumerate(ctx.values[sheet], 1):
        d = row[date_col - 1] if len(row) >= date_col else None
        if isinstance(d, (dt, date)) and (d.year, d.month) == (year, month):
            return r
    return None


def _has_year_tab(ctx: Context, year: int) -> bool:
    return any(_find_tab(ctx, prefix, year) for prefix in ("Despesas", "Receitas"))


def set_event(path: Path, *, year: int, month: int, text: str | None) -> dict:
    def edit(doc, ctx):
        sheet, row, col = _summary_row(ctx, year, month)
        doc.set_value(sheet, cell_ref(row, col), (text or "").strip() or "-")
        return {"sheet": sheet, "cell": cell_ref(row, col)}
    return _commit(path, edit)


# ------------------------------------------------------------------ goals

def parse_goal_date(text: str) -> tuple[date, str]:
    """'2028' -> (2028-12-31, 'ano'); '2028-06' -> (2028-06-30, 'mes'); '2028-06-15' -> exact."""
    import calendar

    text = str(text).strip()
    if re.fullmatch(r"\d{4}", text):
        return date(int(text), 12, 31), "ano"
    m = re.fullmatch(r"(\d{4})-(\d{1,2})", text)
    if m:
        y, mo = int(m.group(1)), int(m.group(2))
        return date(y, mo, calendar.monthrange(y, mo)[1]), "mes"
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", text)
    if m:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3))), "dia"
    raise OpError("Data do objetivo deve ser AAAA, AAAA-MM ou AAAA-MM-DD")


def read_goals(values: dict[str, list[list]]) -> list[dict]:
    grid = values.get(GOALS_SHEET) or []
    goals = []
    for r, row in enumerate(grid[1:], start=2):
        row = list(row) + [None] * 6
        name, value, when, metric, note, created = row[:6]
        if not name or parse_number(value) is None or not when:
            continue
        if hasattr(when, "year"):
            when = when.strftime("%Y-%m-%d")
        try:
            target, precision = parse_goal_date(str(when).split(" ")[0])
        except OpError:
            continue
        key = next((k for k, v in GOAL_METRICS.items() if normalize(v) == normalize(metric or "") or k == normalize(metric or "")), "total")
        goals.append({
            "row": r, "name": str(name), "value": parse_number(value), "date": str(when),
            "target_date": target.isoformat(), "precision": precision,
            "metric": key, "metric_label": GOAL_METRICS[key], "note": str(note) if note else None,
            "created": (created.strftime("%Y-%m-%d") if hasattr(created, "year") else (str(created).split(" ")[0] if created else None)),
        })
    return goals


def add_goal(path: Path, *, name: str, value: float, when: str, metric: str = "total", note: str | None = None,
             created: date | None = None) -> dict:
    parse_goal_date(when)
    if metric not in GOAL_METRICS:
        raise OpError(f"Métrica desconhecida: {metric}")

    def edit(doc, ctx):
        if GOALS_SHEET not in doc.sheet_names():
            doc.add_sheet(GOALS_SHEET)
            for i, h in enumerate(GOALS_HEADER, 1):
                doc.set_value(GOALS_SHEET, cell_ref(1, i), h)
            grid = [GOALS_HEADER]
        else:
            grid = ctx.values.get(GOALS_SHEET) or [GOALS_HEADER]
        row = len(grid) + 1
        while row > 2 and not any(v not in (None, "") for v in (list(grid[row - 2]) if row - 2 < len(grid) else [])):
            row -= 1
        if not str(ctx.cell(GOALS_SHEET, 1, 6) or "").strip():
            doc.set_value(GOALS_SHEET, cell_ref(1, 6), "Criado em")
        made = (created or _today()).isoformat()  # TODAY_OVERRIDE, never the real clock
        for i, v in enumerate([name.strip(), float(value), when.strip(), GOAL_METRICS[metric], (note or "").strip() or None, made], 1):
            doc.set_value(GOALS_SHEET, cell_ref(row, i), v)
        return {"row": row}
    return _commit(path, edit)


def _check_goal(ctx: Context, row: int, expected: dict) -> None:
    """The row must still hold the goal the screen showed (`expected`: name, value, when as read_goals gives its `date`,
    metric, note). The row number alone does not say so: another window or a Desfazer may have put another goal there,
    or changed this one (#75, #106)."""
    goal = next((g for g in read_goals(ctx.values) if g["row"] == row), None)
    if (not goal or abs(goal["value"] - expected["value"]) >= 0.005 or goal["date"] != expected["when"]
            or any((goal[k] or None) != (expected.get(k) or None) for k in ("name", "metric", "note"))):
        raise OpError(CONFLICT_TEXT, "conflict")


def update_goal(path: Path, row: int, *, expected: dict, name: str, value: float, when: str, metric: str = "total",
                note: str | None = None) -> dict:
    """Change a goal in place; the creation date (column F) is kept, so the tracking stays."""
    parse_goal_date(when)
    if metric not in GOAL_METRICS:
        raise OpError(f"Métrica desconhecida: {metric}")

    def edit(doc, ctx):
        _check_goal(ctx, row, expected)
        for i, v in enumerate([name.strip(), float(value), when.strip(), GOAL_METRICS[metric], (note or "").strip() or None], 1):
            doc.set_value(GOALS_SHEET, cell_ref(row, i), v)
        return {"row": row}
    return _commit(path, edit)


def delete_goal(path: Path, row: int, *, expected: dict) -> dict:
    def edit(doc, ctx):
        _check_goal(ctx, row, expected)
        for i in range(1, 6):
            doc.set_value(GOALS_SHEET, cell_ref(row, i), None)
        return {"row": row}
    return _commit(path, edit)


__all__ = [
    "OpError", "add_expense", "add_other_income", "set_salary", "set_event",
    "add_goal", "update_goal", "delete_goal", "read_goals", "undo", "month_number",
]


# ------------------------------------------------------------------ received rule

_RECEIVED_IF = re.compile(r'IF\((\$?[A-Z]{1,3}\$?\d+)\s*=\s*"n"\s*,\s*0\s*,', re.I)


def _today() -> date:
    from .formula import _today as t
    return t().date()


def _is_future(year: int, month: int) -> bool:
    t = _today()
    return (year, month) > (t.year, t.month)


def mark_future_pending(path: Path) -> dict:
    """Every payslip of a future month marked "y" becomes "n" (por receber): it is not received
    yet, and with the TODAY() rule a future "n" still counts in the projections. Clicking it later
    marks it received. Also upgrades the Total rule where it is still the old one (needed first)."""
    def edit(doc, ctx):
        upgraded = _upgrade_received_rule(doc, ctx)
        changed = []
        for sheet in [t for t in ctx.values if re.fullmatch(r"Receitas \d{2}", t)]:
            year = 2000 + int(sheet[-2:])
            rows = _label_rows(ctx, sheet)
            if "recebido" not in rows:
                continue
            header = find_month_header(ctx.values[sheet])
            if not header:
                continue
            cols = [c for _, c in header[1]]
            width = min((b - a for a, b in zip(cols, cols[1:])), default=1)
            for month, col0 in header[1]:
                if not _is_future(year, month):
                    continue
                for p in range(width):
                    col = col0 + 1 + p
                    v = ctx.cell(sheet, rows["recebido"], col)
                    if str(v or "").strip().lower() in ("y", "s", "sim", "yes"):
                        doc.set_value(sheet, cell_ref(rows["recebido"], col), "n")
                        changed.append(f"{sheet}!{cell_ref(rows['recebido'], col)}")
        return {"changed": len(changed), "rule_upgraded": upgraded}
    return _commit(path, edit)


def _upgrade_received_rule(doc: XlsxDoc, ctx: Context) -> int:
    """Make each 'Receitas YY' Total count a salary marked "n" only in the current/past months:
    IF(B9="n",0,B7)  ->  IF(AND(B9="n",DATE(2026,1,1)<=TODAY()),0,B7)
    Future months are projections and always count. Idempotent; returns cells changed."""
    changed = 0
    for sheet in [t for t in ctx.values if re.fullmatch(r"Receitas \d{2}", t)]:
        year = 2000 + int(sheet[-2:])
        total = next((r for r in range(1, ctx.max_row(sheet) + 1) if normalize(ctx.label(sheet, r)) == "total"), None)
        if not total:
            continue
        for month, col0 in find_month_header(ctx.values[sheet])[1]:
            col = col0 + 1
            f = ctx.cell(sheet, total, col, formulas=True)
            if not isinstance(f, str) or "TODAY()" in f.upper() or not _RECEIVED_IF.search(f):
                continue
            new = _RECEIVED_IF.sub(lambda m: f'IF(AND({m.group(1)}="n",DATE({year},{month},1)<=TODAY()),0,', f)
            doc.set_formula(sheet, cell_ref(total, col), new)
            changed += 1
    return changed


# ------------------------------------------------------------------ categories

TEMPLATE = "Template despesas"


def _despesas_tabs(names) -> list[str]:
    return sorted(t for t in names if re.fullmatch(r"Despesas \d{2}", t))


_TEMPLATE_REF = re.compile(r"='?%s'?!\$?A\$?(\d+)" % re.escape(TEMPLATE))


@dataclass
class _Tab:
    """The regular section of one 'Despesas YY' tab, as it is in that tab. Years made by the app all have the same rows;
    a workbook that came from elsewhere can have other categories, or another order, in each year (#183), so a category
    is always found by its name in each tab, never by the row it has in another one."""
    name: str
    total: int
    rows: list[dict]  # {row, kind: 'group' | 'category', label, group, numbers: any amount, template: its row in TEMPLATE or None}

    @property
    def year(self) -> int:
        return 2000 + int(self.name[-2:])

    def find(self, label: str | None, *kinds: str) -> dict | None:
        key = normalize(label or "")
        return next((r for r in self.rows if key and normalize(r["label"]) == key and (not kinds or r["kind"] in kinds)), None)


def _layouts(ctx: Context) -> list[_Tab]:
    """The tabs whose regular section can be read, oldest first; the last one is the latest year's."""
    out = []
    for name in _despesas_tabs(ctx.values.keys()):
        total = next((r for r in range(2, ctx.max_row(name) + 1) if normalize(ctx.label(name, r)) == "total"), None)
        if total is None:
            continue
        rows = []
        for r in range(2, total):
            m = _TEMPLATE_REF.fullmatch(str(ctx.cell(name, r, 1, formulas=True) or "")) if TEMPLATE in ctx.values else None
            label = (ctx.label(name, r) or (ctx.label(TEMPLATE, int(m.group(1))) if m else "")).strip()
            if not label:
                continue
            has_numbers = any(isinstance(ctx.cell(name, r, c), (int, float)) and not isinstance(ctx.cell(name, r, c), bool)
                              for c in range(2, 14))
            rows.append({"row": r, "label": label, "numbers": has_numbers, "template": int(m.group(1)) if m else None})
        out.append(_Tab(name, total, rows))
    if not out:
        raise OpError("O ficheiro não tem separadores 'Despesas AA' com a linha 'Total'", "file_damaged")
    # A row without a single amount is a group title, as in legacy_reader. The name alone proves nothing (a group can be
    # called as a category of another year), but the template's row does: a year that takes its label from the same row as
    # a category with amounts has that category, with its cells still empty.
    used = {r["template"] for tab in out for r in tab.rows if r["numbers"] and r["template"]}
    for tab in out:
        group = None
        for r in tab.rows:
            r["kind"] = "category" if r["numbers"] or r["template"] in used else "group"
            if r["kind"] == "group":
                group = r["label"]
            r["group"] = group
    return out


def _same_item(tabs: list[_Tab], label: str, kind: str | None, group: str | None) -> list[tuple[_Tab, dict]]:
    """The row of a category or of a group title in each tab that has it. Without `kind`, what the latest year with that name
    has. `group` only tells apart two categories with the same name in one year: one that is in another group in another
    year, alone there, is the same."""
    named = [(tab, [r for r in tab.rows if normalize(r["label"]) == normalize(label)]) for tab in tabs]
    kind = kind or next((rows[0]["kind"] for _, rows in reversed(named) if rows), None)
    named = [(tab, [r for r in rows if r["kind"] == kind]) for tab, rows in named]
    twice = group is not None and any(len(rows) > 1 for _, rows in named)
    hits = {}
    for tab, rows in named:
        if group is not None:
            rows = [r for r in rows if normalize(r["group"] or "") == normalize(group)] or ([] if twice else rows)
        if rows:
            hits[tab.name] = rows[0]
    # a tab that takes its label from the same row of the template changes with it, whatever it looks like there
    refs = {r["template"] for r in hits.values() if r["template"]}
    for tab in tabs:
        shared = next((r for r in tab.rows if r["template"] in refs), None)
        if shared and tab.name not in hits:
            hits[tab.name] = shared
    return [(tab, hits[tab.name]) for tab in tabs if tab.name in hits]


def _template_rows(ctx: Context, label: str) -> list[int]:
    """The template's rows with that label (none without a template)."""
    return [r for r in range(2, ctx.max_row(TEMPLATE) + 1) if normalize(ctx.label(TEMPLATE, r)) == normalize(label)]


def list_categories(values, formulas) -> dict:
    """The groups and categories of the latest year, in its order, then what only other years have. `years`: the years
    that have the category in that group. `temporary`: each year's own."""
    ctx = Context(values, formulas)
    out = {"groups": [], "temporary": {}, "managed": True}
    try:
        tabs = _layouts(ctx)
    except OpError as exc:
        out["managed"], out["reason"] = False, str(exc)
        return out
    groups: dict[str, dict] = {}
    seen: dict[tuple[str, str], dict] = {}
    for tab in reversed(tabs):
        for r in tab.rows:
            name = r["group"] or ""
            if normalize(name) not in groups:
                groups[normalize(name)] = {"name": name, "categories": []}
                out["groups"].append(groups[normalize(name)])
            if r["kind"] != "category":
                continue
            key = (normalize(name), normalize(r["label"]))
            if key not in seen:
                seen[key] = {"name": r["label"], "years": []}
                groups[normalize(name)]["categories"].append(seen[key])
            if tab.year not in seen[key]["years"]:
                seen[key]["years"].insert(0, tab.year)
    for tab in tabs:
        out["temporary"][tab.year] = [ctx.label(tab.name, r).strip() for r in range(tab.total + 2, ctx.max_row(tab.name) + 1)
                                      if ctx.label(tab.name, r).strip()]
    return out


def rename_category(path: Path, *, old: str, new: str, section: str = "regular", year: int | None = None,
                    kind: str | None = None, group: str | None = None) -> dict:
    """Rename a regular category or a group (`kind`, and the category's `group`: see _same_item) in every year that has it
    (through the template, where the tab's label comes from it), or a temporary category (in `year`, or in every year
    where it exists when year is None). `joined`: a later year already has the new name, so its colour is the one to keep."""
    new = new.strip()
    if not new:
        raise OpError("O nome não pode ficar vazio")

    def edit(doc, ctx):
        changed = []
        if section == "regular":
            tabs = _layouts(ctx)
            hits = _same_item(tabs, old, kind, group)
            if not hits:
                raise OpError(f"'{old}' não existe", "not_found")
            for tab, _ in hits:
                if normalize(new) != normalize(old) and tab.find(new):
                    raise OpError(f"Já existe '{new}'")
            for ref in dict.fromkeys([r["template"] for _, r in hits if r["template"]] or _template_rows(ctx, old)[:1]):
                doc.set_value(TEMPLATE, cell_ref(ref, 1), new)
                changed.append(f"{TEMPLATE}!A{ref}")
            for tab, r in hits:  # tabs with a literal label instead of the template reference
                if not r["template"]:
                    doc.set_value(tab.name, cell_ref(r["row"], 1), new)
                    changed.append(f"{tab.name}!A{r['row']}")
            tab, row = hits[-1]
            return {"changed": changed, "years": [tab.year for tab, _ in hits],
                    "joined": any(t.year > tab.year and t.find(new, row["kind"]) for t in tabs)}
        else:
            tabs = [_tab(ctx, "Despesas", year)] if year else _despesas_tabs(ctx.values.keys())
            for tab in tabs:
                total = next((r for r in range(1, ctx.max_row(tab) + 1) if normalize(ctx.label(tab, r)) == "total"), None)
                if total is None:
                    continue
                temps = {normalize(ctx.label(tab, r)): r for r in range(total + 2, ctx.max_row(tab) + 1) if ctx.label(tab, r).strip()}
                if normalize(old) in temps:
                    if normalize(new) in temps and normalize(new) != normalize(old):
                        raise OpError(f"Já existe '{new}' em {tab}")
                    doc.set_value(tab, cell_ref(temps[normalize(old)], 1), new)
                    changed.append(f"{tab}!A{temps[normalize(old)]}")
            if not changed:
                raise OpError(f"'{old}' não existe", "not_found")
        return {"changed": changed}
    return _commit(path, edit)


def _label_cell(formula, label: str, template_row: int | None):
    """The new row's label: from the template where the row it copies takes its own from there, else written in it."""
    return ("formula", f"='{TEMPLATE}'!A{template_row}") if formula and template_row else ("value", label)


MONTH_COLUMNS = "BCDEFGHIJKLM"


def _clone_category(label: str, template_row: int | None):
    def cell(col, formula, raw):
        if col == "A":
            return _label_cell(formula, label, template_row)
        if formula:
            return ("value", 0) if formula_items(formula) is not None else ("formula", formula)
        if re.search(r"<v>", raw) and 't="s"' not in raw and 't="inlineStr"' not in raw and 't="str"' not in raw:
            return ("value", 0)
        return None
    return cell


def _header_cell(label: str, template_row: int | None):
    def cell(col, formula, raw):
        if col == "A":
            return _label_cell(formula, label, template_row)
        if col in MONTH_COLUMNS:  # a title with an amount would read as a category
            return None
        return ("formula", formula) if formula and formula_items(formula) is None else None
    return cell


def _grow_totals(doc: XlsxDoc, tabs: list[str], total_row: int, inserted_at: int, n: int) -> None:
    """If rows went in right above Total (outside its =SUM range), extend the range."""
    for tab in tabs:
        part = doc.sheet_part(tab)
        xml = doc.text(part)
        new_total = total_row + n
        rm = re.search(r'<row r="%d"[^>]*>(.*?)</row>' % new_total, xml, re.S)
        if not rm:
            continue
        def fix(m):
            return re.sub(r"(SUM\(\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?)(\d+)\)",
                          lambda k: f"{k.group(1)}{inserted_at + n - 1})" if int(k.group(2)) == inserted_at - 1 else k.group(0), m.group(0))
        row_xml = re.sub(r"<f>.*?</f>", fix, rm.group(0), flags=re.S)
        doc.set_text(part, xml[: rm.start()] + row_xml + xml[rm.end():])


def _place(tab: _Tab, name: str, group: str) -> tuple[int, int] | None:
    """(row, rows to insert there) for a new category in a tab: after the last one of `group`, or with a new header (2 rows)
    after the tab's last category when it does not have the group. None when the tab already has the category, or has none."""
    cats = [r["row"] for r in tab.rows if r["kind"] == "category"]
    if not cats or tab.find(name):
        return None
    g = tab.find(group, "group")
    if g is None:
        return cats[-1] + 1, 2
    at = g["row"] + 1
    while at in cats:
        at += 1
    return at, 1


def add_category(path: Path, *, name: str, group: str | None = None, new_group: str | None = None) -> dict:
    """Add a regular category at the end of `group`, or a new group (with this first category) at the end of the regular
    section, in the template and in each 'Despesas YY' tab, at that tab's own place. A year that does not have `group`, or
    already has the category, stays as it is (#183): `years` says where it went in."""
    from .structure import clone_row, insert_rows

    name, wanted = name.strip(), (new_group or group or "").strip()
    if not name:
        raise OpError("Indica o nome da categoria")

    def edit(doc, ctx):
        tabs = _layouts(ctx)
        latest = tabs[-1]
        have = latest.find(name)
        if have and (have["kind"] == "group" or normalize(have["group"] or "") != normalize(wanted)):
            raise OpError(f"Já existe '{name}'")  # in that same group it can still be missing in an older year
        if new_group and (latest.find(wanted) or any(t.find(wanted, "category") for t in tabs)):
            raise OpError(f"Já existe '{wanted}'")
        if not new_group and not any(t.find(wanted, "group") for t in tabs):
            raise OpError(f"Grupo '{group}' não existe", "not_found")
        if not any(r["kind"] == "category" for r in latest.rows) and (new_group or latest.find(wanted)):
            raise OpError("Não há nenhuma categoria para servir de modelo")  # a year without amounts would be left out
        places = {t.name: (t, *p) for t in tabs if (new_group or t.find(wanted, "group")) and (p := _place(t, name, wanted))}
        if not places:
            raise OpError(f"Já existe '{name}'")

        # the template: next to the row that the latest of those years has before the new one
        t_at = t_n = None
        src_t = {}
        for tab, at, n in reversed(places.values()) if TEMPLATE in ctx.values else ():
            before = next(r for r in tab.rows if r["row"] == at - 1)
            row = before["template"] or next(iter(_template_rows(ctx, before["label"])), None)
            if row:
                t_at, t_n = row + 1, n
                src_t = {k: next((r["template"] for r in reversed(tab.rows) if r["kind"] == k and r["template"] and r["template"] <= row), row)
                         for k in ("category", "group")}
                break
        t_cat = t_at + t_n - 1 if t_at else None
        t_group = t_at if t_n == 2 else None

        sheets = {name_: (at, n) for name_, (_, at, n) in places.items()} | ({TEMPLATE: (t_at, t_n)} if t_at else {})
        for spot in dict.fromkeys(sheets.values()):
            insert_rows(doc, [k for k, v in sheets.items() if v == spot], *spot)
        if t_at:
            if t_group:
                clone_row(doc, TEMPLATE, src_t["group"], t_group, _header_cell(wanted, None))
            clone_row(doc, TEMPLATE, src_t["category"], t_cat, _clone_category(name, None))
        for tab, at, n in places.values():
            def source(kind):  # the closest row of that kind above, else the first one below (moved by the insertion)
                have = [r["row"] for r in tab.rows if r["kind"] == kind]
                return next((x for x in reversed(have) if x < at), None) or (have[0] + n if have else None)
            if n == 2:
                clone_row(doc, tab.name, source("group") or source("category"), at, _header_cell(wanted, t_group))
            clone_row(doc, tab.name, source("category"), at + n - 1, _clone_category(name, t_cat))
            for col in MONTH_COLUMNS:  # it starts at 0 whatever the copied row has: without amounts it would read as a title
                doc.set_value(tab.name, f"{col}{at + n - 1}", 0)
            _grow_totals(doc, [tab.name], tab.total, at, n)
        return {"years": [t.year for t, _, _ in places.values()], "sheets": len(sheets)}
    return _commit_structural(path, edit)


def add_temporary_category(path: Path, *, year: int, name: str) -> dict:
    name = name.strip()
    if not name:
        raise OpError("Indica o nome da categoria")

    def edit(doc, ctx):
        sheet = _tab(ctx, "Despesas", year)
        try:
            _expense_row(doc, ctx, sheet, name, "temporaria", False)
            raise OpError(f"Já existe '{name}' em {sheet}")
        except OpError as exc:
            if "Já existe" in str(exc):
                raise
        row = _expense_row(doc, ctx, sheet, name, "temporaria", True)
        return {"sheet": sheet, "row": row}
    return _commit(path, edit)
