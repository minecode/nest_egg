"""The conversion of the old automatic savings transfer (#216): formula forms, text kept verbatim, frozen amounts.

Synthetic workbook only (tests/fixture_workbook.py: Configurações A5 = 6000, B5 = 300; the Sumário's Poupança in
column O, the Disponível in U, reforço P and juros Q). "Today" fixed through formula.TODAY_OVERRIDE, reset in a
finally (today_is).
"""
import shutil
from datetime import date

import pytest

from app import savings_rule
from app import workbook_ops as ops
from app.workbook_cache import forget, workbook_grids

from tests.fixture_workbook import shared_path
from tests.test_year_rollover import today_is

TODAY = date(2026, 12, 31)  # the boundary is December 2026: up to November is kept
CONF = "'Configurações'"


@pytest.fixture
def book(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), path)
    yield path
    forget(path)


def _ctx(path):
    forget(path)
    v, f = workbook_grids(path)
    return ops.Context(v, f)


def _rows(path):
    """{(year, month): (row, Poupança formula, Poupança value)}"""
    ctx = _ctx(path)
    c, rows = savings_rule._rows(ctx)
    return {(d.year, d.month): (r, f, ctx.cell("Sumário", r, c["poupanca"])) for r, d, f in rows}


def _set(path, formulas: dict[int, str]):
    """Write Poupança formulas by row, through the engine's own commit (as a user editing the sheet would)."""
    def edit(doc, ctx):
        for r, f in formulas.items():
            doc.set_formula("Sumário", f"O{r}", f)
        return {}
    ops._commit(path, edit)


def _fired_rows(path):
    """Two months whose transfer fired before the boundary, and one that did not."""
    ctx = _ctx(path)
    with today_is(TODAY):
        fired = {(x["year"], x["month"]) for x in savings_rule.transfers(ctx, (2026, 11))}
    rows = _rows(path)
    past = sorted(k for k in rows if (2025, 2) <= k <= (2026, 11))
    yes = [k for k in past if k in fired]
    no = [k for k in past if k not in fired]
    assert len(yes) >= 2 and no
    return rows, yes, no


def test_rewrite_keeps_the_rest_of_the_formula_verbatim(book):
    """Review of #216: the rewrite took the formula with its spaces removed, so a quoted sheet name or a note lost
    them. Detection tolerates spaces and the unquoted reference; everything after the IF stays as typed."""
    rows, (a, b, *_), (c, *_) = _fired_rows(book)
    ra, rb, rc = rows[a][0], rows[b][0], rows[c][0]
    tails = {
        ra: "+P{r}+Q{r}+0*'Receitas 26'!B11",                    # a quoted sheet name with a space
        rb: '+P{r}+Q{r}+N("nota do banco")',                     # a note with spaces
        rc: " + P{r} + Q{r}",                                     # spaces around the operators
    }
    _set(book, {
        ra: f"=IF(U{ra - 1}>={CONF}!$A$5,O{ra - 1}+{CONF}!$B$5,O{ra - 1})" + tails[ra].format(r=ra),
        # unquoted, as Excel writes it, and spaces between the tokens
        rb: f"=IF( U{rb - 1} >= Configurações!$A$5 , O{rb - 1} + Configurações!$B$5 , O{rb - 1} )" + tails[rb].format(r=rb),
        rc: f"=IF(U{rc - 1}>={CONF}!$A$5,O{rc - 1}+{CONF}!$B$5,O{rc - 1})" + tails[rc].format(r=rc),
    })
    before = _rows(book)
    with today_is(TODAY):
        savings_rule.convert(book, account=None)
    after = _rows(book)
    marker = '+N("transferência automática (regra da poupança)")'
    assert after[a][1] == f"=O{ra - 1}+300" + tails[ra].format(r=ra) + marker
    assert after[b][1] == f"=O{rb - 1}+300" + tails[rb].format(r=rb) + marker
    assert after[c][1] == f"=O{rc - 1}" + tails[rc].format(r=rc)  # did not fire: the plain formula
    for k in (a, b, c):
        assert after[k][2] == pytest.approx(before[k][2], abs=1e-9), k
    with today_is(TODAY):
        kept = savings_rule.frozen_transfers(_ctx(book))
    assert {(x["year"], x["month"]) for x in kept} >= {a, b} and c not in {(x["year"], x["month"]) for x in kept}


def test_a_formula_the_user_changed_is_not_the_rule(book):
    """`IF(…)*2` is not `<ref>*2`: such a formula is the user's own and is never rewritten."""
    rows, (a, *_), _ = _fired_rows(book)
    r = rows[a][0]
    mine = f"=IF(U{r - 1}>={CONF}!$A$5,O{r - 1}+{CONF}!$B$5,O{r - 1})*1+P{r}+Q{r}"
    _set(book, {r: mine})
    with today_is(TODAY):
        savings_rule.convert(book, account=None)
    assert _rows(book)[a][1] == mine


def test_frozen_past_is_literal_and_never_reads_the_settings(book):
    """Coordinator's decision on the review of #216: the kept transfers are fixed amounts. No IF, no reference to
    Configurações and no TODAY() is left in any Poupança formula, and the totals before the boundary stay."""
    before = _rows(book)
    with today_is(TODAY):
        savings_rule.convert(book, account=None)
    after = _rows(book)
    for k, (_, f, v) in after.items():
        if k < (2025, 1):
            continue  # the starting row reads the initial capital from Configurações, not the rule
        assert "IF(" not in f.upper() and "CONFIGURA" not in f.upper() and "TODAY" not in f.upper(), k
        if k < (2026, 12):
            assert v == pytest.approx(before[k][2], abs=1e-9), k


def test_a_text_limit_freezes_what_was_computed(book):
    """The frozen amounts come from the recalculated values, never from reading A5 again: with a text A5 («6 000 €»)
    the past totals stay exactly as computed and no formula keeps a threshold. (The engine compares a number with
    a text as text, where Excel and Sheets put every number below any text: a separate evaluator finding.)"""
    ops._commit(book, lambda doc, ctx: doc.set_value("Configurações", "A5", "6 000 €") or {})
    before = _rows(book)
    with today_is(TODAY):
        kept = savings_rule.read(_ctx(book))["past_transfers"]
        savings_rule.convert(book, account=None)
        frozen = savings_rule.frozen_transfers(_ctx(book))
    after = _rows(book)
    assert [(x["year"], x["month"], x["amount"]) for x in frozen] == [(x["year"], x["month"], x["amount"]) for x in kept]
    for k, (_, f, v) in after.items():
        if k >= (2025, 1):
            assert ">=" not in f, k
        if k < (2026, 12):
            assert v == pytest.approx(before[k][2], abs=1e-9), k


@pytest.mark.parametrize("with_accounts", [True, False], ids=["accounts", "no-accounts"])
def test_convert_the_today_variant(book, with_accounts):
    """The variant written by the old «só no futuro» (gated by TODAY() and C5) never added past months: the
    conversion writes the plain formula everywhere, records nothing and keeps every past total."""
    from app import accounts
    if with_accounts:
        accounts.enable_accounts(book)
    rows = _rows(book)
    _set(book, {r: (f'=IF(AND($E{r}>TODAY(),{CONF}!$C$5<>"n",U{r - 1}>={CONF}!$A$5),O{r - 1}+{CONF}!$B$5,O{r - 1})'
                    f"+P{r}+Q{r}") for k, (r, f, _) in rows.items() if f and "$B$5" in f})
    with today_is(TODAY):
        before = _rows(book)
        ctx = _ctx(book)
        assert savings_rule.legacy(ctx) and savings_rule.read(ctx)["past_transfers"] == []
        moves = len(accounts.read_accounts(ctx.values)["movements"])
        out = savings_rule.convert(book, account="Poupança" if with_accounts else None)
        after = _rows(book)
        ctx = _ctx(book)
        assert not savings_rule.legacy(ctx) and out["kept"] == []
        assert len(accounts.read_accounts(ctx.values)["movements"]) == moves
    for k, (r, f, v) in after.items():
        if "$B$5" in (before[k][1] or ""):
            assert f == f"=O{r - 1}+P{r}+Q{r}", k
        if k < (2026, 12):
            assert v == pytest.approx(before[k][2], abs=1e-9), k


def test_set_limit_writes_the_label_only_when_empty(book):
    with today_is(TODAY):
        savings_rule.convert(book, account=None)
        savings_rule.set_limit(book, value=4500)
        ctx = _ctx(book)
        assert ctx.cell("Configurações", 5, 1) == 4500
        assert ctx.cell("Configurações", 4, 1) == "Alerta de reforço poupança"  # the user's label stays
        ops._commit(book, lambda doc, c: doc.set_value("Configurações", "A4", None) or {})
        savings_rule.set_limit(book, value=None)
        ctx = _ctx(book)
        assert ctx.cell("Configurações", 4, 1) == "Limite do Disponível"
        assert ctx.cell("Configurações", 5, 1) in (None, "")
