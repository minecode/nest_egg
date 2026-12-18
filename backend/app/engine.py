"""The engine's service layer (roadmap P0-3): every action the app offers on one workbook,
callable without HTTP. FastAPI (app/main.py) only maps requests to these methods; the
browser runtime (Pyodide in a Web Worker, ADR-002) will call the same ones.

A Workbook is one data file (and its backups next to it). It knows nothing about the
workspace registry: settings that belong to the data live in the file ('_app' sheet), and
a caller that still has pre-P0-5 settings hands them in as legacy_settings once.

Actions that touch the workbook more than once (e.g. a payslip and the IRS profile it
teaches) run in one transaction: one save, one backup, one Desfazer.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from . import accounts as acc
from . import app_settings, irs
from . import emergency_fund as fund_mod
from . import irs_situation as sit_mod
from . import people as ppl
from . import savings_rule as srule
from . import statement as stmt
from . import workbook_ops as ops
from .repository import LegacyRepository, goals_status, timeline
from .sources import XlsxSource
from .workbook_cache import workbook_grids

OpError = ops.OpError


class Workbook:
    def __init__(self, path: Path, legacy_settings: dict | None = None, today: date | None = None):
        self.path = Path(path)
        self._legacy = legacy_settings or {}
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
        """Settings from the '_app' sheet. A workbook without one gets the legacy settings
        copied in on first use (idempotent: Desfazer back to before it just copies again)."""
        values = self.values()
        if app_settings.present(values):
            return app_settings.read(values)
        legacy = {k: v for k, v in self._legacy.items() if k in app_settings.KEYS and v}
        if not legacy:
            return {}
        app_settings.write(self.path, **legacy)
        return app_settings.read(self.values())

    def save_settings(self, **changes) -> dict:
        return app_settings.write(self.path, **changes)

    def custom_periods(self) -> dict:
        return self.settings().get("irs_periods", {})

    def periods(self) -> dict:
        return irs.all_periods(self.custom_periods())

    def situations(self) -> list[dict]:
        return sit_mod.read(self.values())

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
            values, formulas = workbook_grids(self.path)
            sr = srule.read(ops.Context(values, formulas))
            rule = projection.Rule(sr["present"] and sr["active"], sr["threshold"], sr["amount"])
            extra = projection.extend(tl["rows"], cfg, rule)
        tl["rows"] += extra
        tl["sheet_end"] = sheet_end
        tl["projection"] = cfg
        return tl

    def goals(self) -> dict:
        r = self.repo
        items = ops.read_goals(self.values())
        tl = self.timeline(r)
        return {"goals": items if tl is None else goals_status(items, tl, r.today)}

    def salary_mode(self) -> str:
        """'bruto' (gross pay, IRS tables and withholding) or 'liquido' (net pay only, no IRS).
        The setting wins; without one, a workbook that already has gross bases is 'bruto' (nothing
        changes for it) and any other is 'liquido'."""
        mode = self.settings().get("salary_mode")
        if mode:
            return mode
        r = self.repo
        for y in r.years():
            inc = r.income(y)
            if inc and any(s.base for s in inc.payslips):
                return "bruto"
        return "liquido"

    # ------------------------------------------------------------ settings-only actions

    def set_salary_mode(self, mode: str) -> dict:
        """Switching never rewrites payslips already in the sheet, so switching back restores
        everything."""
        result = self.save_settings(salary_mode=mode)
        return {"salary_mode": self.salary_mode(), **result}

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

    def _rename_profile(self, old: str, new: str | None) -> None:
        with self.transaction():
            profiles = self.settings().get("irs_profiles", {})
            if old in profiles:
                p = profiles.pop(old)
                if new:
                    profiles[new] = p
                self.save_settings(irs_profiles=profiles)

    # ------------------------------------------------------------ income

    def set_salary(self, data: dict) -> dict:
        """A payslip (gross or net), the IRS situation it implies and the profile it teaches,
        in one save. `data` is the salary form (main.SalaryIn)."""
        data = dict(data)
        person = data.pop("profile_person", None)
        situacao, deficiencia = data.pop("situacao", None), data.pop("deficiencia", False)
        if situacao:
            data["table"] = irs.resolve_table(situacao, data.get("dependentes") or 0, deficiencia)
        data["situacao"] = situacao
        uy, um = data.pop("until_year", None), data.pop("until_month", None)
        data["until"] = (uy, um or 12) if uy else None
        mode, year, month, index = data["mode"], data["year"], data["month"], data["person_index"]
        if mode == "bruto" and self.salary_mode() == "liquido":
            raise OpError("Estás a usar o vencimento líquido. Para calcular a partir do bruto, muda o modo nas Definições.", "precondition")
        situation_changed = False
        with self.transaction() as tx:
            if mode == "bruto":
                # the IRS situation is kept month by month in 'Situação IRS': a different one from
                # this month on is recorded there, and every month uses the one in force at the time
                people = self.repo.people()
                who = people[index] if index < len(people) else None
                entries = self.situations()
                if who and situacao:
                    new = {"year": year, "month": month, "person": who, "situacao": situacao,
                           "dependentes": data.get("dependentes") or 0,
                           "dependentes_deficiencia": data.get("dependentes_deficiencia") or 0,
                           "deficiencia": deficiencia, "conjuge_deficiencia": data.get("conjuge_deficiencia") or False}
                    cur = sit_mod.at(entries, who, year, month)
                    keys = ("situacao", "dependentes", "dependentes_deficiencia", "deficiencia", "conjuge_deficiencia")
                    if not cur or any(bool(cur[k]) != bool(new[k]) if isinstance(new[k], bool) else cur[k] != new[k] for k in keys):
                        entries = [e for e in entries if not (e["person"] == who and (e["year"], e["month"]) == (year, month))]
                        sit_mod.write(self.path, entries + [new])
                        entries = sit_mod.normalized(entries + [new])  # saved when the block ends
                        situation_changed = True
                if who and entries:
                    data["situation_for"] = lambda y, m: sit_mod.at(entries, who, y, m)
            result = ops.set_salary(self.path, **data, periods=self.periods())
            if person and mode == "bruto":
                profiles = self.settings().get("irs_profiles", {})
                profiles[person] = {
                    "situacao": situacao, "deficiencia": deficiencia, "table": data["table"],
                    **{k: data.get(k) for k in ("dependentes", "dependentes_deficiencia", "conjuge_deficiencia",
                                                "duodecimos", "taxa_ss", "outros", "gross")},
                }
                self.save_settings(irs_profiles=profiles)
        return result | tx.result | {"situation_changed": situation_changed}

    # ------------------------------------------------------------ bank statements

    def statement_income(self, add: list[dict], notes: list[dict]) -> dict:
        """Credits of a statement: add the missing ones as other income, and categorise /
        describe the ones already in the sheet. Learns merchant → category."""
        if not add and not notes:
            raise OpError("Nada para gravar")
        learn = [(x["merchant"], x["category"]) for x in [*add, *notes] if x.get("merchant") and x.get("category")]
        out: dict = {}
        with self.transaction() as tx:
            if add:
                out |= ops.add_other_incomes(self.path, [{k: x.get(k) for k in ("year", "month", "amount", "note", "category", "date")}
                                                         | {"strict_date": False} for x in add])
            if notes:
                out |= ops.set_other_income_notes(self.path, [{k: v for k, v in x.items() if k != "merchant"} for x in notes])
            if learn:
                rules = self.settings().get("income_rules", {})
                rules.update(dict(learn))
                self.save_settings(income_rules=rules)
        return out | tx.result

    def apply_statement(self, lines: list[dict]) -> dict:
        """Debits of a statement as expenses, and the merchant → category rules they teach."""
        items = [{
            "year": i["year"], "month": i["month"], "category": i["category"], "section": i.get("section", "regular"),
            "amount": round(abs(i["amount"]), 2), "note": stmt.note_text(i["description"], i.get("note")),
            "date": i["date"], "strict_date": False,  # the bank's day, even if the user picked another month
            "new_category": i.get("new_category", False),
        } for i in lines]
        with self.transaction() as tx:
            result = ops.add_expenses(self.path, items)
            rules = self.settings().get("import_rules", {})
            learnt = False
            for i in lines:
                key = stmt.merchant_key(i["description"])
                if i.get("learn", True) and key:
                    rules[key] = {"category": i["category"], "section": i.get("section", "regular")}
                    learnt = True
            if learnt:
                self.save_settings(import_rules=rules)
        return result | tx.result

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

    def reconcile_statement(self, parsed) -> dict:
        s = self.settings()
        return stmt.reconcile(parsed, self.repo, s.get("import_rules", {}), s.get("income_rules", {}))

    # ------------------------------------------------------------ renames that settings follow

    def rename_category(self, old: str, new: str, section: str = "regular", year: int | None = None) -> dict:
        with self.transaction() as tx:  # category + its colour + rules: one save
            result = ops.rename_category(self.path, old=old, new=new, section=section, year=year)
            self._rename_color(("temporary",) if section == "temporaria" else ("groups", "categories"), old, new.strip())
            rules = self.settings().get("import_rules", {})
            hit = [r for r in rules.values() if r.get("category") == old and r.get("section", "regular") == section]
            for r in hit:
                r["category"] = new.strip()
            if hit:
                self.save_settings(import_rules=rules)
        return result | tx.result

    def rename_person(self, old: str, new: str) -> dict:
        with self.transaction() as tx:  # name + profile + colour: one save
            result = ppl.rename_person(self.path, old=old, new=new)
            self._rename_profile(old, new.strip())
            self._rename_color(("people",), old, new.strip())
        return result | tx.result

    def remove_person(self, name: str) -> dict:
        result = ppl.remove_person(self.path, name=name)  # structural: its own save
        with self.transaction():
            self._rename_profile(name, None)
            self._rename_color(("people",), name, None)
        return result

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

    # ------------------------------------------------------------ custom IRS tables

    def add_irs_period(self, *, name: str, effective_from: str, effective_to: str | None = None,
                       factor: float | None = None, factor_except_last: bool = False,
                       copy_from: str | None = None, tables: dict | None = None, source: str | None = None) -> dict:
        with self.transaction():
            periods = self.custom_periods()
            base = self.periods().get(copy_from or "")
            if not base:
                raise OpError("Escolhe o período de onde copiar as tabelas")
            pid = f"custom-{effective_from}"
            n = 2
            while pid in periods:
                pid, n = f"custom-{effective_from}-{n}", n + 1
            periods[pid] = {
                "name": name.strip() or pid,
                "source": source or f"Ajuste do utilizador (cópia de {base.get('name') or base['id']})",
                "effective_from": effective_from, "effective_to": effective_to, "factor": factor,
                "factor_except_last": factor_except_last, "tables": tables or base["tables"],
            }
            validate_tables(periods[pid]["tables"])
            self.save_settings(irs_periods=periods)
        return {"id": pid}

    def update_irs_period(self, pid: str, *, name: str, effective_from: str, effective_to: str | None = None,
                          factor: float | None = None, factor_except_last: bool = False,
                          tables: dict | None = None, source: str | None = None, copy_from: str | None = None) -> dict:
        with self.transaction():
            periods = self.custom_periods()
            if pid not in periods:
                official = irs.load_tables().get(pid)
                if not official:
                    raise LookupError("Período não existe")
                # editing an official period: a copy with the same id takes its place (delete = back to official)
                periods[pid] = json.loads(json.dumps(official))
            p = periods[pid]
            p.update(name=name.strip() or pid, effective_from=effective_from, effective_to=effective_to,
                     factor=factor, factor_except_last=factor_except_last)
            if source is not None:
                p["source"] = source
            if tables is not None:
                validate_tables(tables)
                p["tables"] = tables
            self.save_settings(irs_periods=periods)
        return {"id": pid}

    def delete_irs_period(self, pid: str) -> dict:
        with self.transaction():
            periods = self.custom_periods()
            periods.pop(pid, None)
            self.save_settings(irs_periods=periods)
        return {"ok": True}

    # ------------------------------------------------------------ history

    def undo(self) -> dict:
        return {"restored": ops.undo(self.path)}

    def redo(self) -> dict:
        return {"restored": ops.redo(self.path)}


def validate_tables(tables: dict) -> None:
    for tid, t in tables.items():
        bs = t.get("brackets") or []
        if not bs or bs[-1].get("ate") is not None:
            raise OpError(f"Tabela {tid}: o último escalão tem de ser 'sem limite'")
        last = -1.0
        for b in bs[:-1]:
            if b.get("ate") is None or b["ate"] <= last:
                raise OpError(f"Tabela {tid}: limites dos escalões têm de ser crescentes")
            last = b["ate"]
        for b in bs:
            if not 0 <= b.get("taxa", -1) < 1:
                raise OpError(f"Tabela {tid}: taxa inválida")
