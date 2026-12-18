"""The emergency fund (#182, ADR-0006 decision 2): one fund, kept in the hidden '_app' sheet under
the key 'emergency_fund', invisible in Excel. It is a lens over money that already exists: a target and
where the money lives. Progress, shortfall and months covered are computed in the browser (autonomy.ts),
over the same monthly expense as Autonomia.

  {"target": {"kind": "amount" | "months", "value": 9000 | 6},
   "source": {"kind": "available" | "savings" | "investments"} | {"kind": "account", "name": "Conta Poupança"}}

The value comes from a file the user can edit, so `clean` keeps only a well-formed fund (anything else
reads as no fund, without an error). An account source is matched by name, like the accounts sheet does
(`parsing.normalize`); renaming the account follows it (engine.update_account), deleting it leaves the
fund with its source «missing» until the user picks another one.
"""

from __future__ import annotations

import math

from .parsing import normalize

KEY = "emergency_fund"
TARGET_KINDS = ("amount", "months")
SOURCE_KINDS = ("available", "savings", "investments", "account")
MAX_MONTHS = 60  # fundo-emergencia.md §3 and ADR-0006: whole months from 1 to 60
MAX_AMOUNT = 1e12
RESERVE_BUCKETS = ("Poupança", "Investimento")  # an account source lives in one of these (never «Outras contas»)


def clean(value) -> dict | None:
    """A well-formed fund, normalised; None for anything else (a hand-edited or newer value)."""
    if not isinstance(value, dict):
        return None
    target, source = value.get("target"), value.get("source")
    if not isinstance(target, dict) or not isinstance(source, dict):
        return None
    kind, v = target.get("kind"), target.get("value")
    if kind not in TARGET_KINDS or isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    # compare before isfinite: a huge int (a hand-edited JSON) raises OverflowError there, which would break
    # every read of the settings instead of reading as «no fund»
    if v <= 0 or v > MAX_AMOUNT or not math.isfinite(v):
        return None
    if kind == "months":
        if v != int(v) or not 1 <= v <= MAX_MONTHS:
            return None
        v = int(v)
    else:
        v = round(float(v), 2)
        if v <= 0:
            return None
    skind = source.get("kind")
    if skind not in SOURCE_KINDS:
        return None
    out_source: dict = {"kind": skind}
    if skind == "account":
        name = source.get("name")
        if not isinstance(name, str) or not name.strip():
            return None
        out_source["name"] = name.strip()
    return {"target": {"kind": kind, "value": v}, "source": out_source}


def _reserve_accounts(values) -> list[str]:
    from . import accounts as acc

    data = acc.read_accounts(values)
    return [a["name"] for a in data["accounts"] if a["bucket"] in RESERVE_BUCKETS] if data["enabled"] else []


def account_named(values, name: str) -> str | None:
    """The savings or investment account called `name` (as the sheet spells it), or None."""
    return next((a for a in _reserve_accounts(values) if normalize(a) == normalize(name)), None)


def missing(fund: dict | None, values) -> bool:
    """True when the fund lives in an account that is no longer a savings or investment account."""
    if not fund or fund["source"]["kind"] != "account":
        return False
    return account_named(values, fund["source"]["name"]) is None


def renamed(fund: dict | None, old: str, new: str) -> dict | None:
    """The fund with its account source renamed, or None when the rename does not touch it."""
    if not fund or fund["source"]["kind"] != "account" or normalize(fund["source"]["name"]) != normalize(old):
        return None
    return {**fund, "source": {"kind": "account", "name": new}}
