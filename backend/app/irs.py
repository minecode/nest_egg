"""Portuguese IRS withholding (retenção na fonte) for employment income, mainland.

Tables come from app/data/irs_tables.json (official despachos; see 'source' per year).
The gross→net calculation mirrors the user's spreadsheet formulas:

    retenção  = trunc(R×taxa − parcela − dep×n) + trunc((R×taxa − parcela − dep×n) / 6 × duodécimos)
    SS        = trunc(R×11%) + trunc(R×11%) / 6 × duodécimos
    líquido   = R + R/6×duodécimos − retenção − SS + outros (subsídio de refeição, acertos…)

'duodécimos' = 1 when the holiday and Christmas subsidies are paid in twelfths (2/12 = 1/6
of the base each month), 0 otherwise.
"""

from __future__ import annotations

import json
import math
from dataclasses import asdict, dataclass
from functools import lru_cache
from pathlib import Path

TABLES_FILE = Path(__file__).parent / "data" / "irs_tables.json"


@lru_cache
def load_tables() -> dict:
    data = json.loads(TABLES_FILE.read_text(encoding="utf-8"))
    for p in data.values():  # a period with no tables of its own (e.g. a factor on another period's tables)
        if "tables_from" in p:
            p["tables"] = data[p.pop("tables_from")]["tables"]
    return data


def all_periods(custom: dict | None = None) -> dict[str, dict]:
    """Built-in periods (official despachos) plus the workspace's own ones (adjustments
    published mid-year, or corrections). Each period: effective_from, optional effective_to,
    optional factor (multiplier on the monthly withholding), tables."""
    out = {k: dict(v, id=k, custom=False) for k, v in load_tables().items()}
    for k, v in (custom or {}).items():
        out[k] = dict(v, id=k, custom=True, overrides=k in out)
    return out


def pick_period(year: int, month: int | None, periods: dict[str, dict]) -> dict:
    """Latest period in force on the 1st of (year, month)."""
    from datetime import date

    d = date(year, month or 1, 1).isoformat()
    live = [p for p in periods.values()
            if p["effective_from"] <= d and (not p.get("effective_to") or p["effective_to"] >= d)]
    if not live:
        return min(periods.values(), key=lambda p: p["effective_from"])
    return max(live, key=lambda p: (p["effective_from"], p.get("custom", False)))


def available_years() -> list[int]:
    return sorted({int(p["effective_from"][:4]) for p in load_tables().values()})


def table_year(year: int) -> int:
    """Kept for compatibility: the year of the period in force in January of `year`."""
    return int(pick_period(year, 1, all_periods())["effective_from"][:4])


def resolve_table(situacao: str, dependentes: int, deficiencia: bool = False) -> str:
    """Map the household situation to the official table id.

    situacao: 'nao_casado' | 'casado_dois_titulares' | 'casado_unico_titular'
    """
    if situacao not in {"nao_casado", "casado_dois_titulares", "casado_unico_titular"}:
        raise ValueError(f"Situação desconhecida: {situacao}")
    if not deficiencia:
        if situacao == "casado_unico_titular":
            return "III"
        if situacao == "nao_casado" and dependentes > 0:
            return "II"
        return "I"
    if situacao == "casado_unico_titular":
        return "VII"
    if dependentes == 0:
        return "IV"
    return "V" if situacao == "nao_casado" else "VI"


# Despachos 2025/2026: extra parcela a abater per dependent with ≥60% incapacidade (84,82 €, or
# 42,41 € per titular when married with two holders) and for a casado único titular whose spouse
# has ≥60% incapacidade (135,71 €).
DEP_DEFICIENCIA = {False: 84.82, True: 42.41}
CONJUGE_DEFICIENCIA = 135.71

SITUACOES = {
    "nao_casado": "Não casado",
    "casado_dois_titulares": "Casado, dois titulares",
    "casado_unico_titular": "Casado, único titular",
}


def situation_of_table(table: str) -> str:
    """Best guess for old profiles that only stored the table."""
    return {"II": "nao_casado", "V": "nao_casado", "III": "casado_unico_titular", "VII": "casado_unico_titular",
            "VI": "casado_dois_titulares"}.get(table, "nao_casado")


def _trunc(x: float) -> float:
    """Excel ROUNDDOWN(x, 0): truncate towards zero."""
    return float(math.trunc(round(x, 6)))


@dataclass
class IrsResult:
    year: int
    table: str
    table_name: str
    base: float
    taxa: float
    parcela: float
    retencao: float  # positive amount withheld for the month (incl. duodécimos)
    taxa_ss: float
    seguranca_social: float  # positive
    duodecimos: bool
    outros: float
    liquido: float
    notes: list[str]
    period: str = ""

    def to_dict(self) -> dict:
        return asdict(self)


def withholding(
    base: float,
    *,
    year: int,
    month: int | None = None,
    table: str = "I",
    dependentes: int = 0,
    duodecimos: bool = False,
    taxa_ss: float = 0.11,
    outros: float = 0.0,
    periods: dict[str, dict] | None = None,
    situacao: str | None = None,
    dependentes_deficiencia: int = 0,
    conjuge_deficiencia: bool = False,
) -> IrsResult:
    """situacao (optional, for the extra deductions): 'nao_casado' | 'casado_dois_titulares' |
    'casado_unico_titular'. dependentes_deficiencia: how many of the dependentes have ≥60%
    incapacidade. conjuge_deficiencia: spouse with ≥60% incapacidade and no cat. A/H income
    (casado único titular only)."""
    data = pick_period(year, month, periods or all_periods())
    tdata = data["tables"].get(table)
    if not tdata:
        raise ValueError(f"Tabela {table} não existe no período {data['id']}")
    brackets = tdata["brackets"]
    bracket = next(b for b in brackets if b["ate"] is None or base <= b["ate"])
    taxa = bracket["taxa"]
    notes = []
    if dependentes >= 3 and taxa > 0:
        taxa = round(taxa - 0.01, 6)
        notes.append("3 ou mais dependentes: taxa reduzida em 1 p.p.")
    p = bracket["parcela"]
    parcela = p["taxa"] * p["coef"] * (p["const"] - base) if isinstance(p, dict) else float(p)
    dep = (bracket.get("parcela_dependente") or 0.0) * dependentes
    extra = DEP_DEFICIENCIA[situacao == "casado_dois_titulares"] * min(dependentes_deficiencia, dependentes)
    if conjuge_deficiencia and (situacao == "casado_unico_titular" or (situacao is None and table in ("III", "VII"))):
        extra += CONJUGE_DEFICIENCIA
    if extra and taxa > 0:
        dep += extra
        notes.append(f"Deficiência (dependente/cônjuge): mais {extra:.2f} € a abater.")
    monthly = max(0.0, base * taxa - parcela - dep)

    factor = data.get("factor")
    if factor not in (None, 1, 1.0):
        top = data.get("factor_except_last") and bracket is brackets[-1]
        if top:
            notes.append(f"Período {data.get('name') or data['id']}: último escalão, sem o fator × {factor:g}.")
        else:
            monthly *= factor
            notes.append(f"Período {data.get('name') or data['id']}: retenção × {factor:g}.")

    duo = 1 if duodecimos else 0
    retencao = _trunc(_trunc(monthly) + _trunc(monthly / 6 * duo))
    ss_month = _trunc(base * taxa_ss)
    ss = ss_month + ss_month / 6 * duo
    liquido = base + base / 6 * duo - retencao - ss + outros
    return IrsResult(
        year=year, table=table, table_name=tdata["name"], base=base, taxa=taxa,
        parcela=round(parcela + dep, 2), retencao=round(retencao, 2), taxa_ss=taxa_ss,
        seguranca_social=round(ss, 2), duodecimos=bool(duo), outros=outros,
        liquido=round(liquido, 2), notes=notes, period=data["id"],
    )


def tables_summary(custom: dict | None = None) -> dict:
    out = {}
    for k, p in sorted(all_periods(custom).items(), key=lambda kv: kv[1]["effective_from"]):
        out[k] = {
            "id": k,
            "name": p.get("name") or k,
            "source": p.get("source", ""),
            "effective_from": p["effective_from"],
            "effective_to": p.get("effective_to"),
            "factor": p.get("factor"),
            "factor_except_last": bool(p.get("factor_except_last")),
            "custom": p["custom"],
            "overrides": p.get("overrides", False),
            "tables": {t: {"name": v["name"], "brackets": v["brackets"]} for t, v in p["tables"].items()},
        }
    return out
