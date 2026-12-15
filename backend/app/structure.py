"""Structural edits on the xlsx: insert rows in several sheets at once, like Excel/Sheets do.

Used to add expense categories / groups: the row is inserted at the same position in
'Template despesas' and every 'Despesas YY' tab (they share the layout and the year tabs
reference the template's labels row by row). Everything that points at rows below moves:
  * cells and rows of the shifted sheets,
  * every formula in the workbook that references a shifted sheet (ranges grow when the new
    row falls inside them, e.g. the Total =SUM(B3:B29) becomes =SUM(B3:B30)),
  * the Sumário's Google Sheets-only formulas (row numbers inside the DUMMYFUNCTION text),
  * chart series ranges, merged cells, conditional formats, selections, drawing anchors.
"""

from __future__ import annotations

import re
from xml.sax.saxutils import escape

from .formula import col_index
from .xlsx_writer import XlsxDoc, _unescape, cell_ref, split_cell

_STRING = re.compile(r'"(?:[^"]|"")*"')
_REF = re.compile(
    r"(?<![\w.$'])"
    r"((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?"
    r"(\$?)([A-Z]{1,3})(\$?)(\d+)"
    r"(?::(\$?)([A-Z]{1,3})(\$?)(\d+)?)?"
    r"(?![\w(])"
)


def _sheet_of(prefix: str | None, host: str | None) -> str | None:
    if not prefix:
        return host
    name = prefix[:-1]
    if name.startswith("'"):
        name = name[1:-1].replace("''", "'")
    return name


def shift_refs(text: str, host: str | None, sheets: set[str], at: int, n: int) -> str:
    """Shift row numbers >= `at` by `n` in references (outside string literals) to `sheets`."""
    def fix(m: re.Match) -> str:
        if _sheet_of(m.group(1), host) not in sheets:
            return m.group(0)
        r1 = int(m.group(5))
        out = f"{m.group(1) or ''}{m.group(2)}{m.group(3)}{m.group(4)}{r1 + n if r1 >= at else r1}"
        if m.group(7):
            out += f":{m.group(6)}{m.group(7)}{m.group(8)}"
            if m.group(9):
                r2 = int(m.group(9))
                out += str(r2 + n if r2 >= at else r2)
        return out

    parts, last = [], 0
    for s in _STRING.finditer(text):
        parts.append(_REF.sub(fix, text[last:s.start()]))
        parts.append(s.group(0))
        last = s.end()
    parts.append(_REF.sub(fix, text[last:]))
    return "".join(parts)


def _shift_dummy(text: str, at: int, n: int) -> str:
    """Row numbers inside Sumário's DUMMYFUNCTION("…INDIRECT('Despesas YY'!$B$1:$Z$30)…, 30, FALSE…")."""
    if "DUMMYFUNCTION" not in text or "'Despesas " not in text or "'Receitas " in text:
        return text

    def ref(m):
        r1 = int(m.group(2))
        out = f"!{m.group(1)}{r1 + n if r1 >= at else r1}"
        if m.group(3):
            out += ":" + m.group(3)
            if m.group(4):
                r2 = int(m.group(4))
                out += str(r2 + n if r2 >= at else r2)
        return out
    text = re.sub(r"!(\$?[A-Z]{1,3}\$?)(\d+)(?::(\$?[A-Z]{1,3}\$?)(\d+)?)?", ref, text)
    return re.sub(r",\s*(\d+)\s*,\s*FALSE", lambda m: f",{int(m.group(1)) + n if int(m.group(1)) >= at else m.group(1)},FALSE", text)


def _shift_range_list(value: str, at: int, n: int) -> str:
    def one(tok):
        def fix(m):
            r = int(m.group(3))
            return f"{m.group(1)}{m.group(2)}{r + n if r >= at else r}"
        return re.sub(r"(\$?[A-Z]{1,3})(\$?)(\d+)", fix, tok)
    return " ".join(one(t) for t in value.split(" "))


_CELL = re.compile(r'<c r="([A-Z]+\d+)"(?:\s[^>]*?)?(?:/>|>.*?</c>)', re.S)


def _unshare_all(doc: XlsxDoc, part: str, only_if=None) -> None:
    """Turn shared-formula groups into explicit formulas in one pass over the sheet."""
    from openpyxl.formula.translate import Translator

    xml = doc.text(part)
    if 't="shared"' not in xml:
        return
    masters = {}
    for m in _CELL.finditer(xml):
        cell = m.group(0)
        fm = re.search(r'<f\b([^>]*\bt="shared"[^>]*\bref="[^"]*"[^>]*)>(.*?)</f>', cell, re.S)
        if fm:
            text = _unescape(fm.group(2))
            if only_if is None or only_if(text):
                si = re.search(r'si="(\d+)"', fm.group(1)).group(1)
                masters[si] = Translator("=" + text, origin=m.group(1))
    if not masters:
        return

    def fix(m: re.Match) -> str:
        cell = m.group(0)
        fm = re.search(r'<f\b[^>]*t="shared"[^>]*si="(\d+)"[^>]*?(?:/>|>.*?</f>)', cell, re.S)
        if not fm or fm.group(1) not in masters:
            return cell
        formula = masters[fm.group(1)].translate_formula(m.group(1))[1:]
        return cell[: fm.start()] + f"<f>{escape(formula)}</f>" + cell[fm.end():]

    doc.set_text(part, _CELL.sub(fix, xml))


def _sheet_rels(doc: XlsxDoc, part: str) -> list[str]:
    rel = part.replace("worksheets/", "worksheets/_rels/") + ".rels"
    if rel not in doc.parts:
        return []
    out = []
    for t in re.findall(r'Target="([^"]+)"', doc.text(rel)):
        out.append(t.lstrip("/") if t.startswith("/") else "xl/" + t.replace("../", ""))
    return out


def insert_rows(doc: XlsxDoc, sheets: list[str], at: int, n: int = 1) -> None:
    """Insert `n` empty rows before row `at` in each of `sheets`."""
    shifted = set(sheets)
    sheet_parts = {name: doc.sheet_part(name) for name in doc.sheet_names()}
    names_re = "|".join(re.escape(s) for s in shifted)

    # 1. explicit formulas everywhere they may move
    for name, part in sheet_parts.items():
        if name in shifted:
            _unshare_all(doc, part)
        else:
            _unshare_all(doc, part, lambda f: re.search(names_re, f) is not None)

    # 2. formulas in every sheet
    def fix_formula(host):
        def sub(m):
            body = _unescape(m.group(2))
            new = _shift_dummy(shift_refs(body, host, shifted, at, n), at, n) if "Despesas" in "".join(shifted) else shift_refs(body, host, shifted, at, n)
            return f"{m.group(1)}{escape(new)}</f>"
        return sub

    for name, part in sheet_parts.items():
        xml = doc.text(part)
        xml = re.sub(r"(<f(?:\s[^>]*?)?(?<!/)>)(.*?)</f>", fix_formula(name), xml, flags=re.S)
        xml = re.sub(r"(<formula>)(.*?)</formula>",
                     lambda m: m.group(1) + escape(shift_refs(_unescape(m.group(2)), name, shifted, at, n)) + "</formula>", xml, flags=re.S)
        if name in shifted:
            xml = re.sub(r'(<row r=")(\d+)(")', lambda m: f"{m.group(1)}{int(m.group(2)) + n if int(m.group(2)) >= at else m.group(2)}{m.group(3)}", xml)
            xml = re.sub(r'(<c r="[A-Z]+)(\d+)(")', lambda m: f"{m.group(1)}{int(m.group(2)) + n if int(m.group(2)) >= at else m.group(2)}{m.group(3)}", xml)
            xml = re.sub(r'((?<![\w:])(?:ref|sqref|activeCell|topLeftCell)=")([^"]*)(")',
                         lambda m: m.group(1) + _shift_range_list(m.group(2), at, n) + m.group(3), xml)
            # drawings (chart anchors are 0-based rows)
            for target in _sheet_rels(doc, part):
                if "drawings/" in target and target in doc.parts:
                    d = doc.text(target)
                    d = re.sub(r"(<xdr:row>)(\d+)(</xdr:row>)",
                               lambda m: f"{m.group(1)}{int(m.group(2)) + n if int(m.group(2)) >= at - 1 else m.group(2)}{m.group(3)}", d)
                    doc.set_text(target, d)
        doc.set_text(part, xml)

    # 3. charts and defined names
    for part in list(doc.parts):
        if part.startswith("xl/charts/chart") and part.endswith(".xml"):
            x = doc.text(part)
            x = re.sub(r"(<c:f>)(.*?)(</c:f>)", lambda m: m.group(1) + escape(shift_refs(_unescape(m.group(2)), None, shifted, at, n)) + m.group(3), x, flags=re.S)
            doc.set_text(part, x)
    wb = doc.text("xl/workbook.xml")
    wb = re.sub(r"(<definedName\b[^>]*>)(.*?)(</definedName>)",
                lambda m: m.group(1) + escape(shift_refs(_unescape(m.group(2)), None, shifted, at, n)) + m.group(3), wb, flags=re.S)
    doc.set_text("xl/workbook.xml", wb)


def clone_row(doc: XlsxDoc, sheet: str, src: int, dst: int, cell) -> None:
    """Create row `dst` (which must be empty) as a copy of row `src`'s styles/attributes.

    cell(col_letter, formula | None, value_xml_cell | None) -> ('formula', text) | ('value', v) | None
    decides each cell's content; formulas are given already translated to row `dst`.
    """
    from openpyxl.formula.translate import Translator

    part = doc.sheet_part(sheet)
    xml = doc.text(part)
    rm = re.search(r'<row r="%d"(\s[^>]*?)?(?:/>|>(.*?)</row>)' % src, xml, re.S)
    if not rm:
        raise ValueError(f"{sheet}: row {src} not found")
    attrs = re.sub(r'\sspans="[^"]*"', "", rm.group(1) or "")
    cells = []
    for cm in re.finditer(r'<c r="([A-Z]+)%d"(\s[^>]*?)?(?:/>|>(.*?)</c>)' % src, rm.group(2) or "", re.S):
        col, cattrs, body = cm.group(1), cm.group(2) or "", cm.group(3) or ""
        s = re.search(r'\ss="(\d+)"', cattrs)
        style = f' s="{s.group(1)}"' if s else ""
        fm = re.search(r"<f(?:\s[^>]*?)?(?<!/)>(.*?)</f>", body, re.S)
        formula = None
        if fm:
            formula = Translator("=" + _unescape(fm.group(1)), origin=f"{col}{src}").translate_formula(f"{col}{dst}")
        what = cell(col, formula, cm.group(0))
        ref = f"{col}{dst}"
        if what is None:
            cells.append(f'<c r="{ref}"{style}/>')
        elif what[0] == "formula":
            cells.append(f'<c r="{ref}"{style}><f>{escape(what[1][1:])}</f></c>')
            doc.edits.append((sheet, ref, "formula", what[1]))
        else:
            v = what[1]
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                cells.append(f'<c r="{ref}"{style}><v>{v}</v></c>')
            elif v in (None, ""):
                cells.append(f'<c r="{ref}"{style}/>')
            else:
                cells.append(f'<c r="{ref}"{style} t="inlineStr"><is><t xml:space="preserve">{escape(str(v))}</t></is></c>')
            doc.edits.append((sheet, ref, "value", v))
    new_row = f'<row r="{dst}"{attrs}>{"".join(cells)}</row>'
    for m in re.finditer(r'<row r="(\d+)"', xml):
        if int(m.group(1)) > dst:
            xml = xml[: m.start()] + new_row + xml[m.start():]
            break
    else:
        xml = xml.replace("</sheetData>", new_row + "</sheetData>")
    doc.set_text(part, xml)


__all__ = ["insert_rows", "clone_row", "shift_refs", "cell_ref", "split_cell", "col_index"]


# ------------------------------------------------------------------ column remapping (rows 1..max_row)

def _letters(c: int) -> str:
    return cell_ref(1, c)[:-1]


def remap_cols(doc: XlsxDoc, sheets: list[str], col_map, max_row: int) -> None:
    """Move cells of rows 1..max_row of `sheets` to new columns, like Excel's
    "insert/delete cells, shift right/left" on that block. col_map(old) -> new | None (deleted).
    References (anywhere in the workbook) to those cells follow; refs to other rows don't."""
    shifted = set(sheets)

    def new_col(c, prefer_prev=False):
        n = col_map(c)
        k = c
        while n is None:  # deleted: snap to the neighbour that survives
            k = k - 1 if prefer_prev else k + 1
            if k < 1:
                return None
            n = col_map(k)
        return n

    def fix_ref(m: re.Match, host) -> str:
        if _sheet_of(m.group(1), host) not in shifted:
            return m.group(0)
        r1 = int(m.group(5))
        r2 = int(m.group(9)) if m.group(9) else None
        if r1 > max_row or (m.group(7) and (r2 is None or r2 > max_row)):
            return m.group(0)
        c1 = new_col(col_index(m.group(3)))
        out = f"{m.group(1) or ''}{m.group(2)}{_letters(c1)}{m.group(4)}{r1}"
        if m.group(7):
            c2 = new_col(col_index(m.group(7)), prefer_prev=True)
            out += f":{m.group(6)}{_letters(c2)}{m.group(8)}{r2}"
        return out

    def fix_text(text, host):
        parts, last = [], 0
        for s in _STRING.finditer(text):
            parts.append(_REF.sub(lambda m: fix_ref(m, host), text[last:s.start()]))
            parts.append(s.group(0))
            last = s.end()
        parts.append(_REF.sub(lambda m: fix_ref(m, host), text[last:]))
        out = "".join(parts)
        # Sumário's Google-only lookups: INDIRECT("'Receitas YY'!$B$1:$Z$11")
        if "DUMMYFUNCTION" in out and any(f"'{s.split()[0]} " in out for s in shifted):
            def dummy(m):
                c1, r1, c2, r2 = m.group(1), int(m.group(2)), m.group(3), int(m.group(4))
                if r2 > max_row:
                    return m.group(0)
                return f"!${_letters(new_col(col_index(c1)))}${r1}:${_letters(new_col(col_index(c2), True))}${r2}"
            out = re.sub(r"!\$([A-Z]{1,3})\$(\d+):\$([A-Z]{1,3})\$(\d+)", dummy, out)
        return out

    sheet_parts = {name: doc.sheet_part(name) for name in doc.sheet_names()}
    for name, part in sheet_parts.items():
        if name in shifted:
            _unshare_all(doc, part)
        else:
            _unshare_all(doc, part, lambda f: any(s in f for s in shifted))
    for name, part in sheet_parts.items():
        xml = doc.text(part)
        xml = re.sub(r"(<f(?:\s[^>]*?)?(?<!/)>)(.*?)</f>",
                     lambda m: m.group(1) + escape(fix_text(_unescape(m.group(2)), name)) + "</f>", xml, flags=re.S)
        if name in shifted:
            def fix_row(rm):
                r = int(rm.group(1))
                if r > max_row:
                    return rm.group(0)
                cells = []
                for cm in _CELL.finditer(rm.group(3) or ""):
                    col = re.match(r"[A-Z]+", cm.group(1)).group(0)
                    n = col_map(col_index(col))
                    if n is None:
                        continue
                    cells.append((n, re.sub(r'^<c r="[A-Z]+\d+"', f'<c r="{_letters(n)}{r}"', cm.group(0))))
                cells.sort()
                head = re.sub(r'\sspans="[^"]*"', "", rm.group(2) or "")
                return f'<row r="{r}"{head}>' + "".join(c for _, c in cells) + "</row>"
            xml = re.sub(r'<row r="(\d+)"(\s[^>]*?)?(?:/>|>(.*?)</row>)', fix_row, xml, flags=re.S)
        doc.set_text(part, xml)
    for part in list(doc.parts):
        if part.startswith("xl/charts/chart") and part.endswith(".xml"):
            x = doc.text(part)
            x = re.sub(r"(<c:f>)(.*?)(</c:f>)", lambda m: m.group(1) + escape(fix_text(_unescape(m.group(2)), None)) + m.group(3), x, flags=re.S)
            doc.set_text(part, x)
