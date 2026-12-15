"""FastAPI app. Run: uvicorn app.main:app --port 8765 (from backend/)."""

from __future__ import annotations

import json

import shutil
import threading
import tempfile
from functools import lru_cache
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel as _PydanticModel, ConfigDict, Field

from . import accounts as acc
from . import irs
from . import people as ppl
from . import reconciliation as rec
from . import savings_rule as srule
from . import irs_situation as sit_mod
from . import statement as stmt
from . import app_settings
from . import workbook_ops as ops
from .config import load_settings
from .repository import (
    LegacyRepository,
    income_history,
    build_summary,
    expenses_detail,
    goals_status,
    income_detail,
    timeline,
)
from .sources import XlsxSource
from .workspaces import WorkspaceError, WorkspaceStore

class BaseModel(_PydanticModel):
    """Base for every request body. NaN/Infinity are refused: JSON from the browser may carry
    them, and a NaN amount was written into the sheet as =SUM(...,nan), which Excel shows as
    #NAME? and every later edit of that cell then rejected."""
    model_config = ConfigDict(allow_inf_nan=False)


app = FastAPI(title="Financial tool")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5180", "http://127.0.0.1:5180"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(WorkspaceError)
@app.exception_handler(ops.OpError)
async def _user_error(_: Request, exc: Exception):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(RequestValidationError)
async def _validation_error(_: Request, exc: RequestValidationError):
    """422 without echoing the submitted values: they can be NaN/Infinity (which JSON cannot
    encode, so the default handler crashed with a 500) and may carry financial data."""
    detail = [{"loc": list(e.get("loc", ())), "msg": e.get("msg", ""), "type": e.get("type", "")} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": detail})


@lru_cache
def store() -> WorkspaceStore:
    s = load_settings()
    st = WorkspaceStore(s.workspaces_dir)
    if s.seed_xlsx:
        st.seed("Principal", s.seed_xlsx)
    return st


def repo(ws_id: str) -> LegacyRepository:
    try:
        path = store().file(ws_id)
    except WorkspaceError as exc:
        raise HTTPException(404, str(exc))
    return LegacyRepository(XlsxSource(path))


def _upload_to_temp(upload: UploadFile) -> Path:
    if not (upload.filename or "").lower().endswith(".xlsx"):
        raise WorkspaceError("Escolhe um ficheiro .xlsx")
    fd, tmp = tempfile.mkstemp(suffix=".xlsx")
    with open(fd, "wb") as fh:
        shutil.copyfileobj(upload.file, fh)
    return Path(tmp)


# ------------------------------------------------------------------ workspaces

@app.get("/api/workspaces")
def list_workspaces():
    return {"workspaces": store().list()}


@app.post("/api/workspaces")
def create_workspace(name: str = Form(...), file: UploadFile = File(...)):
    tmp = _upload_to_temp(file)
    try:
        return store().create(name, tmp, file.filename)
    finally:
        tmp.unlink(missing_ok=True)


class Rename(BaseModel):
    name: str


@app.patch("/api/workspaces/{ws_id}")
def rename_workspace(ws_id: str, body: Rename):
    return store().rename(ws_id, body.name)


@app.put("/api/workspaces/{ws_id}/file")
def replace_workspace_file(ws_id: str, file: UploadFile = File(...)):
    tmp = _upload_to_temp(file)
    try:
        return store().replace_file(ws_id, tmp, file.filename)
    finally:
        tmp.unlink(missing_ok=True)


@app.get("/api/workspaces/{ws_id}/file")
def download_workspace_file(ws_id: str):
    ws = store().get(ws_id)
    return FileResponse(
        store().file(ws_id),
        filename=f"{ws['name']}.xlsx",
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@app.delete("/api/workspaces/{ws_id}")
def delete_workspace(ws_id: str):
    store().delete(ws_id)
    return {"ok": True}


# ------------------------------------------------------------------ reading

@app.get("/api/w/{ws_id}/meta")
def meta(ws_id: str):
    r = repo(ws_id)
    return {
        "workspace": store().get(ws_id) | {"settings": _settings(ws_id)},
        "years": r.years(),
        "tabs": r.tab_names(),
        "people": r.people(),
        "today": r.today.isoformat(),
    }


@app.get("/api/w/{ws_id}/summary/{year}")
def summary(ws_id: str, year: int):
    r = repo(ws_id)
    income, expenses = r.income(year), r.expenses(year)
    if income is None and expenses is None:
        raise HTTPException(404, f"Sem dados para {year}")
    return build_summary(year, income, expenses, r.summary_sheet(), r.today)


@app.get("/api/w/{ws_id}/income/{year}")
def income(ws_id: str, year: int):
    r = repo(ws_id)
    data = r.income(year)
    if data is None:
        raise HTTPException(404, f"Sem separador de receitas para {year}")
    return income_detail(data, r.today)


@app.get("/api/w/{ws_id}/expenses/{year}")
def expenses(ws_id: str, year: int):
    data = repo(ws_id).expenses(year)
    if data is None:
        raise HTTPException(404, f"Sem separador de despesas para {year}")
    return expenses_detail(data)


def _projection_cfg(ws_id: str) -> dict:
    from . import projection
    return projection.settings(_settings(ws_id).get("projection"))


def full_timeline(ws_id: str, r, sheet) -> dict:
    """The Sumário timeline plus the app's own projection after its last month, up to the
    year chosen in the projection settings."""
    from . import projection
    from .workbook_cache import workbook_grids

    tl = timeline(sheet, r.today)
    cfg = _projection_cfg(ws_id)
    for x in tl["rows"]:
        x["extrapolated"] = False
    sheet_end = {"year": tl["rows"][-1]["year"], "month": tl["rows"][-1]["month"]} if tl["rows"] else None
    extra = []
    if cfg["until"] and tl["rows"]:
        values, formulas = workbook_grids(store().file(ws_id))
        sr = srule.read(ops.Context(values, formulas))
        rule = projection.Rule(sr["present"] and sr["active"], sr["threshold"], sr["amount"])
        extra = projection.extend(tl["rows"], cfg, rule)
    tl["rows"] += extra
    tl["sheet_end"] = sheet_end
    tl["projection"] = cfg
    return tl


@app.get("/api/w/{ws_id}/timeline")
def get_timeline(ws_id: str):
    r = repo(ws_id)
    sheet = r.summary_sheet()
    if sheet is None:
        raise HTTPException(404, "Sem separador Sumário")
    return full_timeline(ws_id, r, sheet)


class ProjectionIn(BaseModel):
    until: int | None = Field(default=None, ge=2000, le=2100)
    income_growth: float = Field(default=0, ge=-0.5, le=0.5)
    expense_growth: float = Field(default=0, ge=-0.5, le=0.5)
    return_savings: float = Field(default=0, ge=-0.5, le=0.5)
    return_investments: float = Field(default=0, ge=-0.5, le=0.5)


@app.get("/api/w/{ws_id}/projection")
def get_projection(ws_id: str):
    return _projection_cfg(ws_id)


@app.put("/api/w/{ws_id}/projection")
def put_projection(ws_id: str, body: ProjectionIn):
    _save_settings(ws_id, projection=body.model_dump())
    return _projection_cfg(ws_id)


@app.get("/api/w/{ws_id}/analytics")
def get_analytics(ws_id: str):
    """Every month of every year (income, expenses by category, forecast, net worth) for the
    analytics page: time windows and comparisons are computed in the browser."""
    from .analytics import analytics
    r = repo(ws_id)
    return analytics(r, r.today)


@app.get("/api/w/{ws_id}/goals")
def goals(ws_id: str):
    from .workbook_cache import workbook_grids

    r = repo(ws_id)
    values, _ = workbook_grids(store().file(ws_id))
    items = ops.read_goals(values)
    sheet = r.summary_sheet()
    if sheet is None:
        return {"goals": items}
    return {"goals": goals_status(items, full_timeline(ws_id, r, sheet), r.today)}


@app.post("/api/w/{ws_id}/refresh")
def refresh(ws_id: str):
    repo(ws_id).refresh()
    return {"ok": True}


# ------------------------------------------------------------------ writing

def _done(ws_id: str, result: dict) -> dict:
    store().touch(ws_id)
    return result


def _settings(ws_id: str) -> dict:
    """Settings that belong to the data, from the workbook's hidden '_app' sheet. A workbook
    from before P0-5 gets the ones kept in workspaces.json copied in on first use (they stay
    there untouched, so going back with Desfazer just copies them again)."""
    from .workbook_cache import workbook_grids

    path = store().file(ws_id)
    values, _ = workbook_grids(path)
    if app_settings.present(values):
        return app_settings.read(values)
    legacy = {k: v for k, v in (store().get(ws_id).get("settings") or {}).items() if k in app_settings.KEYS and v}
    if not legacy:
        return {}
    app_settings.write(path, **legacy)
    return app_settings.read(workbook_grids(path)[0])


def _save_settings(ws_id: str, **changes) -> dict:
    """Write settings into the workbook; joins the action's transaction when there is one."""
    return app_settings.write(store().file(ws_id), **changes)


class ExpenseIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    category: str
    amount: float
    section: Literal["regular", "temporaria"] = "regular"
    note: str | None = None
    new_category: bool = False


@app.post("/api/w/{ws_id}/expenses")
def add_expense(ws_id: str, body: ExpenseIn):
    if body.amount == 0:
        raise ops.OpError("O valor não pode ser 0")
    return _done(ws_id, ops.add_expense(store().file(ws_id), **body.model_dump()))


class ExpenseItemEdit(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    section: Literal["regular", "temporaria"]
    category: str
    index: int = Field(ge=0)
    expected: float
    delete: bool = False
    amount: float | None = None
    note: str | None = None
    to_year: int | None = None
    to_month: int | None = Field(default=None, ge=1, le=12)
    to_category: str | None = None
    to_section: Literal["regular", "temporaria"] | None = None


@app.post("/api/w/{ws_id}/expenses/item")
def edit_expense_item(ws_id: str, body: ExpenseItemEdit):
    return _done(ws_id, ops.edit_expense_item(store().file(ws_id), **body.model_dump()))


class ExpenseBatch(BaseModel):
    items: list[ExpenseIn]


@app.post("/api/w/{ws_id}/expenses/batch")
def add_expenses(ws_id: str, body: ExpenseBatch):
    return _done(ws_id, ops.add_expenses(store().file(ws_id), [i.model_dump() for i in body.items]))


class ExtraIn(BaseModel):
    amount: float
    note: str | None = None


class SalaryExtrasIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    person_index: int = Field(ge=0)
    extras: list[ExtraIn]


class SalaryIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    person_index: int = Field(ge=0)
    mode: Literal["liquido", "bruto"]
    net: float | None = None
    gross: float | None = None
    table: str = "I"
    situacao: Literal["nao_casado", "casado_dois_titulares", "casado_unico_titular"] | None = None  # when given, the table is resolved from it
    deficiencia: bool = False
    dependentes: int = Field(default=0, ge=0)
    dependentes_deficiencia: int = Field(default=0, ge=0)
    conjuge_deficiencia: bool = False
    duodecimos: bool = False
    taxa_ss: float = 0.11
    outros: float = 0.0
    recebido: bool = True
    scope: Literal["mes", "a_partir"] = "mes"
    until_year: int | None = None
    until_month: int | None = Field(default=None, ge=1, le=12)
    profile_person: str | None = None  # remember these IRS options for this person
    extras: list["ExtraIn"] | None = None  # subsídios/prémios (net); None keeps what the sheet has
    extras_all_months: bool = False


@app.post("/api/w/{ws_id}/income/salary")
def set_salary(ws_id: str, body: SalaryIn):
    data = body.model_dump()
    person = data.pop("profile_person")
    situacao, deficiencia = data.pop("situacao"), data.pop("deficiencia")
    if situacao:
        data["table"] = irs.resolve_table(situacao, body.dependentes, deficiencia)
    data["situacao"] = situacao
    uy, um = data.pop("until_year"), data.pop("until_month")
    data["until"] = (uy, um or 12) if uy else None
    path = store().file(ws_id)
    situation_changed = False
    with ops.transaction(path) as tx:  # situation + salary + profile: one save, one Desfazer
        if body.mode == "bruto":
            # the IRS situation is kept month by month in 'Situação IRS': a different one from this
            # month on is recorded there, and every month uses the one in force at the time
            people = repo(ws_id).people()
            who = people[body.person_index] if body.person_index < len(people) else None
            entries = _situations(ws_id)
            if who and situacao:
                new = {"year": body.year, "month": body.month, "person": who, "situacao": situacao,
                       "dependentes": body.dependentes, "dependentes_deficiencia": body.dependentes_deficiencia,
                       "deficiencia": deficiencia, "conjuge_deficiencia": body.conjuge_deficiencia}
                cur = sit_mod.at(entries, who, body.year, body.month)
                keys = ("situacao", "dependentes", "dependentes_deficiencia", "deficiencia", "conjuge_deficiencia")
                if not cur or any(bool(cur[k]) != bool(new[k]) if isinstance(new[k], bool) else cur[k] != new[k] for k in keys):
                    entries = [e for e in entries if not (e["person"] == who and (e["year"], e["month"]) == (body.year, body.month))]
                    sit_mod.write(path, entries + [new])
                    entries = sit_mod.normalized(entries + [new])  # the file is saved when the block ends
                    situation_changed = True
            if who and entries:
                data["situation_for"] = lambda y, m: sit_mod.at(entries, who, y, m)
        result = ops.set_salary(path, **data, periods=_periods(ws_id))
        if person and body.mode == "bruto":
            profiles = _settings(ws_id).get("irs_profiles", {})
            profiles[person] = {
                "situacao": situacao, "deficiencia": deficiencia, "table": data["table"],
                "dependentes": body.dependentes, "dependentes_deficiencia": body.dependentes_deficiencia,
                "conjuge_deficiencia": body.conjuge_deficiencia, "duodecimos": body.duodecimos,
                "taxa_ss": body.taxa_ss, "outros": body.outros, "gross": body.gross,
            }
            _save_settings(ws_id, irs_profiles=profiles)
    result |= tx.result
    result["situation_changed"] = situation_changed
    return _done(ws_id, result)


def _situations(ws_id: str) -> list[dict]:
    from .workbook_cache import workbook_grids

    values, _ = workbook_grids(store().file(ws_id))
    return sit_mod.read(values)


class SituationIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    person: str = Field(min_length=1)
    situacao: Literal["nao_casado", "casado_dois_titulares", "casado_unico_titular"]
    dependentes: int = Field(default=0, ge=0)
    dependentes_deficiencia: int = Field(default=0, ge=0)
    deficiencia: bool = False
    conjuge_deficiencia: bool = False
    note: str | None = None


class SituationsIn(BaseModel):
    entries: list[SituationIn]


@app.get("/api/w/{ws_id}/irs/situation")
def get_situations(ws_id: str):
    return {"entries": _situations(ws_id), "labels": sit_mod.LABELS, "people": repo(ws_id).people()}


@app.put("/api/w/{ws_id}/irs/situation")
def put_situations(ws_id: str, body: SituationsIn):
    return _done(ws_id, sit_mod.write(store().file(ws_id), [e.model_dump() for e in body.entries]))


@app.get("/api/w/{ws_id}/irs/check")
def irs_check(ws_id: str):
    return sit_mod.check(repo(ws_id), _situations(ws_id), _periods(ws_id))


class RecalcItem(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    person_index: int = Field(ge=0)
    person: str
    acerto: float | None = Field(default=None, ge=-10000, le=10000)  # manual adjustment (payslip − tables)
    note: str | None = Field(default=None, max_length=120)


class RecalcIn(BaseModel):
    items: list[RecalcItem] = Field(min_length=1)
    mode: Literal["acerto", "tabela"] = "acerto"


@app.post("/api/w/{ws_id}/irs/recalc")
def irs_recalc(ws_id: str, body: RecalcIn):
    return _done(ws_id, sit_mod.recalc(store().file(ws_id), [i.model_dump() for i in body.items],
                                       _situations(ws_id), _periods(ws_id), body.mode))


@app.post("/api/w/{ws_id}/income/extras")
def set_salary_extras(ws_id: str, body: SalaryExtrasIn):
    return _done(ws_id, ops.set_salary_extras(store().file(ws_id), **body.model_dump()))


class ReceivedIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    person_index: int = Field(ge=0)
    recebido: bool


@app.post("/api/w/{ws_id}/income/future-pending")
def mark_future_pending(ws_id: str):
    return _done(ws_id, ops.mark_future_pending(store().file(ws_id)))


@app.post("/api/w/{ws_id}/income/received")
def set_received(ws_id: str, body: ReceivedIn):
    return _done(ws_id, ops.set_received(store().file(ws_id), **body.model_dump()))


class OtherIncomeIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    amount: float
    note: str | None = None
    category: str | None = None


@app.post("/api/w/{ws_id}/income/other")
def add_other_income(ws_id: str, body: OtherIncomeIn):
    return _done(ws_id, ops.add_other_income(store().file(ws_id), **body.model_dump()))


@app.get("/api/w/{ws_id}/income-history")
def get_income_history(ws_id: str):
    r = repo(ws_id)
    custom = _settings(ws_id).get("income_categories", [])
    return income_history(r, r.today, custom)


class OtherIncomeItemIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    index: int = Field(ge=0)
    expected: float
    delete: bool = False
    amount: float | None = None
    note: str | None = None
    category: str | None = None
    to_year: int | None = None
    to_month: int | None = Field(default=None, ge=1, le=12)


@app.post("/api/w/{ws_id}/income/other/item")
def edit_other_income_item(ws_id: str, body: OtherIncomeItemIn):
    return _done(ws_id, ops.edit_other_income_item(store().file(ws_id), **body.model_dump()))


class OtherIncomeNote(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    index: int = Field(ge=0)
    expected: float
    note: str | None = None
    category: str | None = None
    merchant: str | None = None  # learn merchant → category for the next statements


class OtherIncomeStmt(OtherIncomeIn):
    merchant: str | None = None


class OtherIncomeBatch(BaseModel):
    add: list[OtherIncomeStmt] = []
    notes: list[OtherIncomeNote] = []


@app.post("/api/w/{ws_id}/statement/income")
def statement_income(ws_id: str, body: OtherIncomeBatch):
    """Credits of a bank statement: add the missing ones as other income, and categorise /
    describe the ones already in the sheet. Learns merchant → category."""
    path = store().file(ws_id)
    out: dict = {}
    learn = [(x.merchant, x.category) for x in [*body.add, *body.notes] if getattr(x, "merchant", None) and x.category]
    if not body.add and not body.notes:
        raise HTTPException(400, "Nada para gravar")
    with ops.transaction(path) as tx:  # one save, one Desfazer
        if body.add:
            out |= ops.add_other_incomes(path, [x.model_dump(include={"year", "month", "amount", "note", "category"}) for x in body.add])
        if body.notes:
            out |= ops.set_other_income_notes(path, [x.model_dump(exclude={"merchant"}) for x in body.notes])
        if learn:
            rules = _settings(ws_id).get("income_rules", {})
            for m, c in learn:
                rules[m] = c
            _save_settings(ws_id, income_rules=rules)
    out |= tx.result
    return _done(ws_id, out)


class EventIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    text: str | None = None


@app.post("/api/w/{ws_id}/events")
def set_event(ws_id: str, body: EventIn):
    return _done(ws_id, ops.set_event(store().file(ws_id), **body.model_dump()))


class GoalIn(BaseModel):
    name: str
    value: float = Field(gt=0)
    when: str
    metric: Literal["total", "poupanca", "investimento", "disponivel", "outras_contas"] = "total"
    note: str | None = None


@app.post("/api/w/{ws_id}/goals")
def add_goal(ws_id: str, body: GoalIn):
    return _done(ws_id, ops.add_goal(store().file(ws_id), **body.model_dump()))


@app.put("/api/w/{ws_id}/goals/{row}")
def update_goal(ws_id: str, row: int, body: GoalIn):
    return _done(ws_id, ops.update_goal(store().file(ws_id), row, **body.model_dump()))


@app.delete("/api/w/{ws_id}/goals/{row}")
def delete_goal(ws_id: str, row: int):
    return _done(ws_id, ops.delete_goal(store().file(ws_id), row))


# ------------------------------------------------------------------ categories (settings)

@app.get("/api/w/{ws_id}/categories")
def categories(ws_id: str):
    from .workbook_cache import workbook_grids

    values, formulas = workbook_grids(store().file(ws_id))
    return ops.list_categories(values, formulas)


class CategoryIn(BaseModel):
    name: str
    section: Literal["regular", "temporaria"] = "regular"
    group: str | None = None       # regular: existing group
    new_group: str | None = None   # regular: create this group (at the end) with the category
    year: int | None = None        # temporaria


@app.post("/api/w/{ws_id}/categories")
def add_category(ws_id: str, body: CategoryIn):
    path = store().file(ws_id)
    if body.section == "temporaria":
        if not body.year:
            raise ops.OpError("Indica o ano")
        return _done(ws_id, ops.add_temporary_category(path, year=body.year, name=body.name))
    if not body.group and not body.new_group:
        raise ops.OpError("Indica o grupo")
    return _done(ws_id, ops.add_category(path, name=body.name, group=body.group, new_group=body.new_group))


class CategoryRename(BaseModel):
    old: str
    new: str
    section: Literal["regular", "temporaria"] = "regular"
    year: int | None = None


@app.post("/api/w/{ws_id}/categories/rename")
def rename_category(ws_id: str, body: CategoryRename):
    with ops.transaction(store().file(ws_id)) as tx:  # category + its colour + rules: one save
        result = ops.rename_category(store().file(ws_id), **body.model_dump())
        _rename_color(ws_id, ("temporary",) if body.section == "temporaria" else ("groups", "categories"), body.old, body.new.strip())
        rules = _settings(ws_id).get("import_rules", {})
        if any(r.get("category") == body.old for r in rules.values()):
            for r in rules.values():
                if r.get("category") == body.old and r.get("section", "regular") == body.section:
                    r["category"] = body.new.strip()
            _save_settings(ws_id, import_rules=rules)
    return _done(ws_id, result | tx.result)


# ------------------------------------------------------------------ people (settings)

@app.get("/api/w/{ws_id}/people")
def list_people(ws_id: str):
    return {"people": repo(ws_id).people()}


class PersonIn(BaseModel):
    name: str


class PersonRename(BaseModel):
    old: str
    new: str


COLOR_KINDS = ("people", "accounts", "types", "groups", "categories", "temporary")
def _rename_color(ws_id: str, kinds: tuple[str, ...], old: str, new: str | None) -> None:
    """Follow a rename (or removal, new=None) in the colour settings."""
    with ops.transaction(store().file(ws_id)):  # read-modify-write under the workbook lock
        _rename_color_locked(ws_id, kinds, old, new)


def _rename_color_locked(ws_id: str, kinds: tuple[str, ...], old: str, new: str | None) -> None:
    colors = _settings(ws_id).get("colors", {})
    changed = False
    for k in kinds:
        bucket = colors.get(k) or {}
        if old in bucket:
            c = bucket.pop(old)
            if new:
                bucket[new] = c
            changed = True
    if changed:
        _save_settings(ws_id, colors=colors)


class ColorIn(BaseModel):
    kind: Literal["people", "accounts", "types", "groups", "categories", "temporary"]
    name: str
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")  # None = back to the default


@app.put("/api/w/{ws_id}/colors")
def set_color(ws_id: str, body: ColorIn):
    with ops.transaction(store().file(ws_id)):  # read-modify-write under the workbook lock
        colors = _settings(ws_id).get("colors", {})
        bucket = colors.setdefault(body.kind, {})
        if body.color:
            bucket[body.name] = body.color.lower()
        else:
            bucket.pop(body.name, None)
        _save_settings(ws_id, colors=colors)
    return _done(ws_id, {"colors": colors})


def _rename_profile(ws_id: str, old: str, new: str | None) -> None:
    profiles = _settings(ws_id).get("irs_profiles", {})
    if old in profiles:
        p = profiles.pop(old)
        if new:
            profiles[new] = p
        _save_settings(ws_id, irs_profiles=profiles)


@app.post("/api/w/{ws_id}/people")
def add_person(ws_id: str, body: PersonIn):
    return _done(ws_id, ppl.add_person(store().file(ws_id), name=body.name))


@app.post("/api/w/{ws_id}/people/rename")
def rename_person(ws_id: str, body: PersonRename):
    with ops.transaction(store().file(ws_id)) as tx:  # name + profile + colour: one save
        result = ppl.rename_person(store().file(ws_id), old=body.old, new=body.new)
        _rename_profile(ws_id, body.old, body.new.strip())
        _rename_color(ws_id, ("people",), body.old, body.new.strip())
    return _done(ws_id, result | tx.result)


@app.post("/api/w/{ws_id}/people/remove")
def remove_person(ws_id: str, body: PersonIn):
    result = ppl.remove_person(store().file(ws_id), name=body.name)  # structural: its own save
    with ops.transaction(store().file(ws_id)):
        _rename_profile(ws_id, body.name, None)
        _rename_color(ws_id, ("people",), body.name, None)
    return _done(ws_id, result)


# ------------------------------------------------------------------ accounts

@app.get("/api/w/{ws_id}/accounts")
def accounts(ws_id: str):
    from .workbook_cache import workbook_grids

    r = repo(ws_id)
    values, _ = workbook_grids(store().file(ws_id))
    data = acc.read_accounts(values)
    sheet = r.summary_sheet()
    rows = timeline(sheet, r.today)["rows"] if sheet else []
    months = [(x["year"], x["month"]) for x in rows]
    data["balances"] = acc.balances(data, months) if data["enabled"] else {}
    data["main"] = [{"year": x["year"], "month": x["month"], "saldo": x["available"], "is_future": x["is_future"]} for x in rows]
    data["today"] = r.today.isoformat()
    return data


@app.post("/api/w/{ws_id}/accounts/enable")
def enable_accounts(ws_id: str):
    return _done(ws_id, acc.enable_accounts(store().file(ws_id)))


class TypeIn(BaseModel):
    name: str
    bucket: Literal["Investimento", "Poupança", "Outras contas"]
    note: str | None = None


class TypeUpdate(BaseModel):
    old: str
    name: str | None = None
    bucket: Literal["Investimento", "Poupança", "Outras contas"] | None = None
    note: str | None = None


@app.post("/api/w/{ws_id}/accounts/types")
def add_account_type(ws_id: str, body: TypeIn):
    return _done(ws_id, acc.add_type(store().file(ws_id), **body.model_dump()))


@app.put("/api/w/{ws_id}/accounts/types")
def update_account_type(ws_id: str, body: TypeUpdate):
    with ops.transaction(store().file(ws_id)) as tx:  # rename + colour: one save
        result = acc.update_type(store().file(ws_id), **body.model_dump())
        if body.name:
            _rename_color(ws_id, ("types",), body.old, body.name.strip())
    return _done(ws_id, result | tx.result)


@app.post("/api/w/{ws_id}/accounts/types/delete")
def delete_account_type(ws_id: str, body: PersonIn):
    return _done(ws_id, acc.delete_type(store().file(ws_id), name=body.name))


class AccountIn(BaseModel):
    name: str
    type: str
    initial: float = 0.0
    note: str | None = None


class AccountUpdate(BaseModel):
    old: str
    name: str | None = None
    type: str | None = None
    initial: float | None = None
    active: bool | None = None
    note: str | None = None


@app.post("/api/w/{ws_id}/accounts")
def add_account(ws_id: str, body: AccountIn):
    return _done(ws_id, acc.add_account(store().file(ws_id), **body.model_dump()))


@app.put("/api/w/{ws_id}/accounts")
def update_account(ws_id: str, body: AccountUpdate):
    with ops.transaction(store().file(ws_id)) as tx:  # rename + colour: one save
        result = acc.update_account(store().file(ws_id), **body.model_dump())
        if body.name:
            _rename_color(ws_id, ("accounts",), body.old, body.name.strip())
    return _done(ws_id, result | tx.result)


@app.post("/api/w/{ws_id}/accounts/delete")
def delete_account(ws_id: str, body: PersonIn):
    return _done(ws_id, acc.delete_account(store().file(ws_id), name=body.name))


class MovementIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    account: str
    reforco: float | None = None
    rendimento: float | None = None
    note: str | None = None


class MovementBatch(BaseModel):
    items: list[MovementIn]


@app.post("/api/w/{ws_id}/accounts/movements")
def set_movement(ws_id: str, body: MovementIn):
    return _done(ws_id, acc.set_movement(store().file(ws_id), **body.model_dump()))


@app.post("/api/w/{ws_id}/accounts/movements/batch")
def set_movements(ws_id: str, body: MovementBatch):
    if not body.items:
        raise ops.OpError("Nada para gravar")
    return _done(ws_id, acc.set_movements(store().file(ws_id), [i.model_dump() for i in body.items]))


class LiquidationIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    account: str
    amount: float = Field(gt=0)
    kind: Literal["principal", "receita", "transferencia", "levantamento"]
    target: str | None = None
    link: str | None = None
    note: str | None = None


@app.post("/api/w/{ws_id}/accounts/liquidations")
def add_liquidation(ws_id: str, body: LiquidationIn):
    return _done(ws_id, acc.add_liquidation(store().file(ws_id), **body.model_dump()))


@app.put("/api/w/{ws_id}/accounts/liquidations/{row}")
def update_liquidation(ws_id: str, row: int, body: LiquidationIn):
    return _done(ws_id, acc.update_liquidation(store().file(ws_id), row=row, **body.model_dump()))


@app.delete("/api/w/{ws_id}/accounts/liquidations/{row}")
def delete_liquidation(ws_id: str, row: int):
    return _done(ws_id, acc.delete_liquidation(store().file(ws_id), row=row))


# ------------------------------------------------------------------ savings rule (Configurações A5/B5)

@app.get("/api/w/{ws_id}/savings-rule")
def savings_rule(ws_id: str):
    from .workbook_cache import workbook_grids

    values, formulas = workbook_grids(store().file(ws_id))
    out = srule.read(ops.Context(values, formulas))
    data = acc.read_accounts(values)
    out["accounts_enabled"] = data["enabled"]
    out["savings_accounts"] = [a["name"] for a in data["accounts"] if a["bucket"] == "Poupança"]
    return out


class SavingsRuleIn(BaseModel):
    threshold: float = Field(ge=0)
    amount: float = Field(ge=0)
    active: bool = True


class FutureOnlyIn(BaseModel):
    account: str


@app.put("/api/w/{ws_id}/savings-rule")
def update_savings_rule(ws_id: str, body: SavingsRuleIn):
    return _done(ws_id, srule.update(store().file(ws_id), **body.model_dump()))


@app.post("/api/w/{ws_id}/savings-rule/future-only")
def savings_rule_future_only(ws_id: str, body: FutureOnlyIn):
    return _done(ws_id, srule.make_future_only(store().file(ws_id), account=body.account))


# ------------------------------------------------------------------ monthly reconciliation

@app.get("/api/w/{ws_id}/reconciliation")
def reconciliation(ws_id: str):
    from .workbook_cache import workbook_grids

    r = repo(ws_id)
    sheet = r.summary_sheet()
    if sheet is None:
        raise HTTPException(404, "Sem separador Sumário")
    values, _ = workbook_grids(store().file(ws_id))
    return rec.report(values, timeline(sheet, r.today)["rows"]) | {"today": r.today.isoformat()}


class RealBalanceIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    account: str = rec.MAIN
    real: float | None = None
    note: str | None = None


class RealBalances(BaseModel):
    items: list[RealBalanceIn]


@app.post("/api/w/{ws_id}/reconciliation")
def set_real_balances(ws_id: str, body: RealBalances):
    if not body.items:
        raise ops.OpError("Nada para gravar")
    return _done(ws_id, rec.set_balances(store().file(ws_id), [i.model_dump() for i in body.items]))


# ------------------------------------------------------------------ bank statement

@app.post("/api/w/{ws_id}/statement")
async def read_statement(ws_id: str, file: UploadFile = File(...), password: str | None = Form(None)):
    data = await file.read()  # parsed in memory, never stored
    if not data[:5] == b"%PDF-":
        raise ops.OpError("O ficheiro não é um PDF")
    try:
        parsed = stmt.parse_pdf(data, password)
    except stmt.StatementError as exc:
        raise ops.OpError(str(exc))
    settings = _settings(ws_id)
    return stmt.reconcile(parsed, repo(ws_id), settings.get("import_rules", {}), settings.get("income_rules", {}))


class StatementLine(BaseModel):
    date: str
    description: str
    amount: float
    year: int
    month: int = Field(ge=1, le=12)
    category: str
    section: Literal["regular", "temporaria"] = "regular"
    note: str | None = None
    new_category: bool = False
    learn: bool = True


class StatementApply(BaseModel):
    items: list[StatementLine]


@app.post("/api/w/{ws_id}/statement/apply")
def apply_statement(ws_id: str, body: StatementApply):
    items = [{
        "year": i.year, "month": i.month, "category": i.category, "section": i.section,
        "amount": round(abs(i.amount), 2), "note": stmt.note_for(i.date, i.description, i.note),
        "new_category": i.new_category,
    } for i in body.items]
    with ops.transaction(store().file(ws_id)) as tx:  # expenses + learnt rules: one save, one Desfazer
        result = ops.add_expenses(store().file(ws_id), items)
        rules = _settings(ws_id).get("import_rules", {})
        learnt = False
        for i in body.items:
            key = stmt.merchant_key(i.description)
            if i.learn and key:
                rules[key] = {"category": i.category, "section": i.section}
                learnt = True
        if learnt:
            _save_settings(ws_id, import_rules=rules)
    return _done(ws_id, result | tx.result)


class StatementNote(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    section: Literal["regular", "temporaria"] = "regular"
    category: str
    index: int = Field(ge=0)
    expected: float
    note: str = Field(max_length=120)


class StatementNotes(BaseModel):
    items: list[StatementNote]


@app.post("/api/w/{ws_id}/statement/notes")
def statement_notes(ws_id: str, body: StatementNotes):
    """Add the bank description to expenses that were already in the sheet."""
    return _done(ws_id, ops.set_expense_notes(store().file(ws_id), [i.model_dump() for i in body.items]))


class ExpenseToIncome(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    section: Literal["regular", "temporaria"] = "regular"
    category: str
    index: int = Field(ge=0)
    expected: float = Field(lt=0)
    note: str | None = Field(default=None, max_length=120)
    income_category: str | None = None
    merchant: str | None = None  # learn merchant → income category


class ExpensesToIncome(BaseModel):
    items: list[ExpenseToIncome]


@app.post("/api/w/{ws_id}/statement/to-income")
def statement_to_income(ws_id: str, body: ExpensesToIncome):
    """Negative expenses that are really income: move them to "Outras receitas"."""
    learn = [(i.merchant, i.income_category) for i in body.items if i.merchant and i.income_category]
    with ops.transaction(store().file(ws_id)) as tx:  # move + learnt rules: one save
        out = ops.move_expenses_to_income(store().file(ws_id), [i.model_dump(exclude={"merchant"}) for i in body.items])
        if learn:
            rules = _settings(ws_id).get("income_rules", {})
            rules.update(dict(learn))
            _save_settings(ws_id, income_rules=rules)
    return _done(ws_id, out | tx.result)


@app.post("/api/w/{ws_id}/undo")
def undo(ws_id: str):
    return _done(ws_id, {"restored": ops.undo(store().file(ws_id))})


@app.post("/api/w/{ws_id}/redo")
def redo(ws_id: str):
    return _done(ws_id, {"restored": ops.redo(store().file(ws_id))})


# ------------------------------------------------------------------ IRS

def _custom_periods(ws_id: str | None) -> dict:
    if not ws_id:
        return {}
    return _settings(ws_id).get("irs_periods", {})


def _periods(ws_id: str | None) -> dict:
    return irs.all_periods(_custom_periods(ws_id))


@app.get("/api/irs/tables")
def irs_tables(ws: str | None = None):
    return irs.tables_summary(_custom_periods(ws))


class PeriodIn(BaseModel):
    name: str
    effective_from: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    effective_to: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    factor: float | None = Field(default=None, gt=0, le=2)
    factor_except_last: bool = False      # the factor doesn't apply in the last bracket (Nov 2026 rule)
    copy_from: str | None = None          # create: start from this period's tables
    tables: dict | None = None            # update: full tables {id: {name, brackets}}
    source: str | None = None


def _validate_tables(tables: dict) -> None:
    for tid, t in tables.items():
        bs = t.get("brackets") or []
        if not bs or bs[-1].get("ate") is not None:
            raise ops.OpError(f"Tabela {tid}: o último escalão tem de ser 'sem limite'")
        last = -1.0
        for b in bs[:-1]:
            if b.get("ate") is None or b["ate"] <= last:
                raise ops.OpError(f"Tabela {tid}: limites dos escalões têm de ser crescentes")
            last = b["ate"]
        for b in bs:
            if not 0 <= b.get("taxa", -1) < 1:
                raise ops.OpError(f"Tabela {tid}: taxa inválida")


@app.post("/api/w/{ws_id}/irs/periods")
def add_period(ws_id: str, body: PeriodIn):
    periods = _custom_periods(ws_id)
    base = _periods(ws_id).get(body.copy_from or "")
    if not base:
        raise ops.OpError("Escolhe o período de onde copiar as tabelas")
    pid = f"custom-{body.effective_from}"
    n = 2
    while pid in periods:
        pid, n = f"custom-{body.effective_from}-{n}", n + 1
    periods[pid] = {
        "name": body.name.strip() or pid, "source": body.source or f"Ajuste do utilizador (cópia de {base.get('name') or base['id']})",
        "effective_from": body.effective_from, "effective_to": body.effective_to, "factor": body.factor,
        "factor_except_last": body.factor_except_last, "tables": body.tables or base["tables"],
    }
    _validate_tables(periods[pid]["tables"])
    _save_settings(ws_id, irs_periods=periods)
    return {"id": pid}


@app.put("/api/w/{ws_id}/irs/periods/{pid}")
def update_period(ws_id: str, pid: str, body: PeriodIn):
    periods = _custom_periods(ws_id)
    if pid not in periods:
        official = irs.load_tables().get(pid)
        if not official:
            raise HTTPException(404, "Período não existe")
        # editing an official period: a copy of it with the same id takes its place (delete = back to official)
        periods[pid] = json.loads(json.dumps({k: v for k, v in official.items()}))
    p = periods[pid]
    p.update(name=body.name.strip() or pid, effective_from=body.effective_from,
             effective_to=body.effective_to, factor=body.factor, factor_except_last=body.factor_except_last)
    if body.source is not None:
        p["source"] = body.source
    if body.tables is not None:
        _validate_tables(body.tables)
        p["tables"] = body.tables
    _save_settings(ws_id, irs_periods=periods)
    return {"id": pid}


@app.delete("/api/w/{ws_id}/irs/periods/{pid}")
def delete_period(ws_id: str, pid: str):
    periods = _custom_periods(ws_id)
    periods.pop(pid, None)
    _save_settings(ws_id, irs_periods=periods)
    return {"ok": True}


class SimulateIn(BaseModel):
    gross: float = Field(gt=0)
    year: int
    month: int | None = None
    table: str | None = None
    situacao: Literal["nao_casado", "casado_dois_titulares", "casado_unico_titular"] | None = None
    deficiencia: bool = False
    dependentes: int = Field(default=0, ge=0)
    dependentes_deficiencia: int = Field(default=0, ge=0)
    conjuge_deficiencia: bool = False
    duodecimos: bool = False
    taxa_ss: float = 0.11
    outros: float = 0.0
    ws: str | None = None


@app.post("/api/irs/simulate")
def irs_simulate(body: SimulateIn):
    table = irs.resolve_table(body.situacao, body.dependentes, body.deficiencia) if body.situacao else (body.table or "I")
    r = irs.withholding(body.gross, year=body.year, month=body.month, table=table,
                        dependentes=body.dependentes, duodecimos=body.duodecimos, situacao=body.situacao,
                        dependentes_deficiencia=body.dependentes_deficiencia, conjuge_deficiencia=body.conjuge_deficiencia,
                        taxa_ss=body.taxa_ss, outros=body.outros, periods=_periods(body.ws))
    return r.to_dict()
