import pytest

from app.irs import resolve_table, withholding


def test_matches_spreadsheet_january_2026():
    # Base 3150 with duodécimos in January 2026. A sheet table with parcela 488,66 gives one euro
    # less (839); the official 2026 parcela is 487,66 -> 840.
    r = withholding(3150, year=2026, month=1, table="I", duodecimos=True)
    assert r.taxa == pytest.approx(0.3836)
    assert r.parcela == pytest.approx(487.66)
    assert r.retencao == 840
    assert r.seguranca_social == pytest.approx(403.67, abs=0.01)


def test_no_duodecimos_and_formula_parcela():
    r = withholding(1000, year=2026, month=3, table="I")
    # 12,5% × 1000 − 12,5% × 2,6 × (1273,85 − 1000) = 125 − 89.001 = 35.999 -> trunc 35
    assert r.retencao == 35
    assert r.seguranca_social == 110


def test_dependents_and_tables():
    assert resolve_table("nao_casado", 0) == "I"
    assert resolve_table("nao_casado", 2) == "II"
    assert resolve_table("casado_dois_titulares", 2) == "I"
    assert resolve_table("casado_unico_titular", 0) == "III"
    assert resolve_table("casado_dois_titulares", 1, deficiencia=True) == "VI"
    a = withholding(1500, year=2026, table="I", dependentes=0).retencao
    b = withholding(1500, year=2026, table="I", dependentes=1).retencao
    assert a - b == pytest.approx(21, abs=1)  # 21,43 € per dependent in Tabela I


def test_november_2026_half():
    full = withholding(3150, year=2026, month=10, table="I").retencao
    half = withholding(3150, year=2026, month=11, table="I").retencao
    assert half == pytest.approx(full / 2, abs=1)
    # above the penultimate bracket limit (20 221 €): no reduction
    assert withholding(25000, year=2026, month=11).retencao == withholding(25000, year=2026, month=10).retencao


def test_zero_bracket():
    assert withholding(800, year=2026).retencao == 0


def test_married_two_holders_with_dependents_and_disability_extras():
    from app.irs import resolve_table, withholding
    assert resolve_table("casado_dois_titulares", 2) == "I"
    assert resolve_table("casado_dois_titulares", 2, deficiencia=True) == "VI"
    plain = withholding(2000, year=2026, month=12, table="I", dependentes=2)
    assert plain.parcela > withholding(2000, year=2026, month=12, table="I").parcela
    two = withholding(2000, year=2026, month=12, table="I", dependentes=2, situacao="casado_dois_titulares", dependentes_deficiencia=1)
    single = withholding(2000, year=2026, month=12, table="II", dependentes=2, situacao="nao_casado", dependentes_deficiencia=1)
    assert two.parcela - plain.parcela == pytest.approx(42.41, abs=0.01)
    assert single.parcela - withholding(2000, year=2026, month=12, table="II", dependentes=2).parcela == pytest.approx(84.82, abs=0.01)
    spouse = withholding(2000, year=2026, month=12, table="III", situacao="casado_unico_titular", conjuge_deficiencia=True)
    assert spouse.parcela - withholding(2000, year=2026, month=12, table="III").parcela == pytest.approx(135.71, abs=0.01)


def test_november_2026_is_its_own_period():
    from app.irs import all_periods, pick_period
    ps = all_periods()
    assert pick_period(2026, 11, ps)["id"] == "2026-11"
    assert pick_period(2026, 10, ps)["id"] == pick_period(2026, 12, ps)["id"] == "2026"
    assert ps["2026-11"]["tables"] == ps["2026"]["tables"] and ps["2026-11"]["factor"] == 0.5
