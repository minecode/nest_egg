from pathlib import Path

import pytest

from tests.fixture_workbook import shared_path
from tests.router_client import RouterClient

XLSX = shared_path()  # synthetic workbook (tests/fixture_workbook.py), never the real one

try:  # FastAPI is the development harness; under Pyodide only the router exists
    import fastapi  # noqa: F401
    TRANSPORTS = ["fastapi", "router"]
except ImportError:
    TRANSPORTS = ["router"]


@pytest.fixture(params=TRANSPORTS)
def client(request, tmp_path, monkeypatch):
    """Every API test runs through FastAPI and through the framework-free router the browser's
    worker uses (app/router.py): both must answer alike."""
    monkeypatch.setenv("WORKSPACES_DIR", str(tmp_path / "ws"))
    monkeypatch.setenv("SEED_XLSX", "")
    from app import api
    api.store.cache_clear()
    if request.param == "router":
        return RouterClient(api.router)
    from fastapi.testclient import TestClient
    from app import main
    return TestClient(main.app)


def test_workspace_lifecycle(client):
    assert client.get("/api/workspaces").json()["workspaces"] == []
    with XLSX.open("rb") as fh:
        r = client.post("/api/workspaces", data={"name": "Casa"}, files={"file": ("data.xlsx", fh)})
    assert r.status_code == 200, r.text
    ws = r.json()
    assert ws["validation"]["people"]
    with XLSX.open("rb") as fh:
        dup = client.post("/api/workspaces", data={"name": "casa"}, files={"file": ("x.xlsx", fh)})
    assert dup.status_code == 400
    bad = client.post("/api/workspaces", data={"name": "Mau"}, files={"file": ("x.xlsx", b"not a zip")})
    assert bad.status_code == 400 and "xlsx" in bad.json()["detail"]
    assert client.patch(f"/api/workspaces/{ws['id']}", json={"name": "Casa 2"}).json()["name"] == "Casa 2"
    meta = client.get(f"/api/w/{ws['id']}/meta").json()
    assert 2026 in meta["years"]
    r = client.post(f"/api/w/{ws['id']}/expenses", json={"year": 2026, "month": 12, "category": "Farmácia", "amount": 8.75})
    assert r.status_code == 200, r.text
    assert client.get(f"/api/workspaces/{ws['id']}/file").status_code == 200
    assert client.delete(f"/api/workspaces/{ws['id']}").json() == {"ok": True}
    assert client.get("/api/workspaces").json()["workspaces"] == []


def test_statement_import_flow(client):
    pytest.importorskip("fpdf")
    from tests.test_statement import PT_HEADER, _pdf

    with XLSX.open("rb") as fh:
        ws = client.post("/api/workspaces", data={"name": "Extrato"}, files={"file": ("data.xlsx", fh)}).json()
    rows = [
        ["", "", "Saldo anterior", "", "", "1.000,00"],
        ["01-12-2026", "01-12-2026", "COMPRA LIDL LISBOA", "38,95", "", "961,05"],   # already in Supermercados Dec
        ["02-12-2026", "02-12-2026", "COMPRA LIDL LISBOA", "17,89", "", "941,55"],   # missing
    ]
    pdf = _pdf(rows, PT_HEADER)
    dec = {"year": "2026", "month": "12"}
    r = client.post(f"/api/w/{ws['id']}/statement", data=dec, files={"file": ("e.pdf", pdf, "application/pdf")})
    assert r.status_code == 200, r.text
    txs = r.json()["transactions"]
    assert [t["status"] for t in txs] == ["registada", "em_falta"]
    assert txs[1]["suggestion"]["category"] == "Supermercados"
    t = txs[1]
    r = client.post(f"/api/w/{ws['id']}/statement/apply", json={"items": [{
        "date": t["date"], "description": t["description"], "amount": t["amount"], "year": 2026, "month": 12,
        "category": "Supermercados"}]})
    assert r.status_code == 200, r.text
    again = client.post(f"/api/w/{ws['id']}/statement", data=dec, files={"file": ("e.pdf", pdf, "application/pdf")}).json()
    assert [x["status"] for x in again["transactions"]] == ["registada", "registada"]
    assert again["transactions"][1]["confidence"] == "alta"  # the note carries dd/mm
    detail = client.get(f"/api/w/{ws['id']}/expenses/2026").json()
    sup = next(x for x in detail["rows"] if x["category"] == "Supermercados")
    # ADR-0006: the date is read apart from the note ("02/12 COMPRA LIDL LISBOA" in the sheet)
    assert {k: sup["months"]["12"]["items"][-1][k] for k in ("note", "date")} == {"note": "COMPRA LIDL LISBOA", "date": "2026-12-02"}
    assert client.post(f"/api/w/{ws['id']}/statement", data=dec, files={"file": ("e.pdf", b"nope", "application/pdf")}).status_code == 400


def test_statement_period_is_the_users(client):
    """STMT-1: a December statement that starts in November records only December (apply writes
    it there) and lists November as excluded; a yearly one keeps each movement's month; a period
    with no movement is not an error; the period is required."""
    pytest.importorskip("fpdf")
    from tests.test_statement import PT_HEADER, _pdf

    wid = _ws(client, "Periodo")
    rows = [["28-11-2026", "28-11-2026", "COMPRA PADARIA", "4,20", "", ""],
            ["02-12-2026", "02-12-2026", "COMPRA LIVRARIA", "12,00", "", ""]]
    pdf = {"file": ("e.pdf", _pdf(rows, PT_HEADER), "application/pdf")}
    r = client.post(f"/api/w/{wid}/statement", data={"year": "2026", "month": "12"}, files=pdf)
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["assigned_period"] == {"year": 2026, "month": 12}
    assert res["period"] == ["2026-11-28", "2026-12-02"]
    assert [(t["date"], t["year"], t["month"]) for t in res["transactions"]] == [("2026-12-02", 2026, 12)]
    assert res["excluded"] == [{"date": "2026-11-28", "description": "COMPRA PADARIA", "amount": -4.2,
                                "reason": "outside_period"}]
    t = res["transactions"][0]
    r = client.post(f"/api/w/{wid}/statement/apply", json={"items": [{
        "date": t["date"], "description": t["description"], "amount": t["amount"], "year": t["year"],
        "month": t["month"], "category": "Supermercados"}]})
    assert r.status_code == 200, r.text
    sup = next(x for x in client.get(f"/api/w/{wid}/expenses/2026").json()["rows"] if x["category"] == "Supermercados")
    assert {k: sup["months"]["12"]["items"][-1][k] for k in ("note", "date")} == {"note": "COMPRA LIVRARIA", "date": "2026-12-02"}

    yearly = client.post(f"/api/w/{wid}/statement", data={"year": "2026", "month": ""}, files=pdf).json()
    assert yearly["assigned_period"] == {"year": 2026, "month": None} and yearly["excluded"] == []
    assert [(t["year"], t["month"]) for t in yearly["transactions"]] == [(2026, 11), (2026, 12)]

    none = client.post(f"/api/w/{wid}/statement", data={"year": "2026", "month": "3"}, files=pdf)
    assert none.status_code == 200 and none.json()["transactions"] == [] and len(none.json()["excluded"]) == 2

    for form in ({}, {"month": "12"}, {"year": "2026", "month": "13"}, {"year": "2026", "month": "0"},
                 {"year": "abc"}, {"year": "1999"}):
        bad = client.post(f"/api/w/{wid}/statement", data=form, files=pdf)
        assert bad.status_code == 422 and bad.json()["code"] == "validation", form


def test_statement_adds_descriptions_to_registered_expenses(client):
    pytest.importorskip("fpdf")
    from tests.test_statement import PT_HEADER, _pdf

    wid = _ws(client, "Notas")
    rows = [["", "", "Saldo anterior", "", "", "1.000,00"],
            ["01-12-2026", "01-12-2026", "COMPRA 1111 LIDL LISBOA CONTACTLESS", "38,95", "", "961,05"]]
    pdf = _pdf(rows, PT_HEADER)
    dec = {"year": "2026", "month": "12"}
    t = client.post(f"/api/w/{wid}/statement", data=dec, files={"file": ("e.pdf", pdf, "application/pdf")}).json()["transactions"][0]
    # the suggestion is the description; the movement's day goes apart as "date" (ADR-0006)
    assert t["status"] == "registada" and t["note_suggestion"] == "LIDL LISBOA"
    m = t["match"]
    before = _totals(client, wid)
    item = {"year": m["year"], "month": m["month"], "section": m["section"], "category": m["category"],
            "index": m["index"], "expected": m["amount"], "note": t["note_suggestion"], "date": t["date"]}
    r = client.post(f"/api/w/{wid}/statement/apply", json={"notes": [item]})
    assert r.status_code == 200 and r.json()["updated"] == 1, r.text
    assert _totals(client, wid) == before  # a note never changes a value
    again = client.post(f"/api/w/{wid}/statement", data=dec, files={"file": ("e.pdf", pdf, "application/pdf")}).json()["transactions"][0]
    assert again["confidence"] == "alta" and "note_suggestion" not in again
    stale = client.post(f"/api/w/{wid}/statement/apply", json={"notes": [item | {"expected": 1.23}]}).json()
    assert stale["updated"] == 0 and stale["skipped"] == 1


def _ws(client, name="T"):
    with XLSX.open("rb") as fh:
        return client.post("/api/workspaces", data={"name": name}, files={"file": ("data.xlsx", fh)}).json()["id"]


def test_categories_say_their_years_and_a_rename_says_what_it_is(client):
    """#183: the list and both writes answer the years, and a rename can say if it is a group or a category."""
    wid = _ws(client)
    years = [2025, 2026, 2027]
    first = client.get(f"/api/w/{wid}/categories").json()["groups"][0]
    assert first["categories"][0]["years"] == years
    r = client.post(f"/api/w/{wid}/categories", json={"name": "Creche", "group": first["name"]})
    assert r.status_code == 200 and r.json()["years"] == years
    body = {"old": "Creche", "new": "Escola", "group": first["name"]}
    assert client.post(f"/api/w/{wid}/categories/rename", json=body | {"kind": "other"}).status_code == 422
    r = client.post(f"/api/w/{wid}/categories/rename", json=body | {"kind": "group"})
    assert r.json()["code"] == "not_found", r.text
    r = client.post(f"/api/w/{wid}/categories/rename", json=body | {"kind": "category"})
    assert r.status_code == 200 and r.json()["years"] == years


def test_new_extraordinary_category_shows_without_amounts(client):
    """#200: an extraordinary category just created (empty month cells) is in the expenses of its year,
    in the current year and in another one, and can take an expense."""
    wid = _ws(client)
    for year in (2026, 2027):
        r = client.post(f"/api/w/{wid}/categories", json={"name": f"Obras {year}", "section": "temporaria", "year": year})
        assert r.status_code == 200, r.text
        rows = client.get(f"/api/w/{wid}/expenses/{year}").json()["rows"]
        new = [x for x in rows if x["category"] == f"Obras {year}"]
        assert new and new[0]["section"] == "temporaria" and new[0]["total"] == 0
        assert all(v is None for v in new[0]["months"].values())
    # not in the other year's tab
    assert not [x for x in client.get(f"/api/w/{wid}/expenses/2027").json()["rows"] if x["category"] == "Obras 2026"]
    r = client.post(f"/api/w/{wid}/expenses", json={"year": 2026, "month": 12, "category": "Obras 2026", "section": "temporaria", "amount": 123.45})
    assert r.status_code == 200, r.text
    row = next(x for x in client.get(f"/api/w/{wid}/expenses/2026").json()["rows"] if x["category"] == "Obras 2026")
    assert row["total"] == 123.45


def _totals(client, wid):
    return [(r["year"], r["month"], r["total"], r["savings"], r["investments"], r["available"])
            for r in client.get(f"/api/w/{wid}/timeline").json()["rows"]]


def test_the_main_accounts_opening_balance(client):
    """#311: read with the accounts, changed on its own route; every month moves by the difference."""
    wid = _ws(client)
    opening = client.get(f"/api/w/{wid}/accounts").json()["main_opening"]
    assert set(opening) == {"value", "year", "month", "editable"} and opening["editable"] is True
    before = client.get(f"/api/w/{wid}/accounts").json()["main"]
    r = client.put(f"/api/w/{wid}/accounts/main", json={"value": opening["value"] - 120.5})
    assert r.status_code == 200, r.text
    data = client.get(f"/api/w/{wid}/accounts").json()
    assert data["main_opening"] == opening | {"value": opening["value"] - 120.5}
    assert [round(a["saldo"] - b["saldo"], 2) for a, b in zip(data["main"], before)] == [-120.5] * len(before)
    assert client.put(f"/api/w/{wid}/accounts/main", json={"value": None}).status_code == 200  # left empty: 0
    assert client.get(f"/api/w/{wid}/accounts").json()["main_opening"]["value"] == 0
    assert client.put(f"/api/w/{wid}/accounts/main", json={"value": "muito"}).status_code == 422
    assert client.put(f"/api/w/{wid}/accounts/main", json={}).status_code == 422  # a missing value is not 0


def _move(client, wid, amount, source=None, target=None, *, month, year=2026, row=None, expected=None, **more):
    """A movement between two accounts: an account's name, "main" (None too) or "outside"."""
    end = lambda e: {"kind": e or "main"} if e in (None, "main", "outside") else {"kind": "account", "name": e}  # noqa: E731
    body = {"type": "movimento", "year": year, "month": month, "amount": amount, "source": end(source), "target": end(target), **more}
    if row is None:
        return client.post(f"/api/w/{wid}/accounts/movements", json=body)
    return client.put(f"/api/w/{wid}/accounts/movements/{row}", json=body | {"expected": _shown(expected)})


def _income(client, wid, amount, account, *, month, year=2026, **more):
    return client.post(f"/api/w/{wid}/accounts/movements", json={
        "type": "rendimento", "year": year, "month": month, "amount": amount, "target": {"kind": "account", "name": account}, **more})


def _shown(entry):
    return {k: entry[k] for k in ("type", "year", "month", "amount", "source", "target", "note", "income")}


def _entries(client, wid):
    return client.get(f"/api/w/{wid}/accounts").json()["entries"]


def _delete(client, wid, entry):
    return client.post(f"/api/w/{wid}/accounts/movements/{entry['row']}/delete", json={"expected": _shown(entry)})


def test_accounts_flow(client):
    """Every workbook of the current format has the accounts (ADR-0007): the synthetic one, the two the migration
    created (fixture_workbook.ACCOUNTS)."""
    wid = _ws(client)
    before = _totals(client, wid)
    data = client.get(f"/api/w/{wid}/accounts").json()
    assert "enabled" not in data
    assert [a["name"] for a in data["accounts"]] == ["Investimentos", "Poupanças"]
    assert data["movements"] and data["balances"]["Investimentos"] and data["balances"]["Poupanças"]
    # an empty investment account of the user's
    assert client.post(f"/api/w/{wid}/accounts", json={"name": "XTB", "type": "Investimento", "initial": 0}).status_code == 200
    # a new current account aggregates into "Outras contas"
    assert client.post(f"/api/w/{wid}/accounts", json={"name": "CGD", "type": "Conta à ordem", "initial": 0}).status_code == 200
    r = _move(client, wid, 100, target="CGD", month=11)
    assert r.status_code == 200, r.text
    rows = {(x["year"], x["month"]): x for x in client.get(f"/api/w/{wid}/timeline").json()["rows"]}
    old = {(y, m): (t, a) for y, m, t, s, i, a in before}
    assert rows[(2026, 11)]["other_accounts"] == 100
    assert round(rows[(2026, 11)]["available"] - old[(2026, 11)][1], 2) == -100
    assert rows[(2026, 11)]["total"] == old[(2026, 11)][0]  # money moved, not created
    for r in (_move(client, wid, 50, target="CGD", month=11), _move(client, wid, 10, target="CGD", month=12),
              _income(client, wid, 1, "CGD", month=12), _income(client, wid, 5, "XTB", month=12)):
        assert r.status_code == 200, r.text
    bal = client.get(f"/api/w/{wid}/accounts").json()["balances"]["CGD"]
    assert [p["saldo"] for p in bal if (p["year"], p["month"]) in ((2026, 11), (2026, 12))] == [150, 161]
    rows = {(x["year"], x["month"]): x for x in client.get(f"/api/w/{wid}/timeline").json()["rows"]}
    assert rows[(2026, 12)]["total"] == round(old[(2026, 12)][0] + 6, 2)  # only income adds money
    xtb = next(e for e in _entries(client, wid) if e["target"]["name"] == "XTB")
    assert _delete(client, wid, xtb).status_code == 200
    # rename cascades; type in use can't be deleted
    assert client.put(f"/api/w/{wid}/accounts", json={"old": "CGD", "name": "Caixa"}).status_code == 200
    data = client.get(f"/api/w/{wid}/accounts").json()
    assert any(m["account"] == "Caixa" for m in data["movements"])
    assert client.post(f"/api/w/{wid}/accounts/types/delete", json={"name": "Conta à ordem"}).status_code == 400
    assert client.post(f"/api/w/{wid}/accounts/delete", json={"name": "Caixa"}).status_code == 200
    assert client.post(f"/api/w/{wid}/accounts/types", json={"name": "PPR", "bucket": "Investimento"}).status_code == 200
    assert client.put(f"/api/w/{wid}/accounts/types", json={"old": "PPR", "name": "Plano reforma"}).status_code == 200
    assert client.post(f"/api/w/{wid}/accounts/types/delete", json={"name": "Plano reforma"}).status_code == 200
    assert _totals(client, wid) == before


def test_people_flow(client):
    wid = _ws(client, "P")
    people = client.get(f"/api/w/{wid}/people").json()["people"]
    income_before = [r["income"] for r in client.get(f"/api/w/{wid}/timeline").json()["rows"]]
    assert client.post(f"/api/w/{wid}/people", json={"name": "Rui Pedro"}).status_code == 200
    assert client.get(f"/api/w/{wid}/people").json()["people"] == people + ["Rui Pedro"]
    assert client.post(f"/api/w/{wid}/people/rename", json={"old": "Rui Pedro", "new": "Rui"}).status_code == 200
    inc = client.get(f"/api/w/{wid}/income/2026").json()
    assert inc["people"] == people + ["Rui"]
    assert [r["income"] for r in client.get(f"/api/w/{wid}/timeline").json()["rows"]] == income_before
    assert client.post(f"/api/w/{wid}/people/remove", json={"name": "Rui"}).status_code == 200
    assert client.get(f"/api/w/{wid}/people").json()["people"] == people
    assert [r["income"] for r in client.get(f"/api/w/{wid}/timeline").json()["rows"]] == income_before


def test_goal_tracking(client):
    wid = _ws(client, "G")
    r = client.post(f"/api/w/{wid}/goals", json={"name": "Casa", "value": 200000, "when": "2029-12"})
    assert r.status_code == 200, r.text
    g = client.get(f"/api/w/{wid}/goals").json()["goals"][0]
    assert g["created"] and g["tracking"]["monthly_needed"] > 0


def test_colors_follow_renames(client):
    wid = _ws(client, "C")
    assert client.put(f"/api/w/{wid}/colors", json={"kind": "people", "name": "Rui", "color": "#123ABC"}).status_code == 200
    assert client.put(f"/api/w/{wid}/colors", json={"kind": "people", "name": "x", "color": "red"}).status_code == 422
    assert client.post(f"/api/w/{wid}/people", json={"name": "Rui"}).status_code == 200
    client.post(f"/api/w/{wid}/people/rename", json={"old": "Rui", "new": "Rui Pedro"})
    colors = client.get(f"/api/w/{wid}/meta").json()["workspace"]["settings"]["colors"]
    assert colors["people"] == {"Rui Pedro": "#123abc"}
    client.put(f"/api/w/{wid}/colors", json={"kind": "people", "name": "Rui Pedro", "color": None})
    assert client.get(f"/api/w/{wid}/meta").json()["workspace"]["settings"]["colors"]["people"] == {}


def test_reconciliation(client):
    wid = _ws(client, "R")
    rep = client.get(f"/api/w/{wid}/reconciliation").json()
    main = {(x["year"], x["month"]): x for x in rep["rows"]["Conta principal"]}
    oct_, nov = main[(2026, 10)]["sheet"], main[(2026, 11)]["sheet"]
    r = client.post(f"/api/w/{wid}/reconciliation", json={"items": [
        {"year": 2026, "month": 10, "real": oct_},
        {"year": 2026, "month": 11, "real": nov + 12.5, "note": "falta despesa"}]})
    assert r.status_code == 200, r.text
    rep = client.get(f"/api/w/{wid}/reconciliation").json()
    main = {(x["year"], x["month"]): x for x in rep["rows"]["Conta principal"]}
    assert main[(2026, 10)]["diff"] == 0 and main[(2026, 11)]["diff"] == 12.5 and main[(2026, 11)]["diff_change"] == 12.5
    # the sheet computes the same difference by itself
    from app.workbook_cache import workbook_grids
    from app import api as m
    values, _ = workbook_grids(m.store().file(wid))
    rows = [r for r in values["Saldos reais"][1:] if r and r[0]]
    assert [round(r[5], 2) for r in rows] == [0, 12.5]
    # the accounts too
    rep = client.get(f"/api/w/{wid}/reconciliation").json()
    tr = {(x["year"], x["month"]): x for x in rep["rows"]["Investimentos"]}
    v = tr[(2026, 6)]["sheet"]
    client.post(f"/api/w/{wid}/reconciliation", json={"items": [{"year": 2026, "month": 6, "account": "Investimentos", "real": v}]})
    values, _ = workbook_grids(m.store().file(wid))
    row = next(r for r in values["Saldos reais"][1:] if r and r[2] == "Investimentos")
    assert round(row[4], 2) == round(v, 2) and row[5] == 0
    # clearing removes the row
    client.post(f"/api/w/{wid}/reconciliation", json={"items": [{"year": 2026, "month": 11, "real": None}]})
    rep = client.get(f"/api/w/{wid}/reconciliation").json()
    assert next(x for x in rep["rows"]["Conta principal"] if (x["year"], x["month"]) == (2026, 11))["real"] is None


def test_savings_limit(client, tmp_path):
    """#216/#212: Configurações A5 is only the Disponível's limit (the overview's alert). The current format has no
    automatic transfer, so changing the limit moves no total; each change is one save and one Desfazer."""
    wid = _ws(client, "S")
    before = _totals(client, wid)
    # synthetic workbook: Configurações A5 = 6000
    assert client.get(f"/api/w/{wid}/savings-rule").json() == {"configurable": True, "limit": 6000}
    n = _backups(tmp_path, wid)
    assert client.put(f"/api/w/{wid}/savings-rule", json={"limit": 1}).status_code == 200
    assert client.get(f"/api/w/{wid}/savings-rule").json()["limit"] == 1
    assert _backups(tmp_path, wid) == n + 1
    assert _totals(client, wid) == before
    assert client.put(f"/api/w/{wid}/savings-rule", json={"limit": None}).status_code == 200
    assert client.get(f"/api/w/{wid}/savings-rule").json()["limit"] is None
    assert client.put(f"/api/w/{wid}/savings-rule", json={"limit": 0}).status_code == 422
    for _ in range(2):
        assert client.post(f"/api/w/{wid}/undo").status_code == 200
    assert client.get(f"/api/w/{wid}/savings-rule").json()["limit"] == 6000
    assert _totals(client, wid) == before


@pytest.mark.parametrize("route", ["/accounts/enable", "/savings-rule/convert"])
def test_removed_legacy_routes(client, route):
    """#212: the app no longer converts old workbooks (the migration script does), so these routes are gone, in both
    transports, and the workbook is left alone."""
    wid = _ws(client, "X")
    before = _totals(client, wid)
    r = client.post(f"/api/w/{wid}{route}", json={"account": "Poupanças"})
    assert r.status_code in (404, 405) and r.json()["code"] in ("not_found", "validation", "unknown")
    assert _totals(client, wid) == before


def _migrated(tmp_path, today, name="old.xlsx"):
    """The synthetic OLD workbook converted by the migration as of `today` (as the owner's script would)."""
    from datetime import date
    from app import formula, migration
    import shutil
    from tests.fixture_workbook import ACCOUNTS, shared_old_path

    path = tmp_path / name
    shutil.copy2(shared_old_path(), path)
    before, formula.TODAY_OVERRIDE = formula.TODAY_OVERRIDE, date(*today)
    try:
        migration.migrate(path, make_backup=False, **ACCOUNTS)
    finally:
        formula.TODAY_OVERRIDE = before
    return path


def _ws_from(client, path, name):
    with path.open("rb") as fh:
        r = client.post("/api/workspaces", data={"name": name}, files={"file": ("data.xlsx", fh)})
    assert r.status_code == 200, r.text
    return r.json()["id"]


@pytest.mark.parametrize("today", [(2027, 7, 15), (2028, 1, 1)], ids=["template-half-past", "template-past"])
def test_migrated_transfers_are_not_projected_as_reforcos(client, tmp_path, today):
    """Review of #216, now through the migration: the old transfers it keeps are reforços marked with the note, and
    the app's projection after the end of the Sumário must not repeat them as the template year's own savings. The
    synthetic template year (2027) has no reforço or juros of its own, so the projected savings stay flat (before
    the fix of #216 they grew by the transfers every projected year)."""
    wid = _ws_from(client, _migrated(tmp_path, today), "P")
    assert client.put(f"/api/w/{wid}/projection", json={"until": 2030, "income_growth": 0, "expense_growth": 0,
                                                          "return_savings": 0, "return_investments": 0}).status_code == 200
    rows = client.get(f"/api/w/{wid}/timeline").json()["rows"]
    last = next(x for x in rows if (x["year"], x["month"]) == (2027, 12))
    extra = [x for x in rows if x.get("extrapolated")]
    assert extra and {x["savings"] for x in extra} == {last["savings"]}


def _savings_gap(client, wid):
    """Per month: the Sumário's savings minus every savings account's balance (/accounts)."""
    data = client.get(f"/api/w/{wid}/accounts").json()
    names = [a["name"] for a in data["accounts"] if a["bucket"] == "Poupança"]
    by = {}
    for n in names:
        for p in data["balances"][n]:
            by[(p["year"], p["month"])] = by.get((p["year"], p["month"]), 0) + p["saldo"]
    return {(y, m): round(s - by[(y, m)], 2) for y, m, _, s, _, _ in _totals(client, wid) if s is not None}


@pytest.mark.parametrize("today", [(2026, 12, 18), (2026, 12, 31), (2027, 1, 1)])
def test_savings_accounts_add_up_to_the_summary(client, tmp_path, today):
    """#209/#212: after the migration the savings accounts hold every euro of the Sumário's «Poupança», at every
    month: the kept transfers are reforços of the savings account, the dropped ones are in no column. So the
    frontend's «Outras poupanças» (autonomy.ts reserveParts) only shows what someone typed into the Sumário by hand."""
    wid = _ws_from(client, _migrated(tmp_path, today), "G")
    assert set(_savings_gap(client, wid).values()) == {0}


def _backups(tmp_path, wid):
    return len(list((tmp_path / "ws" / wid / "backups").glob("data-*.xlsx")))


def test_a_repeated_movement_is_one_save_and_one_undo(client, tmp_path):
    """Contas › «Repetir nos meses seguintes»: a row for each month, all in one commit."""
    wid = _ws(client)
    before, n = _entries(client, wid), _backups(tmp_path, wid)
    r = _move(client, wid, 71, target="Poupanças", month=10, note="Plano mensal", until_month=12)
    assert r.status_code == 200, r.text
    new = [e for e in _entries(client, wid) if e["note"] == "Plano mensal"]
    assert [(e["month"], e["amount"], e["target"]["name"]) for e in new] == [(m, 71, "Poupanças") for m in (10, 11, 12)]
    assert len({e["row"] for e in new}) == 3
    assert _backups(tmp_path, wid) == n + 1
    assert client.post(f"/api/w/{wid}/undo").status_code == 200
    assert _entries(client, wid) == before
    assert _move(client, wid, 71, target="Poupanças", month=10, until_month=9).status_code == 400


def test_income_history_and_statement_income(client, tmp_path):
    wid = _ws(client, "I")
    h = client.get(f"/api/w/{wid}/income-history").json()
    assert "Reembolsos" in h["categories"] and h["years"] and h["items"]
    y26 = next(y for y in h["years"] if y["year"] == 2026)
    first = next(i for i in h["items"] if i["year"] == 2026 and i["amount"] > 0)
    n = _backups(tmp_path, wid)
    r = client.post(f"/api/w/{wid}/statement/apply", json={"income": {
        "add": [{"year": 2026, "month": 4, "amount": 12.5, "category": "Cashback", "note": "04/04 cashback", "merchant": "cashback card"}],
        "notes": [{"year": first["year"], "month": first["month"], "index": first["index"], "expected": first["amount"],
                   "note": "MB WAY", "category": "Reembolsos"}]}})
    assert r.status_code == 200, r.text
    assert (r.json()["income_added"], r.json()["updated"], r.json()["added"]) == (1, 1, [])
    assert _backups(tmp_path, wid) == n + 1  # add + notes: one save, one Desfazer
    h2 = client.get(f"/api/w/{wid}/income-history").json()
    y = next(y for y in h2["years"] if y["year"] == 2026)
    assert y["other_by_category"]["Cashback"] == 12.5
    assert y["other"]["received"] == pytest.approx(y26["other"]["received"] + 12.5)
    assert client.get(f"/api/w/{wid}/meta").json()["workspace"]["settings"]["income_rules"] == {"cashback card": "Cashback"}


def test_analytics(client):
    wid = _ws(client)
    a = client.get(f"/api/w/{wid}/analytics").json()
    assert a["months"] and a["categories"] and a["people"]
    first = a["months"][0]
    assert {"income", "expenses", "expenses_projected", "by_category", "by_person", "other_by_category", "net_worth"} <= set(first)
    # month series are contiguous and ordered
    idx = [m["year"] * 12 + m["month"] for m in a["months"]]
    assert idx == sorted(idx) and len(set(idx)) == len(idx)
    # a month's categories add up to its registered expenses
    for m in a["months"]:
        assert sum(m["by_category"].values()) == pytest.approx(m["expenses"], abs=0.05)
    # future months: projected ≥ registered; income is the forecast
    fut = [m for m in a["months"] if m["is_future"]]
    assert all(m["expenses_projected"] >= m["expenses"] - 0.005 and m["income"] == m["income_forecast"] for m in fut)


def test_movements_between_accounts(client):
    wid = _ws(client, "L")
    assert client.post(f"/api/w/{wid}/accounts", json={"name": "XTB", "type": "Investimento", "initial": 0}).status_code == 200
    assert client.post(f"/api/w/{wid}/accounts", json={"name": "CGD", "type": "Conta à ordem", "initial": 0}).status_code == 200
    assert _move(client, wid, 500, target="CGD", month=10).status_code == 200

    def state():
        rows = {(x["year"], x["month"]): x for x in client.get(f"/api/w/{wid}/timeline").json()["rows"]}
        acc = client.get(f"/api/w/{wid}/accounts").json()
        nov = lambda a: next(p for p in acc["balances"][a] if (p["year"], p["month"]) == (2026, 11))  # noqa: E731
        return rows[(2026, 11)]["total"], rows[(2026, 11)]["available"], nov("CGD"), nov("XTB"), acc

    t0, a0, cgd, xtb0, _ = state()
    assert cgd["saldo"] == 500
    move = lambda *a, **b: _move(client, wid, *a, month=11, **b)  # noqa: E731
    # back to the main account: money moves, the total stays
    assert move(100, "CGD", "main").status_code == 200
    t, a, cgd, _, _ = state()
    assert (round(t - t0, 2), round(a - a0, 2), cgd["saldo"], cgd["liquidacao"], cgd["reforco"]) == (0, 100, 400, -100, 0)
    # to another account: both rows, the main account does not move
    r = move(50, "CGD", "XTB")
    assert r.status_code == 200, r.text
    t, a, cgd, xtb, acc = state()
    assert (round(t - t0, 2), round(a - a0, 2), cgd["saldo"], round(xtb["saldo"] - xtb0["saldo"], 2)) == (0, 100, 350, 50)
    # spent or withdrawn directly: leaves the household
    assert move(30, "CGD", "outside").status_code == 200
    t, a, cgd, _, _ = state()
    assert (round(t - t0, 2), round(a - a0, 2), cgd["saldo"]) == (-30, 100, 320)
    # already recorded as an income: the account drops, the main account does not move here
    assert move(20, "CGD", "main", income="Receitas 26 · nov · Venda ações").status_code == 200
    t, a, cgd, _, acc = state()
    assert (round(t - t0, 2), round(a - a0, 2), cgd["saldo"]) == (-50, 100, 300)
    # a second movement into the account in the month is another entry, never added to the ones there
    assert move(10, target="CGD").status_code == 200 and move(5, target="CGD").status_code == 200
    t, a, cgd, _, acc = state()
    assert (cgd["reforco"], cgd["liquidacao"], cgd["saldo"]) == (15, -200, 315)
    assert (cgd["entradas"], cgd["saidas"]) == (15, -200)
    ours = [e for e in acc["entries"] if e["month"] == 11 and "CGD" in ((e["source"] or {}).get("name"), e["target"]["name"])]
    assert [(e["amount"], e["source"]["kind"], e["target"]["kind"], bool(e["income"])) for e in ours] == [
        (100, "account", "main", False), (50, "account", "account", False), (30, "account", "outside", False),
        (20, "account", "main", True), (10, "main", "account", False), (5, "main", "account", False)]
    # editing: the transfer becomes a withdrawal of 40 (one row left), then a transfer again
    r = move(40, "CGD", "outside", note="dinheiro", row=ours[1]["row"], expected=ours[1])
    assert r.status_code == 200, r.text
    t, a, cgd, xtb, acc = state()
    assert not any(m["kind"] == "transferencia" for m in acc["movements"])
    lev = [m for m in acc["movements"] if m["kind"] == "levantamento"]
    assert sorted(m["rendimento"] for m in lev) == [-40, -30] and any(m["note"] == "dinheiro" for m in lev)
    assert (round(t - t0, 2), round(xtb["saldo"] - xtb0["saldo"], 2)) == (-90, 0)
    cash = next(e for e in acc["entries"] if e["note"] == "dinheiro")
    assert move(50, "CGD", "XTB", row=cash["row"], expected=cash).status_code == 200
    t, a, cgd, xtb, acc = state()
    assert (round(t - t0, 2), round(xtb["saldo"] - xtb0["saldo"], 2), cgd["saldo"]) == (-50, 50, 315)
    assert move(1, "CGD", "outside", row=999, expected=cash).json()["code"] == "conflict"  # no such row
    assert _delete(client, wid, cash | {"row": 999}).json()["code"] == "conflict"
    # deleting a transfer removes both halves
    tr = next(e for e in acc["entries"] if e["target"]["name"] == "XTB")
    assert _delete(client, wid, tr).status_code == 200
    acc = client.get(f"/api/w/{wid}/accounts").json()
    assert not any(m["kind"] == "transferencia" for m in acc["movements"])
    assert sorted(m["kind"] for m in acc["movements"] if m["kind"]) == ["levantamento", "principal", "receita"]


@pytest.mark.parametrize("body, status", [
    ({"amount": 0}, 400), ({"amount": -5}, 400), ({"target": {"kind": "account", "name": "Não existe"}}, 400),
    ({"target": {"kind": "main"}}, 400), ({"target": {"kind": "outside"}}, 400), ({"target": {"kind": "account"}}, 400),
    ({"source": {"kind": "outside"}, "target": {"kind": "main"}}, 400), ({"source": {"kind": "outside"}, "target": {"kind": "outside"}}, 400),
    ({"source": {"kind": "account", "name": "Poupanças"}}, 400),
    ({"type": "rendimento", "target": {"kind": "main"}}, 400), ({"year": 2020}, 400),
    ({"month": 13}, 422), ({"target": None}, 422), ({"type": "reforco"}, 422),
])
def test_a_movement_that_makes_no_sense_is_refused(client, tmp_path, body, status):
    wid = _ws(client)
    before, n = _entries(client, wid), _backups(tmp_path, wid)
    ok = {"type": "movimento", "year": 2026, "month": 11, "amount": 5, "source": {"kind": "main"}, "target": {"kind": "account", "name": "Poupanças"}}
    r = client.post(f"/api/w/{wid}/accounts/movements", json=ok | body)
    assert r.status_code == status, r.text
    assert (_entries(client, wid), _backups(tmp_path, wid)) == (before, n)


def _goal_shown(goal: dict) -> dict:
    """What the goals screen sends to say which goal it is changing."""
    return {"when": goal["date"]} | {k: goal[k] for k in ("name", "value", "metric", "note")}


def test_update_goal_keeps_creation(client):
    wid = _ws(client, "G")
    assert client.post(f"/api/w/{wid}/goals", json={"name": "Casa", "value": 1000, "when": "2030"}).status_code == 200
    g = client.get(f"/api/w/{wid}/goals").json()["goals"][0]
    new = {"name": "Casa nova", "value": 2000, "when": "2031-06", "metric": "poupanca"}
    assert client.put(f"/api/w/{wid}/goals/{g['row']}", json=new).status_code == 422, "without what the screen showed"
    r = client.put(f"/api/w/{wid}/goals/{g['row']}", json=new | {"expected": _goal_shown(g)})
    assert r.status_code == 200, r.text
    h = client.get(f"/api/w/{wid}/goals").json()["goals"][0]
    assert (h["name"], h["value"], h["precision"], h["metric"], h["created"]) == ("Casa nova", 2000, "mes", "poupanca", g["created"])
    r = client.put(f"/api/w/{wid}/goals/99", json={"name": "x", "value": 1, "when": "2030", "expected": _goal_shown(h)})
    assert (r.status_code, r.json()["code"]) == (400, "conflict")


def test_a_goal_that_changed_since_the_screen_showed_it_is_left_alone(client, tmp_path):
    """#75, #106: another window (or a Desfazer) changed the goal, or put another one in its row. No save, no backup."""
    wid = _ws(client, "G")
    url = f"/api/w/{wid}/goals"
    client.post(url, json={"name": "Casa", "value": 1000, "when": "2030", "note": "Entrada"})
    [old] = client.get(url).json()["goals"]
    assert client.put(f"{url}/{old['row']}", json={"name": "Barco", "value": 5000, "when": "2031", "expected": _goal_shown(old)}).status_code == 200
    [now], n = client.get(url).json()["goals"], _backups(tmp_path, wid)
    for r in (client.put(f"{url}/{old['row']}", json={"name": "Casa", "value": 2000, "when": "2030", "expected": _goal_shown(old)}),
              client.post(f"{url}/{old['row']}/delete", json={"expected": _goal_shown(old)})):
        assert (r.status_code, r.json()["code"]) == (400, "conflict"), r.text
    assert (client.get(url).json()["goals"], _backups(tmp_path, wid)) == ([now], n)
    # deleted as it is now; deleting it again finds nothing, and leaves no Desfazer that changes nothing
    assert client.post(f"{url}/{now['row']}/delete", json={"expected": _goal_shown(now)}).status_code == 200
    n = _backups(tmp_path, wid)
    assert client.post(f"{url}/{now['row']}/delete", json={"expected": _goal_shown(now)}).json()["code"] == "conflict"
    assert (client.get(url).json()["goals"], _backups(tmp_path, wid)) == ([], n)


def test_projection_beyond_sheet(client):
    wid = _ws(client, "P")
    base = client.get(f"/api/w/{wid}/timeline").json()
    rows = base["rows"]
    if len(rows) < 13:
        pytest.skip("Sumário curto")
    end = rows[-1]["year"]
    assert base["projection"]["until"] is None and not any(r["extrapolated"] for r in rows)
    r = client.put(f"/api/w/{wid}/projection", json={"until": end + 10, "return_investments": 0.05})
    assert r.status_code == 200, r.text
    tl = client.get(f"/api/w/{wid}/timeline").json()
    extra = [x for x in tl["rows"] if x["extrapolated"]]
    assert len(tl["rows"]) == len(rows) + len(extra)
    assert (extra[-1]["year"], extra[-1]["month"]) == (end + 10, 12)
    assert tl["sheet_end"] == {"year": rows[-1]["year"], "month": rows[-1]["month"]}
    for x in extra:
        parts = x["savings"] + x["investments"] + x["available"] + x["other_accounts"]
        assert abs(parts - x["total"]) < 0.05
    # the sheet rows are untouched
    assert tl["rows"][: len(rows)] == [x | {"extrapolated": False} for x in rows]
    assert client.put(f"/api/w/{wid}/projection", json={"until": 2200}).status_code == 422
    assert client.put(f"/api/w/{wid}/projection", json={}).json()["until"] is None
    assert len(client.get(f"/api/w/{wid}/timeline").json()["rows"]) == len(rows)


def test_non_finite_amounts_are_rejected(client):
    wid = _ws(client, "N")
    body = '{"year": 2026, "month": 12, "category": "Farmácia", "amount": NaN}'
    r = client.post(f"/api/w/{wid}/expenses", content=body, headers={"Content-Type": "application/json"})
    assert r.status_code == 422


def test_renaming_an_account_keeps_transfer_pairs(client):
    """Regression: renaming an account left the other half's '← Old' link behind, so deleting the
    transfer removed only one row and the balance kept 100 that no longer existed."""
    wid = _ws(client, "R")
    assert client.post(f"/api/w/{wid}/accounts", json={"name": "CGD", "type": "Conta à ordem", "initial": 0}).status_code == 200
    assert _move(client, wid, 500, target="CGD", month=10).status_code == 200
    r = _move(client, wid, 100, "CGD", "Investimentos", month=11)
    assert r.status_code == 200, r.text
    assert client.put(f"/api/w/{wid}/accounts", json={"old": "Investimentos", "name": "Corretora"}).status_code == 200
    acc = client.get(f"/api/w/{wid}/accounts").json()
    pair = [m for m in acc["movements"] if m["kind"] == "transferencia"]
    assert sorted(m["link"] for m in pair) == ["← CGD", "→ Corretora"]
    moved = next(e for e in acc["entries"] if e["source"] == {"kind": "account", "name": "CGD"})
    assert moved["target"] == {"kind": "account", "name": "Corretora"}
    assert _delete(client, wid, moved).status_code == 200
    acc = client.get(f"/api/w/{wid}/accounts").json()
    assert not any(m["kind"] == "transferencia" for m in acc["movements"])


def test_undo_redo_endpoints(client):
    with XLSX.open("rb") as fh:
        ws = client.post("/api/workspaces", data={"name": "Casa"}, files={"file": ("data.xlsx", fh)}).json()
    base = f"/api/w/{ws['id']}"
    assert client.post(f"{base}/redo").status_code == 400  # nothing undone yet
    assert client.post(f"{base}/events", json={"year": 2026, "month": 12, "text": "Natal"}).status_code == 200
    assert client.post(f"{base}/undo").status_code == 200
    r = client.post(f"{base}/redo")
    assert r.status_code == 200 and r.json()["restored"].endswith(".xlsx")


def test_statement_apply_with_rules_is_one_save(client, tmp_path):
    wid = _ws(client, "R")
    n = _backups(tmp_path, wid)
    r = client.post(f"/api/w/{wid}/statement/apply", json={"items": [
        {"date": "2026-12-02", "description": "PINGO DOCE LISBOA", "amount": -12.3, "year": 2026, "month": 12,
         "category": "Supermercados"}]})
    assert r.status_code == 200, r.text
    assert _backups(tmp_path, wid) == n + 1
    assert client.get(f"/api/w/{wid}/meta").json()["workspace"]["settings"]["import_rules"]


def test_statement_apply_expenses_incomes_and_descriptions_is_one_save(client, tmp_path):
    """#327: «Adicionar N movimentos» writes the debits, the credits and the descriptions in one save, and one
    Desfazer takes all of them back."""
    wid = _ws(client, "Tudo")
    before, n = _totals(client, wid), _backups(tmp_path, wid)
    sup = next(x for x in client.get(f"/api/w/{wid}/expenses/2026").json()["rows"] if x["category"] == "Supermercados")
    old = sup["months"]["12"]["items"][0]
    r = client.post(f"/api/w/{wid}/statement/apply", json={
        "items": [{"date": "2026-12-02", "description": "PINGO DOCE LISBOA", "amount": -12.3, "year": 2026, "month": 12,
                   "category": "Supermercados"},
                  {"date": "2026-12-03", "description": "LOJA NOVA", "amount": -7, "year": 2026, "month": 12}],
        "notes": [{"year": 2026, "month": 12, "category": "Supermercados", "index": 0, "expected": old["amount"], "note": "Loja da esquina"}],
        "income": {"add": [{"year": 2026, "month": 12, "amount": 30, "note": "Transf. de Ana", "date": "2026-12-04"}]}})
    assert r.status_code == 200, r.text
    body = r.json()
    assert (len(body["added"]), body["income_added"], body["updated"], body["skipped"]) == (2, 1, 1, 0)
    assert _backups(tmp_path, wid) == n + 1
    assert _totals(client, wid) != before
    assert client.post(f"/api/w/{wid}/undo").status_code == 200
    assert _totals(client, wid) == before
    assert client.post(f"/api/w/{wid}/statement/apply", json={}).status_code == 400  # nothing chosen: nothing written


def test_statement_moves_and_salaries(client, tmp_path):
    """#335: a movement of the statement can be money moved to or from an account, or somebody's salary. It is saved
    with the rest, shows in Contas and is recognised in the next reading."""
    pytest.importorskip("fpdf")
    from tests.test_statement import PT_HEADER, _pdf

    wid = _ws(client, "Contas")
    rows = [["02-12-2026", "02-12-2026", "TRF MENSAL", "871,37", "", ""], ["03-12-2026", "03-12-2026", "LIQ PARCIAL", "", "652,11", ""],
            ["04-12-2026", "04-12-2026", "ORDENADO", "", "1.934,56", ""]]
    form = {"data": {"year": "2026", "month": "12"}, "files": {"file": ("e.pdf", _pdf(rows, PT_HEADER), "application/pdf")}}
    first = client.post(f"/api/w/{wid}/statement", **form).json()
    assert sorted(first["accounts"]) == ["Investimentos", "Poupanças"] and first["people"]["2026"] == ["Ana", "Bruno"]
    assert [t["status"] for t in first["transactions"]] == ["em_falta", "receita", "receita"]

    before, n, have = _totals(client, wid), _backups(tmp_path, wid), _entries(client, wid)
    line = lambda t: {k: t[k] for k in ("date", "description", "amount", "year", "month")}  # noqa: E731
    out, back, pay = first["transactions"]
    r = client.post(f"/api/w/{wid}/statement/apply", json={
        "moves": [line(out) | {"account": "Poupanças"}, line(back) | {"account": "Investimentos", "note": "Venda de um fundo"}],
        "salaries": [{"year": 2026, "month": 12, "person_index": 1, "amount": pay["amount"]}]})
    assert r.status_code == 200, r.text
    assert (r.json()["moves_added"], r.json()["salaries_updated"]) == (2, 1)
    assert _backups(tmp_path, wid) == n + 1
    new = [e for e in _entries(client, wid) if e not in have]
    assert {(e["amount"], e["source"]["kind"], e["target"]["kind"], e["note"]) for e in new} == {
        (871.37, "main", "account", "02/12 TRF MENSAL"), (652.11, "account", "main", "03/12 Venda de um fundo")}

    again = client.post(f"/api/w/{wid}/statement", **form).json()["transactions"]
    assert [t["status"] for t in again] == ["registada", "registada", "receita_registada"]
    entry = again[0]["match"]["entry"]
    assert entry in new  # the one the Contas page shows, ready for its own route
    assert _move(client, wid, 871.37, target="Investimentos", month=12, row=entry["row"], expected=entry, note=entry["note"]).status_code == 200
    assert client.post(f"/api/w/{wid}/undo").status_code == 200
    assert client.post(f"/api/w/{wid}/undo").status_code == 200
    assert _totals(client, wid) == before

    for bad in ({"moves": [line(out) | {"account": "Poupanças", "month": 13}]}, {"moves": [line(out)]},
                {"salaries": [{"year": 2026, "month": 12, "person_index": 0, "amount": -5}]}):
        assert client.post(f"/api/w/{wid}/statement/apply", json=bad).status_code == 422


def test_the_statement_of_another_account(client, tmp_path):
    """#344: the user says which account the statement is of. Its movements are of that account; the ones with no other
    account come from outside or go there."""
    pytest.importorskip("fpdf")
    from tests.test_statement import PT_HEADER, _pdf

    wid = _ws(client, "Contas")
    rows = [["02-12-2026", "02-12-2026", "LOJA EXEMPLO", "71,37", "", ""], ["03-12-2026", "03-12-2026", "JUROS", "", "2,11", ""],
            ["04-12-2026", "04-12-2026", "TRF MENSAL", "", "300,45", ""], ["05-12-2026", "05-12-2026", "DEPOSITO", "", "40,55", ""]]
    form = {"data": {"year": "2026", "month": "12", "account": "Poupanças"}, "files": {"file": ("e.pdf", _pdf(rows, PT_HEADER), "application/pdf")}}
    first = client.post(f"/api/w/{wid}/statement", **form).json()
    assert (first["account"], first["accounts"], first["people"]) == ("Poupanças", ["Investimentos"], {})
    assert [t["status"] for t in first["transactions"]] == ["em_falta", "receita", "receita", "receita"]
    blank = client.post(f"/api/w/{wid}/statement", **form | {"data": form["data"] | {"account": ""}}).json()
    assert blank["account"] is None  # the main account's
    unknown = client.post(f"/api/w/{wid}/statement", **form | {"data": form["data"] | {"account": "Não existe"}})
    assert (unknown.status_code, unknown.json()["code"]) == (400, "not_found")

    before, n, have = _totals(client, wid), _backups(tmp_path, wid), _entries(client, wid)
    line = lambda t: {k: t[k] for k in ("date", "description", "amount", "year", "month")}  # noqa: E731
    shop, interest, monthly, deposit = map(line, first["transactions"])
    category = next(c["category"] for c in first["categories"]["2026"] if c["section"] == "regular")
    apply = lambda **body: client.post(f"/api/w/{wid}/statement/apply", json={"account": "Poupanças"} | body)  # noqa: E731
    r = apply(items=[shop | {"category": category}],
              moves=[interest | {"kind": "rendimento"}, monthly | {"kind": "main"}, deposit | {"kind": "outside"}])
    assert r.status_code == 200, r.text
    assert (len(r.json()["added"]), r.json()["moves_added"], r.json()["rendimentos_added"]) == (1, 2, 1)
    assert _backups(tmp_path, wid) == n + 1
    new = [e for e in _entries(client, wid) if e not in have]
    assert {(e["amount"], (e["source"] or {}).get("kind"), e["target"]["kind"], e["note"]) for e in new} == {
        (71.37, "account", "main", "02/12 LOJA EXEMPLO"), (2.11, None, "account", "03/12 JUROS"),
        (300.45, "main", "account", "04/12 TRF MENSAL"), (40.55, "outside", "account", "05/12 DEPOSITO")}

    again = client.post(f"/api/w/{wid}/statement", **form).json()["transactions"]
    assert [(t["status"], t["confidence"]) for t in again] == [("registada", "alta")] * 4
    assert again[0]["match"]["category"] == category
    assert client.post(f"/api/w/{wid}/undo").status_code == 200
    assert _totals(client, wid) == before

    for bad, status in (({"moves": [deposit | {"kind": "account"}]}, 422), ({"moves": [deposit | {"kind": "main", "account": "Investimentos"}]}, 422),
                        ({"moves": [deposit | {"kind": "fora"}]}, 422), ({"moves": [deposit | {"account": "Poupanças"}]}, 400),
                        ({"salaries": [{"year": 2026, "month": 12, "person_index": 0, "amount": 5}]}, 400)):
        assert apply(**bad).status_code == status, bad


def test_statement_debit_without_a_category_can_be_categorised_later(client):
    """#327: it goes to the extraordinary category «Sem categoria» of its year, teaches no rule and suggests
    nothing; the next reading of the statement knows it is there; moving it to a category is a normal edit."""
    pytest.importorskip("fpdf")
    from tests.test_statement import PT_HEADER, _pdf

    wid = _ws(client, "Sem categoria")
    rows = [["02-12-2026", "02-12-2026", "OFICINA XPTO", "871,37", "", ""], ["03-12-2026", "03-12-2026", "OFICINA XPTO", "8,41", "", ""]]
    form = {"data": {"year": "2026", "month": "12"}, "files": {"file": ("e.pdf", _pdf(rows, PT_HEADER), "application/pdf")}}
    txs = client.post(f"/api/w/{wid}/statement", **form).json()["transactions"]
    assert [t["status"] for t in txs] == ["em_falta", "em_falta"]
    line = {k: txs[0][k] for k in ("date", "description", "amount", "year", "month")}
    for category in (None, None):  # the second one finds the category already there
        r = client.post(f"/api/w/{wid}/statement/apply", json={"items": [line | {"category": category}]})
        assert r.status_code == 200, r.text
    detail = [x for x in client.get(f"/api/w/{wid}/expenses/2026").json()["rows"] if x["category"] == "Sem categoria"]
    assert [x["section"] for x in detail] == ["temporaria"]
    items = detail[0]["months"]["12"]["items"]
    assert [(i["amount"], i["note"], i["date"]) for i in items] == [(871.37, "OFICINA XPTO", "2026-12-02")] * 2
    assert not client.get(f"/api/w/{wid}/meta").json()["workspace"]["settings"].get("import_rules")

    again = client.post(f"/api/w/{wid}/statement", **form).json()["transactions"]
    assert again[0]["status"] == "registada" and again[0]["match"]["category"] == "Sem categoria"
    assert again[1]["status"] == "em_falta" and again[1]["suggestion"] is None  # not «Sem categoria»

    m = again[0]["match"]
    r = client.post(f"/api/w/{wid}/expenses/item", json={
        "year": 2026, "month": 12, "section": "temporaria", "category": "Sem categoria", "index": m["index"],
        "expected": m["amount"], "to_category": "Supermercados", "to_section": "regular"})
    assert r.status_code == 200, r.text
    last = client.post(f"/api/w/{wid}/statement", **form).json()["transactions"]
    assert last[0]["status"] == "registada" and last[0]["match"]["category"] == "Supermercados"
    assert last[1]["suggestion"]["category"] == "Supermercados"  # now the earlier note does suggest it


def test_salary_api_is_net_only(client):
    """ADR-0009 (#225): no salary mode and no IRS routes; a salary is the net amount."""
    wid = _ws(client, "V")
    assert "salary_mode" not in client.get(f"/api/w/{wid}/meta").json()
    for path in ("/api/irs/tables", f"/api/w/{wid}/irs/situation", f"/api/w/{wid}/irs/check"):
        assert client.get(path).status_code == 404
    assert client.put(f"/api/w/{wid}/salary-mode", json={"mode": "liquido"}).status_code == 404
    gross_only = {"year": 2026, "month": 11, "person_index": 0, "mode": "bruto", "gross": 3000}
    assert client.post(f"/api/w/{wid}/income/salary", json=gross_only).status_code == 422  # no net amount
    r = client.post(f"/api/w/{wid}/income/salary", json={"year": 2026, "month": 11, "person_index": 0, "net": 2000})
    assert r.status_code == 200, r.text
    slip = next(s for s in client.get(f"/api/w/{wid}/income/2026").json()["payslips"] if s["month"] == 11)
    assert slip["liquido"] == 2000 and "base" not in slip and "retencao_irs" not in slip


@pytest.mark.skipif("fastapi" not in TRANSPORTS, reason="needs the FastAPI harness to compare against")
def test_error_answers_are_identical_on_both_transports(tmp_path, monkeypatch):
    """Status and body, byte for byte, for the failure paths the frontend maps to error codes."""
    from fastapi.testclient import TestClient
    from app import api, main

    def answers(name):
        monkeypatch.setenv("WORKSPACES_DIR", str(tmp_path / name))
        monkeypatch.setenv("SEED_XLSX", "")
        api.store.cache_clear()
        c = RouterClient(api.router) if name == "router" else TestClient(main.app)
        with XLSX.open("rb") as fh:
            wid = c.post("/api/workspaces", data={"name": "Casa"}, files={"file": ("data.xlsx", fh)}).json()["id"]
        w = f"/api/w/{wid}"
        calls = [
            ("get", "/api/w/nao-existe/meta", {}),                                   # 404 unknown workspace
            ("get", f"{w}/summary/1999", {}),                                        # 404 no data for year
            ("get", f"{w}/summary/abc", {}),                                         # 422 path not an int
            ("get", f"{w}/summary/\u0665", {}),                                      # 422 a non-ASCII digit
            ("get", f"{w}/summary/1999.0", {}),                                      # lax int, then 404
            ("post", f"{w}/expenses", {"json": {"year": 2026}}),                     # 422 missing fields
            ("post", f"{w}/expenses", {"json": {"year": 2026, "month": 13, "category": "X", "amount": 1}}),  # 422 range
            ("post", f"{w}/expenses", {"json": {"year": 2026, "month": 1, "category": "Farmácia", "amount": 0}}),  # 400 OpError
            ("post", f"{w}/redo", {}),                                               # 400 nothing to redo
            ("post", f"{w}/income/salary", {"json": {"year": 2026, "month": 1, "person_index": 0, "net": 1, "scope": "outro"}}),  # 422 literal
            ("get", f"{w}/nao-existe", {}),                                          # 404 no route
            ("delete", f"{w}/meta", {}),                                             # 405 wrong method
        ]
        calls += [
            ("post", f"{w}/expenses", {"json": {"year": 2026, "month": 1, "category": "Não existe", "amount": 1}}),  # 400 not_found
            ("post", f"{w}/expenses", {"json": {"year": 1999, "month": 1, "category": "Farmácia", "amount": 1}}),  # 400 year_missing
            ("patch", "/api/workspaces/nao-existe", {"json": {"name": "X"}}),          # 400 not_found
            ("post", "/api/workspaces", {"data": {"name": "Mau"}, "files": {"file": ("x.txt", b"x")}}),  # 400 file_invalid
            ("post", f"{w}/statement", {"data": {"year": "2026"}, "files": {"file": ("x.pdf", b"not a pdf")}}),  # 400 validation
            ("post", f"{w}/statement", {"files": {"file": ("x.pdf", b"%PDF-")}}),  # 422 no year
            ("post", f"{w}/statement", {"data": {"year": "2026", "month": "13"}, "files": {"file": ("x.pdf", b"%PDF-")}}),  # 422 month
        ]
        return [(m, p.replace(wid, "WID"), (r := getattr(c, m)(p, **kw)).status_code, r.json()) for m, p, kw in calls]

    fast, routed = answers("fastapi"), answers("router")
    for a, b in zip(fast, routed):
        assert a == b, f"{a[0].upper()} {a[1]}: FastAPI {a[2:]} vs router {b[2:]}"
    # every error body carries a stable code (docs/design/mensagens.md §3)
    assert [(status, body["code"]) for _, _, status, body in routed] == [
        (404, "not_found"), (404, "not_found"), (422, "validation"), (422, "validation"), (404, "not_found"),
        (422, "validation"), (422, "validation"), (400, "validation"), (400, "nothing_to_undo"),
        (422, "validation"), (404, "not_found"), (405, "unknown"),
        (400, "not_found"), (400, "year_missing"), (400, "not_found"), (400, "file_invalid"), (400, "validation"),
        (422, "validation"), (422, "validation"),
    ]
    assert all(set(body) == {"detail", "code"} for *_, body in routed)


def test_every_error_code_in_the_engine_is_in_the_catalogue():
    """Codes are a contract with the frontend: a typo must not reach it as "unknown"."""
    import re
    from app.router import ERROR_CODES
    app_dir = Path(__file__).resolve().parents[1] / "app"
    used = set()
    for src in app_dir.glob("*.py"):
        text = src.read_text(encoding="utf-8")
        used |= set(re.findall(r'(?:OpError|_err|WorkspaceError|StatementError|FolderError|ApiError)\((?:[^()]|\([^()]*\))*?,\s*"([a-z_]+)"\)', text))
        used |= set(re.findall(r'error_body\(\d+, [^,]+, "([a-z_]+)"\)', text))
    assert {"conflict", "nothing_to_undo", "year_missing", "pdf_protected", "engine_crash"} <= used
    assert used <= ERROR_CODES, used - ERROR_CODES


def test_error_body_falls_back_to_unknown_for_codes_outside_the_catalogue():
    from app.router import error_body
    assert error_body(400, "x", "typo_code") == {"detail": "x", "code": "unknown"}
    assert error_body(418, "x") == {"detail": "x", "code": "unknown"}


def test_worker_entry_point_round_trips_json_files_and_crashes(tmp_path, monkeypatch, capsys):
    """app/worker_api.handle is what the browser's worker calls: JSON text in and out, bytes
    for files, and a crash answered with engine_crash and no values in the log."""
    import json
    from app import api, worker_api

    monkeypatch.setenv("WORKSPACES_DIR", str(tmp_path / "ws"))
    monkeypatch.setenv("SEED_XLSX", "")
    api.store.cache_clear()
    created = worker_api.handle("POST", "/api/workspaces", fields={"name": "Casa"},
                                files={"file": {"name": "data.xlsx", "type": "", "bytes": XLSX.read_bytes()}})
    assert created["status"] == 200, created
    wid = json.loads(created["body"])["id"]
    added = worker_api.handle("POST", f"/api/w/{wid}/expenses",
                              body=json.dumps({"year": 2026, "month": 12, "category": "Farmácia", "amount": 12.5}))
    assert added["status"] == 200, added
    down = worker_api.handle("GET", f"/api/workspaces/{wid}/file")
    assert down["status"] == 200 and down["file"]["name"] == "Casa.xlsx" and down["file"]["bytes"][:2] == b"PK"

    bad = worker_api.handle("POST", f"/api/w/{wid}/expenses", body="{not json")
    assert bad["status"] == 422 and json.loads(bad["body"])["detail"][0]["type"] == "json_invalid"

    secret = "".join(["12", "34,56"])  # built at runtime: tracebacks show source lines, never messages

    def boom(ws_id):
        raise RuntimeError(f"segredo {secret}")
    monkeypatch.setattr(api.router.match("GET", f"/api/w/{wid}/goals")[0], "func", boom)
    crash = worker_api.handle("GET", f"/api/w/{wid}/goals")
    assert crash["status"] == 500 and json.loads(crash["body"])["code"] == "engine_crash"
    assert "1234,56" not in capsys.readouterr().err


def test_item_dates_through_the_api(client):
    """#189: items carry `date` apart from `note`; an edit without "date" keeps it, null clears it;
    a move outside the date's window clears it and says so."""
    wid = _ws(client, "Datas")
    sup = lambda m: next(x for x in client.get(f"/api/w/{wid}/expenses/2026").json()["rows"]  # noqa: E731
                         if x["category"] == "Supermercados")["months"][str(m)]["items"]
    r = client.post(f"/api/w/{wid}/expenses", json={"year": 2026, "month": 11, "category": "Supermercados",
                                                     "amount": 3.2, "note": "Pão", "date": "2026-11-14"})
    assert r.status_code == 200, r.text
    i = len(sup(11)) - 1
    assert {k: sup(11)[i][k] for k in ("note", "date")} == {"note": "Pão", "date": "2026-11-14"}
    edit = {"year": 2026, "month": 11, "section": "regular", "category": "Supermercados", "index": i, "expected": 3.2}
    assert client.post(f"/api/w/{wid}/expenses/item", json=edit | {"note": "Pão de forma"}).status_code == 200
    assert sup(11)[i]["date"] == "2026-11-14"
    assert client.post(f"/api/w/{wid}/expenses/item", json=edit | {"date": None}).status_code == 200
    assert sup(11)[i]["date"] is None
    assert client.post(f"/api/w/{wid}/expenses/item", json=edit | {"date": "2026-11-15"}).status_code == 200
    bad = client.post(f"/api/w/{wid}/expenses/item", json=edit | {"date": "2026-01-15"})
    assert bad.status_code == 400 and bad.json()["code"] == "validation"
    moved = client.post(f"/api/w/{wid}/expenses/item", json=edit | {"to_month": 2})
    assert moved.status_code == 200 and moved.json()["date_cleared"] is True and moved.json()["warnings"] == ["date_cleared"]
    assert sup(2)[-1]["date"] is None and sup(2)[-1]["note"] == "Pão de forma"

    r = client.post(f"/api/w/{wid}/income/other", json={"year": 2026, "month": 11, "amount": 15, "note": "MB WAY",
                                                         "category": "Reembolsos", "date": "2026-11-02"})
    assert r.status_code == 200, r.text
    month = next(h for h in client.get(f"/api/w/{wid}/income/2026").json()["household"] if h["month"] == 11)
    it = month["items"][-1]
    assert {k: it[k] for k in ("category", "description", "date")} == {"category": "Reembolsos", "description": "MB WAY", "date": "2026-11-02"}
    oi = {"year": 2026, "month": 11, "index": it["index"], "expected": 15}
    assert client.post(f"/api/w/{wid}/income/other/item", json=oi | {"note": "MB WAY Ana"}).status_code == 200
    month = next(h for h in client.get(f"/api/w/{wid}/income/2026").json()["household"] if h["month"] == 11)
    assert month["items"][-1]["date"] == "2026-11-02"


def test_an_income_becomes_a_movement_or_a_salary(client, tmp_path):
    """#348: the same route in FastAPI and the router; one save and one Desfazer."""
    wid = _ws(client)
    url, detail = f"/api/w/{wid}/income/other/convert", lambda: client.get(f"/api/w/{wid}/income/2026").json()
    month = lambda: next(h for h in detail()["household"] if h["month"] == 11)["items"]  # noqa: E731
    new = {"year": 2026, "month": 11, "amount": 40.55, "note": "TRF MENSAL", "date": "2026-11-12"}
    assert client.post(f"/api/w/{wid}/income/other", json=new).status_code == 200
    at = {"year": 2026, "month": 11, "index": month()[-1]["index"], "expected": 40.55}
    was, have, n = month(), _entries(client, wid), _backups(tmp_path, wid)

    r = client.post(url, json=at | {"account": "Poupanças"})
    assert r.status_code == 200 and r.json()["backup"], r.text
    (e,) = [e for e in _entries(client, wid) if e not in have]
    assert (e["source"]["name"], e["target"]["kind"], e["amount"], e["note"]) == ("Poupanças", "main", 40.55, "12/11 TRF MENSAL")
    assert len(month()) == len(was) - 1 and _backups(tmp_path, wid) == n + 1
    assert client.post(f"/api/w/{wid}/undo").status_code == 200
    assert month() == was and _entries(client, wid) == have

    assert client.post(url, json=at | {"person_index": 1}).status_code == 200
    paid = next(p for p in detail()["payslips"] if p["month"] == 11 and p["person"] == detail()["people"][1])
    assert (paid["liquido"], paid["recebido"]) == (40.55, True)

    gone = client.post(url, json=at | {"person_index": 1})  # the same request again: the income is not there any more
    assert (gone.status_code, gone.json()["code"]) == (400, "conflict")
    for bad in ({}, {"account": ""}, {"account": "Poupanças", "person_index": 0}, {"person_index": -1}, {"account": "Poupanças", "note": "x" * 121}):
        assert client.post(url, json=at | bad).status_code == 422, bad


def test_emergency_fund_flow(client):
    """#182: get, set, edit, remove and Desfazer through the same route in FastAPI and the router; the
    account source follows a rename and is «missing» after a delete; errors never echo values."""
    wid = _ws(client)
    url = f"/api/w/{wid}/emergency-fund"
    assert client.get(url).json() == {"fund": None, "missing": False}
    r = client.put(url, json={"target": {"kind": "months", "value": 6}, "source": {"kind": "savings"}})
    assert r.status_code == 200, r.text
    assert r.json()["fund"] == {"target": {"kind": "months", "value": 6}, "source": {"kind": "savings"}} and r.json()["backup"]
    assert client.get(f"/api/w/{wid}/meta").json()["workspace"]["settings"]["emergency_fund"]["source"] == {"kind": "savings"}
    # validation: the code from the catalogue, never the value in the detail
    for body in ({"target": {"kind": "months", "value": 61}, "source": {"kind": "savings"}},
                 {"target": {"kind": "months", "value": 2.5}, "source": {"kind": "savings"}}):
        r = client.put(url, json=body)
        assert r.status_code == 400 and r.json()["code"] == "validation"
        assert str(body["target"]["value"]) not in r.json()["detail"]
    for body in ({"target": {"kind": "amount", "value": -1}, "source": {"kind": "savings"}},
                 {"target": {"kind": "amount", "value": 9876.5}, "source": {"kind": "bank"}},
                 {"target": {"kind": "weeks", "value": 3}, "source": {"kind": "savings"}}):
        r = client.put(url, json=body)
        assert r.status_code == 422 and r.json()["code"] == "validation" and "9876" not in r.text
    r = client.put(url, json={"target": {"kind": "amount", "value": 100}, "source": {"kind": "account", "name": "Conta que não existe"}})
    assert r.status_code == 400 and r.json()["code"] == "not_found"
    # an account source, renamed and then deleted
    r = client.put(url, json={"target": {"kind": "amount", "value": 9000}, "source": {"kind": "account", "name": "Investimentos"}})
    assert r.status_code == 200, r.text
    assert client.put(f"/api/w/{wid}/accounts", json={"old": "Investimentos", "name": "Corretora"}).status_code == 200
    assert client.get(url).json() == {"fund": {"target": {"kind": "amount", "value": 9000.0}, "source": {"kind": "account", "name": "Corretora"}}, "missing": False}
    assert client.post(f"/api/w/{wid}/accounts/delete", json={"name": "Corretora"}).status_code == 200
    assert client.get(url).json()["missing"] is True
    client.post(f"/api/w/{wid}/undo")
    assert client.get(url).json()["missing"] is False
    # remove, then Desfazer brings it back
    r = client.delete(url)
    assert r.status_code == 200 and r.json()["fund"] is None
    assert client.delete(url).json()["code"] == "not_found"
    client.post(f"/api/w/{wid}/undo")
    assert client.get(url).json()["fund"]["source"] == {"kind": "account", "name": "Corretora"}


# ------------------------------------------------------------------ one workbook format (ADR-0007, #212)

def _with_version(tmp_path, value, name="v.xlsx"):
    """A copy of the synthetic workbook whose '_app' says template_version = value."""
    import json
    from app import app_settings
    from app import workbook_ops as ops

    path = tmp_path / name
    import shutil
    shutil.copy2(XLSX, path)

    def edit(doc, ctx):
        r = next(r for r in range(2, ctx.max_row(app_settings.SHEET) + 1)
                 if ctx.label(app_settings.SHEET, r) == app_settings.VERSION_KEY)
        doc.set_value(app_settings.SHEET, f"B{r}", json.dumps(value))
        return {}
    ops._commit(path, edit, make_backup=False)
    return path


def test_an_old_or_newer_workbook_is_refused_on_upload(client, tmp_path):
    from app import app_settings
    from tests.fixture_workbook import shared_old_path

    cases = [(shared_old_path(), "file_old_format"),
             (_with_version(tmp_path, app_settings.TEMPLATE_VERSION + 1), "file_newer_format"),
             (_with_version(tmp_path, 1, "v1.xlsx"), "file_old_format"),  # before #230: re-run the script
             (_with_version(tmp_path, "x", "x.xlsx"), "file_old_format"), (_with_version(tmp_path, 0, "z.xlsx"), "file_old_format")]
    for path, code in cases:
        with path.open("rb") as fh:
            r = client.post("/api/workspaces", data={"name": code + path.name}, files={"file": ("data.xlsx", fh)})
        assert r.status_code == 400 and r.json()["code"] == code, (path.name, r.text)
    assert "formato antigo" in r.json()["detail"]
    assert client.get("/api/workspaces").json()["workspaces"] == []


def test_a_workbook_damaged_inside_is_refused_on_upload(client, tmp_path):
    """#74: a part the checks do not read (a chart) would only show up at the first save, which copies every part."""
    import shutil
    from tests.fixture_workbook import spoil

    wid = _ws(client)
    path = tmp_path / "mau.xlsx"
    shutil.copy2(XLSX, path)
    spoil(path, "xl/charts/chart1.xml")
    before = (tmp_path / "ws" / wid / "data.xlsx").read_bytes()
    for call in (lambda fh: client.put(f"/api/workspaces/{wid}/file", files={"file": ("data.xlsx", fh)}),
                 lambda fh: client.post("/api/workspaces", data={"name": "Mau"}, files={"file": ("data.xlsx", fh)})):
        with path.open("rb") as fh:
            r = call(fh)
        assert (r.status_code, r.json()["code"]) == (400, "file_invalid"), r.text
    assert (tmp_path / "ws" / wid / "data.xlsx").read_bytes() == before
    assert len(client.get("/api/workspaces").json()["workspaces"]) == 1


def test_a_refused_save_and_a_damaged_file_say_so(client, tmp_path, monkeypatch):
    """#74: with their own codes and texts (mensagens.md §3), not as an engine crash. Nothing is written."""
    from tests.fixture_workbook import lose_bytes_on_save, spoil

    wid = _ws(client)
    path, body = tmp_path / "ws" / wid / "data.xlsx", {"year": 2026, "month": 11, "text": "Obras"}
    before, n = path.read_bytes(), _backups(tmp_path, wid)
    with monkeypatch.context() as m:
        lose_bytes_on_save(m)
        r = client.post(f"/api/w/{wid}/events", json=body)
    assert (r.status_code, r.json()["code"]) == (400, "write_refused"), r.text
    assert "Nada foi alterado" in r.json()["detail"]
    assert (path.read_bytes(), _backups(tmp_path, wid)) == (before, n)

    spoil(path, "xl/charts/chart1.xml")  # already in the app: its pages open, and every save copies every part
    before = path.read_bytes()
    r = client.post(f"/api/w/{wid}/events", json=body)
    assert (r.status_code, r.json()["code"]) == (400, "file_damaged"), r.text
    assert (path.read_bytes(), _backups(tmp_path, wid)) == (before, n)


def test_a_workbook_already_in_the_app_in_an_old_format_is_refused(client, tmp_path):
    """The owner's workbook already in the app has no version: it is not grandfathered. Every read and write answers
    file_old_format (the app never converts); only the download of the file still works."""
    import shutil
    from tests.fixture_workbook import shared_old_path

    wid = _ws(client, "Antigo")
    path = tmp_path / "ws" / wid / "data.xlsx"
    shutil.copy2(shared_old_path(), path)
    raw = path.read_bytes()
    for method, url, body in (("get", "meta", None), ("get", "timeline", None), ("get", "accounts", None),
                              ("get", "savings-rule", None),
                              ("post", "expenses", {"year": 2026, "month": 12, "category": "Farmácia", "amount": 1})):
        r = getattr(client, method)(f"/api/w/{wid}/{url}", **({"json": body} if body else {}))
        assert r.status_code == 400 and r.json()["code"] == "file_old_format", (url, r.text)
        assert r.json()["detail"].startswith("Este ficheiro está num formato antigo")
    assert client.get(f"/api/workspaces/{wid}/file").status_code == 200
    assert path.read_bytes() == raw and not (path.parent / "backups").exists()


@pytest.mark.parametrize("old", ["v0", "v1"])
def test_undo_never_restores_an_old_format_copy(client, tmp_path, old):
    """After the conversion, the backups/ of the folder may still hold copies of the old file: Desfazer refuses to
    swap one in (the app could not open it afterwards) and changes nothing."""
    import shutil
    from tests.fixture_workbook import shared_old_path

    wid = _ws(client, "B")
    assert client.post(f"/api/w/{wid}/events", json={"year": 2026, "month": 12, "text": "Natal"}).status_code == 200
    backups = sorted((tmp_path / "ws" / wid / "backups").glob("data-*.xlsx"))
    if old == "v0":
        shutil.copy2(shared_old_path(), backups[-1])  # the newest copy is from before the conversion
    else:  # a copy of format 1, from before #230 (TEMPLATE_VERSION 2)
        shutil.copy2(_with_version(tmp_path, 1, "v1.xlsx"), backups[-1])
    path = tmp_path / "ws" / wid / "data.xlsx"
    raw = path.read_bytes()
    r = client.post(f"/api/w/{wid}/undo")
    assert r.status_code == 400 and r.json()["code"] == "file_old_format"
    assert path.read_bytes() == raw and backups[-1].exists()


def test_replace_an_unreadable_cell_with_its_value(client):
    """#229 (S4 of ADR-0008): cell_not_editable names where, never the formula; the new call turns the
    value into one expense, and a stale screen gets `conflict`."""
    from app import api
    from tests.test_unreadable_cell import CAT, MONTH, YEAR, make_unreadable

    wid = _ws(client, "Ilegível")
    make_unreadable(api.store().file(wid))
    sup = lambda: next(x for x in client.get(f"/api/w/{wid}/expenses/{YEAR}").json()["rows"]  # noqa: E731
                       if x["category"] == CAT)["months"][str(MONTH)]
    assert sup()["items"] is None
    refused = client.post(f"/api/w/{wid}/expenses", json={"year": YEAR, "month": MONTH, "category": CAT, "amount": 1})
    assert refused.status_code == 400 and refused.json()["code"] == "cell_not_editable"
    assert "ROUND" not in refused.json()["detail"]
    body = {"year": YEAR, "month": MONTH, "section": "regular", "category": CAT}
    stale = client.post(f"/api/w/{wid}/expenses/cell/replace-with-value", json=body | {"expected": 1})
    assert stale.status_code == 400 and stale.json()["code"] == "conflict"
    r = client.post(f"/api/w/{wid}/expenses/cell/replace-with-value", json=body | {"expected": sup()["amount"]})
    assert r.status_code == 200, r.text
    assert [i["note"] for i in sup()["items"]] == [None]


def test_years_still_to_come_are_shown_and_the_first_write_creates_them(client):
    """P0-2 (#49): the meta lists the years up to this year + the horizon; a write into one creates it; a
    lower horizon hides the file's later years without deleting them."""
    from datetime import date

    from app import formula
    with XLSX.open("rb") as fh:
        ws = client.post("/api/workspaces", data={"name": "Anos"}, files={"file": ("data.xlsx", fh)}).json()
    formula.TODAY_OVERRIDE = date(2028, 1, 1)
    try:
        meta = client.get(f"/api/w/{ws['id']}/meta").json()
        assert meta["years"] == list(range(2025, 2039)) and meta["year_horizon"] == 10 and meta["hidden_years"] == []
        r = client.post(f"/api/w/{ws['id']}/expenses", json={"year": 2029, "month": 2, "category": "Farmácia", "amount": 4})
        assert r.status_code == 200, r.text
        rows = client.get(f"/api/w/{ws['id']}/expenses/2029").json()["rows"]
        assert next(r for r in rows if r["category"] == "Farmácia")["months"]["2"]["amount"] == 4
        # a year still to come reads like the year its first write creates, and reading writes nothing
        from app import api
        store_file = api.store().file(ws["id"])
        before = store_file.read_bytes()
        empty = client.get(f"/api/w/{ws['id']}/expenses/2031").json()
        assert [r["category"] for r in empty["rows"]] == [r["category"] for r in rows if r["section"] == "regular"]
        assert all(r["total"] == 0 for r in empty["rows"])
        inc = client.get(f"/api/w/{ws['id']}/income/2031")
        assert inc.status_code == 200, inc.text
        assert client.get(f"/api/w/{ws['id']}/summary/2031").status_code == 200
        assert client.get(f"/api/w/{ws['id']}/expenses/2039").status_code == 404  # after the horizon
        assert store_file.read_bytes() == before
        bad = client.post(f"/api/w/{ws['id']}/expenses", json={"year": 2039, "month": 1, "category": "Farmácia", "amount": 4})
        assert bad.status_code == 400 and bad.json()["code"] == "year_missing"
        assert client.put(f"/api/w/{ws['id']}/year-horizon", json={"years": 0}).status_code == 200
        meta = client.get(f"/api/w/{ws['id']}/meta").json()
        assert meta["years"] == [2025, 2026, 2027, 2028] and meta["hidden_years"] == [2029]
        assert meta["year_horizon"] == 0
        assert client.put(f"/api/w/{ws['id']}/year-horizon", json={"years": 51}).status_code == 422
    finally:
        formula.TODAY_OVERRIDE = None


def test_error_body_carries_the_params_of_a_user_error_only_when_it_has_them():
    """#276: the engine says the field and the rule, the app words the message (mensagens.md)."""
    from app import workbook_ops as ops
    from app.router import error_body, user_error_body
    assert error_body(400, "x", "validation") == {"detail": "x", "code": "validation"}
    assert error_body(400, "x", "conflict", {"field": "people.1.name", "rule": "duplicate"}) == {
        "detail": "x", "code": "conflict", "params": {"field": "people.1.name", "rule": "duplicate"}}
    assert user_error_body(ops.OpError("x")) == {"detail": "x", "code": "validation"}
    assert user_error_body(ops.OpError("x", "conflict", params={"field": "household", "rule": "required"})) == {
        "detail": "x", "code": "conflict", "params": {"field": "household", "rule": "required"}}


def test_meta_says_the_household_name(client):
    """#276 (owner, 2026-12-24): the household's name is shown in the folder indicator; None when the file has none."""
    from app import api, app_settings
    with XLSX.open("rb") as fh:
        wid = client.post("/api/workspaces", data={"name": "Casa"}, files={"file": ("data.xlsx", fh)}).json()["id"]
    assert client.get(f"/api/w/{wid}/meta").json()["household"] is None
    app_settings.write(api.store().file(wid), household="Casa do Teste")
    assert client.get(f"/api/w/{wid}/meta").json()["household"] == "Casa do Teste"
