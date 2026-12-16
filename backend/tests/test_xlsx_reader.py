"""The fast reader (app/xlsx_reader.py) must return exactly what openpyxl returns, cell by
cell, for the shapes Excel, Google Sheets and openpyxl itself write."""
import zipfile
from datetime import datetime

import openpyxl
import pytest

from app.xlsx_reader import XlsxGrids
from app.workbook_cache import LazyGrids
from tests.fixture_workbook import shared_path

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"


def openpyxl_grids(path, data_only):
    wb = openpyxl.load_workbook(path, data_only=data_only, read_only=True)
    out = {}
    for name in wb.sheetnames:
        ws = wb[name]
        ws.reset_dimensions()
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
        while rows and all(c in (None, "") for c in rows[-1]):
            rows.pop()
        out[name] = rows
    wb.close()
    return out


def comparable(grid):
    def cell(v):
        if hasattr(v, "ref") and hasattr(v, "text"):  # ArrayFormula
            return ("array", v.ref, v.text)
        return (type(v).__name__, v)

    return [[cell(v) for v in row] for row in grid]


def assert_same_as_openpyxl(path):
    fast = XlsxGrids(path)
    values, formulas = openpyxl_grids(path, True), openpyxl_grids(path, False)
    assert fast.sheet_names() == list(values)
    for name in values:
        assert comparable(fast.values(name)) == comparable(values[name]), name
        assert comparable(fast.formulas(name)) == comparable(formulas[name]), name


def write_xlsx(path, sheet_xml: str, *, strings_xml: str | None = None, styles_xml: str | None = None,
               date1904: bool = False, dimension: str = ""):
    """A minimal package around one hand-written sheet."""
    pr = '<workbookPr date1904="1"/>' if date1904 else ""
    parts = {
        "[Content_Types].xml": (
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            + ('<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' if strings_xml else "")
            + ('<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' if styles_xml else "")
            + "</Types>"
        ),
        "_rels/.rels": (
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>"
        ),
        "xl/workbook.xml": (
            f'<workbook xmlns="{MAIN}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f'{pr}<sheets><sheet name="Folha" sheetId="1" r:id="rId1"/></sheets></workbook>'
        ),
        "xl/_rels/workbook.xml.rels": (
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            + ('<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>' if strings_xml else "")
            + ('<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' if styles_xml else "")
            + "</Relationships>"
        ),
        "xl/worksheets/sheet1.xml": f'<worksheet xmlns="{MAIN}">{dimension}<sheetData>{sheet_xml}</sheetData></worksheet>',
    }
    if strings_xml:
        parts["xl/sharedStrings.xml"] = f'<sst xmlns="{MAIN}">{strings_xml}</sst>'
    if styles_xml:
        parts["xl/styles.xml"] = f'<styleSheet xmlns="{MAIN}">{styles_xml}</styleSheet>'
    with zipfile.ZipFile(path, "w") as z:
        for name, xml in parts.items():
            z.writestr(name, xml)
    return path


DATE_STYLES = (
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>'
    '<fonts count="1"><font/></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders>'
    '<cellStyleXfs count="1"><xf/></cellStyleXfs>'
    '<cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="46"/></cellXfs>'
)


def test_synthetic_workbook_matches_openpyxl():
    assert_same_as_openpyxl(shared_path())


def test_workbook_written_by_openpyxl_matches(tmp_path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Dados"
    ws["A1"], ws["B1"], ws["C1"] = "Mercearia", 12.5, 3
    ws["A2"], ws["B2"] = True, datetime(2026, 3, 1)
    ws["B3"] = "=SUM(B1:B2)"
    ws["E7"] = "longe"
    wb.create_sheet("Vazia")
    wb.save(tmp_path / "o.xlsx")
    assert_same_as_openpyxl(tmp_path / "o.xlsx")


def test_odd_but_valid_cells_match_openpyxl(tmp_path):
    sheet = (
        # cells without references, a styled empty cell that sets the row width, a bool, an error
        '<row r="1"><c t="s"><v>0</v></c><c><v>7</v></c><c t="b"><v>1</v></c><c t="e"><v>#N/A</v></c><c s="0"/></row>'
        # row 2 missing; a row without r; inline and rich shared strings; x005F escape
        '<row><c r="B3" t="inlineStr"><is><t>texto</t></is></c><c r="C3" t="s"><v>1</v></c><c r="D3" t="s"><v>2</v></c></row>'
        # a cached string result, a formula with no cached value, an exponent
        '<row r="4"><c r="A4" t="str"><f>A1&amp;"!"</f><v>Mercearia!</v></c><c r="B4"><f>1/0</f></c><c r="C4"><v>1E-3</v></c></row>'
        # shared formulas: the anchor and two dependants translated by position
        '<row r="5"><c r="A5"><f t="shared" ref="A5:C5" si="0">B1*2</f><v>14</v></c>'
        '<c r="B5"><f t="shared" si="0"/><v>0</v></c><c r="C5"><f t="shared" si="0"/><v>0</v></c></row>'
        # an array formula
        '<row r="6"><c r="A6"><f t="array" ref="A6">SUM(B1:C1)</f><v>7</v></c></row>'
        # a row with only formatting, then trailing empty rows (dropped)
        '<row r="7"><c r="F7" s="0"/></row><row r="8"/>'
    )
    strings = '<si><t>Mercearia</t></si><si><r><t>Rich </t></r><r><t>text</t></r></si><si><t>a_x005F_x000D_b</t></si>'
    assert_same_as_openpyxl(write_xlsx(tmp_path / "odd.xlsx", sheet, strings_xml=strings))


@pytest.mark.parametrize("date1904", [False, True])
def test_dates_follow_styles_and_epoch(tmp_path, date1904):
    sheet = '<row r="1"><c r="A1" s="1"><v>46000</v></c><c r="B1" s="2"><v>0.5</v></c><c r="C1"><v>46000</v></c></row>'
    path = write_xlsx(tmp_path / "d.xlsx", sheet, styles_xml=DATE_STYLES, date1904=date1904)
    assert_same_as_openpyxl(path)
    assert isinstance(XlsxGrids(path).values("Folha")[0][0], datetime)


def test_grids_come_from_one_snapshot_of_the_file(tmp_path):
    """Values and formulas are read from the same bytes, even if the file changes between."""
    path = tmp_path / "s.xlsx"
    write_xlsx(path, '<row r="1"><c r="A1"><f>1+1</f><v>2</v></c></row>')
    grids = XlsxGrids(path)
    assert grids.values("Folha") == [[2]]
    write_xlsx(path, '<row r="1"><c r="A1"><f>5+5</f><v>10</v></c></row>')
    assert grids.formulas("Folha") == [["=1+1"]]


def test_lazy_grids_use_the_fast_reader_and_see_cells_beyond_the_dimension(tmp_path):
    """A declared <dimension> smaller than the data must not hide cells (see 3794c92)."""
    path = write_xlsx(tmp_path / "dim.xlsx", '<row r="1"><c r="A1"><v>1</v></c><c r="H1"><v>8</v></c></row>',
                      dimension='<dimension ref="A1"/>')
    values, formulas = LazyGrids(path, True), LazyGrids(path, False)
    assert values["Folha"] == [[1, None, None, None, None, None, None, 8]]
    assert formulas["Folha"][0][7] == 8
    assert list(values) == ["Folha"] and "Folha" in values and "Outra" not in values


def test_an_old_cached_view_keeps_its_snapshot_after_the_file_changes(tmp_path):
    """A view handed out before an outside change must not read the new file for the sheets
    it had not parsed yet: values and formulas would then mix two versions."""
    import os
    from app.workbook_cache import forget, workbook_grids

    path = tmp_path / "v.xlsx"
    write_xlsx(path, '<row r="1"><c r="A1"><v>1</v></c></row>')
    values, formulas = workbook_grids(path)
    write_xlsx(path, '<row r="1"><c r="A1"><v>2</v></c></row>')
    os.utime(path, (1, 1))
    workbook_grids(path)  # the cache notices the change and builds new views
    assert values["Folha"] == [[1]] and formulas["Folha"] == [[1]]
    forget(path)
