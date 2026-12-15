import pytest

from app.formula import Evaluator, XlError, parse
from app.parsing import formula_items


class Grid:
    def __init__(self, cells):
        self.cells = cells

    def cell(self, sheet, row, col):
        return self.cells.get((sheet, row, col))

    def range(self, sheet, r1, c1, r2, c2):
        return [[self.cell(sheet, r, c) for c in range(c1, c2 + 1)] for r in range(r1, (r2 or 10) + 1)]

    def dummy(self, text):
        raise XlError("#N/A")


def ev(formula, cells=None):
    return Evaluator(Grid(cells or {})).eval(parse(formula))


def test_arithmetic_and_functions():
    assert ev("=SUM(1,0.04,)") == pytest.approx(1.04)
    assert ev("=-2*3+4^2/2") == 2
    assert ev("=ROUNDDOWN(-585.42,0)") == -585
    assert ev('=IF(1>2,"a","b")&"c"') == "bc"
    assert ev("=IFERROR(1/0, 7)") == 7
    assert ev('=SUM(12.5+N("nota, com vírgula"),3)') == 15.5


def test_references_and_lookup():
    cells = {(None, 1, 2): 920.0, (None, 1, 3): 0.125, (None, 2, 2): 2499.0, (None, 2, 3): 0.3836,
             (None, 5, 1): 3150.0, ("Outra folha", 1, 1): 10.0}
    assert ev("=VLOOKUP(A5,$B$1:$C$2,2)", cells) == pytest.approx(0.3836)
    assert ev("='Outra folha'!A1*2", cells) == 20


def test_formula_items_with_notes():
    items = formula_items('=SUM(23.75,40-30,12.5+N("Pingo Doce ""x"""))')
    assert [(i["amount"], i["note"]) for i in items] == [(23.75, None), (10, None), (12.5, 'Pingo Doce "x"')]
