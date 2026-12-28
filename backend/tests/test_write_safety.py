"""Write-path safety checks that run without the private workbook (CI-safe)."""
import math
import zipfile

import openpyxl
import pytest

from app import workbook_ops as ops
from app.xlsx_writer import FileProblem, XlsxDoc, xml_safe

from tests.fixture_workbook import lose_bytes_on_save


@pytest.fixture
def tiny(tmp_path):
    p = tmp_path / "t.xlsx"
    wb = openpyxl.Workbook()
    wb.active.title = "S"
    wb.active["A1"] = "x"
    wb.save(p)
    return p


def test_xml_safe_strips_only_forbidden_characters():
    assert xml_safe("a\x00b\x0bc\x1fd￾") == "abcd"
    assert xml_safe("tab\tnl\ncr\r é € 😀") == "tab\tnl\ncr\r é € 😀"


def test_control_characters_never_make_the_file_unreadable(tiny):
    """Regression: a note with \\x0b (e.g. from a PDF statement) produced a workbook that Excel,
    Google Sheets and openpyxl refused ('not well-formed')."""
    doc = XlsxDoc(tiny)
    doc.set_value("S", "A2", "nota\x0bcom\x01controlo")
    doc.set_formula("S", "A3", '=SUM(1+N("a\x0bb"))')
    doc.save(tiny)
    wb = openpyxl.load_workbook(tiny)
    assert wb["S"]["A2"].value == "notacomcontrolo"
    assert wb["S"]["A3"].value == '=SUM(1+N("ab"))'


def test_save_refuses_malformed_xml_and_keeps_the_original(tiny):
    before = tiny.read_bytes()
    doc = XlsxDoc(tiny)
    part = next(n for n in zipfile.ZipFile(tiny).namelist() if n.startswith("xl/worksheets/"))
    doc.set_text(part, doc.text(part).replace("</worksheet>", "<broken></worksheet>"))
    with pytest.raises(FileProblem, match="Nada foi alterado") as err:
        doc.save(tiny)
    assert err.value.code == "write_refused" and "inválida" in str(err.value.__cause__)
    assert tiny.read_bytes() == before
    assert [p.name for p in tiny.parent.iterdir()] == ["t.xlsx"]  # no temp file left behind


def test_save_checks_the_new_file_before_it_takes_the_place_of_the_old_one(tiny, monkeypatch):
    """#74: bytes lost on the way to the disk (full, a sync program) without an error of their own."""
    before = tiny.read_bytes()
    lose_bytes_on_save(monkeypatch)
    doc = XlsxDoc(tiny)
    doc.set_value("S", "A2", "nota")
    with pytest.raises(FileProblem) as err:
        doc.save(tiny)
    assert err.value.code == "write_refused"
    assert tiny.read_bytes() == before
    assert [p.name for p in tiny.parent.iterdir()] == ["t.xlsx"]


@pytest.mark.parametrize("bad", [math.nan, math.inf, -math.inf])
def test_non_finite_amounts_are_refused(bad):
    with pytest.raises(ops.OpError):
        ops._format_amount(bad)


def test_cells_beyond_the_declared_dimension_are_read(tiny):
    """Regression: openpyxl read-only trusts <dimension>; a column written past it (a new person
    or the 'Outras contas' column) was invisible in files whose dimension is exact."""
    from app.workbook_cache import forget, workbook_grids

    doc = XlsxDoc(tiny)
    doc.set_value("S", "D7", "novo")
    doc.save(tiny)
    xml = zipfile.ZipFile(tiny).read(next(n for n in zipfile.ZipFile(tiny).namelist() if n.startswith("xl/worksheets/")))
    assert b'<dimension ref="A1:D7"/>' in xml
    forget(tiny)
    assert workbook_grids(tiny)[0]["S"][6][3] == "novo"
