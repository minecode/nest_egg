"""Fast, read-only grids of an .xlsx file: cached values and formulas in one pass per sheet.

openpyxl's read-only mode scans every sheet once just to size it (on load) and parses each
sheet again for values and again for formulas; on a 9-year workbook that is most of the
time to first screen and to first save, and under Pyodide (roadmap ADR-002/P1-13) it is
~2.5x slower still. This reader keeps openpyxl's semantics exactly (tests compare every
cell against openpyxl) while doing far less:
  * the file is read into memory once, so values and formulas come from the same snapshot;
  * a sheet is parsed only when asked for, values and formulas together;
  * cells with no value and no formula (formatting only) cost almost nothing.
openpyxl still supplies the small, subtle parts: the stylesheet (which styles are dates),
date conversion and shared-formula translation.

Grids follow openpyxl's iter_rows(values_only=True) after reset_dimensions(): row N of the
sheet is grid[N-1]; a row is as long as its last <c> element (formatting-only cells count);
missing rows are empty.
"""

from __future__ import annotations

import io
import zipfile
from pathlib import Path, PurePosixPath
from xml.etree.ElementTree import XML, iterparse


NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
PKG_REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
ROW, CELL, VALUE, FORMULA, INLINE = NS + "row", NS + "c", NS + "v", NS + "f", NS + "is"
SI, T, R = NS + "si", NS + "t", NS + "r"


def _text(node) -> str:
    """openpyxl's Text.content: the plain <t> plus every run's <t>; phonetic runs ignored."""
    parts = []
    plain = node.find(T)
    if plain is not None:
        parts.append(plain.text or "")
    for run in node.findall(R):
        t = run.find(T)
        if t is not None:
            parts.append(t.text or "")
    return "".join(parts)


def _column(coord: str) -> int:
    """Column number of a cell reference like 'AB12' (letters only matter)."""
    n = 0
    for ch in coord:
        o = ord(ch)
        if 65 <= o <= 90:
            n = n * 26 + o - 64
        elif 97 <= o <= 122:
            n = n * 26 + o - 96
        else:
            break
    return n


def _cast_number(value: str):
    if "." in value or "E" in value or "e" in value:
        return float(value)
    return int(value)


class XlsxGrids:
    """Parsed lazily, sheet by sheet; values(name) and formulas(name) share one parse."""

    def __init__(self, path: Path):
        self._zip = zipfile.ZipFile(io.BytesIO(Path(path).read_bytes()))
        names = set(self._zip.namelist())
        wb = XML(self._zip.read("xl/workbook.xml"))
        rels = self._rels("xl/_rels/workbook.xml.rels") if "xl/_rels/workbook.xml.rels" in names else {}
        self._paths: dict[str, str] = {}
        sheets = wb.find(NS + "sheets")
        for s in (sheets if sheets is not None else []):
            target = rels.get(s.get(REL_NS + "id"))
            if target:
                self._paths[s.get("name")] = target
        pr = wb.find(NS + "workbookPr")
        from openpyxl.utils.datetime import CALENDAR_MAC_1904, CALENDAR_WINDOWS_1900

        date1904 = pr is not None and pr.get("date1904") in ("1", "true")
        self._epoch = CALENDAR_MAC_1904 if date1904 else CALENDAR_WINDOWS_1900
        self._strings = self._shared_strings(names)
        self._date_styles, self._timedelta_styles = self._styles(names)
        self._values: dict[str, list[list]] = {}
        self._formulas: dict[str, list[list]] = {}

    # ------------------------------------------------------------------ package parts
    def _rels(self, part: str) -> dict[str, str]:
        base = PurePosixPath(part).parent.parent  # xl/_rels/x.rels -> xl
        out = {}
        for rel in XML(self._zip.read(part)).iter(PKG_REL + "Relationship"):
            target = rel.get("Target", "")
            if target.startswith("/"):
                path = target.lstrip("/")
            else:
                parts: list[str] = []
                for p in (base / target).parts:
                    if p == "..":
                        if parts:
                            parts.pop()
                    elif p != ".":
                        parts.append(p)
                path = "/".join(parts)
            out[rel.get("Id")] = path
        return out

    def _shared_strings(self, names: set[str]) -> list[str]:
        part = "xl/sharedStrings.xml"
        if part not in names:
            return []
        out = []
        for _, node in iterparse(self._zip.open(part)):
            if node.tag == SI:
                out.append(_text(node).replace("x005F_", ""))
                node.clear()
        return out

    def _styles(self, names: set[str]) -> tuple[set[int], set[int]]:
        part = "xl/styles.xml"
        if part not in names:
            return set(), set()
        from openpyxl.styles.stylesheet import Stylesheet

        sheet = Stylesheet.from_tree(XML(self._zip.read(part)))
        return set(sheet.date_formats), set(sheet.timedelta_formats)

    # ------------------------------------------------------------------ public
    def sheet_names(self) -> list[str]:
        return list(self._paths)

    def values(self, name: str) -> list[list]:
        if name not in self._values:
            self._parse(name)
        return self._values[name]

    def formulas(self, name: str) -> list[list]:
        if name not in self._formulas:
            self._parse(name)
        return self._formulas[name]

    def close(self) -> None:
        self._zip.close()

    # ------------------------------------------------------------------ sheet parse
    def _convert(self, raw: str | None, t: str, style: int, coord: str | None):
        """A cell's stored value, as openpyxl returns it (no formula)."""
        if raw is None:
            return None
        if t == "n":
            value = _cast_number(raw)
            if style in self._date_styles:
                from openpyxl.utils.datetime import from_excel

                try:
                    return from_excel(value, self._epoch, timedelta=style in self._timedelta_styles)
                except (OverflowError, ValueError):
                    return "#VALUE!"
            return value
        if t == "s":
            return self._strings[int(raw)]
        if t == "b":
            return bool(int(raw))
        if t == "d":
            from openpyxl.utils.datetime import from_ISO8601

            return from_ISO8601(raw)
        return raw  # "str", "e" and anything unknown: the text as stored

    def _parse(self, name: str) -> None:
        values: list[list] = []
        formulas: list[list] = []
        shared: dict[str, object] = {}
        root = XML(self._zip.read(self._paths[name]))
        data = root.find(NS + "sheetData")
        row_no = 0
        for el in (data if data is not None else ()):
            if el.tag != ROW:
                continue
            r = el.get("r")
            if r is not None:
                try:
                    row_no = int(r)
                except ValueError:
                    f = float(r)
                    if not f.is_integer():
                        raise ValueError(f"{r} is not a valid row number")
                    row_no = int(f)
            else:
                row_no += 1
            cells = []  # (column, value, formula-or-value) of cells that hold something
            width = 0
            col = 0
            last_coord = None  # formatting-only cells: only the last one matters (row width)
            for c in el:
                if c.tag != CELL:
                    continue
                coord = c.get("r")
                if not len(c):
                    # no <v>, <f> or <is>: None in both grids, like openpyxl
                    if coord:
                        last_coord, col = coord, -1
                    else:
                        if col < 0:
                            col = _column(last_coord)
                        col += 1
                        last_coord = None
                    continue
                col = _column(coord) if coord else (_column(last_coord) if col < 0 else col) + 1
                last_coord = None
                t = c.get("t", "n")
                s = c.get("s")
                if t == "inlineStr":
                    inline = c.find(INLINE)
                    v = _text(inline) if inline is not None else None
                else:
                    v = self._convert(c.findtext(VALUE) or None, t, int(s) if s else 0, coord)
                f = c.find(FORMULA)
                cells.append((col, v, self._formula(f, coord, shared) if f is not None else v))
            # the row is as long as its last <c> element
            width = _column(last_coord) if col < 0 else col
            while len(values) < row_no - 1:
                values.append([])
                formulas.append([])
            if width:
                vr, fr = [None] * width, [None] * width
                for col, v, fv in cells:
                    if 1 <= col <= width:
                        vr[col - 1] = v
                        fr[col - 1] = fv
            else:
                vr, fr = [], []
            if len(values) < row_no:
                values.append(vr)
                formulas.append(fr)
        for grid in (values, formulas):
            while grid and all(c in (None, "") for c in grid[-1]):
                grid.pop()
        self._values[name] = values
        self._formulas[name] = formulas

    @staticmethod
    def _formula(f, coord: str | None, shared: dict):
        text = "=" + (f.text or "") if f.text is not None else "="
        kind = f.get("t")
        if kind == "array":
            from openpyxl.worksheet.formula import ArrayFormula

            return ArrayFormula(ref=f.get("ref"), text=text)
        if kind == "shared":
            idx = f.get("si")
            if idx in shared:
                return shared[idx].translate_formula(coord)
            if text != "=":
                from openpyxl.formula.translate import Translator

                shared[idx] = Translator(text, coord)
            return text
        if kind == "dataTable":
            from openpyxl.worksheet.formula import DataTableFormula

            return DataTableFormula(**f.attrib)
        return text
