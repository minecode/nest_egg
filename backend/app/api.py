"""The API's handlers and request models, free of any web framework (roadmap ADR-003).

app/router.py dispatches them inside the browser's Web Worker (Pyodide); app/main.py
registers the same functions on FastAPI for the development server and the tests.
"""

from __future__ import annotations


import tempfile
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel as _PydanticModel, ConfigDict, Field

from . import accounts as acc
from . import irs
from . import people as ppl
from . import reconciliation as rec
from . import savings_rule as srule
from . import irs_situation as sit_mod
from . import statement as stmt
from . import workbook_ops as ops
from .config import load_settings
from .engine import Workbook
from .repository import (
    LegacyRepository,
    income_history,
    build_summary,
    expenses_detail,
    income_detail,
    timeline,
)
from .router import ApiError, FileResult, FormField, Router, Upload
from .sources import XlsxSource
from .workspaces import WorkspaceError, WorkspaceStore

class BaseModel(_PydanticModel):
    """Base for every request body. NaN/Infinity are refused: JSON from the browser may carry
    them, and a NaN amount was written into the sheet as =SUM(...,nan), which Excel shows as
    #NAME? and every later edit of that cell then rejected."""
    model_config = ConfigDict(allow_inf_nan=False)


router = Router()
router.user_errors(WorkspaceError, ops.OpError, status=400)


_folder = None  # FolderStore set by worker_api.boot(): the browser's single folder


@lru_cache
def store() -> WorkspaceStore:
    if _folder is not None:  # never seeds, never touches WORKSPACES_DIR
        return _folder
    s = load_settings()
    st = WorkspaceStore(s.workspaces_dir)
    if s.seed_xlsx:
        st.seed("Principal", s.seed_xlsx)
    return st


def repo(ws_id: str) -> LegacyRepository:
    try:
        path = store().file(ws_id)
    except WorkspaceError as exc:
        raise ApiError(404, str(exc))
    return LegacyRepository(XlsxSource(path))


def _upload_to_temp(upload: Upload) -> Path:
    if not (upload.filename or "").lower().endswith(".xlsx"):
        raise WorkspaceError("Escolhe um ficheiro .xlsx", "file_invalid")
    fd, tmp = tempfile.mkstemp(suffix=".xlsx")
    with open(fd, "wb") as fh:
        fh.write(upload.data)
    return Path(tmp)


# ------------------------------------------------------------------ workspaces

@router.get("/api/workspaces")
def list_workspaces():
    return {"workspaces": store().list()}


@router.post("/api/workspaces")
def create_workspace(name: FormField, file: Upload):
    tmp = _upload_to_temp(file)
    try:
        return store().create(name, tmp, file.filename)
    finally:
        tmp.unlink(missing_ok=True)


class Rename(BaseModel):
    name: str


@router.patch("/api/workspaces/{ws_id}")
def rename_workspace(ws_id: str, body: Rename):
    return store().rename(ws_id, body.name)


@router.put("/api/workspaces/{ws_id}/file")
def replace_workspace_file(ws_id: str, file: Upload):
    tmp = _upload_to_temp(file)
    try:
        return store().replace_file(ws_id, tmp, file.filename)
    finally:
        tmp.unlink(missing_ok=True)


@router.get("/api/workspaces/{ws_id}/file")
def download_workspace_file(ws_id: str):
    ws = store().get(ws_id)
    return FileResult(
        filename=f"{ws['name']}.xlsx",
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        path=store().file(ws_id),
    )


@router.delete("/api/workspaces/{ws_id}")
def delete_workspace(ws_id: str):
    store().delete(ws_id)
    return {"ok": True}


# ------------------------------------------------------------------ reading

@router.get("/api/w/{ws_id}/meta")
def meta(ws_id: str):
    r = repo(ws_id)
    return {
        "workspace": store().get(ws_id) | {"settings": wb(ws_id).settings()},
        "salary_mode": wb(ws_id).salary_mode(),
        "years": r.years(),
        "tabs": r.tab_names(),
        "people": r.people(),
        "today": r.today.isoformat(),
    }


@router.get("/api/w/{ws_id}/summary/{year}")
def summary(ws_id: str, year: int):
    r = repo(ws_id)
    income, expenses = r.income(year), r.expenses(year)
    if income is None and expenses is None:
        raise ApiError(404, f"Sem dados para {year}")
    return build_summary(year, income, expenses, r.summary_sheet(), r.today)


@router.get("/api/w/{ws_id}/income/{year}")
def income(ws_id: str, year: int):
    r = repo(ws_id)
    data = r.income(year)
    if data is None:
        raise ApiError(404, f"Sem separador de receitas para {year}")
    return income_detail(data, r.today)


@router.get("/api/w/{ws_id}/expenses/{year}")
def expenses(ws_id: str, year: int):
    data = repo(ws_id).expenses(year)
    if data is None:
        raise ApiError(404, f"Sem separador de despesas para {year}")
    return expenses_detail(data)


@router.get("/api/w/{ws_id}/timeline")
def get_timeline(ws_id: str):
    tl = wb(ws_id).timeline()
    if tl is None:
        raise ApiError(404, "Sem separador Sumário")
    return tl


class ProjectionIn(BaseModel):
    until: int | None = Field(default=None, ge=2000, le=2100)
    income_growth: float = Field(default=0, ge=-0.5, le=0.5)
    expense_growth: float = Field(default=0, ge=-0.5, le=0.5)
    return_savings: float = Field(default=0, ge=-0.5, le=0.5)
    return_investments: float = Field(default=0, ge=-0.5, le=0.5)


@router.get("/api/w/{ws_id}/projection")
def get_projection(ws_id: str):
    return wb(ws_id).projection()


@router.put("/api/w/{ws_id}/projection")
def put_projection(ws_id: str, body: ProjectionIn):
    return wb(ws_id).set_projection(body.model_dump())


@router.get("/api/w/{ws_id}/analytics")
def get_analytics(ws_id: str):
    """Every month of every year (income, expenses by category, forecast, net worth) for the
    analytics page: time windows and comparisons are computed in the browser."""
    from .analytics import analytics
    r = repo(ws_id)
    return analytics(r, r.today)


@router.get("/api/w/{ws_id}/goals")
def goals(ws_id: str):
    return wb(ws_id).goals()


@router.post("/api/w/{ws_id}/refresh")
def refresh(ws_id: str):
    repo(ws_id).refresh()
    return {"ok": True}


# ------------------------------------------------------------------ writing

def wb(ws_id: str) -> Workbook:
    """The engine for a workspace's file. Settings still in workspaces.json (before P0-5) are
    handed over so the first use copies them into the workbook."""
    try:
        path = store().file(ws_id)
    except WorkspaceError as exc:
        raise ApiError(404, str(exc))
    return Workbook(path, legacy_settings=store().get(ws_id).get("settings"))


def _done(ws_id: str, result: dict) -> dict:
    store().touch(ws_id)
    return result


class ExpenseIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    category: str
    amount: float
    section: Literal["regular", "temporaria"] = "regular"
    note: str | None = None
    new_category: bool = False
    date: str | None = Field(default=None, max_length=10)  # "YYYY-MM-DD"; null or "" = no date (ADR-0006)


@router.post("/api/w/{ws_id}/expenses")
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
    date: str | None = Field(default=None, max_length=10)  # absent = keep the item's date; null or "" = clear


def _edit_fields(body: BaseModel) -> dict:
    """The edit's fields; "date" only when the request sent it (absent keeps the item's date)."""
    data = body.model_dump()
    if "date" not in body.model_fields_set:
        data.pop("date", None)
    return data


@router.post("/api/w/{ws_id}/expenses/item")
def edit_expense_item(ws_id: str, body: ExpenseItemEdit):
    return _done(ws_id, ops.edit_expense_item(store().file(ws_id), **_edit_fields(body)))


class ExpenseBatch(BaseModel):
    items: list[ExpenseIn]


@router.post("/api/w/{ws_id}/expenses/batch")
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


class SalaryModeIn(BaseModel):
    mode: Literal["bruto", "liquido"]


@router.put("/api/w/{ws_id}/salary-mode")
def set_salary_mode(ws_id: str, body: SalaryModeIn):
    """Gross pay with IRS tables, or net pay only (no IRS). A permanent setting kept in the workbook."""
    return _done(ws_id, wb(ws_id).set_salary_mode(body.mode))


@router.post("/api/w/{ws_id}/income/salary")
def set_salary(ws_id: str, body: SalaryIn):
    return _done(ws_id, wb(ws_id).set_salary(body.model_dump()))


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


@router.get("/api/w/{ws_id}/irs/situation")
def get_situations(ws_id: str):
    return {"entries": wb(ws_id).situations(), "labels": sit_mod.LABELS, "people": repo(ws_id).people()}


@router.put("/api/w/{ws_id}/irs/situation")
def put_situations(ws_id: str, body: SituationsIn):
    return _done(ws_id, sit_mod.write(store().file(ws_id), [e.model_dump() for e in body.entries]))


@router.get("/api/w/{ws_id}/irs/check")
def irs_check(ws_id: str):
    return sit_mod.check(repo(ws_id), wb(ws_id).situations(), _periods(ws_id))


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


@router.post("/api/w/{ws_id}/irs/recalc")
def irs_recalc(ws_id: str, body: RecalcIn):
    return _done(ws_id, sit_mod.recalc(store().file(ws_id), [i.model_dump() for i in body.items],
                                       wb(ws_id).situations(), _periods(ws_id), body.mode))


@router.post("/api/w/{ws_id}/income/extras")
def set_salary_extras(ws_id: str, body: SalaryExtrasIn):
    return _done(ws_id, ops.set_salary_extras(store().file(ws_id), **body.model_dump()))


class ReceivedIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    person_index: int = Field(ge=0)
    recebido: bool


@router.post("/api/w/{ws_id}/income/future-pending")
def mark_future_pending(ws_id: str):
    return _done(ws_id, ops.mark_future_pending(store().file(ws_id)))


@router.post("/api/w/{ws_id}/income/received")
def set_received(ws_id: str, body: ReceivedIn):
    return _done(ws_id, ops.set_received(store().file(ws_id), **body.model_dump()))


class OtherIncomeIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    amount: float
    note: str | None = None
    category: str | None = None
    date: str | None = Field(default=None, max_length=10)  # "YYYY-MM-DD"; null or "" = no date (ADR-0006)


@router.post("/api/w/{ws_id}/income/other")
def add_other_income(ws_id: str, body: OtherIncomeIn):
    return _done(ws_id, ops.add_other_income(store().file(ws_id), **body.model_dump()))


@router.get("/api/w/{ws_id}/income-history")
def get_income_history(ws_id: str):
    r = repo(ws_id)
    custom = wb(ws_id).settings().get("income_categories", [])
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
    date: str | None = Field(default=None, max_length=10)  # absent = keep the item's date; null or "" = clear


@router.post("/api/w/{ws_id}/income/other/item")
def edit_other_income_item(ws_id: str, body: OtherIncomeItemIn):
    return _done(ws_id, ops.edit_other_income_item(store().file(ws_id), **_edit_fields(body)))


class OtherIncomeNote(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    index: int = Field(ge=0)
    expected: float
    note: str | None = None
    category: str | None = None
    merchant: str | None = None  # learn merchant → category for the next statements
    date: str | None = Field(default=None, max_length=10)  # the movement's day; null keeps the item's date


class OtherIncomeStmt(OtherIncomeIn):
    merchant: str | None = None


class OtherIncomeBatch(BaseModel):
    add: list[OtherIncomeStmt] = []
    notes: list[OtherIncomeNote] = []


@router.post("/api/w/{ws_id}/statement/income")
def statement_income(ws_id: str, body: OtherIncomeBatch):
    """Credits of a bank statement: add the missing ones as other income, and categorise /
    describe the ones already in the sheet. Learns merchant → category."""
    return _done(ws_id, wb(ws_id).statement_income([x.model_dump() for x in body.add], [x.model_dump() for x in body.notes]))


class EventIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    text: str | None = None


@router.post("/api/w/{ws_id}/events")
def set_event(ws_id: str, body: EventIn):
    return _done(ws_id, ops.set_event(store().file(ws_id), **body.model_dump()))


class GoalIn(BaseModel):
    name: str
    value: float = Field(gt=0)
    when: str
    metric: Literal["total", "poupanca", "investimento", "disponivel", "outras_contas"] = "total"
    note: str | None = None


@router.post("/api/w/{ws_id}/goals")
def add_goal(ws_id: str, body: GoalIn):
    return _done(ws_id, ops.add_goal(store().file(ws_id), **body.model_dump()))


@router.put("/api/w/{ws_id}/goals/{row}")
def update_goal(ws_id: str, row: int, body: GoalIn):
    return _done(ws_id, ops.update_goal(store().file(ws_id), row, **body.model_dump()))


@router.delete("/api/w/{ws_id}/goals/{row}")
def delete_goal(ws_id: str, row: int):
    return _done(ws_id, ops.delete_goal(store().file(ws_id), row))


# ------------------------------------------------------------------ categories (settings)

@router.get("/api/w/{ws_id}/categories")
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


@router.post("/api/w/{ws_id}/categories")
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


@router.post("/api/w/{ws_id}/categories/rename")
def rename_category(ws_id: str, body: CategoryRename):
    return _done(ws_id, wb(ws_id).rename_category(**body.model_dump()))


# ------------------------------------------------------------------ people (settings)

@router.get("/api/w/{ws_id}/people")
def list_people(ws_id: str):
    return {"people": repo(ws_id).people()}


class PersonIn(BaseModel):
    name: str


class PersonRename(BaseModel):
    old: str
    new: str


COLOR_KINDS = ("people", "accounts", "types", "groups", "categories", "temporary")


class ColorIn(BaseModel):
    kind: Literal["people", "accounts", "types", "groups", "categories", "temporary"]
    name: str
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")  # None = back to the default


@router.put("/api/w/{ws_id}/colors")
def set_color(ws_id: str, body: ColorIn):
    return _done(ws_id, wb(ws_id).set_color(body.kind, body.name, body.color))


@router.post("/api/w/{ws_id}/people")
def add_person(ws_id: str, body: PersonIn):
    return _done(ws_id, ppl.add_person(store().file(ws_id), name=body.name))


@router.post("/api/w/{ws_id}/people/rename")
def rename_person(ws_id: str, body: PersonRename):
    return _done(ws_id, wb(ws_id).rename_person(body.old, body.new))


@router.post("/api/w/{ws_id}/people/remove")
def remove_person(ws_id: str, body: PersonIn):
    return _done(ws_id, wb(ws_id).remove_person(body.name))


# ------------------------------------------------------------------ emergency fund (#182)

class FundTarget(BaseModel):
    kind: Literal["amount", "months"]
    value: float = Field(gt=0, le=1e12)  # months: a whole number from 1 to 60 (checked by the engine)


class FundSource(BaseModel):
    kind: Literal["available", "savings", "investments", "account"]
    name: str | None = Field(default=None, max_length=200)  # the account, when kind is 'account'


class EmergencyFundIn(BaseModel):
    target: FundTarget
    source: FundSource


@router.get("/api/w/{ws_id}/emergency-fund")
def get_emergency_fund(ws_id: str):
    return wb(ws_id).emergency_fund()


@router.put("/api/w/{ws_id}/emergency-fund")
def put_emergency_fund(ws_id: str, body: EmergencyFundIn):
    return _done(ws_id, wb(ws_id).set_emergency_fund(body.model_dump(exclude_none=True)))


@router.delete("/api/w/{ws_id}/emergency-fund")
def delete_emergency_fund(ws_id: str):
    return _done(ws_id, wb(ws_id).remove_emergency_fund())


# ------------------------------------------------------------------ accounts

@router.get("/api/w/{ws_id}/accounts")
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


@router.post("/api/w/{ws_id}/accounts/enable")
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


@router.post("/api/w/{ws_id}/accounts/types")
def add_account_type(ws_id: str, body: TypeIn):
    return _done(ws_id, acc.add_type(store().file(ws_id), **body.model_dump()))


@router.put("/api/w/{ws_id}/accounts/types")
def update_account_type(ws_id: str, body: TypeUpdate):
    return _done(ws_id, wb(ws_id).update_account_type(**body.model_dump()))


@router.post("/api/w/{ws_id}/accounts/types/delete")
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


@router.post("/api/w/{ws_id}/accounts")
def add_account(ws_id: str, body: AccountIn):
    return _done(ws_id, acc.add_account(store().file(ws_id), **body.model_dump()))


@router.put("/api/w/{ws_id}/accounts")
def update_account(ws_id: str, body: AccountUpdate):
    return _done(ws_id, wb(ws_id).update_account(**body.model_dump()))


@router.post("/api/w/{ws_id}/accounts/delete")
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


@router.post("/api/w/{ws_id}/accounts/movements")
def set_movement(ws_id: str, body: MovementIn):
    return _done(ws_id, acc.set_movement(store().file(ws_id), **body.model_dump()))


@router.post("/api/w/{ws_id}/accounts/movements/batch")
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


@router.post("/api/w/{ws_id}/accounts/liquidations")
def add_liquidation(ws_id: str, body: LiquidationIn):
    return _done(ws_id, acc.add_liquidation(store().file(ws_id), **body.model_dump()))


@router.put("/api/w/{ws_id}/accounts/liquidations/{row}")
def update_liquidation(ws_id: str, row: int, body: LiquidationIn):
    return _done(ws_id, acc.update_liquidation(store().file(ws_id), row=row, **body.model_dump()))


@router.delete("/api/w/{ws_id}/accounts/liquidations/{row}")
def delete_liquidation(ws_id: str, row: int):
    return _done(ws_id, acc.delete_liquidation(store().file(ws_id), row=row))


# ------------------------------------------------------------------ the Disponível's limit (Configurações A5; #216)

@router.get("/api/w/{ws_id}/savings-rule")
def savings_rule(ws_id: str):
    """The Disponível's limit (the overview's alert) and, for an old workbook that still moves money to savings on
    its own, what the one-time conversion keeps (savings_rule.read)."""
    from .workbook_cache import workbook_grids

    values, formulas = workbook_grids(store().file(ws_id))
    out = srule.read(ops.Context(values, formulas))
    data = acc.read_accounts(values)
    out["accounts_enabled"] = data["enabled"]
    out["savings_accounts"] = [a["name"] for a in data["accounts"] if a["bucket"] == "Poupança"]
    return out


class AvailableLimitIn(BaseModel):
    limit: float | None = Field(default=None, gt=0)


class SavingsRuleConvertIn(BaseModel):
    account: str | None = Field(default=None, max_length=200)


@router.put("/api/w/{ws_id}/savings-rule")
def update_savings_rule(ws_id: str, body: AvailableLimitIn):
    return _done(ws_id, srule.set_limit(store().file(ws_id), value=body.limit))


@router.post("/api/w/{ws_id}/savings-rule/convert")
def savings_rule_convert(ws_id: str, body: SavingsRuleConvertIn):
    return _done(ws_id, srule.convert(store().file(ws_id), account=body.account))


# ------------------------------------------------------------------ monthly reconciliation

@router.get("/api/w/{ws_id}/reconciliation")
def reconciliation(ws_id: str):
    from .workbook_cache import workbook_grids

    r = repo(ws_id)
    sheet = r.summary_sheet()
    if sheet is None:
        raise ApiError(404, "Sem separador Sumário")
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


@router.post("/api/w/{ws_id}/reconciliation")
def set_real_balances(ws_id: str, body: RealBalances):
    if not body.items:
        raise ops.OpError("Nada para gravar")
    return _done(ws_id, rec.set_balances(store().file(ws_id), [i.model_dump() for i in body.items]))


# ------------------------------------------------------------------ bank statement

class StatementPeriod(BaseModel):
    """The period the user says the statement covers (owner decision 2026-12-16): never read
    from the document. No month = a yearly statement."""
    year: int = Field(ge=2000, le=2099)
    month: int | None = Field(default=None, ge=1, le=12)


@router.post("/api/w/{ws_id}/statement")
def read_statement(ws_id: str, file: Upload, password: FormField | None = None,
                   year: FormField | None = None, month: FormField | None = None):
    # form fields arrive as text in both transports: one validation, one 422 shape for both
    period = StatementPeriod.model_validate({k: v for k, v in (("year", year), ("month", month)) if v not in (None, "")})
    data = file.data  # parsed in memory, never stored
    if not data[:5] == b"%PDF-":
        raise ops.OpError("O ficheiro não é um PDF")
    try:
        parsed = stmt.parse_pdf(data, password, year=period.year, month=period.month)
    except stmt.StatementError as exc:
        raise ops.OpError(str(exc), exc.code)
    return wb(ws_id).reconcile_statement(parsed)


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


@router.post("/api/w/{ws_id}/statement/apply")
def apply_statement(ws_id: str, body: StatementApply):
    return _done(ws_id, wb(ws_id).apply_statement([i.model_dump() for i in body.items]))


class StatementNote(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    section: Literal["regular", "temporaria"] = "regular"
    category: str
    index: int = Field(ge=0)
    expected: float
    note: str = Field(max_length=120)
    date: str | None = Field(default=None, max_length=10)  # the movement's day; null keeps the item's date


class StatementNotes(BaseModel):
    items: list[StatementNote]


@router.post("/api/w/{ws_id}/statement/notes")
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
    date: str | None = Field(default=None, max_length=10)  # the movement's day; null keeps the item's date


class ExpensesToIncome(BaseModel):
    items: list[ExpenseToIncome]


@router.post("/api/w/{ws_id}/statement/to-income")
def statement_to_income(ws_id: str, body: ExpensesToIncome):
    """Negative expenses that are really income: move them to "Outras receitas"."""
    return _done(ws_id, wb(ws_id).statement_to_income([i.model_dump() for i in body.items]))


@router.post("/api/w/{ws_id}/undo")
def undo(ws_id: str):
    return _done(ws_id, wb(ws_id).undo())


@router.post("/api/w/{ws_id}/redo")
def redo(ws_id: str):
    return _done(ws_id, wb(ws_id).redo())


# ------------------------------------------------------------------ IRS

def _custom_periods(ws_id: str | None) -> dict:
    return wb(ws_id).custom_periods() if ws_id else {}


def _periods(ws_id: str | None) -> dict:
    return irs.all_periods(_custom_periods(ws_id))


@router.get("/api/irs/tables")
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


@router.post("/api/w/{ws_id}/irs/periods")
def add_period(ws_id: str, body: PeriodIn):
    return wb(ws_id).add_irs_period(**body.model_dump())


@router.put("/api/w/{ws_id}/irs/periods/{pid}")
def update_period(ws_id: str, pid: str, body: PeriodIn):
    try:
        return wb(ws_id).update_irs_period(pid, **body.model_dump())
    except LookupError as exc:
        raise ApiError(404, str(exc))


@router.delete("/api/w/{ws_id}/irs/periods/{pid}")
def delete_period(ws_id: str, pid: str):
    return wb(ws_id).delete_irs_period(pid)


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


@router.post("/api/irs/simulate")
def irs_simulate(body: SimulateIn):
    table = irs.resolve_table(body.situacao, body.dependentes, body.deficiencia) if body.situacao else (body.table or "I")
    r = irs.withholding(body.gross, year=body.year, month=body.month, table=table,
                        dependentes=body.dependentes, duodecimos=body.duodecimos, situacao=body.situacao,
                        dependentes_deficiencia=body.dependentes_deficiencia, conjuge_deficiencia=body.conjuge_deficiencia,
                        taxa_ss=body.taxa_ss, outros=body.outros, periods=_periods(body.ws))
    return r.to_dict()
