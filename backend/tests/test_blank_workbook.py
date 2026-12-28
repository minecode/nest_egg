"""P0-1 (#274): the blank workbook the engine builds for someone who starts from nothing (app/blank_workbook.py).

Invented names and amounts only. "Today" is fixed with formula.TODAY_OVERRIDE, reset in a finally.
"""
import json
import re
import zipfile
from contextlib import contextmanager
from datetime import date

import pytest

from app import app_settings, blank_workbook as bw, formula, storage, workbook_format, workspaces, years
from app import workbook_ops as ops
from app.repository import LegacyRepository, build_summary, timeline
from app.sources import XlsxSource
from app.workbook_cache import forget, workbook_grids

TODAY = date(2026, 12, 24)


@contextmanager
def today_is(d: date):
    formula.TODAY_OVERRIDE = d
    try:
        yield
    finally:
        formula.TODAY_OVERRIDE = None


def answers(**over):
    base = {"household": "Casa do Teste", "start_year": 2026, "start_month": 12,
            "people": [{"name": "Ana", "net": 1500}, {"name": "Rui"}],
            "accounts": [{"name": "Poupança", "type": "Conta poupança", "balance": 1000},
                         {"name": "Corretora", "type": "Investimento", "balance": 400},
                         {"name": "À ordem", "type": "Conta à ordem", "balance": 250}]}
    return base | over


@pytest.fixture
def book(tmp_path):
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        bw.create(path, answers())
    yield path
    forget(path)


def repo(path, today=TODAY):
    forget(path)
    return LegacyRepository(XlsxSource(path), today=today)


def test_the_blank_workbook_is_the_current_format_and_reads_like_any_other(book):
    assert workbook_format.file_status(book) == workbook_format.CURRENT
    assert workspaces.validate_template(book) == {"years": [2026], "people": ["Ana", "Rui"], "warnings": []}
    values, _ = workbook_grids(book, refresh=False)
    assert app_settings.read(values)["household"] == "Casa do Teste"
    assert list(values) == ["Configurações", "Template despesas", "Template receitas", "Receitas 26", "Despesas 26",
                            "Sumário", "Tipos de conta", "Contas", "Movimentos contas", "_app"]
    with today_is(TODAY):
        r = repo(book)
        s = build_summary(2026, r.income(2026), r.expenses(2026), r.summary_sheet(), r.today)
    assert s["warnings"] == []
    exp = r.expenses(2026)
    assert [c["category"] for c in exp.categories] == [c for _, cats in bw.DEFAULT_GROUPS for c in cats]
    assert [c["group"] for c in exp.categories][:1] == [bw.DEFAULT_GROUPS[0][0]]
    assert exp.lines == [] or all(not line.items for line in exp.lines)


def test_salaries_start_in_the_start_month_not_received(tmp_path):
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        bw.create(path, answers(start_month=10))
        inc = repo(path).income(2026)
    ana = {s.month: s for s in inc.payslips if s.person == "Ana"}
    rui = {s.month: s for s in inc.payslips if s.person == "Rui"}
    assert [ana[m].liquido for m in (9, 10, 12)] == [None, 1500, 1500]
    assert ana[10].recebido is False and rui[10].liquido is None
    assert all(h.outras_receitas == 0 for h in inc.household)


def test_the_opening_balances_are_the_accounts(book):
    with today_is(TODAY):
        values, _ = workbook_grids(book, refresh=False)
    sumario = values["Sumário"]
    col = {h: i for i, h in enumerate(sumario[0])}
    opening, december = sumario[1], sumario[13]
    assert (opening[col["Poupança"]], opening[col["Investimento"]], opening[col["Outras contas"]]) == (1000, 400, 250)
    assert opening[col["Disponível"]] == 0 and opening[col["Total"]] == 1650
    assert december[col["Total"]] == 1650  # no movements, no amounts: the same all year
    assert values["Configurações"][1][0] == 1650


def sumario(path):
    values, _ = workbook_grids(path, refresh=False)
    head, *rows = values["Sumário"]
    return [dict(zip(head, row)) for row in rows]  # [0]: the opening balances; [m]: month m of the start year


@pytest.mark.parametrize("amount", [1234.56, -80.1, 0.07, 1_250_000])
def test_the_disponivel_opens_at_the_main_account_balance(tmp_path, amount):
    """#298: the opening row, the totals, and every month after it while nothing moves."""
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        bw.create(path, answers(opening_available=amount))
        rows = sumario(path)
        assert len(rows) == 13
        for row in rows:
            assert row["Disponível"] == pytest.approx(amount, abs=1e-6)
            assert row["Total"] == pytest.approx(1650 + amount, abs=1e-6)
            assert row["Total (sem investimentos)"] == pytest.approx(1250 + amount, abs=1e-6)
            assert (row["Poupança"], row["Investimento"], row["Outras contas"]) == (1000, 400, 250)
        assert all(row["Lucro (total)"] == pytest.approx(0, abs=1e-6) for row in rows[1:])  # it is not a gain
        r = repo(path)
        s = build_summary(2026, r.income(2026), r.expenses(2026), r.summary_sheet(), r.today)
    assert s["warnings"] == []
    assert workbook_format.file_status(path) == workbook_format.CURRENT


@pytest.mark.parametrize("given", [{}, {"opening_available": None}, {"opening_available": 0}, {"opening_available": -0.001}])
def test_without_a_main_account_balance_the_disponivel_opens_at_zero(tmp_path, given):
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        bw.create(path, answers(**given))
    assert sumario(path)[0]["Disponível"] == 0
    _, formulas = workbook_grids(path, refresh=False)
    assert formulas["Configurações"][1][0].endswith('"Outras contas")')  # no term left over


def test_a_disponivel_of_zero_is_never_minus_zero(tmp_path):
    """Balances with cents leave the opening Disponível at -1e-13 in the file: the app must read 0, not «-0,00 €»."""
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        bw.create(path, answers(accounts=[{"name": "Poupança", "type": "Conta poupança", "balance": 1000.1},
                                          {"name": "Corretora", "type": "Investimento", "balance": 400.2},
                                          {"name": "À ordem", "type": "Conta à ordem", "balance": 250.3}]))
        assert sumario(path)[0]["Disponível"] < 0  # the case this is about
        r = repo(path)
        served = json.dumps([build_summary(2026, r.income(2026), r.expenses(2026), r.summary_sheet(), r.today),
                             timeline(r.summary_sheet(), r.today)], default=str)
    assert '"available": 0.0' in served and "-0.0" not in re.findall(r"-?\d+(?:\.\d+)?", served)


def test_the_first_month_moves_the_opening_disponivel_and_desfazer_brings_it_back(tmp_path):
    """The salary received and the expenses of the start month add to the balance it began with; money put in
    another account leaves the Disponível, not the total."""
    from app import accounts
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        bw.create(path, answers(opening_available=800.5))
        before = path.read_bytes()
        ops.set_received(path, year=2026, month=12, person_index=0, recebido=True)
        ops.add_expense(path, year=2026, month=12, category="Supermercado", amount=100.25)
        accounts.add_entry(path, type="movimento", year=2026, month=12, amount=300, source=accounts.MAIN, target=accounts.account_end("Poupança"))
        november, december = sumario(path)[11:13]
        assert december["Disponível"] == pytest.approx(800.5 + 1500 - 100.25 - 300)
        assert december["Total"] == pytest.approx(1650 + 800.5 + 1500 - 100.25)
        assert november["Disponível"] == pytest.approx(800.5)  # before the start month
        for _ in range(3):
            ops.undo(path)
    assert path.read_bytes() == before


def test_an_account_added_later_leaves_the_opening_disponivel_as_it_was(tmp_path):
    from app import accounts
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        bw.create(path, answers(opening_available=800.5))
        accounts.add_account(path, name="Conta nova", type="Conta à ordem", initial=70)
        opening = sumario(path)[0]
    assert opening["Disponível"] == pytest.approx(800.5) and opening["Total"] == pytest.approx(1650 + 800.5 + 70)


def test_the_opening_disponivel_reaches_the_year_after_the_start(tmp_path):
    """The turn of the year (P0-2): a file started in December, first written in January."""
    path = tmp_path / "data.xlsx"
    with today_is(date(2026, 12, 31)):
        bw.create(path, answers(opening_available=800.5))
    with today_is(date(2027, 1, 1)):
        ops.add_expense(path, year=2027, month=1, category="Farmácia", amount=8)
        rows = sumario(path)
    assert rows[12]["Disponível"] == pytest.approx(800.5)  # December: the salary is still to be received
    assert rows[13]["Disponível"] == pytest.approx(800.5 - 8)


def test_every_page_loads_on_a_blank_workbook(tmp_path, monkeypatch):
    from app import api, worker_api
    folder = tmp_path / "pasta"
    folder.mkdir()
    monkeypatch.setenv("WORKSPACES_DIR", str(tmp_path / "registry"))
    monkeypatch.setenv("SEED_XLSX", "")
    monkeypatch.setattr(api, "_folder", None)
    api.store.cache_clear()
    try:
        with today_is(TODAY):
            made = worker_api.create(str(folder), json.dumps(answers()), "Casa")
            assert made == {"ws_id": "pasta", "name": "Casa", "household": "Casa do Teste", "previous_backups": 0}
            paths = [r.path for r in api.router.routes if r.method == "GET" and r.path.startswith("/api/w/")]
            for p in paths:
                out = worker_api.handle("GET", p.replace("{ws_id}", "pasta").replace("{year}", "2026"))
                assert out["status"] == 200, p
            meta = json.loads(worker_api.handle("GET", "/api/w/pasta/meta")["body"])
            assert meta["years"] == list(range(2026, 2037))
            assert meta["household"] == "Casa do Teste"  # shown in the folder indicator (owner, 2026-12-24)
            assert json.loads(worker_api.handle("GET", "/api/w/pasta/summary/2027")["body"])["warnings"] == []
    finally:
        api.store.cache_clear()
    assert sorted(p.name for p in folder.rglob("*")) == ["data.xlsx"]  # nothing else, not even a backup


def test_the_first_expense_is_saved_with_a_backup_and_desfazer_restores_the_blank_file(book):
    before = book.read_bytes()
    with today_is(TODAY):
        ops.add_expense(book, year=2026, month=12, category="Supermercado", amount=12.5)
        assert len(storage.list_backups(book)) == 1
        exp = repo(book).expenses(2026)
        assert exp.sheet_totals[12] == 12.5
        ops.undo(book)
    assert book.read_bytes() == before


def test_a_start_in_december_turns_into_the_next_year_on_its_first_write(book):
    """The turn of the year (P0-2): the first write in January creates the year from the blank one."""
    with today_is(date(2027, 1, 1)):
        ops.add_expense(book, year=2027, month=1, category="Farmácia", amount=8)
        r = repo(book, date(2027, 1, 1))
        assert r.years() == [2026, 2027]
        s = build_summary(2027, r.income(2027), r.expenses(2027), r.summary_sheet(), r.today)
        assert s["warnings"] == []
        ana = next(p for p in r.income(2027).payslips if p.person == "Ana" and p.month == 1)
    assert ana.liquido == 1500 and ana.recebido is False


def test_the_workbook_opens_in_openpyxl_and_has_no_part_left_unchecked(book):
    import openpyxl
    wb = openpyxl.load_workbook(book)
    assert wb["_app"].sheet_state == "hidden"
    assert wb["Sumário"]["E2"].is_date
    with zipfile.ZipFile(book) as z:
        sheet = z.read("xl/worksheets/sheet6.xml").decode()
    assert "<v>" in sheet  # cached values written by the commit (the app reads them)


def test_categories_and_accounts_can_be_chosen(tmp_path):
    path = tmp_path / "data.xlsx"
    with today_is(TODAY):
        bw.create(path, answers(groups=[{"name": "Fixas", "categories": ["Renda", "Luz"]}], accounts=[],
                                people=[{"name": "Eva", "net": 900.5}]))
        r = repo(path)
        exp = r.expenses(2026)
    assert [(c["group"], c["category"]) for c in exp.categories] == [("Fixas", "Renda"), ("Fixas", "Luz")]
    values, _ = workbook_grids(path, refresh=False)
    assert values["Contas"][1:] == [] or all(not any(row) for row in values["Contas"][1:])
    with today_is(TODAY):  # the category tools find the template and the year tab
        ops.add_category(path, name="Água", group="Fixas")
        ops.rename_category(path, old="Luz", new="Eletricidade")
        ops.add_temporary_category(path, year=2026, name="Obras")
        ops.add_expense(path, year=2026, month=12, category="Obras", section="temporaria", amount=100)
        r = repo(path)
        exp = r.expenses(2026)
        s = build_summary(2026, r.income(2026), exp, r.summary_sheet(), r.today)
    assert [c["category"] for c in exp.categories] == ["Renda", "Eletricidade", "Água", "Obras"]
    assert s["warnings"] == []
    values, _ = workbook_grids(path, refresh=False)
    col = values["Sumário"][0].index("Despesa temporária (mensal)")
    assert values["Sumário"][13][col] == 100  # the Sumário sums the extraordinary section


def test_it_never_writes_over_an_existing_file(book):
    before = book.read_bytes()
    with pytest.raises(ops.OpError) as e:
        with today_is(TODAY):
            bw.create(book, answers(household="Outra"))
    assert e.value.code == "conflict"
    assert book.read_bytes() == before


@pytest.mark.parametrize("over, code, field, rule, extra", [
    ({"household": "  "}, "validation", "household", "required", {}),
    ({"people": []}, "validation", "people", "required", {}),
    ({"people": [{"name": "Ana"}, {"name": "ana "}]}, "conflict", "people.1.name", "duplicate", {}),
    ({"people": [{"name": "Ana (mãe)"}]}, "validation", "people.0.name", "parentheses", {}),
    ({"people": [{"name": "=1+1"}]}, "validation", "people.0.name", "leading_char", {"char": "="}),
    ({"people": [{"name": "Ana", "net": -1}]}, "validation", "people.0.net", "negative", {}),
    ({"people": [{"name": "Ana", "net": float("nan")}]}, "validation", "people.0.net", "not_number", {}),
    ({"opening_available": "muito"}, "validation", "opening_available", "not_number", {}),
    ({"opening_available": True}, "validation", "opening_available", "not_number", {}),
    ({"opening_available": float("inf")}, "validation", "opening_available", "not_number", {}),
    ({"people": [{"name": f"P{i}"} for i in range(7)]}, "validation", "people", "too_many", {"max": 6}),
    ({"start_year": 2028}, "validation", "start_year", "out_of_range", {"min": 2000, "max": 2027}),
    ({"start_year": 1999}, "validation", "start_year", "out_of_range", {"min": 2000, "max": 2027}),  # 'Despesas 99' would read as 2099
    ({"people": [{"name": "An\u0001a"}]}, "validation", "people.0.name", "invalid_chars", {}),
    ({"people": [{"name": "\ud800"}]}, "validation", "people.0.name", "invalid_chars", {}),
    ({"people": [{"name": 12}]}, "validation", "people.0.name", "not_text", {}),
    ({"people": {"name": "Ana"}}, "validation", "people", "invalid", {}),
    ({"people": ["Ana"]}, "validation", "people.0", "invalid", {}),
    ({"groups": [["Casa", ["Luz"]]]}, "validation", "groups.0", "invalid", {}),
    ({"groups": [{"name": "Casa", "categories": "Luz"}]}, "validation", "groups.0.categories", "invalid", {}),
    ({"groups": [{"name": "Casa", "categories": ["Despesas temporárias da casa", "Luz"]}]}, "validation",
     "groups.0.categories.0", "reserved", {}),
    ({"groups": [{"name": f"G{i}", "categories": ["C" + str(i)]} for i in range(31)]}, "validation", "groups",
     "too_many", {"max": 30, "items": "groups"}),
    ({"accounts": ["Conta"]}, "validation", "accounts.0", "invalid", {}),
    ({"accounts": [{"name": f"C{i}", "type": "Investimento"} for i in range(101)]}, "validation", "accounts",
     "too_many", {"max": 100}),
    ({"start_month": 13}, "validation", "start_month", "out_of_range", {"min": 1, "max": 12}),
    ({"start_month": "12"}, "validation", "start_month", "invalid", {"min": 1, "max": 12}),
    ({"groups": []}, "validation", "groups", "required", {}),
    ({"groups": [{"name": "Casa", "categories": []}]}, "validation", "groups.0.categories", "required", {}),
    ({"groups": [{"name": "Casa", "categories": ["Luz", "luz"]}]}, "conflict", "groups.0.categories.1", "duplicate", {}),
    ({"groups": [{"name": "Casa", "categories": ["Casa"]}]}, "conflict", "groups.0.categories.0", "duplicate", {}),
    ({"groups": [{"name": "Casa", "categories": ["Total"]}]}, "validation", "groups.0.categories.0", "reserved", {}),
    ({"accounts": [{"name": "X", "type": "Cofre"}]}, "validation", "accounts.0.type", "invalid", {}),
    ({"accounts": [{"name": "X", "type": "Investimento"}, {"name": "x", "type": "Investimento"}]}, "conflict",
     "accounts.1.name", "duplicate", {}),
    # more paths and rules (#276: the engine says the field and the rule, the app words the message)
    ({"household": None}, "validation", "household", "required", {}),
    ({"household": "x" * 61}, "validation", "household", "too_long", {"max": 60}),
    ({"start_year": "2026"}, "validation", "start_year", "invalid", {"min": 2000, "max": 2027}),
    ({"groups": [{"name": "Fixas", "categories": ["Luz"]}, {"name": "luz", "categories": ["Água"]}]}, "conflict",
     "groups.1.name", "duplicate", {}),  # the shared namespace: the later of the two is the group's name
    ({"groups": [{"name": "Fixas", "categories": ["Luz"]}, {"name": "Casa", "categories": ["+Água"]}]}, "validation",
     "groups.1.categories.0", "leading_char", {"char": "+"}),
    ({"groups": [{"name": " ", "categories": ["Luz"]}]}, "validation", "groups.0.name", "required", {}),
    ({"groups": [{"name": "Outras receitas", "categories": ["Luz"]}]}, "validation", "groups.0.name", "reserved", {}),
    ({"groups": [{"name": f"G{i}", "categories": [f"C{i}.{j}" for j in range(11)]} for i in range(20)]},
     "validation", "groups", "too_many", {"max": 200, "items": "categories"}),
    ({"accounts": {"name": "X"}}, "validation", "accounts", "invalid", {}),
    ({"accounts": [{"name": "", "type": "Investimento"}]}, "validation", "accounts.0.name", "required", {}),
    ({"accounts": [{"name": "X", "type": "Investimento", "balance": "10"}]}, "validation", "accounts.0.balance",
     "not_number", {}),
])
def test_answers_that_cannot_make_a_workbook_are_refused_and_nothing_is_written(tmp_path, over, code, field, rule,
                                                                                extra):
    path = tmp_path / "data.xlsx"
    with pytest.raises(ops.OpError) as e:
        with today_is(TODAY):
            bw.create(path, answers(**over))
    assert e.value.code == code
    assert e.value.params == {"field": field, "rule": rule, **extra}
    assert str(e.value)  # the pt-PT text stays, as the support detail
    assert not path.exists()


def test_a_negative_balance_is_allowed():
    p = bw.clean(answers(accounts=[{"name": "Cartão", "type": "Conta à ordem", "balance": -20}]), TODAY)
    assert p["accounts"][0]["balance"] == -20


def test_the_worker_route_answers_with_a_code_and_leaves_the_folder_as_it_was(tmp_path):
    from app import worker_api
    folder = tmp_path / "pasta"
    folder.mkdir()
    assert worker_api.create(str(folder), "not json") == {"code": "validation",
                                                         "detail": "Faltam os dados para criar o ficheiro"}
    assert worker_api.create(str(folder), json.dumps(answers(people=[]))) == {
        "code": "validation", "detail": "Falta pelo menos uma pessoa", "params": {"field": "people", "rule": "required"}}
    out = worker_api.create(str(folder), json.dumps(answers(people=[{"name": "Ana"}, {"name": "ANA"}])))
    assert out["code"] == "conflict" and out["params"] == {"field": "people.1.name", "rule": "duplicate"}
    assert list(folder.iterdir()) == []


def test_the_worker_create_says_the_household_and_how_many_copies_were_set_aside(tmp_path, monkeypatch):
    from app import api, worker_api
    monkeypatch.setattr(api, "_folder", None)
    api.store.cache_clear()
    try:
        empty = tmp_path / "vazia"
        empty.mkdir()
        with today_is(TODAY):
            assert worker_api.create(str(empty), json.dumps(answers()), "Casa") == {
                "ws_id": "pasta", "name": "Casa", "household": "Casa do Teste", "previous_backups": 0}
        again = tmp_path / "recomecar"
        old = storage.backups_dir(again / "data.xlsx")
        old.mkdir(parents=True)
        for n in ("data-20261201-100000-000000.xlsx", "data-20261202-100000-000000.xlsx",
                  "data-20261203-100000-000000.xlsx"):
            (old / n).write_bytes(b"old")
        with today_is(TODAY):
            out = worker_api.create(str(again), json.dumps(answers(household="  Casa   Nova ")), "Casa")
        assert out["previous_backups"] == 3 and out["household"] == "Casa Nova"
    finally:
        api._folder = None
        api.store.cache_clear()


def test_years_after_the_start_are_shown_up_to_the_horizon(book):
    names = list(workbook_grids(book, refresh=False)[0])
    assert years.visible(names, TODAY, 10) == list(range(2026, 2037))


def test_people_can_be_added_and_removed_later(book):
    from app import people
    with today_is(TODAY):
        people.add_person(book, name="Inês")
        ops.set_salary(book, year=2026, month=12, person_index=2, net=700)
        r = repo(book)
        inc = r.income(2026)
        s = build_summary(2026, inc, r.expenses(2026), r.summary_sheet(), r.today)
        assert inc.people == ["Ana", "Rui", "Inês"] and s["warnings"] == []
        people.remove_person(book, name="Rui")
        assert repo(book).income(2026).people == ["Ana", "Inês"]


def test_a_redo_left_by_a_file_that_was_here_before_is_set_aside_too(tmp_path):
    """The user deleted data.xlsx to start again: Refazer must not bring the old file back, but its latest version
    may be only in backups/redo/ (after a Desfazer), so it is kept with the other copies (#276 review)."""
    path = tmp_path / "data.xlsx"
    storage.redo_dir(path).mkdir(parents=True)
    (storage.redo_dir(path) / "data-20261201-100000-000000.xlsx").write_bytes(b"old")
    with today_is(TODAY):
        assert bw.create(path, answers())["previous_backups"] == 1
    assert storage.list_redo(path) == []
    assert (storage.backups_dir(path) / "anteriores" / "data-20261201-100000-000000.xlsx").read_bytes() == b"old"


def test_setting_aside_again_after_a_try_that_stopped_halfway_duplicates_nothing(tmp_path):
    """The copy is already in backups/anteriores/ but its original was not removed yet: same bytes, no second copy."""
    path = tmp_path / "data.xlsx"
    aside = storage.backups_dir(path) / "anteriores"
    aside.mkdir(parents=True)
    name = "data-20261201-100000-000000.xlsx"
    (storage.backups_dir(path) / name).write_bytes(b"old")
    (aside / name).write_bytes(b"old")
    assert storage.set_aside(path) == 1
    assert [p.name for p in aside.iterdir()] == [name]
    assert (aside / name).read_bytes() == b"old" and storage.list_backups(path) == []


def test_the_worker_route_never_crashes_on_unexpected_answers(tmp_path, monkeypatch):
    from app import worker_api
    folder = tmp_path / "pasta"
    folder.mkdir()

    def boom(*a, **k):
        raise FileExistsError("data.xlsx")
    monkeypatch.setattr(bw, "create", boom)
    assert worker_api.create(str(folder), json.dumps(answers()))["code"] == "conflict"

    def crash(*a, **k):
        raise KeyError("x")
    monkeypatch.setattr(bw, "create", crash)
    assert worker_api.create(str(folder), json.dumps(answers())) == {
        "code": "engine_crash", "detail": "Não foi possível criar o ficheiro de dados"}


@pytest.mark.parametrize("raw, clean", [("  Casa   da  Ana ", "Casa da Ana"), ("x" * 80, "x" * 60), (3, None), (None, None)])
def test_the_household_name_read_back_is_always_short_text(raw, clean):
    assert app_settings._clean("household", raw) == clean


def test_copies_of_a_file_that_was_here_before_are_set_aside_never_deleted(tmp_path):
    """Owner decision (2026-12-24): the old file's copies move to backups/anteriores/; Desfazer and the count of
    copies start with the new workbook."""
    path = tmp_path / "data.xlsx"
    old = storage.backups_dir(path)
    old.mkdir()
    names = ["data-20261201-100000-000000.xlsx", "data-20261202-100000-000000.xlsx"]
    for n in names:
        (old / n).write_bytes(b"old")
    (old / "a-minha-copia.xlsx").write_bytes(b"mine")  # not the app's: left where it is
    (old / "anteriores").mkdir()
    (old / "anteriores" / names[0]).write_bytes(b"older")  # started again before: kept, the new one renamed
    with today_is(TODAY):
        out = bw.create(path, answers())
        assert out["previous_backups"] == 2
        assert storage.list_backups(path) == []
        ops.add_expense(path, year=2026, month=12, category="Supermercado", amount=5)
        assert len(storage.list_backups(path)) == 1
    aside = sorted(p.name for p in (old / "anteriores").iterdir())
    assert aside == sorted([names[0], "data-20261201-100000-000000-1.xlsx", names[1]])
    assert (old / "anteriores" / names[0]).read_bytes() == b"older"
    assert (old / "a-minha-copia.xlsx").read_bytes() == b"mine"


def test_the_wizard_rules_file_matches_the_engine():
    """frontend/src/setup/engineRules.json: the rules the setup checks before calling create (#276). Generated
    from the engine; if the engine's values change, change the file too (its shape is what the frontend imports)."""
    from pathlib import Path
    from app.parsing import normalize
    rules = json.loads((Path(__file__).resolve().parents[2] / "frontend/src/setup/engineRules.json").read_text())
    assert rules["groups"] == [{"name": g, "categories": cats} for g, cats in bw.DEFAULT_GROUPS]
    assert rules["accountTypes"] == [t for t, _ in bw.ACCOUNT_TYPES]
    assert sorted(rules["reserved"]) == sorted(bw._RESERVED)
    assert rules["reservedPrefix"] == bw.RESERVED_PREFIX
    assert rules["limits"] == {"people": bw.MAX_PEOPLE, "name": bw.MAX_NAME, "firstYear": bw.FIRST_YEAR,
                               "groups": bw.MAX_GROUPS, "categories": bw.MAX_CATEGORIES, "accounts": bw.MAX_ACCOUNTS}
    assert rules["forbiddenFirst"] == bw.FORBIDDEN_FIRST == "=+-@"
    assert rules["normalizeCases"]
    for raw, normalized in rules["normalizeCases"]:
        assert normalize(raw) == normalized, raw
