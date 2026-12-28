"""The engine's service layer (roadmap P0-3): every action the app offers on one workbook,
callable without HTTP. FastAPI (app/main.py) only maps requests to these methods; the
browser runtime (Pyodide in a Web Worker, ADR-002) will call the same ones.

A Workbook is one data file (and its backups next to it). It knows nothing about the
workspace registry: settings that belong to the data live in the file ('_app' sheet), which every
workbook of the current format has (ADR-0007).

Actions that touch the workbook more than once (e.g. a category, its colour and its import
rules) run in one transaction: one save, one backup, one Desfazer.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path

from . import accounts as acc
from . import app_settings
from . import emergency_fund as fund_mod
from . import people as ppl
from . import savings_rule as srule
from . import statement as stmt
from . import workbook_ops as ops
from .parsing import join_item_note
from .repository import LegacyRepository, goals_status, timeline
from .sources import XlsxSource
from .workbook_cache import workbook_grids

OpError = ops.OpError


class Workbook:
    def __init__(self, path: Path, today: date | None = None):
        self.path = Path(path)
        self._today = today

    # ------------------------------------------------------------ reading

    @property
    def repo(self) -> LegacyRepository:
        if self._today is None:
            return LegacyRepository(XlsxSource(self.path))
        return LegacyRepository(XlsxSource(self.path), today=self._today)

    def values(self):
        return workbook_grids(self.path)[0]

    def transaction(self):
        return ops.transaction(self.path)

    def settings(self) -> dict:
        """Settings from the '_app' sheet."""
        return app_settings.read(self.values())

    def save_settings(self, **changes) -> dict:
        return app_settings.write(self.path, **changes)

    def projection(self) -> dict:
        from . import projection
        return projection.settings(self.settings().get("projection"))

    def timeline(self, r: LegacyRepository | None = None, sheet=None) -> dict | None:
        """The Sumário timeline plus the app's own projection after its last month, up to the
        year chosen in the projection settings. None when there is no Sumário."""
        from . import projection

        r = r or self.repo
        sheet = sheet if sheet is not None else r.summary_sheet()
        if sheet is None:
            return None
        tl = timeline(sheet, r.today)
        cfg = self.projection()
        for x in tl["rows"]:
            x["extrapolated"] = False
        sheet_end = {"year": tl["rows"][-1]["year"], "month": tl["rows"][-1]["month"]} if tl["rows"] else None
        extra = []
        if cfg["until"] and tl["rows"]:
            extra = projection.extend(tl["rows"], cfg, srule.projection_transfers(self.values()))
        tl["rows"] += extra
        tl["sheet_end"] = sheet_end
        tl["projection"] = cfg
        return tl

    def goals(self) -> dict:
        r = self.repo
        items = ops.read_goals(self.values())
        tl = self.timeline(r)
        return {"goals": items if tl is None else goals_status(items, tl, r.today)}

    # ------------------------------------------------------------ settings-only actions

    def set_projection(self, cfg: dict) -> dict:
        self.save_settings(projection=cfg)
        return self.projection()

    def set_color(self, kind: str, name: str, color: str | None) -> dict:
        with self.transaction() as tx:  # read-modify-write under the workbook lock
            colors = self.settings().get("colors", {})
            bucket = colors.setdefault(kind, {})
            if color:
                bucket[name] = color.lower()
            else:
                bucket.pop(name, None)
            self.save_settings(colors=colors)
        return {"colors": colors, **tx.result}

    # ------------------------------------------------------------ the emergency fund (#182)

    def emergency_fund(self) -> dict:
        """The fund (or None) and whether its account is gone (the UI asks for another source)."""
        fund = self.settings().get(fund_mod.KEY)
        return {"fund": fund, "missing": fund_mod.missing(fund, self.values())}

    def set_emergency_fund(self, fund: dict) -> dict:
        """Create or replace the one fund: one commit, one backup, one Desfazer."""
        clean = fund_mod.clean(fund)
        if clean is None:
            raise OpError(f"A meta em meses é um número inteiro de 1 a {fund_mod.MAX_MONTHS}."
                          if (fund.get("target") or {}).get("kind") == "months" else "Escolhe uma meta e onde está o fundo.")
        with self.transaction() as tx:  # the account is checked under the workbook lock
            if clean["source"]["kind"] == "account":
                name = fund_mod.account_named(self.values(), clean["source"]["name"])
                if name is None:
                    raise OpError(f"A conta «{clean['source']['name']}» já não está disponível para o fundo. Escolhe outra.", "not_found")
                clean["source"]["name"] = name  # as the sheet spells it
            self.save_settings(**{fund_mod.KEY: clean})
        return {"fund": clean, "missing": False, **tx.result}

    def remove_emergency_fund(self) -> dict:
        with self.transaction() as tx:
            if self.settings().get(fund_mod.KEY) is None:
                raise OpError("Não há nenhum fundo de emergência para remover.", "not_found")
            self.save_settings(**{fund_mod.KEY: None})
        return {"fund": None, "missing": False, **tx.result}

    def _rename_fund_source(self, old: str, new: str) -> None:
        """Follow an account rename in the fund's source (inside the caller's transaction)."""
        fund = fund_mod.renamed(self.settings().get(fund_mod.KEY), old, new)
        if fund is not None:
            self.save_settings(**{fund_mod.KEY: fund})

    def _rename_color(self, kinds: tuple[str, ...], old: str, new: str | None) -> None:
        """Follow a rename (or removal, new=None) in the colour settings."""
        with self.transaction():
            colors = self.settings().get("colors", {})
            changed = False
            for k in kinds:
                bucket = colors.get(k) or {}
                if old in bucket:
                    c = bucket.pop(old)
                    if new:
                        bucket[new] = c
                    changed = True
            if changed:
                self.save_settings(colors=colors)

    # ------------------------------------------------------------ income

    def set_salary(self, data: dict) -> dict:
        """A net payslip (ADR-0009). `data` is the salary form (api.SalaryIn)."""
        data = dict(data)
        uy, um = data.pop("until_year", None), data.pop("until_month", None)
        data["until"] = (uy, um or 12) if uy else None
        return ops.set_salary(self.path, **data)

    # ------------------------------------------------------------ bank statements

    def statement_income(self, add: list[dict], notes: list[dict]) -> dict:
        """Credits of a statement: add the missing ones as other income, and categorise /
        describe the ones already in the sheet. Learns merchant → category."""
        if not add and not notes:
            raise OpError("Nada para gravar")
        learn = [(x["merchant"], x["category"]) for x in [*add, *notes] if x.get("merchant") and x.get("category")]
        out: dict = {}
        with self.transaction() as tx:
            if notes:  # first: they point at items by index, and an addition drops an empty item before them
                out |= ops.set_other_income_notes(self.path, [{k: v for k, v in x.items() if k != "merchant"} for x in notes])
            if add:
                out |= ops.add_other_incomes(self.path, [{k: x.get(k) for k in ("year", "month", "amount", "note", "category", "date")}
                                                         | {"strict_date": False} for x in add])
            if learn:
                rules = self.settings().get("income_rules", {})
                rules.update(dict(learn))
                self.save_settings(income_rules=rules)
        return out | tx.result

    def apply_statement(self, lines: list[dict], notes: list[dict] = (), income: dict | None = None,
                        moves: list[dict] = (), salaries: list[dict] = (), account: str | None = None) -> dict:
        """What the user accepted of a statement, in one save: debits as expenses (with the merchant →
        category rules they teach), the description of expenses already there (`notes`), and the
        credits (`income`: see statement_income). A debit with no category goes to the extraordinary
        category «Sem categoria» of its year, created when missing, and teaches nothing. `moves`: money
        that went to another account or came from one, neither an expense nor an income. `salaries`: a
        credit that is somebody's salary: the month's amount becomes the credit's, marked as received.

        `account`: the one the statement is of, None for the main account. In another account's statement a movement has
        two accounts, comes from outside or goes there, or is an income of the account. A debit with a category is an
        expense that account paid: the expense, which counts in the main account, and the same money from `account` to it."""
        income = income or {}
        credits, credit_notes = income.get("add") or [], income.get("notes") or []
        if not (lines or notes or credits or credit_notes or moves or salaries):
            raise OpError("Nada para adicionar")
        slips = {(i["year"], i["month"], i["person_index"]) for i in salaries}
        if len(slips) < len(salaries):  # the second one would take the place of the first
            raise OpError("Há mais do que um movimento para o mesmo vencimento. Deixa só um")
        if account is None:
            if any(i.get("kind", "account") != "account" for i in moves):
                raise OpError("Escolhe a conta do movimento")
        elif salaries:
            raise OpError("Um vencimento só se regista num extrato da conta principal")
        elif notes or credits or credit_notes:
            raise OpError("Uma receita só se regista num extrato da conta principal")
        elif any(not i.get("category") or i["amount"] >= 0 for i in lines):
            raise OpError("Só o dinheiro que saiu da conta pode ser uma despesa, e com uma categoria")
        items = [{
            "year": i["year"], "month": i["month"], "category": i.get("category") or stmt.UNCATEGORISED,
            "section": i.get("section", "regular") if i.get("category") else "temporaria",
            "amount": round(abs(i["amount"]), 2), "note": stmt.note_text(i["description"], i.get("note")),
            "date": i["date"], "strict_date": False,  # the bank's day, even if the user picked another month
            "new_category": i.get("new_category", False) or not i.get("category"),
        } for i in lines]
        def between(i: dict, other: dict | None) -> dict:
            return {"year": i["year"], "month": i["month"], "amount": i["amount"], "other": other,
                    "note": join_item_note(None, ops._parse_date(i["date"]), stmt.note_text(i["description"], i.get("note")))}

        ends = {"main": acc.MAIN, "outside": acc.OUTSIDE, "rendimento": None}
        rows = [between(i, ends[i["kind"]] if i.get("kind", "account") != "account" else acc.account_end(i["account"])) for i in moves]
        earned = sum(r["other"] is None for r in rows)
        out = {"added": [], "income_added": 0, "updated": 0, "skipped": 0, "moves_added": len(rows) - earned,
               "rendimentos_added": earned, "salaries_updated": len(slips)}
        if account is not None:
            rows += [between(i, acc.MAIN) for i in lines]
        with self.transaction() as tx:
            # the descriptions first: they point at items by index, and an addition may move them
            if notes:
                r = ops.set_expense_notes(self.path, list(notes))
                out["updated"] += r["updated"]
                out["skipped"] += len(r["skipped"])
            if credits or credit_notes:
                r = self.statement_income(credits, credit_notes)
                out["income_added"] = len(r.get("added", []))
                out["updated"] += r.get("updated", 0)
                out["skipped"] += len(r.get("skipped", []))
            if items:
                out["added"] = ops.add_expenses(self.path, items)["added"]
            if rows:
                acc.add_statement_moves(self.path, rows, acc.MAIN if account is None else acc.account_end(account))
            for i in salaries:  # the subsídios and other amounts the month already has stay, inside the new total
                ops.set_salary(self.path, year=i["year"], month=i["month"], person_index=i["person_index"], net=round(i["amount"], 2))
            learn = {stmt.merchant_key(i["description"]): {"category": i["category"], "section": i.get("section", "regular")}
                     for i in lines if i.get("learn", True) and i.get("category")}
            learn.pop("", None)
            if learn:
                self.save_settings(import_rules=self.settings().get("import_rules", {}) | learn)
        return out | tx.result

    def convert_other_income(self, *, year: int, month: int, index: int, expected: float, account: str | None = None,
                             person_index: int | None = None, amount: float | None = None, note: str | None = None,
                             to_year: int | None = None, to_month: int | None = None, date=ops.KEEP) -> dict:
        """An income already recorded that is something else (#348), in one save: the money of a movement with `account`
        (above 0 it came from there, below 0 it went there), or the salary of `person_index`. The income goes away, and
        its day and description go with the movement; the other fields are the ones to change on the way, as in
        edit_other_income_item. The salary is received when the day of the money, or the month of an income without one,
        is not still to come: the salary of December can be paid on 30 November."""
        if (account is None) == (person_index is None):
            raise OpError("Escolhe uma conta ou uma pessoa")
        at = (to_year or year, to_month or month)
        cleared = False
        with self.transaction() as tx:
            if self._is_linked_income(year, month, index):
                raise OpError("Um movimento em Contas já diz que o dinheiro dele é esta receita. Altera ou apaga primeiro esse movimento", "conflict")
            item = ops.edit_other_income_item(self.path, year=year, month=month, index=index, expected=expected, delete=True)["deleted"]
            value = round(item["amount"] if amount is None else amount, 2)
            _, when, text = ops.split_item_note(item.get("note"), year, month, with_category=True)
            when = when if date is ops.KEEP else ops._parse_date(date)
            if account is None:
                if value <= 0:
                    raise OpError("O vencimento tem de ser maior do que 0")
                ops.set_salary(self.path, year=at[0], month=at[1], person_index=person_index, net=value,
                               recebido=when <= ops._today() if when else not ops._is_future(year, month))
            else:
                cleared = ops._clear_moved_date(when, date is ops.KEEP, *at)
                line = ops._dated_note(None, None if cleared else when, text if note is None else note, *at)
                acc.add_statement_moves(self.path, [{"year": at[0], "month": at[1], "amount": value, "note": line,
                                                     "other": acc.account_end(account)}])
        return tx.result | ops._cleared(cleared)

    def _is_linked_income(self, year: int, month: int, index: int) -> bool:
        repo = self.repo
        incomes = [i | {"year": y, "month": h.month} for y in repo._tabs("receitas") if (inc := repo.income(y))
                   for h in inc.household for i in h.items]
        item = next((i for i in incomes if (i["year"], i["month"], i["index"]) == (year, month, index)), None)
        return item is not None and acc.has_income_link(acc.read_accounts(self.values()), incomes, item)

    def statement_to_income(self, items: list[dict]) -> dict:
        """Negative expenses that are really income: move them to "Outras receitas"."""
        learn = [(i["merchant"], i["income_category"]) for i in items if i.get("merchant") and i.get("income_category")]
        with self.transaction() as tx:
            out = ops.move_expenses_to_income(self.path, [{k: v for k, v in i.items() if k != "merchant"} for i in items])
            if learn:
                rules = self.settings().get("income_rules", {})
                rules.update(dict(learn))
                self.save_settings(income_rules=rules)
        return out | tx.result

    def reconcile_statement(self, parsed, account: str | None = None) -> dict:
        """`account`: the one the statement is of, None for the main account."""
        s = self.settings()
        from . import years
        repo = years.WithYearsToCome(self.repo, ops._today(), years.horizon(self.values()))
        if account is not None:
            return stmt.reconcile_account(parsed, repo, acc.account_name(self.values(), account))
        return stmt.reconcile(parsed, repo, s.get("import_rules", {}), s.get("income_rules", {}))

    # ------------------------------------------------------------ renames that settings follow

    def rename_category(self, old: str, new: str, section: str = "regular", year: int | None = None,
                        kind: str | None = None, group: str | None = None) -> dict:
        with self.transaction() as tx:  # category + its colour + rules: one save
            result = ops.rename_category(self.path, old=old, new=new, section=section, year=year, kind=kind, group=group)
            buckets = {"group": ("groups",), "category": ("categories",)}.get(kind, ("groups", "categories"))
            joined = result.pop("joined", False)  # the name of a later year: that one's colour stays
            self._rename_color(("temporary",) if section == "temporaria" else buckets, old, None if joined else new.strip())
            rules = {} if kind == "group" else self.settings().get("import_rules", {})
            hit = [r for r in rules.values() if r.get("category") == old and r.get("section", "regular") == section]
            for r in hit:
                r["category"] = new.strip()
            if hit:
                self.save_settings(import_rules=rules)
        return result | tx.result

    def rename_person(self, old: str, new: str) -> dict:
        with self.transaction() as tx:  # name + colour: one save
            result = ppl.rename_person(self.path, old=old, new=new)
            self._rename_color(("people",), old, new.strip())
        return result | tx.result

    def remove_person(self, name: str) -> dict:
        # structural, with the colour of the name removed (as stored) dropped in the same save: one backup, one Desfazer (#137)
        return ppl.remove_person(self.path, name=name, then=lambda r: self._rename_color(("people",), r["removed"], None))

    def update_account_type(self, **fields) -> dict:
        with self.transaction() as tx:
            result = acc.update_type(self.path, **fields)
            if fields.get("name"):
                self._rename_color(("types",), fields["old"], fields["name"].strip())
        return result | tx.result

    def update_account(self, **fields) -> dict:
        with self.transaction() as tx:
            result = acc.update_account(self.path, **fields)
            if fields.get("name"):
                self._rename_color(("accounts",), fields["old"], fields["name"].strip())
                self._rename_fund_source(fields["old"], fields["name"].strip())
        return result | tx.result

    # ------------------------------------------------------------ history

    def undo(self) -> dict:
        return {"restored": ops.undo(self.path)}

    def redo(self) -> dict:
        return {"restored": ops.redo(self.path)}

