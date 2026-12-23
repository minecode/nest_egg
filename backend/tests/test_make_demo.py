"""scripts/make_demo.py (#253): the demo at the default path is always rebuilt in the one format the app
opens, so a stale demo can no longer stay behind a TEMPLATE_VERSION change; any other existing --out file is
never touched. Everything happens in tmp_path, with the synthetic workbook."""

from __future__ import annotations

from app.workspaces import validate_template
from scripts import make_demo


def test_the_default_demo_is_rebuilt_in_the_current_format(tmp_path, monkeypatch):
    out = tmp_path / "data" / "demo.xlsx"
    out.parent.mkdir()
    out.write_bytes(b"a stale demo in an old format")
    monkeypatch.setattr(make_demo, "DEFAULT_OUT", out)

    assert make_demo.main([]) == 0

    validate_template(out)  # raises unless it is the one format the app opens (ADR-0007)
    assert [p.name for p in out.parent.iterdir()] == ["demo.xlsx"]  # no temporary file left


def test_another_existing_out_file_is_left_alone(tmp_path, monkeypatch):
    monkeypatch.setattr(make_demo, "DEFAULT_OUT", tmp_path / "data" / "demo.xlsx")
    other = tmp_path / "mine.xlsx"
    other.write_bytes(b"not a demo")

    assert make_demo.main(["--out", str(other)]) == 0

    assert other.read_bytes() == b"not a demo"
    assert not (tmp_path / "data").exists()
