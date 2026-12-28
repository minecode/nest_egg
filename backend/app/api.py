"""The API's handlers and request models, free of any web framework (roadmap ADR-003).

app/router.py dispatches them inside the browser's Web Worker (Pyodide); app/main.py
registers the same functions on FastAPI for the development server and the tests.
"""

from __future__ import annotations


import tempfile
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel as _PydanticModel, ConfigDict, Field, model_validator

from . import accounts as acc
from . import people as ppl
from . import reconciliation as rec
from . import savings_rule as srule
from . import statement as stmt
from . import app_settings
from . import main_account
from . import workbook_ops as ops
from . import years as yrs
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
from .xlsx_writer import FileProblem

class BaseModel(_PydanticModel):
    """Base for every request body. NaN/Infinity are refused: JSON from the browser may carry
    them, and a NaN amount was written into the sheet as =SUM(...,nan), which Excel shows as
    #NAME? and every later edit of that cell then rejected."""
    model_config = ConfigDict(allow_inf_nan=False)


router = Router()
router.user_errors(WorkspaceError, ops.OpError, FileProblem, status=400)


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
        if exc.code != "not_found":  # e.g. a workbook in an old format (ADR-0007): its own code
            raise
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
        path=store().file(ws_id, checked=False),  # the user's own file, whatever its format
    )


@router.delete("/api/workspaces/{ws_id}")
def delete_workspace(ws_id: str):
    store().delete(ws_id)
    return {"ok": True}


# ------------------------------------------------------------------ reading

@router.get("/api/w/{ws_id}/meta")
def meta(ws_id: str):
    r = repo(ws_id)
    book = wb(ws_id)
    horizon = yrs.horizon(book.values())
    shown = yrs.visible(r.tab_names(), ops._today(), horizon)  # the same «today» as the writes
    settings = book.settings()
    return {
        "workspace": store().get(ws_id) | {"settings": settings},
        "household": settings.get("household") or None,  # the name given when the file was created (P0-1), or None
        # the years the app shows: the file's up to this year + the horizon, then the ones still to come (P0-2);
        # a year still to come reads as empty and the first write into it creates it
        "years": shown,
        "year_horizon": horizon,
        "hidden_years": [y for y in r.years() if y not in shown],  # in the file, after the horizon: never deleted
        "tabs": r.tab_names(),
        "people": r.people(),
        "today": r.today.isoformat(),
    }


def _year(ws_id: str, year: int):
    """(repository, income, expenses) of a year. A year still to come (P0-2) reads as its first write would
    create it, without writing."""
    r = repo(ws_id)
    years = yrs.WithYearsToCome(r, ops._today(), yrs.horizon(wb(ws_id).values()))
    return r, years.income(year), years.expenses(year)


@router.get("/api/w/{ws_id}/summary/{year}")
def summary(ws_id: str, year: int):
    r, income, expenses = _year(ws_id, year)
    if income is None and expenses is None:
        raise ApiError(404, f"Sem dados para {year}")
    return build_summary(year, income, expenses, r.summary_sheet(), r.today)


@router.get("/api/w/{ws_id}/income/{year}")
def income(ws_id: str, year: int):
    r, data, _ = _year(ws_id, year)
    if data is None:
        raise ApiError(404, f"O ficheiro não tem receitas de {year}")
    return income_detail(data, r.today)


@router.get("/api/w/{ws_id}/expenses/{year}")
def expenses(ws_id: str, year: int):
    _, _, data = _year(ws_id, year)
    if data is None:
        raise ApiError(404, f"O ficheiro não tem despesas de {year}")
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


class YearHorizonIn(BaseModel):
    years: int = Field(ge=0, le=yrs.MAX_HORIZON)


@router.put("/api/w/{ws_id}/year-horizon")
def put_year_horizon(ws_id: str, body: YearHorizonIn):
    """How many years after this one the app shows (P0-2). Years of the file after it are hidden, never deleted."""
    return _done(ws_id, app_settings.write(store().file(ws_id), **{yrs.KEY: body.years}))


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
    """The engine for a workspace's file (refused unless it is the current format, ADR-0007)."""
    try:
        path = store().file(ws_id)
    except WorkspaceError as exc:
        if exc.code != "not_found":  # e.g. a workbook in an old format (ADR-0007): its own code
            raise
        raise ApiError(404, str(exc))
    return Workbook(path)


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


class ExpenseCellReplace(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    section: Literal["regular", "temporaria"]
    category: str
    expected: float


@router.post("/api/w/{ws_id}/expenses/cell/replace-with-value")
def replace_expense_cell_with_value(ws_id: str, body: ExpenseCellReplace):
    """S4 of ADR-0008 (#229): a value the app cannot split becomes one expense with the same amount."""
    return _done(ws_id, ops.replace_expense_cell_with_value(store().file(ws_id), **body.model_dump()))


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
    """A net salary (ADR-0009: no gross salary and no IRS)."""
    year: int
    month: int = Field(ge=1, le=12)
    person_index: int = Field(ge=0)
    net: float
    outros: float = 0.0
    recebido: bool = True
    scope: Literal["mes", "a_partir"] = "mes"
    until_year: int | None = None
    until_month: int | None = Field(default=None, ge=1, le=12)
    extras: list["ExtraIn"] | None = None  # subsídios/prémios (net); None keeps what the sheet has
    extras_all_months: bool = False


@router.post("/api/w/{ws_id}/income/salary")
def set_salary(ws_id: str, body: SalaryIn):
    return _done(ws_id, wb(ws_id).set_salary(body.model_dump()))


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


class OtherIncomeConvert(BaseModel):
    """An income already recorded that is the money of a movement with `account`, or the salary of `person_index` (#348).
    The rest as in OtherIncomeItemIn."""
    year: int
    month: int = Field(ge=1, le=12)
    index: int = Field(ge=0)
    expected: float
    account: str | None = None
    person_index: int | None = Field(default=None, ge=0)
    amount: float | None = None
    note: str | None = Field(default=None, max_length=120)
    to_year: int | None = None
    to_month: int | None = Field(default=None, ge=1, le=12)
    date: str | None = Field(default=None, max_length=10)  # absent = keep the item's date; null or "" = clear

    @model_validator(mode="after")
    def _one_kind(self):
        if bool(self.account) == (self.person_index is not None):
            raise ValueError("either account or person_index")
        return self


@router.post("/api/w/{ws_id}/income/other/convert")
def convert_other_income(ws_id: str, body: OtherIncomeConvert):
    return _done(ws_id, wb(ws_id).convert_other_income(**_edit_fields(body)))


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
    """Credits of a bank statement: the missing ones to add as other income (`add`), and the category /
    description of the ones already in the sheet (`notes`). Learns merchant → category."""
    add: list[OtherIncomeStmt] = []
    notes: list[OtherIncomeNote] = []


class EventIn(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    text: str | None = None


@router.post("/api/w/{ws_id}/events")
def set_event(ws_id: str, body: EventIn):
    return _done(ws_id, ops.set_event(store().file(ws_id), **body.model_dump()))


class GoalShown(BaseModel):
    """What the screen shows of a goal: checked before changing it (#106). `when` as the goal's `date`."""
    name: str
    value: float
    when: str
    metric: str
    note: str | None = None


class GoalIn(BaseModel):
    name: str
    value: float = Field(gt=0)
    when: str
    metric: Literal["total", "poupanca", "investimento", "disponivel", "outras_contas"] = "total"
    note: str | None = None


class GoalUpdate(GoalIn):
    expected: GoalShown


class GoalDelete(BaseModel):
    expected: GoalShown


@router.post("/api/w/{ws_id}/goals")
def add_goal(ws_id: str, body: GoalIn):
    return _done(ws_id, ops.add_goal(store().file(ws_id), **body.model_dump()))


@router.put("/api/w/{ws_id}/goals/{row}")
def update_goal(ws_id: str, row: int, body: GoalUpdate):
    return _done(ws_id, ops.update_goal(store().file(ws_id), row, **body.model_dump()))


@router.post("/api/w/{ws_id}/goals/{row}/delete")
def delete_goal(ws_id: str, row: int, body: GoalDelete):
    return _done(ws_id, ops.delete_goal(store().file(ws_id), row, expected=body.expected.model_dump()))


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
    year: int | None = None                             # temporaria
    kind: Literal["group", "category"] | None = None    # regular: which of the two has that name
    group: str | None = None                            # regular: the category's group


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
    values, formulas = workbook_grids(store().file(ws_id))
    data = acc.read_accounts(values)
    sheet = r.summary_sheet()
    rows = timeline(sheet, r.today)["rows"] if sheet else []
    months = [(x["year"], x["month"]) for x in rows]
    data["balances"] = acc.balances(data, months)
    data["entries"] = acc.entries(data)
    data["main"] = [{"year": x["year"], "month": x["month"], "saldo": x["available"], "is_future": x["is_future"]} for x in rows]
    data["main_opening"] = main_account.read(ops.Context(values, formulas), r, data["movements"])
    data["today"] = r.today.isoformat()
    return data


class MainOpeningIn(BaseModel):
    value: float | None  # None: 0; without it, 422


@router.put("/api/w/{ws_id}/accounts/main")
def set_main_opening(ws_id: str, body: MainOpeningIn):
    """The balance the main account started with (Configurações A2; #311)."""
    return _done(ws_id, main_account.set_opening(store().file(ws_id), value=body.value))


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


class MoveEnd(BaseModel):
    kind: Literal["main", "account", "outside"]
    name: str | None = None


class MoveShown(BaseModel):
    """What the screen shows of a movement or an income: checked before changing it (#106)."""
    type: Literal["movimento", "rendimento"]
    year: int
    month: int = Field(ge=1, le=12)
    amount: float
    source: MoveEnd | None = None
    target: MoveEnd
    note: str | None = None
    income: str | None = None


class MoveAdd(MoveShown):
    until_month: int | None = Field(default=None, ge=1, le=12)


class MoveUpdate(MoveShown):
    expected: MoveShown


class MoveDelete(BaseModel):
    expected: MoveShown


@router.post("/api/w/{ws_id}/accounts/movements")
def add_movement(ws_id: str, body: MoveAdd):
    return _done(ws_id, acc.add_entry(store().file(ws_id), **body.model_dump()))


@router.put("/api/w/{ws_id}/accounts/movements/{row}")
def update_movement(ws_id: str, row: int, body: MoveUpdate):
    return _done(ws_id, acc.update_entry(store().file(ws_id), row=row, **body.model_dump()))


@router.post("/api/w/{ws_id}/accounts/movements/{row}/delete")
def delete_movement(ws_id: str, row: int, body: MoveDelete):
    return _done(ws_id, acc.delete_entry(store().file(ws_id), row=row, expected=body.expected.model_dump()))


# ------------------------------------------------------------------ the Disponível's limit (Configurações A5; #216)

@router.get("/api/w/{ws_id}/savings-rule")
def savings_rule(ws_id: str):
    """The Disponível's limit (the overview's alert; savings_rule.read)."""
    from .workbook_cache import workbook_grids

    values, formulas = workbook_grids(store().file(ws_id))
    return srule.read(ops.Context(values, formulas))


class AvailableLimitIn(BaseModel):
    limit: float | None = Field(default=None, gt=0)


@router.put("/api/w/{ws_id}/savings-rule")
def update_savings_rule(ws_id: str, body: AvailableLimitIn):
    return _done(ws_id, srule.set_limit(store().file(ws_id), value=body.limit))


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
                   year: FormField | None = None, month: FormField | None = None, account: FormField | None = None):
    # `account`: the one the user says the statement is of (#344); empty = the main account
    # form fields arrive as text in both transports: one validation, one 422 shape for both
    period = StatementPeriod.model_validate({k: v for k, v in (("year", year), ("month", month)) if v not in (None, "")})
    data = file.data  # parsed in memory, never stored
    if not data[:5] == b"%PDF-":
        raise ops.OpError("O ficheiro não é um PDF")
    try:
        parsed = stmt.parse_pdf(data, password, year=period.year, month=period.month)
    except stmt.StatementError as exc:
        raise ops.OpError(str(exc), exc.code)
    return wb(ws_id).reconcile_statement(parsed, account or None)


class StatementLine(BaseModel):
    date: str
    description: str
    amount: float
    year: int
    month: int = Field(ge=1, le=12)
    category: str | None = None  # null: to categorise later (the extraordinary category «Sem categoria»)
    section: Literal["regular", "temporaria"] = "regular"
    note: str | None = None
    new_category: bool = False
    learn: bool = True


class StatementNote(BaseModel):
    year: int
    month: int = Field(ge=1, le=12)
    section: Literal["regular", "temporaria"] = "regular"
    category: str
    index: int = Field(ge=0)
    expected: float
    note: str = Field(max_length=120)
    date: str | None = Field(default=None, max_length=10)  # the movement's day; null keeps the item's date


class StatementMove(BaseModel):
    """A movement of the statement that is money moved between its account and another one: `account`, or the main
    account (`kind` main). In the statement of another account also from or to outside every account, or an income of it
    (`rendimento`)."""
    date: str
    description: str
    amount: float  # as in the statement: below 0 it went to the account, above 0 it came from there
    year: int
    month: int = Field(ge=1, le=12)
    kind: Literal["account", "main", "outside", "rendimento"] = "account"
    account: str | None = None  # with `kind` account
    note: str | None = Field(default=None, max_length=120)

    @model_validator(mode="after")
    def _has_account(self):
        if (self.kind == "account") != bool(self.account):
            raise ValueError("account goes with kind 'account'")
        return self


class StatementSalary(BaseModel):
    """A credit that is the salary of a person: that month's salary becomes this amount, received."""
    year: int
    month: int = Field(ge=1, le=12)
    person_index: int = Field(ge=0)
    amount: float = Field(gt=0)


class StatementApply(BaseModel):
    """What the user accepted in the review, in one save: the debits to add as expenses (`items`), the
    bank description of expenses already in the sheet (`notes`), the credits (`income`), the movements
    between accounts (`moves`) and the salaries (`salaries`). `account`: the one the statement is of, null for the
    main account."""
    items: list[StatementLine] = []
    notes: list[StatementNote] = []
    income: OtherIncomeBatch = OtherIncomeBatch()
    moves: list[StatementMove] = []
    salaries: list[StatementSalary] = []
    account: str | None = None


@router.post("/api/w/{ws_id}/statement/apply")
def apply_statement(ws_id: str, body: StatementApply):
    data = body.model_dump()
    return _done(ws_id, wb(ws_id).apply_statement(data["items"], data["notes"], data["income"], data["moves"], data["salaries"],
                                                    data["account"] or None))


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
