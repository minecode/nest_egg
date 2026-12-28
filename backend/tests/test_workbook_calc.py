"""#312: which recalculated values are written back (app/workbook_calc._same).

The comparison used to be relative to the value, so with a high balance a small expense was saved and the Disponível
stayed where it was. Invented amounts only.
"""
import re
import zipfile
from datetime import date

import pytest

from app import accounts, blank_workbook as bw, workbook_calc
from app import workbook_ops as ops
from app.workbook_cache import forget, workbook_grids
from tests.test_blank_workbook import TODAY, answers, sumario
from tests.test_year_rollover import today_is

OTHERS = 1650  # the accounts of answers()


def _create(path, opening, **over):
    bw.create(path, answers(opening_available=opening, **over))
    return path


def _spend(path, amount, year=2026, month=12):
    return ops.add_expense(path, year=year, month=month, category="Supermercado", amount=amount)


def _old_tolerance(a, b):
    """The comparison before #312, for the numbers of a file saved with it."""
    if isinstance(a, float) and isinstance(b, (int, float)):
        return abs(a - b) <= 1e-6 * max(1.0, abs(b))
    return a == b


@pytest.mark.parametrize("a, b, same", [
    (119999.95, 120000.0, False),
    (9999999.99, 10000000.0, False),       # one cent, whatever the amount
    (-120000.05, -120000.0, False),
    (0.01, 0.0, False),
    (0.23001, 0.23, False),                # a rate
    (0.1 + 0.2, 0.3, True),                # noise
    (sum([0.1] * 1000) + 1e6, 1000100.0, True),
    (1234567.891234567, 1234567.89123457, True),  # as Excel saves it, with 15 digits
    (None, 0, True), ("", None, True), (True, 1.5, False), ("a", "a", True),
    (date(2026, 12, 24), date(2026, 12, 24), True),
])
def test_only_floating_point_noise_counts_as_the_same_value(a, b, same):
    assert workbook_calc._same(a, b) is same


@pytest.mark.parametrize("opening, amount", [(120000, 0.05), (12000, 0.01), (5000000, 0.01), (-120000, 0.05), (800.5, 0.01)])
def test_a_small_expense_reaches_the_disponivel_at_once(tmp_path, opening, amount):
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        _create(path, opening)
        for n in range(1, 5):
            _spend(path, amount)
            december = sumario(path)[-1]
            assert december["Disponível"] == pytest.approx(opening - n * amount, abs=1e-6, rel=0)
            assert december["Total"] == pytest.approx(OTHERS + opening - n * amount, abs=1e-6, rel=0)
        for _ in range(4):
            ops.undo(path)
        assert sumario(path)[-1]["Disponível"] == pytest.approx(opening, abs=1e-6, rel=0)


def test_a_small_expense_reaches_the_following_months_and_the_next_year(tmp_path):
    """The months after it have expenses of their own: an empty month counts the average of the ones before."""
    path = tmp_path / "data.xlsx"
    with today_is(date(2026, 12, 31)):
        _create(path, 120000, start_month=10)
        for month in (12, 11, 10):  # the earlier months last: each one moves the months after it
            _spend(path, 0.05, month=month)
        assert [round(r["Disponível"], 2) for r in sumario(path)[-4:]] == [120000, 119999.95, 119999.9, 119999.85]
    with today_is(date(2027, 1, 1)):
        _spend(path, 0.05, year=2027, month=1)
        rows = sumario(path)
        assert [round(r["Disponível"], 2) for r in rows[12:14]] == [119999.85, 119999.8]


def test_a_small_reforco_reaches_a_high_savings_balance(tmp_path):
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        _create(path, 0, accounts=[{"name": "Poupança", "type": "Conta poupança", "balance": 250000}])
        accounts.add_entry(path, type="movimento", year=2026, month=12, amount=0.1, source=accounts.MAIN, target=accounts.account_end("Poupança"))
        december = sumario(path)[-1]
    assert december["Poupança"] == pytest.approx(250000.1, abs=1e-6, rel=0)
    assert december["Disponível"] == pytest.approx(-0.1, abs=1e-6, rel=0)


def test_a_file_saved_with_the_old_tolerance_is_put_right(tmp_path, monkeypatch):
    """The app shows the right values on opening it, and the next save writes them in the file."""
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        _create(path, 120000)
        with monkeypatch.context() as m:
            m.setattr(workbook_calc, "_same", _old_tolerance)
            for _ in range(2):
                _spend(path, 0.05)
            assert sumario(path)[-1]["Disponível"] == 120000  # the defect
        saved = path.read_bytes()
        forget(path)  # the app is opened again
        values, _ = workbook_grids(path)
        shown = dict(zip(values["Sumário"][0], values["Sumário"][-1]))
        assert shown["Disponível"] == pytest.approx(119999.9, abs=1e-6, rel=0)
        assert path.read_bytes() == saved  # reading writes nothing
        ops.set_event(path, year=2026, month=12, text="Teste")
        forget(path)
        assert sumario(path)[-1]["Disponível"] == pytest.approx(119999.9, abs=1e-6, rel=0)


def test_a_save_that_changes_no_value_rewrites_no_cell(tmp_path):
    """Noise is still ignored: the same file with its results cut to 15 digits, as Excel writes them."""
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        _create(path, 1234567.89)
        for amount in (0.1, 0.2, 33.33, 1234.56):
            _spend(path, amount)
        assert ops.set_event(path, year=2026, month=12, text="Um")["recalculated"] == 0
        with zipfile.ZipFile(path) as z:
            parts = {n: z.read(n) for n in z.namelist()}
        cut = 0

        def fifteen(m):
            nonlocal cut
            short = f"{float(m.group(1)):.15g}"
            cut += short != m.group(1)
            return f"<v>{short}</v>"

        for name in [n for n in parts if n.startswith("xl/worksheets/sheet")]:
            parts[name] = re.sub(r"(?<=</f>)<v>(-?[\d.]+(?:e-?\d+)?)</v>", fifteen, parts[name].decode()).encode()
        assert cut > 0  # the case this is about
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
            for name, data in parts.items():
                z.writestr(name, data)
        forget(path)
        assert ops.set_event(path, year=2026, month=12, text="Dois")["recalculated"] == 0
