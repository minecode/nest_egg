"""The old automatic savings transfer (#216), converted by the migration (#212, app/migration.py): formula forms,
text kept verbatim, the transfers kept as reforços of the savings account, the frozen past of an in-app conversion.

Synthetic OLD workbook only (tests/fixture_workbook.py build_old: Configurações A5 = 6000, B5 = 300; the Sumário's
Poupança in column O, the Disponível in U, reforço P and juros Q). "Today" fixed through formula.TODAY_OVERRIDE,
reset in a finally (today_is).
"""
import shutil
from datetime import date

import pytest

from app import accounts, migration, savings_rule
from app import workbook_ops as ops
from app.workbook_cache import forget, workbook_grids

from tests.fixture_workbook import ACCOUNTS, shared_old_path, shared_path
from tests.test_year_rollover import today_is

TODAY = date(2026, 12, 31)  # the boundary is December 2026: up to November is kept
CONF = "'Configurações'"


@pytest.fixture
def book(tmp_path):
    path = tmp_path / "data.xlsx"
    shutil.copy2(shared_old_path(), path)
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


def _migrate(path, **names):
    with today_is(TODAY):
        return migration.migrate(path, make_backup=False, **(names or ACCOUNTS))


def _kept(path) -> list[tuple]:
    """(year, month, amount) of the transfers recorded as reforços (note savings_rule.NOTE), with their account."""
    data = accounts.read_accounts(_ctx(path).values)
    return [(m["year"], m["month"], m["reforco"], m["account"]) for m in data["movements"] if m["note"] == savings_rule.NOTE]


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
    them. Detection tolerates spaces and the unquoted reference; everything after the IF stays as typed, and the
    transfers become reforços of the savings account (so the values do not move)."""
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
    _migrate(book)
    after = _rows(book)
    for k, r in ((a, ra), (b, rb), (c, rc)):
        assert after[k][1] == f"=O{r - 1}" + tails[r].format(r=r), k
        assert after[k][2] == pytest.approx(before[k][2], abs=1e-9), k
    kept = {(y, m) for y, m, _, _ in _kept(book)}
    assert {a, b} <= kept and c not in kept


def test_a_formula_the_user_changed_is_not_the_rule(book):
    """`IF(…)*2` is not `<ref>*2`: such a formula is the user's own and is never rewritten."""
    rows, (a, *_), _ = _fired_rows(book)
    r = rows[a][0]
    mine = f"=IF(U{r - 1}>={CONF}!$A$5,O{r - 1}+{CONF}!$B$5,O{r - 1})*1+P{r}+Q{r}"
    _set(book, {r: mine})
    _migrate(book)
    assert _rows(book)[a][1] == mine


def test_no_formula_reads_the_settings_and_the_past_stays(book):
    """Coordinator's decision on the review of #216: no IF, no reference to Configurações and no TODAY() is left in
    any Poupança formula, and the values before the boundary stay (the transfers are reforços now)."""
    before = _rows(book)
    _migrate(book)
    after = _rows(book)
    for k, (_, f, v) in after.items():
        if k < (2025, 1):
            continue  # the starting row reads the initial capital from Configurações, not the rule
        assert "IF(" not in f.upper() and "CONFIGURA" not in f.upper() and "TODAY" not in f.upper(), k
        if k < (2026, 12):
            assert v == pytest.approx(before[k][2], abs=1e-9), k


def test_a_text_limit_keeps_what_was_computed(book):
    """The kept amounts come from the recalculated values, never from reading A5 again: with a text A5 («6 000 €»)
    the past totals stay exactly as computed. (The engine compares a number with a text as text, where Excel and
    Sheets put every number below any text: a separate evaluator finding.)"""
    ops._commit(book, lambda doc, ctx: doc.set_value("Configurações", "A5", "6 000 €") or {})
    before = _rows(book)
    with today_is(TODAY):
        kept = savings_rule.past_transfers(_ctx(book))
    _migrate(book)
    after = _rows(book)
    assert [(y, m, amount) for y, m, amount, _ in _kept(book)] == [(x["year"], x["month"], x["amount"]) for x in kept]
    for k, (_, f, v) in after.items():
        if k >= (2025, 1):
            assert ">=" not in f, k
        if k < (2026, 12):
            assert v == pytest.approx(before[k][2], abs=1e-9), k


def test_the_today_variant(book):
    """The variant written by the old «só no futuro» (gated by TODAY() and C5) never added past months: the
    migration writes the plain formula everywhere, records no transfer and keeps every past total."""
    rows = _rows(book)
    _set(book, {r: (f'=IF(AND($E{r}>TODAY(),{CONF}!$C$5<>"n",U{r - 1}>={CONF}!$A$5),O{r - 1}+{CONF}!$B$5,O{r - 1})'
                    f"+P{r}+Q{r}") for k, (r, f, _) in rows.items() if f and "$B$5" in f})
    with today_is(TODAY):
        before = _rows(book)
        ctx = _ctx(book)
        assert savings_rule.legacy(ctx) and savings_rule.past_transfers(ctx) == []
        assert migration.report(ctx)["rule_today"] == len([1 for _, f, _ in before.values() if f and "$B$5" in f])
    out = _migrate(book)
    after = _rows(book)
    assert not savings_rule.legacy(_ctx(book)) and out["transfers_kept"] == 0 and _kept(book) == []
    for k, (r, f, v) in after.items():
        if "$B$5" in (before[k][1] or ""):
            assert f == f"=O{r - 1}+P{r}+Q{r}", k
        if k < (2026, 12):
            assert v == pytest.approx(before[k][2], abs=1e-9), k


def test_the_frozen_past_of_an_in_app_conversion(book):
    """#216 → #212: a workbook the app converted before #212 without the accounts sheet kept the past transfers in
    the formula as fixed amounts (`+300…+N("…")`). The migration finds them (`frozen_transfers`), records them as
    reforços and takes them out of the formula (`drop_frozen`), in the same commit: the values stay."""
    with today_is(TODAY):
        fired = {(x["year"], x["month"]) for x in savings_rule.transfers(_ctx(book), (2026, 11))}
    rows = _rows(book)
    frozen = {}
    for k, (r, f, _) in rows.items():
        if f and "$B$5" in f:  # what the in-app conversion wrote
            plain = f"=O{r - 1}+P{r}+Q{r}"
            frozen[r] = f'=O{r - 1}+300+P{r}+Q{r}+N("{savings_rule.NOTE}")' if k in fired else plain
    _set(book, frozen)
    before = _rows(book)
    ctx = _ctx(book)
    listed = [(x["year"], x["month"], x["amount"]) for x in savings_rule.frozen_transfers(ctx)]
    assert listed and not savings_rule.legacy(ctx) and migration.report(ctx)["rule_frozen"] == len(listed)
    out = _migrate(book)
    after = _rows(book)
    assert out["rule_frozen"] == len(listed) and [(y, m, a) for y, m, a, _ in _kept(book)] == listed
    assert savings_rule.frozen_transfers(_ctx(book)) == []
    for k, (r, f, v) in after.items():
        if r in frozen:
            assert f == f"=O{r - 1}+P{r}+Q{r}", k
        assert v == pytest.approx(before[k][2], abs=1e-9), k


def test_set_limit_writes_the_label_only_when_empty(tmp_path):
    book = tmp_path / "data.xlsx"
    shutil.copy2(shared_path(), book)
    savings_rule.set_limit(book, value=4500)
    ctx = _ctx(book)
    assert ctx.cell("Configurações", 5, 1) == 4500
    assert ctx.cell("Configurações", 4, 1) == "Alerta de reforço poupança"  # the user's label stays
    ops._commit(book, lambda doc, c: doc.set_value("Configurações", "A4", None) or {})
    savings_rule.set_limit(book, value=None)
    ctx = _ctx(book)
    assert ctx.cell("Configurações", 4, 1) == "Limite do Disponível"
    assert ctx.cell("Configurações", 5, 1) in (None, "")
    forget(book)
