import shutil
from datetime import date
from pathlib import Path

import pytest

from app import irs, irs_situation as S
from app import workbook_ops as ops
from app.repository import LegacyRepository
from app.sources import XlsxSource
from app.workbook_cache import workbook_grids

XLSX = Path(__file__).resolve().parents[2] / "data" / "data.xlsx"
pytestmark = pytest.mark.skipif(not XLSX.exists(), reason="data/data.xlsx missing")


def _rules(person):
    return [dict(year=2022, month=11, person=person, situacao="nao_casado", dependentes=0),
            dict(year=2023, month=9, person=person, situacao="casado_dois_titulares", dependentes=0),
            dict(year=2026, month=10, person=person, situacao="casado_dois_titulares", dependentes=1, note="1 dependente")]


def test_situation_timeline_and_salary_per_month(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(XLSX, path)
    repo = LegacyRepository(XlsxSource(path), today=date(2026, 12, 3))
    who = repo.people()[0]
    S.write(path, _rules(who))
    values, _ = workbook_grids(path)
    entries = S.read(values)
    assert [r[8] for r in values[S.SHEET][1:4]] == ["I", "I", "I"]  # table by formula, in the sheet
    assert S.at(entries, who, 2023, 8)["situacao"] == "nao_casado"
    assert S.at(entries, who, 2026, 9)["dependentes"] == 0 and S.at(entries, who, 2026, 10)["dependentes"] == 1
    assert S.at(entries, who, 2022, 1) is None
    # a salary written from September on: September with 0 dependents, October with 1
    r = ops.set_salary(path, year=2026, month=9, person_index=0, mode="bruto", gross=3000, scope="a_partir",
                       until=(2026, 10), situation_for=lambda y, m: S.at(entries, who, y, m))
    sep, oct_ = r["months"][0]["irs"], r["months"][1]["irs"]
    assert oct_["parcela"] - sep["parcela"] == pytest.approx(21.43, abs=0.01)
    # check flags a month whose withholding doesn't match the situation
    ops.set_salary(path, year=2026, month=7, person_index=0, mode="bruto", gross=3000, dependentes=1)
    net = next(s for s in LegacyRepository(XlsxSource(path)).income(2026).payslips if s.month == 7 and s.person == who).liquido
    c = S.check(LegacyRepository(XlsxSource(path)), entries, irs.all_periods())
    jul = next(m for m in c["months"] if (m["year"], m["month"], m["person"]) == (2026, 7, who))
    assert jul["status"] == "diferente"
    # mode 'acerto': the sheet keeps its amount (and the net); the adjustment records the difference
    S.recalc(path, [{"year": 2026, "month": 7, "person_index": 0, "person": who}], entries, irs.all_periods())
    slip = next(s for s in LegacyRepository(XlsxSource(path)).income(2026).payslips if s.month == 7 and s.person == who)
    assert slip.liquido == pytest.approx(net, abs=0.005)
    assert -slip.retencao_irs == pytest.approx(jul["sheet"]["retencao"], abs=0.005)
    assert slip.irs_tabela == jul["expected"]["retencao"] and slip.irs_acerto == pytest.approx(jul["suggested_acerto"], abs=0.005)
    c2 = S.check(LegacyRepository(XlsxSource(path)), entries, irs.all_periods())
    assert next(m for m in c2["months"] if (m["year"], m["month"], m["person"]) == (2026, 7, who))["status"] == "acerto"
    # a new salary on that month keeps the adjustment
    ops.set_salary(path, year=2026, month=7, person_index=0, mode="bruto", gross=3000,
                   situation_for=lambda y, m: S.at(entries, who, y, m))
    slip = next(s for s in LegacyRepository(XlsxSource(path)).income(2026).payslips if s.month == 7 and s.person == who)
    assert slip.irs_acerto == pytest.approx(jul["suggested_acerto"], abs=0.005)
    # manual adjustment, then mode 'tabela' with no adjustment left: amount = tables, net follows
    S.recalc(path, [{"year": 2026, "month": 7, "person_index": 0, "person": who, "acerto": -1}], entries, irs.all_periods())
    slip = next(s for s in LegacyRepository(XlsxSource(path)).income(2026).payslips if s.month == 7 and s.person == who)
    assert -slip.retencao_irs == pytest.approx(jul["expected"]["retencao"] - 1) and slip.irs_acerto == -1
    S.recalc(path, [{"year": 2026, "month": 7, "person_index": 0, "person": who, "acerto": 0}], entries, irs.all_periods())
    slip2 = next(s for s in LegacyRepository(XlsxSource(path)).income(2026).payslips if s.month == 7 and s.person == who)
    assert slip2.irs_acerto is None and -slip2.retencao_irs == jul["expected"]["retencao"]
    assert slip2.liquido == pytest.approx(slip.liquido - 1, abs=0.005)
    # before the first tables there is nothing to compare with
    with pytest.raises(ops.OpError):
        S.recalc(path, [{"year": 2023, "month": 3, "person_index": 0, "person": who}], entries, irs.all_periods())
