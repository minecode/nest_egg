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


def test_irs_simulate(client):
    r = client.post("/api/irs/simulate", json={"gross": 3150, "year": 2026, "month": 1, "situacao": "nao_casado", "duodecimos": True})
    assert r.json()["table"] == "I" and r.json()["retencao"] == 840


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
    r = client.post(f"/api/w/{wid}/statement/notes", json={"items": [item]})
    assert r.status_code == 200 and r.json()["updated"] == 1, r.text
    assert _totals(client, wid) == before  # a note never changes a value
    again = client.post(f"/api/w/{wid}/statement", data=dec, files={"file": ("e.pdf", pdf, "application/pdf")}).json()["transactions"][0]
    assert again["confidence"] == "alta" and "note_suggestion" not in again
    stale = client.post(f"/api/w/{wid}/statement/notes", json={"items": [item | {"expected": 1.23}]}).json()
    assert stale["updated"] == 0 and stale["skipped"]


def _ws(client, name="T"):
    with XLSX.open("rb") as fh:
        return client.post("/api/workspaces", data={"name": name}, files={"file": ("data.xlsx", fh)}).json()["id"]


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


def test_accounts_flow(client):
    wid = _ws(client)
    before = _totals(client, wid)
    assert client.get(f"/api/w/{wid}/accounts").json()["enabled"] is False
    r = client.post(f"/api/w/{wid}/accounts/enable")
    assert r.status_code == 200, r.text
    assert _totals(client, wid) == before  # migration keeps every Sumário number
    data = client.get(f"/api/w/{wid}/accounts").json()
    names = [a["name"] for a in data["accounts"]]
    assert {"Trade Republic", "Scrambleup", "Revolut", "XTB"} <= set(names)
    assert data["movements"] and data["balances"]["Trade Republic"]
    # a new current account aggregates into "Outras contas"
    assert client.post(f"/api/w/{wid}/accounts", json={"name": "CGD", "type": "Conta à ordem", "initial": 0}).status_code == 200
    r = client.post(f"/api/w/{wid}/accounts/movements", json={"year": 2026, "month": 11, "account": "CGD", "reforco": 100})
    assert r.status_code == 200, r.text
    rows = {(x["year"], x["month"]): x for x in client.get(f"/api/w/{wid}/timeline").json()["rows"]}
    old = {(y, m): (t, a) for y, m, t, s, i, a in before}
    assert rows[(2026, 11)]["other_accounts"] == 100
    assert round(rows[(2026, 11)]["available"] - old[(2026, 11)][1], 2) == -100
    assert rows[(2026, 11)]["total"] == old[(2026, 11)][0]  # money moved, not created
    r = client.post(f"/api/w/{wid}/accounts/movements/batch", json={"items": [
        {"year": 2026, "month": 11, "account": "CGD", "reforco": 150},
        {"year": 2026, "month": 12, "account": "CGD", "reforco": 10, "rendimento": 1},
        {"year": 2026, "month": 12, "account": "XTB", "reforco": 0, "rendimento": 5}]})
    assert r.status_code == 200, r.text
    bal = client.get(f"/api/w/{wid}/accounts").json()["balances"]["CGD"]
    assert [p["saldo"] for p in bal if (p["year"], p["month"]) in ((2026, 11), (2026, 12))] == [150, 161]
    rows = {(x["year"], x["month"]): x for x in client.get(f"/api/w/{wid}/timeline").json()["rows"]}
    assert rows[(2026, 12)]["total"] == round(old[(2026, 12)][0] + 6, 2)  # only income adds money
    client.post(f"/api/w/{wid}/accounts/movements", json={"year": 2026, "month": 12, "account": "XTB", "rendimento": 0})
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


def test_irs_custom_period(client):
    wid = _ws(client, "I")
    base = client.post("/api/irs/simulate", json={"gross": 3150, "year": 2026, "month": 9, "table": "I", "ws": wid}).json()
    r = client.post(f"/api/w/{wid}/irs/periods", json={"name": "Ajuste set", "effective_from": "2026-09-01",
                                                      "copy_from": "2026", "factor": 0.5})
    assert r.status_code == 200, r.text
    pid = r.json()["id"]
    adj = client.post("/api/irs/simulate", json={"gross": 3150, "year": 2026, "month": 9, "table": "I", "ws": wid}).json()
    aug = client.post("/api/irs/simulate", json={"gross": 3150, "year": 2026, "month": 8, "table": "I", "ws": wid}).json()
    assert adj["period"] == pid and abs(adj["retencao"] - base["retencao"] / 2) <= 1
    assert aug["retencao"] == base["retencao"]
    assert client.delete(f"/api/w/{wid}/irs/periods/{pid}").json() == {"ok": True}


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
    # accounts too, once enabled
    client.post(f"/api/w/{wid}/accounts/enable")
    rep = client.get(f"/api/w/{wid}/reconciliation").json()
    tr = {(x["year"], x["month"]): x for x in rep["rows"]["Trade Republic"]}
    v = tr[(2026, 6)]["sheet"]
    client.post(f"/api/w/{wid}/reconciliation", json={"items": [{"year": 2026, "month": 6, "account": "Trade Republic", "real": v}]})
    values, _ = workbook_grids(m.store().file(wid))
    row = next(r for r in values["Saldos reais"][1:] if r and r[2] == "Trade Republic")
    assert round(row[4], 2) == round(v, 2) and row[5] == 0
    # clearing removes the row
    client.post(f"/api/w/{wid}/reconciliation", json={"items": [{"year": 2026, "month": 11, "real": None}]})
    rep = client.get(f"/api/w/{wid}/reconciliation").json()
    assert next(x for x in rep["rows"]["Conta principal"] if (x["year"], x["month"]) == (2026, 11))["real"] is None


def _past(rows, cut):
    return [x for x in rows if (x[0], x[1]) < cut]


@pytest.mark.parametrize("with_accounts", [True, False], ids=["accounts", "no-accounts"])
def test_savings_rule_convert(client, tmp_path, with_accounts):
    """#216: the old automatic transfer becomes the Disponível's limit. One confirmed action keeps the transfers of the
    months before the current one (as movements of the chosen savings account, or frozen in the formula without the
    accounts sheet), drops the current month's and every later one, and is one backup and one Desfazer."""
    from datetime import date
    from app import formula
    formula.TODAY_OVERRIDE = date(2026, 12, 3)
    try:
        wid = _ws(client, "S")
        if with_accounts:
            client.post(f"/api/w/{wid}/accounts/enable")
        before = _totals(client, wid)
        rule = client.get(f"/api/w/{wid}/savings-rule").json()
        # synthetic workbook: Configurações A5 = 6000 (the limit), B5 = 300 (the old transfer)
        assert rule["legacy"] and rule["limit"] == 6000 and rule["configurable"]
        assert rule["from"] == {"year": 2026, "month": 12}
        past = [(t["year"], t["month"]) for t in rule["past_transfers"]]
        assert past and all(ym < (2026, 12) for ym in past) and rule["dropped_count"] > 0
        # the limit cannot change while the old rule reads it: it would rewrite past transfers
        r = client.put(f"/api/w/{wid}/savings-rule", json={"limit": 5000})
        assert r.status_code == 400 and r.json()["code"] == "conflict"
        assert _totals(client, wid) == before
        n = _backups(tmp_path, wid)
        if with_accounts:
            bad = client.post(f"/api/w/{wid}/savings-rule/convert", json={"account": None})
            assert bad.status_code == 400 and bad.json()["code"] == "validation"
            acc_before = client.get(f"/api/w/{wid}/accounts").json()["balances"]["Poupança"]
        r = client.post(f"/api/w/{wid}/savings-rule/convert", json={"account": "Poupança" if with_accounts else None})
        assert r.status_code == 200, r.text
        assert _backups(tmp_path, wid) == n + 1  # one action, one save, one Desfazer
        after = _totals(client, wid)
        # past months unchanged (recalculated values), the current month and later without any transfer
        assert _past(after, (2026, 12)) == _past(before, (2026, 12))
        assert next(x for x in after if x[:2] == (2026, 12))[3] < next(x for x in before if x[:2] == (2026, 12))[3]
        rule2 = client.get(f"/api/w/{wid}/savings-rule").json()
        assert not rule2["legacy"] and not rule2["past_transfers"] and rule2["dropped_count"] == 0
        if with_accounts:
            acc_after = client.get(f"/api/w/{wid}/accounts").json()["balances"]["Poupança"]
            assert round(acc_after[-1]["saldo"] - acc_before[-1]["saldo"], 2) == 300 * len(past)
        # a second conversion has nothing to do
        again = client.post(f"/api/w/{wid}/savings-rule/convert", json={"account": "Poupança"})
        assert again.status_code == 400 and again.json()["code"] == "conflict"
        # now the limit is the alert's only: changing it moves no total, past or future
        assert client.put(f"/api/w/{wid}/savings-rule", json={"limit": 1}).status_code == 200
        assert client.get(f"/api/w/{wid}/savings-rule").json()["limit"] == 1
        assert _totals(client, wid) == after
        assert client.put(f"/api/w/{wid}/savings-rule", json={"limit": None}).status_code == 200
        assert client.get(f"/api/w/{wid}/savings-rule").json()["limit"] is None
        bad = client.put(f"/api/w/{wid}/savings-rule", json={"limit": 0})
        assert bad.status_code == 422
        # Desfazer: back to before each write, the conversion's included
        for _ in range(3):
            assert client.post(f"/api/w/{wid}/undo").status_code == 200
        assert client.get(f"/api/w/{wid}/savings-rule").json()["legacy"]
        assert _totals(client, wid) == before
    finally:
        formula.TODAY_OVERRIDE = None


@pytest.mark.parametrize("today", [(2027, 7, 15), (2028, 1, 1)], ids=["template-half-past", "template-past"])
def test_savings_rule_convert_projection_is_the_same_in_both_modes(client, today):
    """Review of #216: after the conversion, the app's projection after the end of the Sumário must not repeat the
    kept transfers as if they were reforços. With the accounts sheet they are movements (marked), without it frozen
    amounts in the formula: both are the template's transfers, not its own savings, so the extrapolated months match
    (before the fix, the accounts mode grew by the transfers every projected year)."""
    from datetime import date
    from app import formula
    formula.TODAY_OVERRIDE = date(*today)
    try:
        out = {}
        for mode in ("accounts", "formula"):
            wid = _ws(client, mode)
            if mode == "accounts":
                client.post(f"/api/w/{wid}/accounts/enable")
            r = client.post(f"/api/w/{wid}/savings-rule/convert", json={"account": "Poupança" if mode == "accounts" else None})
            assert r.status_code == 200, r.text
            assert client.put(f"/api/w/{wid}/projection", json={"until": 2030, "income_growth": 0, "expense_growth": 0,
                                                                  "return_savings": 0, "return_investments": 0}).status_code == 200
            rows = client.get(f"/api/w/{wid}/timeline").json()["rows"]
            out[mode] = [(x["year"], x["month"], x["savings"], x["available"]) for x in rows if x.get("extrapolated")]
        assert out["accounts"] and out["accounts"] == out["formula"]
    finally:
        formula.TODAY_OVERRIDE = None


def _savings_gap(client, wid, until):
    """Per month up to `until`: the Sumário's savings minus every savings account's balance (/accounts)."""
    data = client.get(f"/api/w/{wid}/accounts").json()
    names = [a["name"] for a in data["accounts"] if a["bucket"] == "Poupança"]
    by = {}
    for n in names:
        for p in data["balances"][n]:
            by[(p["year"], p["month"])] = by.get((p["year"], p["month"]), 0) + p["saldo"]
    return {(y, m): round(s - by[(y, m)], 2) for y, m, _, s, _, _ in _totals(client, wid) if (y, m) <= until and s is not None}


@pytest.mark.parametrize("today", [(2026, 12, 18), (2026, 12, 31), (2027, 1, 1)])
def test_savings_accounts_vs_summary(client, today):
    """#209: with the accounts on, the savings accounts fall short of the Sumário's «Poupança» by exactly the
    automatic transfers of the savings rule (Configurações A5/B5), which the Sumário's formula adds and no
    movement records. Nothing else differs (initial balances, reforços, juros): the reader and enable_accounts
    agree with the Sumário. After the conversion (#216, savings_rule.convert) they add up at every month up to today; the
    frontend's reserve shows any remaining difference as «Outras poupanças» (autonomy.ts reserveParts)."""
    from datetime import date
    from app import formula
    formula.TODAY_OVERRIDE = date(*today)
    try:
        wid = _ws(client, "G")
        client.post(f"/api/w/{wid}/accounts/enable")
        ym = today[:2]
        rule = client.get(f"/api/w/{wid}/savings-rule").json()
        past = rule["past_transfers"]
        assert past and all(t["amount"] == 300 for t in past)
        # the months before the current one (#216: the conversion keeps those; the current month's transfer is dropped)
        gap = {k: g for k, g in _savings_gap(client, wid, ym).items() if k < ym}
        # the gap of each month is the sum of the automatic transfers up to that month, and only that
        for k, g in gap.items():
            assert g == round(sum(t["amount"] for t in past if (t["year"], t["month"]) <= k), 2), k
        assert gap[max(gap)] == 300 * len(past) > 0
        r = client.post(f"/api/w/{wid}/savings-rule/convert", json={"account": "Poupança"})
        assert r.status_code == 200, r.text
        assert set(_savings_gap(client, wid, ym).values()) == {0}
    finally:
        formula.TODAY_OVERRIDE = None


def _backups(tmp_path, wid):
    return len(list((tmp_path / "ws" / wid / "backups").glob("data-*.xlsx")))


def test_income_history_and_statement_income(client, tmp_path):
    wid = _ws(client, "I")
    h = client.get(f"/api/w/{wid}/income-history").json()
    assert "Reembolsos" in h["categories"] and h["years"] and h["items"]
    y26 = next(y for y in h["years"] if y["year"] == 2026)
    first = next(i for i in h["items"] if i["year"] == 2026 and i["amount"] > 0)
    n = _backups(tmp_path, wid)
    r = client.post(f"/api/w/{wid}/statement/income", json={
        "add": [{"year": 2026, "month": 4, "amount": 12.5, "category": "Cashback", "note": "04/04 cashback", "merchant": "cashback card"}],
        "notes": [{"year": first["year"], "month": first["month"], "index": first["index"], "expected": first["amount"],
                   "note": "MB WAY", "category": "Reembolsos"}]})
    assert r.status_code == 200, r.text
    assert _backups(tmp_path, wid) == n + 1  # add + notes: one save, one Desfazer
    h2 = client.get(f"/api/w/{wid}/income-history").json()
    y = next(y for y in h2["years"] if y["year"] == 2026)
    assert y["other_by_category"]["Cashback"] == 12.5
    assert y["other"]["received"] == pytest.approx(y26["other"]["received"] + 12.5)
    assert client.get(f"/api/w/{wid}/meta").json()["workspace"]["settings"]["income_rules"] == {"cashback card": "Cashback"}


def test_irs_situation_api_and_salary_records_changes(client, tmp_path):
    wid = _ws(client, "S")
    people = client.get(f"/api/w/{wid}/irs/situation").json()["people"]
    r = client.put(f"/api/w/{wid}/irs/situation", json={"entries": [
        {"year": 2023, "month": 9, "person": people[0], "situacao": "casado_dois_titulares", "dependentes": 0}]})
    assert r.status_code == 200, r.text
    # same situation: nothing recorded; a different one from this month on: a new change
    body = {"year": 2026, "month": 11, "person_index": 0, "mode": "bruto", "gross": 3000, "situacao": "casado_dois_titulares"}
    assert client.post(f"/api/w/{wid}/income/salary", json=body).json()["situation_changed"] is False
    n = _backups(tmp_path, wid)
    r = client.post(f"/api/w/{wid}/income/salary", json=body | {"dependentes": 1}).json()
    assert r["situation_changed"] is True and r["backup"]
    assert _backups(tmp_path, wid) == n + 1  # situation + salary: one save
    entries = client.get(f"/api/w/{wid}/irs/situation").json()["entries"]
    assert [(e["year"], e["month"], e["dependentes"]) for e in entries] == [(2023, 9, 0), (2026, 11, 1)]
    client.post(f"/api/w/{wid}/undo")  # one Desfazer reverts both
    entries = client.get(f"/api/w/{wid}/irs/situation").json()["entries"]
    assert [(e["year"], e["month"], e["dependentes"]) for e in entries] == [(2023, 9, 0)]
    client.post(f"/api/w/{wid}/redo")
    check = client.get(f"/api/w/{wid}/irs/check").json()
    nov = next(m for m in check["months"] if (m["year"], m["month"], m["person"]) == (2026, 11, people[0]))
    assert nov["status"] == "ok" and nov["situation"]["dependentes"] == 1


def test_irs_official_period_override(client):
    wid = _ws(client, "O")
    sim = lambda: client.post("/api/irs/simulate", json={"gross": 3150, "year": 2026, "month": 3, "table": "I", "ws": wid}).json()  # noqa: E731
    before = sim()
    off = client.get(f"/api/irs/tables?ws={wid}").json()["2026"]
    assert not off["custom"] and not off["overrides"]
    tables = off["tables"]
    b = next(x for x in tables["I"]["brackets"] if x["ate"] and 3150 <= x["ate"])
    b["parcela"] = b["parcela"] + 10  # 10 € more to deduct
    r = client.put(f"/api/w/{wid}/irs/periods/2026", json={"name": off["name"], "effective_from": off["effective_from"],
                                                           "effective_to": off["effective_to"], "tables": tables})
    assert r.status_code == 200, r.text
    edited = client.get(f"/api/irs/tables?ws={wid}").json()["2026"]
    assert edited["custom"] and edited["overrides"]
    assert sim()["retencao"] == before["retencao"] - 10
    client.delete(f"/api/w/{wid}/irs/periods/2026")  # back to the official one
    assert sim()["retencao"] == before["retencao"]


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


def test_liquidations(client):
    wid = _ws(client, "L")
    client.post(f"/api/w/{wid}/accounts/enable")
    assert client.post(f"/api/w/{wid}/accounts", json={"name": "CGD", "type": "Conta à ordem", "initial": 0}).status_code == 200
    client.post(f"/api/w/{wid}/accounts/movements", json={"year": 2026, "month": 10, "account": "CGD", "reforco": 500})

    def state():
        rows = {(x["year"], x["month"]): x for x in client.get(f"/api/w/{wid}/timeline").json()["rows"]}
        acc = client.get(f"/api/w/{wid}/accounts").json()
        nov = lambda a: next(p for p in acc["balances"][a] if (p["year"], p["month"]) == (2026, 11))  # noqa: E731
        return rows[(2026, 11)]["total"], rows[(2026, 11)]["available"], nov("CGD"), nov("XTB"), acc

    t0, a0, cgd, xtb0, _ = state()
    assert cgd["saldo"] == 500
    liq = lambda **b: client.post(f"/api/w/{wid}/accounts/liquidations", json={"year": 2026, "month": 11, "account": "CGD", **b})  # noqa: E731
    # back to the main account: money moves, the total stays
    assert liq(amount=100, kind="principal").status_code == 200
    t, a, cgd, _, _ = state()
    assert (round(t - t0, 2), round(a - a0, 2), cgd["saldo"], cgd["liquidacao"], cgd["reforco"]) == (0, 100, 400, -100, 0)
    # to another account: both rows, the main account does not move
    r = liq(amount=50, kind="transferencia", target="XTB")
    assert r.status_code == 200, r.text
    t, a, cgd, xtb, acc = state()
    assert (round(t - t0, 2), round(a - a0, 2), cgd["saldo"], round(xtb["saldo"] - xtb0["saldo"], 2)) == (0, 100, 350, 50)
    # direct withdrawal: leaves the household
    assert liq(amount=30, kind="levantamento").status_code == 200
    t, a, cgd, _, _ = state()
    assert (round(t - t0, 2), round(a - a0, 2), cgd["saldo"]) == (-30, 100, 320)
    # linked to a received income: needs the link; the account drops, the main account does not move here
    assert liq(amount=20, kind="receita").status_code == 400
    assert liq(amount=20, kind="receita", link="Receitas 26 · nov · Venda ações").status_code == 200
    t, a, cgd, _, acc = state()
    assert (round(t - t0, 2), round(a - a0, 2), cgd["saldo"]) == (-50, 100, 300)
    # editing the month's reforço in the grid keeps the liquidation rows apart
    client.post(f"/api/w/{wid}/accounts/movements", json={"year": 2026, "month": 11, "account": "CGD", "reforco": 10})
    t, a, cgd, _, acc = state()
    assert (cgd["reforco"], cgd["liquidacao"], cgd["saldo"]) == (10, -200, 310)
    # editing: the transfer becomes a withdrawal of 40 in December (one row left), then back to a transfer
    tr = next(m for m in acc["movements"] if m["kind"] == "transferencia" and m["account"] == "CGD")
    put = lambda row, **b: client.put(f"/api/w/{wid}/accounts/liquidations/{row}", json={"year": 2026, "month": 11, "account": "CGD", **b})  # noqa: E731
    r = put(tr["row"], amount=40, kind="levantamento", note="dinheiro")
    assert r.status_code == 200, r.text
    acc = client.get(f"/api/w/{wid}/accounts").json()
    assert not any(m["kind"] == "transferencia" for m in acc["movements"])
    lev = [m for m in acc["movements"] if m["kind"] == "levantamento"]
    assert sorted(m["rendimento"] for m in lev) == [-40, -30] and any(m["note"] == "dinheiro" for m in lev)
    t, a, cgd, xtb, _ = state()
    assert (round(t - t0, 2), round(xtb["saldo"] - xtb0["saldo"], 2)) == (-90, 0)
    row = next(m["row"] for m in lev if m["note"] == "dinheiro")
    assert put(row, amount=50, kind="transferencia", target="XTB").status_code == 200
    t, a, cgd, xtb, acc = state()
    assert (round(t - t0, 2), round(xtb["saldo"] - xtb0["saldo"], 2), cgd["saldo"]) == (-50, 50, 310)
    assert put(999, amount=1, kind="levantamento").status_code == 400
    # deleting one half of a transfer removes both
    tr = next(m for m in acc["movements"] if m["kind"] == "transferencia" and m["account"] == "XTB")
    assert client.delete(f"/api/w/{wid}/accounts/liquidations/{tr['row']}").status_code == 200
    acc = client.get(f"/api/w/{wid}/accounts").json()
    assert not any(m["kind"] == "transferencia" for m in acc["movements"])
    assert sorted(m["kind"] for m in acc["movements"] if m["kind"]) == ["levantamento", "principal", "receita"]


def test_update_goal_keeps_creation(client):
    wid = _ws(client, "G")
    assert client.post(f"/api/w/{wid}/goals", json={"name": "Casa", "value": 1000, "when": "2030"}).status_code == 200
    g = client.get(f"/api/w/{wid}/goals").json()["goals"][0]
    r = client.put(f"/api/w/{wid}/goals/{g['row']}", json={"name": "Casa nova", "value": 2000, "when": "2031-06", "metric": "poupanca"})
    assert r.status_code == 200, r.text
    h = client.get(f"/api/w/{wid}/goals").json()["goals"][0]
    assert (h["name"], h["value"], h["precision"], h["metric"], h["created"]) == ("Casa nova", 2000, "mes", "poupanca", g["created"])
    assert client.put(f"/api/w/{wid}/goals/99", json={"name": "x", "value": 1, "when": "2030"}).status_code == 400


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
    client.post(f"/api/w/{wid}/accounts/enable")
    assert client.post(f"/api/w/{wid}/accounts", json={"name": "CGD", "type": "Conta à ordem", "initial": 0}).status_code == 200
    client.post(f"/api/w/{wid}/accounts/movements", json={"year": 2026, "month": 10, "account": "CGD", "reforco": 500})
    r = client.post(f"/api/w/{wid}/accounts/liquidations",
                    json={"year": 2026, "month": 11, "account": "CGD", "amount": 100, "kind": "transferencia", "target": "XTB"})
    assert r.status_code == 200, r.text
    assert client.put(f"/api/w/{wid}/accounts", json={"old": "XTB", "name": "XTB Invest"}).status_code == 200
    acc = client.get(f"/api/w/{wid}/accounts").json()
    pair = [m for m in acc["movements"] if m["kind"] == "transferencia"]
    assert sorted(m["link"] for m in pair) == ["← CGD", "→ XTB Invest"]
    src = next(m for m in pair if m["account"] == "CGD")
    assert client.delete(f"/api/w/{wid}/accounts/liquidations/{src['row']}").status_code == 200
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


def test_settings_move_from_registry_into_the_workbook(client, tmp_path):
    import json

    wid = _ws(client, "M")
    reg = tmp_path / "ws" / "workspaces.json"
    items = json.loads(reg.read_text())["workspaces"]
    legacy = {"colors": {"people": {"Ana": "#2563eb"}}, "income_rules": {"cashback": "Cashback"}, "obsolete": 1}
    for w in items:
        if w["id"] == wid:
            w["settings"] = legacy
    reg.write_text(json.dumps({"workspaces": items}))
    s = client.get(f"/api/w/{wid}/meta").json()["workspace"]["settings"]
    assert s == {"colors": {"people": {"Ana": "#2563eb"}}, "income_rules": {"cashback": "Cashback"}}
    # from now on the workbook wins: a change there is what the app reads
    client.put(f"/api/w/{wid}/colors", json={"kind": "people", "name": "Ana", "color": "#000000"})
    s = client.get(f"/api/w/{wid}/meta").json()["workspace"]["settings"]
    assert s["colors"]["people"]["Ana"] == "#000000"
    with (tmp_path / "ws" / wid / "data.xlsx").open("rb") as fh:
        import zipfile
        assert '"_app"' in zipfile.ZipFile(fh).read("xl/workbook.xml").decode()


def test_statement_apply_with_rules_is_one_save(client, tmp_path):
    wid = _ws(client, "R")
    n = _backups(tmp_path, wid)
    r = client.post(f"/api/w/{wid}/statement/apply", json={"items": [
        {"date": "2026-12-02", "description": "PINGO DOCE LISBOA", "amount": -12.3, "year": 2026, "month": 12,
         "category": "Supermercados"}]})
    assert r.status_code == 200, r.text
    assert _backups(tmp_path, wid) == n + 1
    assert client.get(f"/api/w/{wid}/meta").json()["workspace"]["settings"]["import_rules"]


def test_salary_mode_api(client):
    wid = _ws(client, "V")
    assert client.get(f"/api/w/{wid}/meta").json()["salary_mode"] == "bruto"
    assert client.put(f"/api/w/{wid}/salary-mode", json={"mode": "outro"}).status_code == 422
    assert client.put(f"/api/w/{wid}/salary-mode", json={"mode": "liquido"}).json()["salary_mode"] == "liquido"
    meta = client.get(f"/api/w/{wid}/meta").json()
    assert meta["salary_mode"] == "liquido" and meta["workspace"]["settings"]["salary_mode"] == "liquido"
    r = client.post(f"/api/w/{wid}/income/salary", json={"year": 2026, "month": 11, "person_index": 0, "mode": "bruto", "gross": 3000})
    assert r.status_code == 400 and "Definições" in r.json()["detail"]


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
            ("put", f"{w}/salary-mode", {"json": {"mode": "outro"}}),                # 422 literal
            ("get", f"{w}/nao-existe", {}),                                          # 404 no route
            ("delete", f"{w}/meta", {}),                                             # 405 wrong method
            ("put", f"{w}/irs/periods/nao-existe", {"json": {"name": "X", "effective_from": "2026-01-01"}}),  # 404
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
        (422, "validation"), (404, "not_found"), (405, "unknown"), (404, "not_found"),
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
    r = client.put(url, json={"target": {"kind": "amount", "value": 100}, "source": {"kind": "account", "name": "Poupança"}})
    assert r.status_code == 400 and r.json()["code"] == "not_found"  # accounts sheet not active
    # an account source, renamed and then deleted
    client.post(f"/api/w/{wid}/accounts/enable")
    r = client.put(url, json={"target": {"kind": "amount", "value": 9000}, "source": {"kind": "account", "name": "XTB"}})
    assert r.status_code == 200, r.text
    assert client.put(f"/api/w/{wid}/accounts", json={"old": "XTB", "name": "Corretora"}).status_code == 200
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
