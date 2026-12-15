"""Write cache: repeated commits must not build an ever-deeper Overlay chain."""
from app.workbook_cache import Overlay


def test_flatten_shares_unpatched_grids_and_keeps_patches():
    base = {"A": [[1, 2]], "B": [[3]]}
    o = Overlay(base)
    o.patch("A", 1, 2, 20)
    o.patch("C", 2, 1, "new")
    flat = o.flatten()
    assert type(flat) is dict
    assert flat == {"A": [[1, 20]], "B": [[3]], "C": [[], ["new"]]}
    assert flat["B"] is base["B"]          # unpatched: shared, no copy
    assert base["A"] == [[1, 2]]           # base never mutated


def test_overlay_on_flattened_snapshot_stays_one_level_deep():
    grids = {"S": [[0]]}
    for i in range(1, 501):
        o = Overlay(grids)
        o.patch("S", 1, 1, i)
        grids = o.flatten()
        assert type(grids) is dict
    assert grids["S"] == [[500]]
