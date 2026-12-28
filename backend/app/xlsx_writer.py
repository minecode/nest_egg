"""Surgical edits to an .xlsx file.

openpyxl cannot be used to save the template: it drops the charts and every cached formula
value. Instead the file's XML parts are edited in place — only the touched <c> elements
change, everything else (styles, charts, drawings, other formulas) is copied byte for byte.
"""

from __future__ import annotations

import logging
import math
import os
import re
import tempfile
import zipfile
import zlib
from datetime import datetime
from pathlib import Path
from xml.sax.saxutils import escape

from .formula import col_index, col_letters
from .storage import is_intact

log = logging.getLogger(__name__)

NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
WS_TYPE = NS_REL + "/worksheet"
WS_CT = "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"


# Characters XML 1.0 forbids even when escaped. One of them in a note or a PDF description made
# the saved workbook unopenable in Excel / Google Sheets (openpyxl: "not well-formed").
_XML_INVALID = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")


def xml_safe(text: str) -> str:
    """Text with the characters XML 1.0 cannot carry removed (before escaping)."""
    return _XML_INVALID.sub("", text)


def _escape(text: str) -> str:
    return escape(xml_safe(text))


def _attr_escape(text: str) -> str:
    return escape(xml_safe(text), {'"': "&quot;"})


def _unescape(text: str) -> str:
    return (text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"')
            .replace("&apos;", "'").replace("&amp;", "&"))


def split_cell(ref: str) -> tuple[int, int]:
    m = re.fullmatch(r"([A-Z]{1,3})(\d+)", ref)
    if not m:
        raise ValueError(f"bad cell reference {ref}")
    return int(m.group(2)), col_index(m.group(1))


def cell_ref(row: int, col: int) -> str:
    return f"{col_letters(col)}{row}"


def _cell_re(ref: str) -> re.Pattern:
    return re.compile(r'<c r="%s"(?:\s[^>]*?)?(?:/>|>.*?</c>)' % re.escape(ref), re.S)


def _fmt_number(v: float) -> str:
    if isinstance(v, bool):
        return "1" if v else "0"
    if not math.isfinite(v):  # "nan"/"inf" are not valid numbers in SpreadsheetML
        raise ValueError(f"Valor numérico inválido para a folha: {v}")
    if float(v).is_integer() and abs(v) < 1e15:
        return str(int(v))
    return repr(float(v))


class FileProblem(ValueError):
    """The file cannot be written as it is or as it would become; nothing was changed. `code` as in mensagens.md §3."""
    def __init__(self, message: str, code: str):
        super().__init__(message)
        self.code = code


REFUSED_TEXT = "Não guardámos esta alteração porque podia estragar o ficheiro de dados. Nada foi alterado."
DAMAGED_TEXT = ("Há uma parte do ficheiro que não reconhecemos. Se o alteraste fora da app, por exemplo no Excel, "
                "repõe uma cópia de segurança.")


class XlsxDoc:
    def __init__(self, path: Path):
        self.path = Path(path)
        try:
            with zipfile.ZipFile(self.path) as z:
                self.infos = z.infolist()
                self.parts: dict[str, bytes] = {i.filename: z.read(i.filename) for i in self.infos}
        except (zipfile.BadZipFile, zlib.error, EOFError) as e:  # a part that no page reads can be the damaged one
            raise FileProblem(DAMAGED_TEXT, "file_damaged") from e
        self._text: dict[str, str] = {}
        # (sheet, ref, 'value' | 'formula', payload) for every input cell written
        self.edits: list[tuple[str, str, str, object]] = []
        # sheets created in this session as a copy of another one (years.py): {name: (values, formulas)} grids,
        # which the save starts from before the edits
        self.created_grids: dict[str, tuple[list[list], list[list]]] = {}

    # ------------------------------------------------------------ parts
    def text(self, part: str) -> str:
        if part not in self._text:
            self._text[part] = self.parts[part].decode("utf-8")
        return self._text[part]

    def set_text(self, part: str, value: str) -> None:
        self._text[part] = value

    def sheet_part(self, name: str) -> str:
        wb = self.text("xl/workbook.xml")
        m = re.search(r'<sheet\b[^>]*\bname="%s"[^>]*/>' % re.escape(_attr_escape(name)), wb)
        if not m:
            raise KeyError(f"sheet '{name}' not found")
        rid = re.search(r'r:id="([^"]+)"', m.group(0)).group(1)
        rels = self.text("xl/_rels/workbook.xml.rels")
        rel = re.search(r'<Relationship\b[^>]*\bId="%s"[^>]*/>' % re.escape(rid), rels)
        target = re.search(r'Target="([^"]+)"', rel.group(0)).group(1)
        return target.lstrip("/") if target.startswith("/") else "xl/" + target

    def sheet_names(self) -> list[str]:
        return [_unescape(n) for n in re.findall(r'<sheet\b[^>]*\bname="([^"]*)"', self.text("xl/workbook.xml"))]

    # ------------------------------------------------------------ cells
    def get_cell_xml(self, sheet: str, ref: str) -> str | None:
        m = _cell_re(ref).search(self.text(self.sheet_part(sheet)))
        return m.group(0) if m else None

    def _replace_cell(self, sheet: str, ref: str, build) -> None:
        """build(old_xml | None, style_attr) -> new cell xml."""
        part = self.sheet_part(sheet)
        xml = self.text(part)
        m = _cell_re(ref).search(xml)
        old = m.group(0) if m else None
        if old and re.search(r'<f\b[^>]*t="shared"[^>]*\bref="', old):
            xml = self._unshare(xml, old)
            m = _cell_re(ref).search(xml)
            old = m.group(0)
        style = ""
        if old:
            s = re.search(r'\ss="(\d+)"', old.split(">", 1)[0])
            style = f' s="{s.group(1)}"' if s else ""
        new = build(old, style)
        if m:
            xml = xml[: m.start()] + new + xml[m.end():]
        else:
            xml = _grow_dimension(self._insert_cell(xml, ref, new), ref)
        self.set_text(part, xml)

    def set_value(self, sheet: str, ref: str, value) -> None:
        """Plain value (number, text, bool or None), removing any formula."""
        if isinstance(value, str):
            value = xml_safe(value)
        self.edits.append((sheet, ref, "value", value))

        def build(old, style):
            if value is None or value == "":
                return f'<c r="{ref}"{style}/>'
            if isinstance(value, bool):
                return f'<c r="{ref}"{style} t="b"><v>{int(value)}</v></c>'
            if isinstance(value, (int, float)):
                return f'<c r="{ref}"{style}><v>{_fmt_number(value)}</v></c>'
            text = _escape(str(value))
            return f'<c r="{ref}"{style} t="inlineStr"><is><t xml:space="preserve">{text}</t></is></c>'
        self._replace_cell(sheet, ref, build)

    def set_formula(self, sheet: str, ref: str, formula: str, cached=None) -> None:
        body = _escape(formula[1:] if formula.startswith("=") else formula)
        self.edits.append((sheet, ref, "formula", "=" + _unescape(body)))

        def build(old, style):
            return f'<c r="{ref}"{style}{_value_xml(cached)[0]}><f>{body}</f>{_value_xml(cached)[1]}</c>'
        self._replace_cell(sheet, ref, build)

    def set_cached(self, sheet: str, ref: str, value) -> None:
        """Update only the cached result of an existing formula cell."""
        part = self.sheet_part(sheet)
        xml = self.text(part)
        m = _cell_re(ref).search(xml)
        if not m or "<f" not in m.group(0):
            return
        old = m.group(0)
        head, rest = old.split(">", 1)
        head = re.sub(r'\st="[^"]*"', "", head)
        t_attr, v_xml = _value_xml(value)
        fm = re.search(r"<f\b.*?(?:/>|</f>)", rest, re.S)
        new = f"{head}{t_attr}>{fm.group(0)}{v_xml}</c>"
        self.set_text(part, xml[: m.start()] + new + xml[m.end():])

    # ------------------------------------------------------------ helpers
    def _unshare(self, xml: str, master_xml: str) -> str:
        """Turn a shared-formula group into individual formulas (before editing its master)."""
        from openpyxl.formula.translate import Translator

        fm = re.search(r'<f\b([^>]*)>(.*?)</f>', master_xml, re.S)
        attrs, text = fm.group(1), _unescape(fm.group(2))
        si = re.search(r'si="(\d+)"', attrs).group(1)
        origin = re.search(r'<c r="([A-Z]+\d+)"', master_xml).group(1)
        translator = Translator("=" + text, origin=origin)

        def fix(m: re.Match) -> str:
            cell = m.group(0)
            if not re.search(r'<f\b[^>]*t="shared"[^>]*si="%s"' % si, cell):
                return cell
            ref = re.search(r'<c r="([A-Z]+\d+)"', cell).group(1)
            formula = translator.translate_formula(ref)[1:]
            return re.sub(r"<f\b[^>]*?(?:/>|>.*?</f>)", f"<f>{_escape(formula)}</f>", cell, count=1, flags=re.S)

        return re.sub(r'<c r="[A-Z]+\d+"(?:\s[^>]*?)?(?:/>|>.*?</c>)', fix, xml, flags=re.S)

    @staticmethod
    def _insert_cell(xml: str, ref: str, cell: str) -> str:
        row, col = split_cell(ref)
        rm = re.search(r'<row r="%d"(?:\s[^>]*?)?(?:/>|>(.*?)</row>)' % row, xml, re.S)
        if rm:
            row_xml = rm.group(0)
            if row_xml.endswith("/>"):
                new_row = row_xml[:-2] + ">" + cell + "</row>"
            else:
                pos = None
                for cm in re.finditer(r'<c r="([A-Z]+)\d+"', row_xml):
                    if col_index(cm.group(1)) > col:
                        pos = cm.start()
                        break
                if pos is None:
                    pos = row_xml.rindex("</row>")
                new_row = row_xml[:pos] + cell + row_xml[pos:]
            return xml[: rm.start()] + new_row + xml[rm.end():]
        new_row = f'<row r="{row}">{cell}</row>'
        for m in re.finditer(r'<row r="(\d+)"', xml):
            if int(m.group(1)) > row:
                return xml[: m.start()] + new_row + xml[m.start():]
        if "<sheetData/>" in xml:
            return xml.replace("<sheetData/>", f"<sheetData>{new_row}</sheetData>")
        return xml.replace("</sheetData>", new_row + "</sheetData>")

    # ------------------------------------------------------------ sheets
    def add_sheet(self, name: str, hidden: bool = False) -> None:
        if name in self.sheet_names():
            return
        n = 1
        while f"xl/worksheets/sheet{n}.xml" in self.parts or f"xl/worksheets/sheet{n}.xml" in self._text:
            n += 1
        part = f"xl/worksheets/sheet{n}.xml"
        self.parts[part] = b""
        self.set_text(part, (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            f'xmlns:r="{NS_REL}"><sheetData/></worksheet>'
        ))
        rels = self.text("xl/_rels/workbook.xml.rels")
        ids = [int(x) for x in re.findall(r'Id="rId(\d+)"', rels)]
        rid = f"rId{max(ids, default=0) + 1}"
        rels = rels.replace(
            "</Relationships>",
            f'<Relationship Id="{rid}" Type="{WS_TYPE}" Target="worksheets/sheet{n}.xml"/></Relationships>',
        )
        self.set_text("xl/_rels/workbook.xml.rels", rels)
        wb = self.text("xl/workbook.xml")
        sheet_ids = [int(x) for x in re.findall(r'sheetId="(\d+)"', wb)]
        state = ' state="hidden"' if hidden else ""
        wb = wb.replace(
            "</sheets>",
            f'<sheet{state} name="{_attr_escape(name)}" sheetId="{max(sheet_ids, default=0) + 1}" r:id="{rid}"/></sheets>',
        )
        self.set_text("xl/workbook.xml", wb)
        ct = self.text("[Content_Types].xml")
        ct = ct.replace("</Types>", f'<Override ContentType="{WS_CT}" PartName="/{part}"/></Types>')
        self.set_text("[Content_Types].xml", ct)

    def copy_sheet(self, src: str, name: str) -> None:
        """Add sheet `name` right after `src`, as a copy of its XML (cells, styles, column widths, merged
        cells). What hangs off the source sheet's relationships (charts, drawings, comments, tables,
        hyperlinks, printer settings) is not copied: the copy has no relationships part. Sheet-local
        defined names and the active tab, which count sheets by position, are moved along."""
        if name in self.sheet_names():
            raise ValueError(f"sheet '{name}' already exists")
        xml = self.text(self.sheet_part(src))
        xml = re.sub(r"<(drawing|legacyDrawing|legacyDrawingHF|picture|tableParts|oleObjects|controls|hyperlinks)\b"
                     r"(?:[^>]*/>|.*?</\1>)", "", xml, flags=re.S)
        xml = re.sub(r'\s+r:id="[^"]*"', "", xml)
        xml = re.sub(r'\s+tabSelected="[^"]*"', "", xml)  # only one selected tab
        self.add_sheet(name)
        self.set_text(self.sheet_part(name), xml)
        wb = self.text("xl/workbook.xml")
        tags = re.findall(r"<sheet\b[^>]*/>", wb)
        new_tag = tags[-1]
        pos = next(i for i, t in enumerate(tags) if re.search(r'\bname="%s"' % re.escape(_attr_escape(src)), t)) + 1
        if pos < len(tags) - 1:  # move it after the source; indices at or after `pos` shift by one
            wb = wb.replace(new_tag, "", 1)
            wb = wb.replace(tags[pos], new_tag + tags[pos], 1)
            wb = re.sub(r'(\blocalSheetId=")(\d+)"', lambda m: f'{m.group(1)}{int(m.group(2)) + (int(m.group(2)) >= pos)}"', wb)
            wb = re.sub(r'(\b(?:activeTab|firstSheet)=")(\d+)"', lambda m: f'{m.group(1)}{int(m.group(2)) + (int(m.group(2)) >= pos)}"', wb)
        self.set_text("xl/workbook.xml", wb)

    def request_full_recalc(self) -> None:
        """Ask Excel/LibreOffice to recalculate everything when the file is opened."""
        wb = self.text("xl/workbook.xml")
        if "<calcPr/>" in wb:
            wb = wb.replace("<calcPr/>", '<calcPr fullCalcOnLoad="1"/>')
        elif "<calcPr" in wb and "fullCalcOnLoad" not in wb:
            wb = wb.replace("<calcPr", '<calcPr fullCalcOnLoad="1"', 1)
        elif "<calcPr" not in wb:
            wb = wb.replace("</workbook>", '<calcPr fullCalcOnLoad="1"/></workbook>')
        self.set_text("xl/workbook.xml", wb)

    # ------------------------------------------------------------ save
    def save(self, path: Path | None = None) -> Path:
        path = Path(path or self.path)
        try:
            self._check_xml()
        except ValueError as e:
            log.warning("save refused: %s", e)  # the part's name and a position, never what is in it
            raise FileProblem(REFUSED_TEXT, "write_refused") from e
        fd, tmp = tempfile.mkstemp(suffix=".xlsx", dir=path.parent)
        os.close(fd)
        try:
            names = [i.filename for i in self.infos] + [p for p in self.parts if p not in {i.filename for i in self.infos}]
            with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
                for name in names:
                    data = self._text[name].encode("utf-8") if name in self._text else self.parts[name]
                    z.writestr(name, data)
            if not is_intact(tmp):  # it does not read back whole: the user's file stays
                raise FileProblem(REFUSED_TEXT, "write_refused")
            os.replace(tmp, path)
        finally:
            if os.path.exists(tmp):  # failed before the swap: never leave temp files behind
                os.unlink(tmp)
        return path

    def _check_xml(self) -> None:
        """Every XML part edited in this session must still parse, or the file is not saved:
        a malformed part makes Excel / Google Sheets refuse the whole workbook."""
        from xml.etree.ElementTree import ParseError, fromstring

        for name, text in self._text.items():
            if name.endswith((".xml", ".rels")):
                try:
                    fromstring(text.encode("utf-8"))
                except ParseError as e:
                    raise ValueError(f"Gravação recusada: a parte {name} do ficheiro ficaria inválida ({e})") from e
            if name.startswith("xl/worksheets/") and name.endswith(".xml"):
                rows = [int(n) for n in re.findall(r'<row r="(\d+)"', text)]
                if any(b <= a for a, b in zip(rows, rows[1:])):
                    # well-formed XML, but repeated or unordered rows make Excel "repair" (and drop) them
                    raise ValueError(f"Gravação recusada: a parte {name} do ficheiro ficaria com linhas repetidas")


def _grow_dimension(xml: str, ref: str) -> str:
    """Widen the sheet's <dimension ref="A1:Z38"/> to include `ref`, so readers that trust it
    (openpyxl read-only, some Excel features) see the new cell."""
    m = re.search(r'<dimension ref="([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?"\s*/>', xml)
    if not m:
        return xml
    c1, r1 = col_index(m.group(1)), int(m.group(2))
    c2, r2 = (col_index(m.group(3)), int(m.group(4))) if m.group(3) else (c1, r1)
    row, col = split_cell(ref)
    c1, r1, c2, r2 = min(c1, col), min(r1, row), max(c2, col), max(r2, row)
    new = f'<dimension ref="{col_letters(c1)}{r1}:{col_letters(c2)}{r2}"/>'
    return xml[: m.start()] + new + xml[m.end():]


def _value_xml(value) -> tuple[str, str]:
    """(type attribute, <v> element) for a cached formula result."""
    if value is None or value == "":
        return "", ""
    if isinstance(value, bool):
        return ' t="b"', f"<v>{int(value)}</v>"
    if isinstance(value, (int, float)):
        return "", f"<v>{_fmt_number(value)}</v>"
    if isinstance(value, datetime):
        from .formula import to_number

        return "", f"<v>{_fmt_number(to_number(value))}</v>"
    return ' t="str"', f"<v>{_escape(str(value))}</v>"


def backup(path: Path, keep: int = 20) -> Path:
    from .storage import backup as _backup

    return _backup(path, keep)
