import pytest

from app.parsing import month_number, parse_bool, parse_number, looks_numeric


@pytest.mark.parametrize("raw,expected", [
    ("€3.150,00", 3150.0),
    ("-€839,00", -839.0),
    ("€11.204,37", 11204.37),
    ("38,36%", 0.3836),
    ("11,00%", 0.11),
    ("€0,00", 0.0),
    ("1", 1.0),
    (3150.5, 3150.5),
    ("", None),
    (None, None),
    ("y", None),
    ("12.5", 12.5),
    ("1.437", 1437.0),
])
def test_parse_number(raw, expected):
    assert parse_number(raw) == pytest.approx(expected) if expected is not None else parse_number(raw) is None


def test_month_and_bool():
    assert month_number("março") == 3
    assert month_number("MARCO") == 3
    assert month_number("Dez") == 12
    assert month_number(">") is None
    assert parse_bool("y") is True and parse_bool("n") is False and parse_bool("") is None


def test_split_net_extras():
    from app.parsing import split_net_extras
    core = "=IF(C8<>1,C2+C4+C6,C2+C2/6*C8+C4+C6-0.01)"
    assert split_net_extras(core + "+212.4") == (core, [{"expr": "212.4", "amount": 212.4, "note": None}])
    assert split_net_extras(core) == (core, [])
    assert split_net_extras("=B2+B2/6*B8+B4+B6-0.01") == ("=B2+B2/6*B8+B4+B6-0.01", [])
    c, items = split_net_extras(core + '+SUM(120+N("Sub. (refeição)"),-5+N("Acerto"))')
    assert c == core and [(i["amount"], i["note"]) for i in items] == [(120, "Sub. (refeição)"), (-5, "Acerto")]
    assert split_net_extras(1234.5) is None


def test_income_note_category():
    from app.parsing import join_income_note, split_income_note
    assert split_income_note("[Reembolsos] 03/06 MB WAY de João") == ("Reembolsos", "03/06 MB WAY de João")
    assert split_income_note("venda OLX") == (None, "venda OLX")
    assert split_income_note("[Juros]") == ("Juros", None)
    assert join_income_note("Vendas", "OLX") == "[Vendas] OLX"
    assert join_income_note("", "OLX") == "OLX" and join_income_note(None, None) is None


def test_irs_adjust_roundtrip():
    from app.parsing import irs_adjust_formula, split_irs_adjust
    f = irs_adjust_formula(816, -1, 'Recibo "jan"')
    assert f == '=-(816+SUM(-1+N("Recibo ""jan""")))'
    assert split_irs_adjust(f) == (816.0, -1.0, 'Recibo "jan"')
    assert irs_adjust_formula(816.5, 0) == -816.5
    assert split_irs_adjust("=ROUNDDOWN(-B2*B3,0)") is None and split_irs_adjust(-815) is None
    assert split_irs_adjust("=-(840+SUM(-1))") == (840.0, -1.0, None)


def test_round_net_formula():
    from app.workbook_ops import round_net_formula
    assert round_net_formula("=IF(C8<>1,C2+C4+C6,C2+C2/6*C8+C4+C6-0.01)+212.4") == \
        "=ROUND(IF(C8<>1,C2+C4+C6,C2+C2/6*C8+C4+C6-0.01),2)+212.4"
    assert round_net_formula('=B2+B2/6*B8+B4+B6+SUM(-1147,50+N("Prémio"))') == \
        '=ROUND(B2+B2/6*B8+B4+B6,2)+SUM(-1147,50+N("Prémio"))'
    assert round_net_formula("=B2+B2/6*B8+B4+B6") == "=ROUND(B2+B2/6*B8+B4+B6,2)"
    assert round_net_formula("=ROUND(B2+B4,2)+10") is None      # already rounded
    assert round_net_formula("=1234.5+SUM(10)") is None         # a typed amount
    assert round_net_formula(2417.86) is None


@pytest.mark.parametrize("text", ["1.234,56 €", "-12", "38,36%", "(5,00)", " 1 234,5 ", "€ 10", "3200"])
def test_looks_numeric_accepts_formatted_numbers(text):
    assert looks_numeric(text)


@pytest.mark.parametrize("text", ["Viagem Paris 2027", "Evento 29", "Natal", "-", "2x jantar", "abc 1,5"])
def test_looks_numeric_rejects_text_with_digits(text):
    assert not looks_numeric(text)


def test_summary_text_with_digits_stays_text():
    """Regression: an event like 'Viagem Paris 2027' was read back as the number 2027."""
    from datetime import datetime

    from app.legacy_reader import read_summary_tab

    rows = [["Mês", "Eventos", "Total"],
            [datetime(2026, 12, 1), "Viagem Paris 2027", "1.234,56"]]
    row = read_summary_tab("Sumário", rows).rows[0]
    assert row.values["eventos"] == "Viagem Paris 2027"
    assert row.values["total"] == 1234.56
