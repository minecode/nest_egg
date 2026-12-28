"""Bank statement (PDF) import: parse transactions and reconcile them with the workbook.

The parser is generic (no bank-specific layout): it reads the PDF's words, groups them into
lines, takes lines that start with a date as transactions and the right-most amounts as
movement/balance. The sign of a movement comes, in order of preference, from
  1. the column it sits under ("Débito"/"Crédito" headers),
  2. the change in the running balance,
  3. an explicit "-" sign (statements with a single signed amount column).
Lines without a date that follow a transaction are continuations of its description; the last one
may carry the balance. A bank may print the balance only on the last movement of each day.

The period is the user's (owner decision 2026-12-16): the statement's year and month are never
read from the document. A monthly statement (year + month) keeps only the movements dated in that
month; a yearly one (year only) keeps those dated in that year, each in the month of its date.
The others are returned as "excluded" (not recorded, not reconciled). Dates printed without a
year take the chosen year; dates with a year are compared as printed.

Nothing is stored: the PDF is parsed in memory and only the expenses the user accepts are
written to the workbook (with a note "dd/mm descrição").
"""

from __future__ import annotations

import io
import re
from collections import Counter
from dataclasses import asdict, dataclass, field
from datetime import date

from .parsing import join_item_note, normalize, split_item_note

MONTHS = {
    "jan": 1, "fev": 2, "feb": 2, "mar": 3, "abr": 4, "apr": 4, "mai": 5, "may": 5, "jun": 6,
    "jul": 7, "ago": 8, "aug": 8, "set": 9, "sep": 9, "out": 10, "oct": 10, "nov": 11, "dez": 12, "dec": 12,
}

FULL_MONTHS = {"janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro",
               "outubro", "novembro", "dezembro", "january", "february", "march", "april", "june", "july",
               "august", "september", "october", "november", "december"}

UNCATEGORISED = "Sem categoria"  # extraordinary category of the debits the user adds with no category

_DATE_FULL = re.compile(r"^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$")
_DATE_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_DATE_SHORT = re.compile(r"^(\d{1,2})[-/.](\d{1,2})$")
_DAY_PREFIX = re.compile(r"^(\d{1,2})/(\d{1,2})(?:\s|$)")  # a «dd/mm» left in an item's text (outside its window)
_AMOUNT = re.compile(r"^[-+]?(?:\d{1,3}(?:[ .,'’]\d{3})+|\d+)[.,]\d{2}[-+]?$|^[-+]?\d+[.,]\d{2}(?:€|EUR)?$")
_SKIP_LINE = re.compile(r"saldo (inicial|anterior|final|disponivel|contabilistico)|total (dos )?movimentos|^a transportar|^transporte"
                        r"|^solde (initial|final|au)\b|^report a nouveau")
_OPENING_LINE = re.compile(r"saldo (inicial|anterior)|^solde initial|^report a nouveau")


class StatementError(ValueError):
    """A message for the user; code is the stable error code (docs/design/mensagens.md §3)."""

    def __init__(self, message: str = "", code: str = "validation"):
        super().__init__(message)
        self.code = code


@dataclass
class Transaction:
    date: str  # ISO
    description: str
    amount: float  # negative = debit (money out)
    balance: float | None = None
    sign_source: str = ""  # column | balance | sign | default
    page: int = 0
    extra: dict = field(default_factory=dict)


# ------------------------------------------------------------------ parsing helpers

def parse_amount(text: str) -> float | None:
    t = text.strip().replace("€", "").replace("EUR", "").replace(" ", " ").strip()
    if not t or not _AMOUNT.match(t.replace(" ", "")) and not _AMOUNT.match(t):
        return None
    neg = t.startswith("-") or t.endswith("-")
    t = t.strip("+-").replace(" ", "")
    # decimal separator = last of . or , followed by exactly two digits
    dec = t[-3]
    if dec not in ".,":
        return None
    whole = re.sub(r"[.,'’]", "", t[:-3])  # "1'234.50": Swiss thousands
    value = float(f"{whole}.{t[-2:]}")
    return -value if neg else value


def _valid_date(y: int, m: int, d: int) -> date | None:
    try:
        return date(y, m, d)
    except ValueError:
        return None


def _parse_date_token(tokens: list[str], i: int, year_hint: int | None, month_first: bool = False):
    """Return (date | (day, month) | (day, month, year), tokens consumed) for a date starting at
    tokens[i]. (day, month) is a date printed without a year; (day, month, year) a day no calendar
    has ("31-04-2026", "30/02/2026"): still a movement, imported as an invalid date.

    `year_hint`: the year the document itself prints most (format hint only, see _format_year_hint):
    a "dd/mm/yy" that is impossible or far from it is read as "yy/mm/dd" when that lands near it.
    Never the user's chosen year: a wrong choice must not change how a date is read.
    `month_first`: short dates are "mm.dd" (Millennium bcp prints "11.03" for 3 November)."""
    t = tokens[i]
    m = _DATE_ISO.match(t)
    if m:
        y, mon, day = int(m[1]), int(m[2]), int(m[3])
        d = _valid_date(y, mon, day)
        if d:
            return d, 1
        return ((day, mon, y), 1) if 1 <= day <= 31 and 1 <= mon <= 12 else (None, 0)
    m = _DATE_FULL.match(t)
    if m:
        day, mon, yy = int(m[1]), int(m[2]), m[3]
        y = int(yy) + 2000 if len(yy) == 2 else int(yy)
        d = _valid_date(y, mon, day)
        if len(yy) == 2 and year_hint and (d is None or abs(d.year - year_hint) > 1):
            alt = _valid_date(2000 + day, mon, int(yy))  # "yy/mm/dd" (e.g. "26/11/30" = 30 Nov 2026)
            if alt and abs(alt.year - year_hint) <= 1:
                return alt, 1
            if d:
                return None, 0  # a date far from every year the document prints: not a movement's
        if d:
            return d, 1
        return ((day, mon, y), 1) if 1 <= day <= 31 and 1 <= mon <= 12 else (None, 0)
    m = _DATE_SHORT.match(t)
    if m:
        a, b = int(m[1]), int(m[2])
        day, mon = (b, a) if month_first else (a, b)
        if 1 <= day <= 31 and 1 <= mon <= 12:
            return (day, mon), 1
    if t.isdigit() and 1 <= int(t) <= 31 and i + 1 < len(tokens):
        name = normalize(tokens[i + 1]).rstrip(".")
        mon = MONTHS.get(name[:3])
        if mon and (len(name) <= 4 or name in FULL_MONTHS):
            if i + 2 < len(tokens) and re.fullmatch(r"20\d{2}", tokens[i + 2]):  # "3 nov 2026"
                y = int(tokens[i + 2])
                d = _valid_date(y, mon, int(t))
                return (d or (int(t), mon, y)), 3
            return (int(t), mon), 2
    return None, 0


def _lines(page) -> list[list[dict]]:
    words = page.extract_words(keep_blank_chars=False, use_text_flow=False, x_tolerance=1.5)
    words = [w for w in words if w.get("upright", True)]  # vertical margin text (legal notes) is not a line
    rows: list[list[dict]] = []
    for w in sorted(words, key=lambda w: (round(w["top"]), w["x0"])):
        if rows and abs(rows[-1][0]["top"] - w["top"]) <= 2.5:
            rows[-1].append(w)
        else:
            rows.append([w])
    return [sorted(r, key=lambda w: w["x0"]) for r in rows]


def _merge_amount_words(words: list[dict]) -> list[dict]:
    """'1 234,56' may come as two words: join digit groups separated by a thin gap ('€2' + '999.99' too)."""
    out: list[dict] = []
    for w in words:
        if out and re.fullmatch(r"[-+]?€?\d{1,3}", out[-1]["text"]) \
                and re.fullmatch(r"\d{3}[.,]\d{2}(?:€|EUR)?[-+]?", w["text"]) \
                and w["x0"] - out[-1]["x1"] < 6:
            out[-1] = out[-1] | {"text": out[-1]["text"] + " " + w["text"], "x1": w["x1"]}
        else:
            out.append(dict(w))
    return out


_HEADER_GAP = 15  # points between the lines of a header wrapped over two lines
_HEADER_MAX_WORDS = 12  # a column header is short; legal small print that says "crédito" is not one


def _find_columns(line: list[dict]) -> dict[str, tuple[float, float]] | None:
    """Column words in a header line, or a fragment of one ("Entrada de" wrapped onto its own line).
    None for anything that cannot be a header: long text, or a line with amounts."""
    if len(line) > _HEADER_MAX_WORDS or any(parse_amount(w["text"]) is not None for w in line):
        return None
    cols: dict[str, tuple[float, float]] = {}  # kind -> (x0, x1) of the column's title
    kind = None  # the column being named: "Saída de dinheiro" ends where "dinheiro" ends
    prev = None
    for w in line:
        found = _column_kind(normalize(w["text"]))
        if found:
            kind = found
            starts_phrase = prev and not _column_kind(normalize(prev["text"])) and w["x0"] - prev["x1"] < 6
            cols[kind] = (prev["x0"] if starts_phrase else w["x0"], w["x1"])  # "Dinheiro retirado"
        elif kind and w["x0"] - cols[kind][1] < 6:
            cols[kind] = (cols[kind][0], w["x1"])
        else:
            kind = None
        prev = w
    return cols or None


def _column_kind(n: str) -> str | None:
    if n.startswith("debito") or n in ("debit", "debitos", "saida", "saidas", "levantamentos", "retirado"):
        return "debit"
    if n.startswith("credito") or n in ("credit", "creditos", "entrada", "entradas", "depositos", "recebido"):
        return "credit"
    if n.startswith("saldo") or n in ("balance", "solde"):
        return "balance"
    if n in ("montante", "valor", "importancia", "amount"):
        return "amount"
    return None


def _is_header(cols: dict) -> bool:
    """A full header names the movement column(s) and one more column, or a single signed amount."""
    return "amount" in cols or (("debit" in cols or "credit" in cols) and len(cols) >= 2)


def _nearest(word: dict, cols: dict[str, tuple[float, float]]) -> str:
    """The column an amount sits under: the title it overlaps most (amounts may be left- or
    right-aligned), else the title whose right edge is closest."""
    def overlap(k):
        x0, x1 = cols[k]
        return min(x1, word["x1"]) - max(x0, word["x0"])
    best = max(cols, key=overlap)
    if overlap(best) > 0:
        return best
    return min(cols, key=lambda k: abs(cols[k][1] - word["x1"]))


def _balance_below(line: list[dict], cols: dict | None) -> float | None:
    """The balance printed on the last line of a movement's description: the line's only amount
    under a column, and right under the balance's title ("frais CHF 1.70" is in the text)."""
    under = [w for w in line if cols and parse_amount(w["text"]) is not None
             and any(min(x1, w["x1"]) > max(x0, w["x0"]) for x0, x1 in cols.values())]
    if len(under) == 1 and under[0] is line[-1] and _nearest(under[0], cols) == "balance":
        return parse_amount(under[0]["text"])
    return None


_CARD_TIME = r"\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}"
_BANK_WORDS = [  # what a Swiss statement in French prints around the merchant
    (re.compile(r"\s*Num[ée]ro de carte:.*$", re.I), ""),
    (re.compile(rf"^(?:Achat \w+|DMC Maestro) {_CARD_TIME} ", re.I), ""),
    (re.compile(r"^\w+ Mobile banking (?=\S)"), ""),  # the payee follows; one learned rule per payee
    (re.compile(rf"^(Remboursement|Pr[ée]l[èe]vement automate):? {_CARD_TIME} ", re.I), r"\1 "),
    (re.compile(r"^((?:Cr[ée]dit|D[ée]bit) TWINT .*?),?(?: \+\d{9,15})? \d{16}$", re.I), r"\1"),  # phone, reference
]


def _without_bank_words(description: str) -> str:
    """The description from the merchant on: no card number, purchase time, phone nor reference.
    The first 60 characters are the note the review offers for a new expense."""
    d = description
    for pattern, kept in _BANK_WORDS:
        d = pattern.sub(kept, d)
    return d.strip() or description


def _short_dates_month_first(pages) -> bool:
    """Is the statement's short date "mm.dd"? Decided from the first tokens of all lines: a part
    above 12 can only be the day."""
    first = second = 0
    for page in pages:
        for line in page:
            m = _DATE_SHORT.match(line[0]["text"]) if line else None
            if m:
                first += int(m[1]) > 12
                second += int(m[2]) > 12
    return second > 0 and first == 0


def _short_date_year(mon: int, year: int, month: int | None) -> int:
    """Year of a date printed without one: the chosen year. In a monthly statement a date of
    another month is excluded whatever its year, so it gets the year nearest the chosen month,
    only for display (28.12 in a January statement is shown as the December before)."""
    if month is None or mon == month:
        return year
    return min((year - 1, year, year + 1), key=lambda y: abs((y * 12 + mon) - (year * 12 + month)))


def _format_year_hint(text: str) -> int | None:
    """The 4-digit year the document prints most. Only tells "dd/mm/yy" from "yy/mm/dd"; it never
    chooses the period (the user does)."""
    years = Counter(int(y) for y in re.findall(r"\b(20\d{2})\b", text))
    return years.most_common(1)[0][0] if years else None


def _exclusion(t: dict, year: int, month: int | None) -> str | None:
    """Why a movement is not imported: "invalid_date" (a day the chosen year does not have, e.g.
    29/02), "outside_period", or None when it is kept."""
    if (t.get("extra") or {}).get("invalid_date"):
        return "invalid_date"
    y, m = int(t["date"][:4]), int(t["date"][5:7])
    return None if y == year and (month is None or m == month) else "outside_period"


def select_period(parsed: dict, year: int, month: int | None = None) -> dict:
    """Keep the transactions dated in the chosen period, each with its "year"/"month"; the rest
    go to parsed["excluded"] as {date, description, amount, reason} (nothing else)."""
    kept, excluded = [], []
    for t in parsed["transactions"]:
        reason = _exclusion(t, year, month)
        if reason is None:
            kept.append(t | {"year": int(t["date"][:4]), "month": int(t["date"][5:7])})
        elif reason == "invalid_date":  # no real date: the day as the PDF prints it
            excluded.append({"date": None, "date_text": t["extra"]["date_text"], "description": t["description"],
                             "amount": t["amount"], "reason": reason})
        else:
            excluded.append({"date": t["date"], "description": t["description"], "amount": t["amount"],
                             "reason": reason})
    return parsed | {"transactions": kept, "excluded": excluded, "assigned_period": {"year": year, "month": month}}


def parse_pdf(data: bytes, password: str | None = None, *, year: int, month: int | None = None) -> dict:
    """Transactions of a statement in the period the user chose (see select_period). `year` also
    completes dates printed without a year; nothing here reads the clock. "period" is the date
    range of every movement read, excluded ones included."""
    import pdfplumber

    try:
        pdf = pdfplumber.open(io.BytesIO(data), password=password or "")
    except Exception as exc:  # pdfminer raises several types for bad/encrypted files
        msg = str(exc) or exc.__class__.__name__
        if "password" in msg.lower() or "encrypt" in msg.lower() or exc.__class__.__name__ == "PDFPasswordIncorrect":
            raise StatementError("O PDF está protegido: indica a palavra-passe", "pdf_protected")
        raise StatementError(f"Não consegui ler o PDF: {msg}", "pdf_unreadable")

    with pdf:
        pages = [_lines(p) for p in pdf.pages]
    text = " ".join(w["text"] for page in pages for line in page for w in line)
    if not text.strip():
        raise StatementError("O PDF não tem texto (é uma digitalização?). Usa o PDF original do banco.", "pdf_no_text")
    month_first = _short_dates_month_first(pages)
    hint = _format_year_hint(text)
    printed: list[tuple[str, tuple | str]] = []  # per movement: ("short", (month, day)) or ("full", iso date)

    txs: list[Transaction] = []
    warnings: list[str] = []
    cols: dict[str, tuple[float, float]] | None = None
    prev_balance: float | None = None
    current: Transaction | None = None
    opening: float | None = None  # "Saldo inicial", when the statement prints it before the first movement
    fragment: tuple[float, dict] | None = None  # (top, columns) of a header piece on its own line
    header_top: float | None = None
    value_x: float | None = None  # left edge of a "Valeur" column (value date) printed after the text
    desc_x = 0.0  # left edge of the current movement's description

    for pno, page in enumerate(pages, 1):
        fragment = header_top = None  # positions only compare within a page
        current = None  # the top of a page is its header (name, address, IBAN), never a description
        for raw in page:
            line = _merge_amount_words(raw)
            joined = normalize(" ".join(w["text"] for w in line))
            found = _find_columns(line)
            if found and not _parse_date_token([w["text"] for w in line], 0, hint, month_first)[0]:
                top = line[0]["top"]
                near = fragment and abs(top - fragment[0]) < _HEADER_GAP
                if _is_header(found):  # a header wrapped over two lines: join the piece above
                    cols = (fragment[1] | found) if near else found
                    header_top, fragment = top, None
                elif cols and header_top is not None and 0 < top - header_top < _HEADER_GAP:
                    cols = found | cols  # the piece below the header
                elif near and _is_header(fragment[1] | found):
                    cols, header_top, fragment = fragment[1] | found, top, None
                else:
                    fragment = (top, found)
                value_x = next((w["x0"] for w in line if normalize(w["text"]) == "valeur"), value_x)
                current = None
                continue
            if _SKIP_LINE.search(joined):
                amounts = [parse_amount(w["text"]) for w in line]
                amounts = [a for a in amounts if a is not None]
                if amounts and _OPENING_LINE.search(joined):
                    prev_balance = amounts[-1]
                current = None
                continue
            tokens = [w["text"] for w in line]
            d, used = _parse_date_token(tokens, 0, hint, month_first)
            if not d:
                below = _balance_below(line, cols) if current and current.balance is None else None
                if below is not None:
                    current.balance = prev_balance = below
                    tokens.pop()
                # continuation of the previous description (no amounts on the line); a line that starts
                # left of it is the page's footer
                if current and tokens and line[0]["x0"] > desc_x - 3 \
                        and all(parse_amount(t) is None for t in tokens) and len(joined) < 80:
                    current.description = f"{current.description} {' '.join(tokens)}".strip()
                continue
            # a second date (data-valor) right after the first one
            d2, used2 = _parse_date_token(tokens, used, hint, month_first) if used < len(tokens) else (None, 0)
            start = used + used2
            if not any(parse_amount(w["text"]) is not None for w in line[start:]):
                continue  # a date in a header ("26/11/30 CONTA: …"), not a movement
            invalid = None  # "yyyy-mm-dd" (sorting only) when the chosen year has no such day (29/02)
            if isinstance(d, tuple) and len(d) == 3:  # a day no calendar has, printed with its year
                day, mon, y = d
                invalid = f"{y:04d}-{mon:02d}-{day:02d}"
            short = d if isinstance(d, tuple) and len(d) == 2 else None
            if short:
                day, mon = short
                y = _short_date_year(mon, year, month)
                try:
                    d = date(y, mon, day)
                except ValueError:
                    invalid = f"{y:04d}-{mon:02d}-{day:02d}"

            rest = line[start:]
            amount_words = []
            while rest and parse_amount(rest[-1]["text"]) is not None:
                amount_words.insert(0, rest.pop())
            if not amount_words:
                continue
            if rest and value_x is not None and abs(rest[-1]["x0"] - value_x) < 5 and _DATE_FULL.match(rest[-1]["text"]):
                rest.pop()  # the value date, printed between the text and the amounts
            desc = " ".join(w["text"] for w in rest).strip()
            desc_x = rest[0]["x0"] if rest else 0.0

            values = [(parse_amount(w["text"]), w) for w in amount_words]
            balance = None
            movement = None
            source = "default"
            if cols and ("debit" in cols or "credit" in cols):
                for v, w in values:
                    kind = _nearest(w, cols)
                    if kind == "balance":
                        balance = v
                    elif kind == "debit" and movement is None:
                        movement, source = -abs(v), "column"
                    elif kind == "credit" and movement is None:
                        movement, source = abs(v), "column"
                    elif kind == "amount" and movement is None:
                        movement, source = v, "sign"
            if movement is None:
                if len(values) >= 2:
                    balance = values[-1][0]
                    v = values[-2][0]
                else:
                    v = values[0][0]
                if v < 0 or amount_words[-1 if len(values) == 1 else -2]["text"].endswith("-"):
                    movement, source = -abs(v), "sign"
                elif balance is not None and prev_balance is not None:
                    diff = round(balance - prev_balance, 2)
                    if abs(abs(diff) - abs(v)) < 0.011:
                        movement, source = (abs(v) if diff > 0 else -abs(v)), "balance"
                if movement is None:
                    movement = -abs(v) if source == "default" else v
            if opening is None and not txs:
                opening = prev_balance
            if balance is not None:
                prev_balance = balance
            current = Transaction(invalid or d.isoformat(), desc, round(movement, 2), balance, source, pno,
                                  {"invalid_date": True, "date_text": " ".join(tokens[:used])} if invalid else {})
            txs.append(current)
            printed.append(("short", (short[1], short[0])) if short else ("full", current.date))

    if not txs:
        raise StatementError("Não encontrei movimentos no PDF (formato não reconhecido). "
                             "Por agora só leio extratos de alguns bancos. Não envies o teu extrato a ninguém: "
                             "diz-nos só qual é o teu banco.", "pdf_unrecognized")
    for t in txs:
        t.description = _without_bank_words(t.description)
    kept = {i for i, t in enumerate(txs) if _exclusion(asdict(t), year, month) is None}
    warnings += _balance_warnings(txs, opening, kept)  # the chain runs over every movement; only kept ones are cited
    defaults = sum(txs[i].sign_source == "default" for i in kept)
    if defaults:
        warnings.append(f"{defaults} movimento(s) sem sinal claro foram tratados como débitos — confirma-os.")
    rows = [asdict(t) for t in txs]
    if month is None:  # the UI tags these rows; they stay in the chosen year (owner decision 2026-12-16, P2-1)
        for i in _previous_year_rows(printed):
            rows[i]["maybe_previous_year"] = True
    ds = [t.date for t in txs if not t.extra.get("invalid_date")]
    period = [min(ds), max(ds)] if ds else [None, None]
    return select_period({"transactions": rows, "period": period, "warnings": warnings}, year, month)


def _year_turn(a: tuple[int, int], b: tuple[int, int]) -> bool:
    """Consecutive short dates (month, day) across the turn of the year: Nov/Dec ↔ Jan/Feb."""
    return (a[0] in (11, 12) and b[0] in (1, 2)) or (a[0] in (1, 2) and b[0] in (11, 12))


def _previous_year_rows(printed: list[tuple[str, tuple | str]]) -> set[int]:
    """Yearly statement: indexes of the movements dated without a year that probably belong to the
    year before the chosen one. The listing order (oldest or newest first) is the majority of the
    steps between consecutive dates of the same kind (the turn of the year itself does not vote;
    a tie is oldest first). In date order, the rows are a leading run of Nov/Dec dates followed by
    Jan/Feb: a statement that starts in the previous November or December. Anything else (gaps of
    months, a 13-month statement) flags nothing."""
    votes = 0
    for (ka, a), (kb, b) in zip(printed, printed[1:]):
        if ka != kb or (ka == "short" and _year_turn(a, b)):
            continue
        votes += (b > a) - (b < a)
    order = range(len(printed)) if votes >= 0 else range(len(printed) - 1, -1, -1)
    short = [(i, printed[i][1]) for i in order if printed[i][0] == "short"]
    run = []
    for i, md in short:
        if md[0] not in (11, 12):
            break
        run.append(i)
    if run and len(run) < len(short) and _year_turn(short[len(run) - 1][1], short[len(run)][1]):
        return set(run)
    return set()


def _balance_warnings(txs: list[Transaction], opening: float | None, cite: set[int] | None = None) -> list[str]:
    """Movements read from a column whose running balance does not add up. A printed balance is
    checked against every movement since the balance before it: some banks print one per day. Some
    statements list the newest movement first: check them in date order. Only movements in `cite`
    (by index; all by default) are reported, but the balance chain runs over all of them."""
    newest_first = len(txs) > 1 and txs[0].date > txs[-1].date
    prev = None if newest_first else opening
    out = []
    since: list[int] = []  # movements since the last printed balance
    for i in range(len(txs) - 1, -1, -1) if newest_first else range(len(txs)):
        t = txs[i]
        since.append(i)
        if t.balance is None:
            continue
        if (cite is None or cite.intersection(since)) and prev is not None \
                and all(txs[j].sign_source == "column" for j in since) \
                and abs(round(prev + sum(txs[j].amount for j in since) - t.balance, 2)) > 0.011:
            day = f"{t.date[8:]}/{t.date[5:7]}"
            out.append(f"{day} {t.description[:30]}: o saldo não bate com o movimento" if len(since) == 1 else
                       f"{day}: o saldo do extrato não bate com os movimentos lidos. Confirma se falta algum.")
        prev = t.balance
        since = []
    return out


# ------------------------------------------------------------------ categorisation

BUILTIN_RULES: list[tuple[tuple[str, ...], tuple[str, ...]]] = [
    (("continente", "pingo doce", "lidl", "aldi", "mercadona", "intermarche", "minipreco", "auchan", "jumbo",
      "el corte ingles supermercado", "spar", "froiz", "go natural"), ("supermercado", "supermercados", "alimentacao", "compras")),
    (("galp", "repsol", "bp ", "cepsa", "prio", "shell", "combustivel"), ("combustivel", "gasolina", "gasoleo")),
    (("via verde", "brisa", "portagem"), ("portagens", "via verde")),
    (("navegante", "metro", "carris", "cp ", "comboios", "fertagus", "uber", "bolt"), ("passes", "transportes")),
    (("farmacia", "wells", "hospital", "clinica", "cuf", "luz saude", "lusiadas", "dentist"), ("saude", "farmacia")),
    (("netflix", "spotify", "disney", "hbo", "max.com", "prime video", "youtube", "apple.com", "icloud"), ("subscricoes", "streaming", "netflix", "spotify", "amazon prime")),
    (("ginasio", "fitness", "holmes place", "solinca", "gym"), ("ginasio",)),
    (("levantamento", "atm", "multibanco lev"), ("levantamentos", "dinheiro")),
    (("edp", "endesa", "goldenergy", "iberdrola", "galp energia"), ("luz", "eletricidade", "luz e gas", "agua/luz/gas", "agua luz gas")),
    (("epal", "aguas de", "smas", "indaqua"), ("agua", "agua/luz/gas")),
    (("meo", "nos ", "vodafone", "nowo", "digi"), ("telemovel", "internet", "telecomunicacoes", "tv/internet")),
    (("ikea", "leroy merlin", "aki", "worten", "fnac"), ("casa", "despesas gerais do lar")),
    (("restaurante", "mcdonald", "burger king", "uber eats", "glovo", "bolt food", "pastelaria", "cafe"), ("restaurantes", "refeicoes fora", "jantares")),
    (("seguro", "fidelidade", "allianz", "ageas", "tranquilidade", "ok! seguros"), ("seguros", "seguro")),
    (("prestacao", "credito habitacao", "emprestimo"), ("credito", "credito habitacao", "casa", "prestacao")),
]


def merchant_key(description: str) -> str:
    n = normalize(description)
    n = re.sub(r"\b(compra|pagamento|pag\.?|trf|transf\w*|mb way|mbway|dd|debito direto|cartao|visa|elec|ref\w*|n[oº]?)\b", " ", n)
    n = re.sub(r"[\d*/.,:#-]+", " ", n)
    words = [w for w in n.split() if len(w) > 1]
    return " ".join(words[:3])


def suggest_category(description: str, categories: list[dict], rules: dict, notes_index: dict[str, dict]):
    key = merchant_key(description)
    if key and key in rules:
        r = rules[key]
        if any(c["category"] == r["category"] and c["section"] == r.get("section", "regular") for c in categories):
            return r | {"source": "regra aprendida"}
    norm_desc = normalize(description)
    for token, cat in notes_index.items():
        if token and token in norm_desc:
            return cat | {"source": "nota anterior"}
    regular = [c for c in categories if c["section"] == "regular"]

    def names(c):  # "Portagens/Passes" answers to "portagens/passes", "portagens" and "passes"
        n = normalize(c["category"])
        return {n} | {p.strip() for p in re.split(r"[/,()]|\(p\.e\.", n) if p.strip()}

    for keywords, targets in BUILTIN_RULES:
        if any(k in f" {norm_desc} " for k in keywords):
            for t in targets:
                hit = next((c for c in regular if t in names(c)), None)
                if hit:
                    return {"category": hit["category"], "section": "regular", "source": "palavra-chave"}
    return None


def _account_entries(repo) -> tuple[list[str], list[dict]]:
    """(the active accounts, every movement and income of them), when the workbook has them."""
    from . import accounts as acc
    try:
        names = set(repo.tab_names())
        data = acc.read_accounts({n: repo.raw_tab(n) for n in (acc.TYPES, acc.ACCOUNTS, acc.MOVES) if n in names})
        return [a["name"] for a in data["accounts"] if a["active"]], acc.entries(data)
    except Exception:  # noqa: BLE001 — a malformed accounts tab must not break the statement
        return [], []


_TRANSFER = re.compile(r"transf|\btrf\b|virement|poupanca|epargne|deposito|resgate|liq\w*\s+parcial")
_BACK = re.compile(r"poupanca|epargne|liq\w*\s+parcial|resgate|levantamento\s+deposito")


def _says(text: str, name: str) -> bool:
    """Does the bank's text (normalized) have this name, as whole words?"""
    name = normalize(name)
    return len(name) >= 3 and re.search(rf"\b{re.escape(name)}\b", text) is not None


def _names_person(text: str, name: str) -> bool:
    return _says(text, name) or _says(text, name.split()[0] if name.split() else "")


def _in_statement_of(entries: list[dict], here: dict) -> list[dict]:
    """The entries that can show in the statement of `here`. In the main account's, money that came back as an income
    already recorded is left out, because its credit is that income."""
    if here["kind"] == "main":
        return [e for e in entries if e["type"] == "movimento" and not e["income"] and here in (e["source"], e["target"])]
    return [e for e in entries if here in (e["source"], e["target"])]


BANK_DAYS = 3  # one bank can date a transfer some days after the other


def _day_of(mv: dict) -> tuple[date | None, str]:
    """(the day an entry's note starts with, the rest of the note), or (None, the note). The note has no year: the one
    nearest to its month."""
    note = str(mv["note"] or "").strip()
    day = _DAY_PREFIX.match(note)
    if not day:
        return None, note
    on = []
    for y in (mv["year"] - 1, mv["year"], mv["year"] + 1):
        try:
            on.append(date(y, int(day[2]), int(day[1])))
        except ValueError:  # 29/02
            continue
    return (min(on, key=lambda d: _month_distance((d.year, d.month), (mv["year"], mv["month"]))), note[day.end():]) if on else (None, note)


def _wrote(t: dict, rest: str) -> int:
    """Is the text of an entry the one this movement of the statement would be recorded with? 2: that one, 1: the same
    without the numbers a bank puts in it (each transfer has its own), 0: another."""
    if not rest.strip():
        return 0
    if normalize(rest) in (normalize(note_text(t["description"])), normalize(clean_description(t["description"]))):
        return 2
    return int(normalize(clean_description(rest)) == normalize(clean_description(t["description"])))


def _is_transfer(text: str) -> bool:
    return bool(_TRANSFER.search(text)) and not re.search(r"mb ?way", text)


def _days_apart(t: dict, day: date) -> int:
    return abs((date.fromisoformat(t["date"]) - day).days)


def _covers(parsed: dict, day: date) -> bool:
    """Would this statement show a movement of that day? The period the user chose, and the days it has movements in."""
    first, last = parsed["period"] or (None, None)
    chosen = parsed["assigned_period"]
    return (day.year == chosen["year"] and chosen.get("month") in (None, day.month)) or bool(first and first <= day.isoformat() <= last)


def _excluded_entries(parsed: dict, moves: list[dict], here: dict) -> set[int]:
    """The entries (by position) that are a movement of this PDF outside the period chosen: they have their own."""
    out: set[int] = set()
    for x in parsed.get("excluded", []):
        for mi, mv in enumerate(moves):
            if x.get("date") and mi not in out and _same_money(x, mv, here) and (day := _day_of(mv)[0]) and day.isoformat() == x["date"]:
                out.add(mi)
                break
    return out


def _same_money(t: dict, mv: dict, here: dict) -> bool:
    """The amount of the movement, in or out of `here` as in the entry."""
    out = mv["amount"] < 0 if mv["type"] == "rendimento" else mv["source"] == here
    return out == (t["amount"] < 0) and abs(abs(t["amount"]) - abs(mv["amount"])) <= 0.005


def _move_score(t: dict, mv: dict, accounts: list[str], here: dict, covers=None, only_day: bool = False) -> tuple[float, float] | None:
    """How well an entry of Contas fits a movement of the statement of `here`, None when it does not: (order, confidence),
    lower is better, on the scale of the expenses and incomes (0 = same day, 1 = same month, 2 = that date in the month
    next to it). `accounts`: the ones a text can name; `covers`: does this statement show a given day; `only_day`: the
    entry is in one statement alone, or already is another movement of this one.

    The day in its note («12/11 …», written by the import) says it is that one, before anything else. Between two of the
    same day and amount, the one whose text or account the note has; a text that names another account is only probable.
    Without a day (recorded by hand in Contas) it has to be of the same month, and it is always a guess: a transfer that
    names the account is before an undated expense, any other after everything that has the date. In the statement of
    another account nothing else competes for it, so the text does not have to say it is a transfer.

    A transfer between two accounts is in both statements, sometimes with another day in each (BANK_DAYS): it is then
    probable. When the text is also the one this statement writes, it can be an earlier transfer like this one: it only
    fits when this statement covers that day and has no movement of its own there."""
    other_end = None if mv["type"] == "rendimento" else mv["target"] if mv["source"] == here else mv["source"]
    if not _same_money(t, mv, here):
        return None
    dist = _month_distance((t["year"], t["month"]), (mv["year"], mv["month"]))
    text, name, main = normalize(t["description"]), (other_end or {}).get("name"), here["kind"] == "main"
    named = name is not None and _says(text, name)
    other = not named and any(_says(text, a) for a in accounts)
    transfer = _is_transfer(text)
    guess = (0.9, 2) if named and transfer else (2.25, 2) if named else (2.75, 2) if transfer or not main else None
    day, rest = _day_of(mv)
    if day or _DAY_PREFIX.match(rest):  # a day that no year has is still not this one
        if dist > 1 or not day:
            return None
        if (day.month, day.day) == (int(t["date"][5:7]), int(t["date"][8:10])):
            wrote = _wrote(t, rest)
            if wrote:
                return -1.5 if wrote == 2 else -1.4, 0
            return (-1.25, 0) if named else (-0.5, 2) if other else (-1.1, 0) if transfer and _between(mv) else (-1, 0)
        if only_day or other or not _between(mv) or _days_apart(t, day) > BANK_DAYS or (_wrote(t, rest) and not (covers and covers(day))):
            return None
        return guess
    return None if dist or other else guess


def _between(mv: dict) -> bool:
    """Money between two accounts, the main one or not: both banks show it."""
    return mv["type"] == "movimento" and "outside" not in (mv["source"]["kind"], mv["target"]["kind"])


def _vague(rows: list[dict], t: dict, mv: dict, accounts: list[str], here: dict) -> bool:
    """In the main account's statement: does only the day say it is that entry, when another movement of the same amount
    speaks of a transfer? The entry is that one's, and this one a purchase of the same amount."""
    speaks = lambda r: _is_transfer(normalize(r["description"])) or any(_says(normalize(r["description"]), a) for a in accounts)  # noqa: E731
    day, rest = _day_of(mv)
    return bool(day) and not _wrote(t, rest) and not speaks(t) and any(
        r is not t and _same_money(r, mv, here) and speaks(r) and _days_apart(r, day) <= BANK_DAYS for r in rows)


def _say_what_is_already_there(rows: list[dict], entries: list[dict], left: list[dict], here: dict, items: list[dict] = (), incomes: list[dict] = ()) -> None:
    """The movements still to be recorded that seem to be there already get `already`: a text and, when the same money was
    recorded from the other account's statement as coming from outside or going there, that `entry`, which only needs its
    other end. They are never selected with the others, because adding them would count the money twice.

    `left`: the entries of `here` that are no movement of this statement; `items` and `incomes`: the expenses and the
    other incomes of the main account, when the statement is of another one."""
    halves = [mv for mv in entries if mv["type"] == "movimento" and "outside" in (mv["source"]["kind"], mv["target"]["kind"])
              and here not in (mv["source"], mv["target"])]
    taken: set[int] = set()
    for t in rows:
        if t["status"] not in ("em_falta", "receita") or not t["amount"]:
            continue
        own, text = date.fromisoformat(t["date"]), normalize(t["description"])
        same = next((day for mv in left if _between(mv) and _same_money(t, mv, here) for day, rest in [_day_of(mv)]
                     if day and _wrote(t, rest) and _days_apart(t, day) <= BANK_DAYS), None)
        if same:
            t["already"] = {"text": f"Já há um movimento igual em Contas, de {same:%d/%m}. Se for o mesmo, não o adiciones."}
            continue
        found = []
        for mv in halves:
            there, went = (mv["target"], False) if mv["source"]["kind"] == "outside" else (mv["source"], True)
            if mv["row"] in taken or went == (t["amount"] < 0) or abs(abs(t["amount"]) - mv["amount"]) > 0.005:
                continue
            day, rest = _day_of(mv)
            off = _days_apart(t, day) if day else None
            if (off is not None and off > BANK_DAYS) or (off is None and (mv["year"], mv["month"]) != (own.year, own.month)):
                continue
            # a purchase of the main account can have the same amount by chance
            if off == 0 or here["kind"] != "main" or _is_transfer(text) or _says(text, there["name"]) or _MOVED.search(normalize(rest)):
                found.append((off if off is not None else BANK_DAYS + 1, mv["row"], mv, there["name"], day, went))
        if found:
            _, row, mv, name, day, went = min(found, key=lambda f: f[:2])
            taken.add(row)
            when = f", de {day:%d/%m}," if day else ""
            t["already"] = {"entry": mv, "text": f"Já há um movimento igual em «{name}»{when} que {'foi para' if went else 'veio de'} fora das contas."}
            continue
        main = next((i for i in (items if t["amount"] > 0 else incomes) if i.get("date") and abs(abs(t["amount"]) - i["amount"]) <= 0.005
                     and _days_apart(t, date.fromisoformat(i["date"])) <= BANK_DAYS
                     and (_loose_text(i) or _is_transfer(normalize(i.get("note") or "")) or _says(normalize(i.get("note") or ""), here["name"]))), None)
        if main:
            what, where = ("uma despesa", "Despesas") if t["amount"] > 0 else ("uma receita", "Receitas")
            t["already"] = {"text": f"Há {what} igual na conta principal, de {date.fromisoformat(main['date']):%d/%m}. Se for este dinheiro, apaga-a em {where} antes de adicionares o movimento."}


def _loose_text(item: dict) -> bool:
    """An expense or an income added with no category: nobody said yet what it is."""
    return is_uncategorised(item["section"], item["category"]) if "section" in item else not item.get("category")


def _expense_items(repo, years: list[int]) -> tuple[list[dict], dict[int, list[dict]], dict[str, dict]]:
    """(each expense of those years, their categories by year, what a shop's name was last recorded as)."""
    items: list[dict] = []
    categories_by_year: dict[int, list[dict]] = {}
    notes_index: dict[str, dict] = {}
    for y in years:
        exp = repo.expenses(y)
        if not exp:
            continue
        categories_by_year[y] = exp.categories
        for line in exp.lines:
            for i, it in enumerate(line.items or []):
                when, note = _dated(it, y, line.month)  # the note without its «dd/mm» date
                items.append({"year": y, "month": line.month, "section": line.section, "category": line.category,
                              "index": i, "amount": it["amount"], "note": note, "date": when})
                if note and not is_uncategorised(line.section, line.category):  # it says nothing about the shop
                    k = merchant_key(note)
                    if k:
                        notes_index.setdefault(k.split()[0] if len(k.split()[0]) > 3 else k,
                                               {"category": line.category, "section": line.section})
    return items, categories_by_year, notes_index


def _paid_from_accounts(entries: list[dict], items: list[dict]) -> dict[int, int]:
    """{row of the movement: position of the expense} of the expenses another account paid (#344): saved as the expense
    and the same money from that account to the main one, with the same day and text."""
    from . import accounts as acc
    at: dict[tuple, list[int]] = {}
    for i, it in enumerate(items):
        if it["date"] and it["note"]:
            at.setdefault((it["date"], round(it["amount"], 2), normalize(it["note"])), []).append(i)
    out = {}
    for mv in entries:
        if mv["type"] == "movimento" and mv["target"] == acc.MAIN and mv["source"]["kind"] == "account" and not mv["income"]:
            day, rest = _day_of(mv)
            same = at.get((day.isoformat(), mv["amount"], normalize(rest))) if day else None
            if same:
                out[mv["row"]] = same.pop(0)
    return out


def _other_incomes(repo, years: list[int]) -> list[dict]:
    """Each argument of the «Outras receitas» of those years."""
    out = []
    for y in years:
        inc = repo.income(y)
        for h in inc.household if inc else []:
            for it in h.items:
                if it["amount"] > 0:
                    when, desc = _dated(it, y, h.month, income=True)
                    out.append({"year": y, "month": h.month, "kind": "outras receitas", "who": None, "amount": it["amount"],
                                "index": it["index"], "note": it.get("note"), "category": it.get("category"),
                                "description": desc, "date": when})
    return out


def _month_end(txs: list[dict]) -> list[dict]:
    """The last balance the statement prints in each month."""
    last: dict[tuple[int, int], dict] = {}
    for i, t in enumerate(txs):  # statement order; the last balance of each month is its closing balance
        if t.get("balance") is None:
            continue
        key = (t["year"], t["month"])
        cur = last.get(key)
        if cur is None or (t["date"], i) >= (cur["date"], cur["_i"]):
            last[key] = {"year": key[0], "month": key[1], "date": t["date"], "balance": t["balance"], "_i": i}
    return [{k: v for k, v in m.items() if k != "_i"} for _, m in sorted(last.items())]


def _confidence(score: float) -> str:
    return "alta" if score == 0 else "media" if score == 1 else "baixa"


_MOVED = re.compile(r"transf|\btrf\b|virement")
_EARNED = re.compile(r"\bjuros?\b|\binteret|\binterest|\bzins|\bdividend|\brendiment")


def reconcile_account(parsed: dict, repo, account: str) -> dict:
    """The review of the statement of `account`, any but the main one (#344): each movement is an entry of Contas already
    there, or still to be recorded. Nothing here is an income or a salary, and a debit is only an expense when the user
    gives it a category, so none is suggested."""
    from . import accounts as acc
    here = acc.account_end(account)
    txs = parsed["transactions"]
    years = sorted({y for t in txs for y in (t["year"] - 1, t["year"], t["year"] + 1)})
    items, categories_by_year, _ = _expense_items(repo, years)
    active, entries = _account_entries(repo)
    others, moves = [a for a in active if normalize(a) != normalize(account)], _in_statement_of(entries, here)
    paid = _paid_from_accounts(moves, items)

    has_own = _excluded_entries(parsed, moves, here)
    pairs = sorted((*score, ti, mi) for ti, t in enumerate(txs) for mi, mv in enumerate(moves)
                   if (score := _move_score(t, mv, others, here, lambda day: _covers(parsed, day), mi in has_own or mv["row"] in paid)))
    match: dict[int, tuple[float, int]] = {}
    used: set[int] = set()
    for _, score, ti, mi in pairs:
        if ti not in match and mi not in used:
            used.add(mi)
            match[ti] = (score, mi)
    left = [mv for mi, mv in enumerate(moves) if mi not in used]

    out = []
    for ti, t in enumerate(txs):
        row = dict(t, id=ti, merchant=merchant_key(t["description"]))
        text = normalize(t["description"])
        if ti in match:
            score, mi = match[ti]
            mv = moves[mi]
            row |= {"status": "registada", "confidence": _confidence(score),
                    "match": {"year": mv["year"], "month": mv["month"], "kind": "conta", "amount": mv["amount"], "note": mv["note"], "entry": mv}}
            if mv["row"] in paid:
                row["match"]["category"] = items[paid[mv["row"]]]["category"]
        else:
            row["status"] = "em_falta" if t["amount"] < 0 else "receita"
            if t["amount"] > 0:
                row["note_suggestion"] = clean_description(t["description"])
            if t["amount"] > 0 and _EARNED.search(text):
                row["hint"] = "Parece um rendimento. Se for, escolhe «Rendimento»."
            elif _MOVED.search(text) or any(_says(text, a) for a in others):
                row["hint"] = ("Parece uma transferência. Se o dinheiro foi para outra conta tua, escolhe essa conta." if t["amount"] < 0
                               else "Parece uma transferência. Se o dinheiro veio de outra conta tua, escolhe essa conta.")
        out.append(row)
    paid_items = set(paid.values())
    _say_what_is_already_there(out, entries, left, here, [i for n, i in enumerate(items) if n not in paid_items], _other_incomes(repo, years))
    return {
        "account": account,
        "month_end": _month_end(txs),
        "period": parsed["period"],
        "assigned_period": parsed["assigned_period"],
        "excluded": parsed.get("excluded", []),
        "warnings": parsed.get("warnings", []),
        "counts": dict(Counter(r["status"] for r in out)),
        "transactions": out,
        "unmatched_items": [],
        "accounts": others,
        "people": {},
        "salaries": [],
        "categories": categories_by_year,
    }


_SALARY = re.compile(r"\bvencimento|\bordenado|\bsalario|\bsalaire|\bsalary|\bpayroll|\bgehalt|\blohn\b")
_MATURITY = re.compile(r"juros|deposito|\bdp\b|aplicac|obrigac")  # «vencimento» of a deposit, not of a person
WHOSE = "Parece um vencimento. Se for, escolhe de quem é."
WHICH_MONTH = "Parece um vencimento. Confirma se é o deste mês antes de o adicionares."


def _suggest_salaries(rows: list[dict], slips: list[dict], claimed: set[int]) -> None:
    """Credits that are probably a salary still to be received get `salary_suggestion`: the person and the month, and
    `sure` when nothing else fits as well (it then comes selected in the review). When it can be of two people, only a
    hint. `slips`: every salary of the years around, {year, month, person_index, who, amount | None, received};
    `claimed`: the ones (by position) that a credit of this statement already is."""
    def of(ym, *, received=None):
        return [(i, s) for i, s in enumerate(slips) if (s["year"], s["month"]) == ym and i not in claimed
                and (received is None or s["received"] == received)]

    def before(ym):
        return (ym[0] - 1, 12) if ym[1] == 1 else (ym[0], ym[1] - 1)

    def give(r, s):
        """In the first days of a month a salary can be of the month before: with one there that also fits, it is not
        sure. Nor when it fits the next month's and this one's is still to come."""
        ym, person = (s["year"], s["month"]), s["person_index"]
        named, own = _names_person(normalize(r["description"]), s["who"]), (r["year"], r["month"])
        fits = lambda o: o["amount"] and abs(o["amount"] - r["amount"]) <= 0.005  # noqa: E731
        early = _near_turn(date.fromisoformat(r["date"]), before(own)) and ym == own and any(
            (fits(o) and not (named and o["person_index"] != person)) or (o["amount"] and not o["received"] and o["person_index"] == person)
            for _, o in of(before(own)))
        elsewhere = ym > own and any(o["person_index"] == person for _, o in of(own, received=False))
        r["salary_suggestion"] = {"year": ym[0], "month": ym[1], "person_index": person, "sure": not (early or elsewhere)}
        if early or elsewhere:
            r["hint"] = WHICH_MONTH

    for r in rows:  # the ones with the amount expected (see reconcile)
        at = r.pop("waiting", None)
        if at is None:
            continue
        s, text = slips[at], normalize(r["description"])
        if not _names_person(text, s["who"]) and any(o["amount"] and abs(o["amount"] - r["amount"]) <= 0.005
                                                     for _, o in of((s["year"], s["month"]), received=False)):
            claimed.discard(at)
            r["hint"] = WHOSE
        else:
            give(r, s)

    # the text says salary, with another amount than the expected one
    reads = [r for r in rows if r["status"] == "receita" and "salary_suggestion" not in r and r.get("hint") != WHOSE and not r["learned"]
             and _SALARY.search(normalize(r["description"])) and not _MATURITY.search(normalize(r["description"]))]
    for ym in sorted({(r["year"], r["month"]) for r in reads} & {(s["year"], s["month"]) for s in slips}):  # with somebody to choose
        group = [r for r in reads if (r["year"], r["month"]) == ym]
        for r in sorted(group, key=lambda r: -r["amount"]):
            text, r["hint"] = normalize(r["description"]), WHOSE
            named = {s["person_index"] for _, s in of(ym) if _names_person(text, s["who"])}
            free = [(i, s) for i, s in of(ym, received=False) if not named or s["person_index"] in named]
            free = [(i, s) for i, s in free if s["amount"]] or free
            if len(free) != 1:
                continue
            i, s = free[0]
            off = abs(r["amount"] - s["amount"]) if s["amount"] else None
            if off is not None and (off > 0.2 * s["amount"] or any(abs(o["amount"] - r["amount"]) <= off for _, o in of(ym, received=True)
                                                                   if not named or o["person_index"] in named)
                                    or any(abs(o["amount"] - s["amount"]) < off for o in group if o is not r and "salary_suggestion" not in o)):
                continue  # too far, or another salary or another credit is nearer
            claimed.add(i)
            del r["hint"]
            give(r, s)


def _category_fit(description: str, categories: list[dict], rules: dict, notes_index: dict) -> set[tuple]:
    """(section, category) pairs that fit the merchant: the suggestion, and categories whose
    name (or a part of it, "Hospital/Dentista") appears in the description."""
    out = set()
    s = suggest_category(description, categories, rules, notes_index)
    if s:
        out.add((s["section"], s["category"]))
    desc = f" {normalize(description)} "
    for c in categories:
        parts = {p.strip() for p in re.split(r"[/,()]|\(p\.e\.", normalize(c["category"])) if len(p.strip()) >= 4}
        if any(f" {p} " in desc or (len(p) >= 6 and p in desc) for p in parts):
            out.add((c["section"], c["category"]))
    return out


_NOISE = [
    (r"^COMPRA\s+\d{4}\s+", ""), (r"^CRED\.?\s+\d{4}\s+", "Devolução "), (r"^LEV(ANTAMENTO)?\s+ATM\s+\d{4}\s+", "Levantamento "),
    (r"^PAG\s+BXVAL-?\s*\d{4}\s+", ""), (r"^MBW\s+\d{4}\s+", "MB WAY "), (r"^TRF\s+MB\s+WAY\s+P/\s*", "MB WAY p/ "),
    (r"^TRF\.?\s+P/O\s+", "Transf. de "), (r"^TRF\.?\s+P/\s*", "Transf. p/ "), (r"^DD\s+", ""), (r"^PAGSERV\s+", ""), (r"\bCONTACTLESS\b", ""),
    (r"^REMBOURSEMENT\s+", "Devolução "), (r"^PR[ÉE]L[ÈE]VEMENT\s+AUTOMATE\s+", "Levantamento "), (r"^(CR[ÉE]DIT|D[ÉE]BIT)\s+TWINT\s+", "TWINT "),
]


def clean_description(description: str) -> str:
    """A short, readable description for the sheet note: no card numbers, references or IBANs."""
    d = re.sub(r"\s+", " ", description).strip()
    for pat, rep in _NOISE:
        d = re.sub(pat, rep, d, flags=re.I)
    def noise(w):
        digits = sum(ch.isdigit() for ch in w)
        return (digits >= 4 or re.fullmatch(r"\d{4}-\d{3}", w)
                or (len(w) >= 7 and digits >= 2 and re.fullmatch(r"[A-Z0-9]+", w) and not w.isdigit()))
    words = [w for w in d.split() if not noise(w)]
    d = " ".join(words).strip(" -/")
    return (d or re.sub(r"\s+", " ", description).strip())[:50].strip()


# ------------------------------------------------------------------ reconciliation

def _near_turn(d: date, item_ym: tuple[int, int], days: int = 7) -> bool:
    """A movement may belong to a sheet item of the month next to it only across the turn of the
    month: the previous month's item for a movement of the first `days` days, the next month's
    for one of the last `days` days. A mid-month 5,49 € is this month's subscription, not last
    month's one."""
    if item_ym < (d.year, d.month):
        return d.day <= days
    nxt = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
    return (nxt - d).days <= days


def _month_distance(a: tuple[int, int], b: tuple[int, int]) -> int:
    return abs((a[0] * 12 + a[1]) - (b[0] * 12 + b[1]))


def _dated(it: dict, year: int, month: int, income: bool = False) -> tuple[str | None, str | None]:
    """(ISO date, text without it) of a sheet item. The reader already splits them (ADR-0006);
    an item that still carries the raw «dd/mm» note is split here."""
    key = "description" if income else "note"
    if "date" in it:
        return it.get("date"), it.get(key)
    _, when, desc = split_item_note(it.get("note"), year, month, with_category=income)
    return (when.isoformat() if when else None), desc


def is_uncategorised(section: str, category: str) -> bool:
    return section == "temporaria" and normalize(category) == normalize(UNCATEGORISED)


def reconcile(parsed: dict, repo, rules: dict | None = None, income_rules: dict | None = None) -> dict:
    rules = rules or {}
    income_rules = income_rules or {}
    txs = parsed["transactions"]  # only those in the chosen period, with "year"/"month" (select_period)
    years = sorted({t["year"] for t in txs})
    near_years = sorted(set(years) | {y - 1 for y in years} | {y + 1 for y in years})

    items, categories_by_year, notes_index = _expense_items(repo, near_years)
    incomes: list[dict] = []
    people: dict[int, list[str]] = {}
    salaries: list[dict] = []  # what each month has now: the review says what a credit chosen as a salary changes
    slips: list[dict] = []  # the same ones, and the months with no amount yet
    slip_of: dict[int, int] = {}  # position in `incomes` → in `slips`
    for y in near_years:
        inc = repo.income(y)
        if not inc:
            continue
        people[y] = list(getattr(inc, "people", None) or [])
        for p in inc.payslips:
            received = bool(p.liquido) and p.recebido is not False
            slips.append({"year": y, "month": p.month, "person_index": people[y].index(p.person), "who": p.person,
                          "amount": p.liquido or None, "received": received})
            if p.liquido:
                incomes.append({"year": y, "month": p.month, "kind": "vencimento", "who": p.person, "amount": p.liquido, "received": received})
                slip_of[len(incomes) - 1] = len(slips) - 1
                salaries.append({"year": y, "month": p.month, "person_index": people[y].index(p.person), "amount": round(p.liquido, 2),
                                 "extras": round(p.extra_total, 2), "received": received})
        incomes += _other_incomes(repo, [y])

    from .accounts import MAIN
    accounts, entries = _account_entries(repo)
    moves = _in_statement_of(entries, MAIN)
    paid = _paid_from_accounts(entries, items)  # by another account: in this statement only by chance
    elsewhere = set(paid.values())
    has_own = _excluded_entries(parsed, moves, MAIN)

    # candidate pairs (score lower = better), then greedy one-to-one. Among equal amounts the
    # item whose category fits the merchant wins (40 € at the hospital vs 40 € at the ATM).
    pairs = []
    for ti, t in enumerate(txs):
        d = date.fromisoformat(t["date"])
        ym = (t["year"], t["month"])
        pool = items if t["amount"] < 0 else incomes
        fits = _category_fit(t["description"], categories_by_year.get(ym[0]) or [], rules, notes_index) if t["amount"] < 0 else set()
        for ci, c in enumerate(pool):
            if abs(abs(t["amount"]) - c["amount"]) > 0.005:
                continue
            dist = _month_distance(ym, (c["year"], c["month"]))
            # recorded in the month next to its own: at the turn of the month, or with exactly this date (the user
            # chose that month for this movement, so it is not offered again)
            if dist > 1 or (dist == 1 and c.get("date") != t["date"] and not _near_turn(d, (c["year"], c["month"]))):
                continue
            # the item's date (its «dd/mm», read by the reader) is the day and month of the movement
            same_day = bool(c.get("date")) and c["date"][5:] == t["date"][5:]
            if c.get("date") and not same_day:
                continue  # the item already belongs to a movement of another day
            if not c.get("date"):
                # a «dd/mm» outside the item's window stays in its text (not read as a date): it still names a
                # day, so it never pairs with a movement of another day (as before #189)
                m = _DAY_PREFIX.match(str(c.get("description") if "description" in c else c.get("note") or "").strip())
                if m and (int(m[1]), int(m[2])) != (d.day, d.month):
                    continue
            base = (0 if same_day else 1) + dist * 2
            fit = 0 if not fits or (c.get("section"), c.get("category")) in fits else 0.5
            if c.get("kind") == "vencimento":  # the one the text names, then the one this credit already paid
                fit += (0 if c["received"] else 0.25) - (0.5 if _names_person(normalize(t["description"]), c["who"]) else 0)
            if t["amount"] < 0 and ci in elsewhere:
                base, fit = 2, 1
            pairs.append((base + fit, base, ti, ci))
        for mi, mv in enumerate(moves):
            score = _move_score(t, mv, accounts, MAIN, lambda day: _covers(parsed, day), mi in has_own or mv["row"] in paid)
            if score is not None:
                pairs.append((*((3, 2) if mv["row"] in paid or _vague(txs, t, mv, accounts, MAIN) else score), ti, ("conta", mi)))
    pairs.sort(key=lambda p: (*p[:3], isinstance(p[3], tuple), p[3]))  # never an index against a tuple
    used_t, used_c, match = set(), set(), {}
    for _, score, ti, ci in pairs:
        key = (txs[ti]["amount"] < 0, ci)
        if ti in used_t or key in used_c:
            continue
        used_t.add(ti)
        used_c.add(key)
        match[ti] = (score, ci)

    left = [mv for mi, mv in enumerate(moves) if (True, ("conta", mi)) not in used_c and (False, ("conta", mi)) not in used_c]
    out = []
    for ti, t in enumerate(txs):
        row = dict(t, id=ti)
        if ti in match:
            score, ci = match[ti]
            if isinstance(ci, tuple):
                mv = moves[ci[1]]
                row["status"] = "registada"
                row["match"] = {"year": mv["year"], "month": mv["month"], "kind": "conta", "amount": mv["amount"], "note": mv["note"], "entry": mv}
                text = normalize(t["description"])
                if score == 0 and not (_wrote(t, _day_of(mv)[1]) or _is_transfer(text) or any(_says(text, a) for a in accounts)):
                    row["loose"] = True  # only the day and the amount say so: the user can refuse it
            elif t["amount"] < 0:
                row["status"] = "registada"
                row["match"] = items[ci]
                if not items[ci].get("note"):
                    row["note_suggestion"] = clean_description(t["description"])
            else:
                row["status"] = "receita_registada"
                row["match"] = incomes[ci]
                if not incomes[ci].get("received", True):
                    # Expected with this amount, still «por receber»: this credit is probably it. It comes chosen in the
                    # review, and is marked as received when the user saves (reading a statement never writes)
                    row["status"] = "receita"
                    row["waiting"] = slip_of[ci]
                    del row["match"]
                if incomes[ci]["kind"] == "outras receitas" and not (incomes[ci].get("description") and incomes[ci].get("category")):
                    row["note_suggestion"] = incomes[ci].get("description") or clean_description(t["description"])
                    row["income_suggestion"] = incomes[ci].get("category") or suggest_income_category(t["description"], income_rules)
            if "match" in row:
                row["confidence"] = _confidence(score)
        elif t["amount"] > 0:
            row["status"] = "receita"
        else:
            cats = categories_by_year.get(t["year"])
            if cats is None:
                row["status"] = "sem_separador"
            else:
                row["status"] = "em_falta"
                row["suggestion"] = suggest_category(t["description"], cats, rules, notes_index)
                if re.search(r"transf|trf|mb way|mbway|virement", normalize(t["description"])):
                    row["hint"] = ("Parece uma transferência. Se o dinheiro foi para outra conta tua, escolhe essa conta." if accounts
                                   else "Parece uma transferência. Confirma se é uma despesa.")
        row["merchant"] = merchant_key(t["description"])
        out.append(row)
    used_items = {ci for (is_debit, ci) in used_c if is_debit and not isinstance(ci, tuple)}
    months = {(t["year"], t["month"]) for t in txs}
    unmatched = _differences(out, items, used_items, months, categories_by_year, rules, notes_index, accounts, elsewhere)
    for r in out:  # credits not in the sheet: suggest an other-income category and description
        if r["status"] == "receita":
            r["income_suggestion"] = suggest_income_category(r["description"], income_rules)
            r["note_suggestion"] = clean_description(r["description"])
            r["learned"] = r["merchant"] in income_rules
            if _BACK.search(normalize(r["description"])):
                r["hint"] = ("Parece dinheiro que voltou de uma poupança. Se foi, escolhe a conta de onde veio." if accounts
                             else "Parece dinheiro que voltou de uma poupança. Confirma se é uma receita.")
    _say_what_is_already_there(out, entries, left, MAIN)
    _suggest_salaries(out, slips, {slip_of[ci] for is_debit, ci in used_c if not is_debit and ci in slip_of})
    _suggest_income_moves(out, income_rules)
    counts = Counter(r["status"] for r in out)
    return {
        "account": None,  # the main account's
        "month_end": _month_end(txs),
        "period": parsed["period"],  # date range of every movement read, excluded ones too (display)
        "assigned_period": parsed["assigned_period"],
        "excluded": parsed.get("excluded", []),  # outside the chosen period: not recorded
        "warnings": parsed.get("warnings", []),
        "counts": dict(counts),
        "transactions": out,
        "unmatched_items": unmatched,
        "accounts": accounts,  # where the money of a debit went, or a credit's came from
        "people": people,  # by year, in the order of `person_index`
        "salaries": salaries,
        "categories": categories_by_year,  # the years next to it too: a movement can be recorded across the turn of the year
    }


def _suggest_income_moves(rows: list[dict], income_rules: dict) -> None:
    """A credit registered as a negative expense that isn't the refund of a purchase in the same
    shop (an MB Way from a friend, an insurance reimbursement, a sale…) is usually income:
    suggest moving it to "Outras receitas". A refund from the shop where the money was spent
    stays a negative expense (it only reduces what was spent)."""
    debits = [(date.fromisoformat(r["date"]), _merchant(r["description"])) for r in rows if r["amount"] < 0]
    for r in rows:
        if r["status"] != "devolucao_registada" or (r.get("match") or {}).get("amount", 0) >= 0:
            continue
        d, m = date.fromisoformat(r["date"]), _merchant(r["description"])
        if m and any(dm == m and 0 <= (d - dd).days <= 60 for dd, dm in debits):
            continue  # refund of a purchase in this statement
        cat = suggest_income_category(r["description"], income_rules)
        if cat == "Reembolsos" and not re.search(r"seguro|medis|multicare|advancecare|allianz|fidelidade|ageas|tranquilidade|ocidental",
                                                normalize(r["description"])):
            continue  # a shop's refund ("DEVOL …") is a negative expense
        r["income_move"] = {"income_category": cat, "note": clean_description(r["description"])}


def _merchant(description: str) -> str:
    return merchant_key(re.sub(r"^\s*(cred|devol\w*|remboursement)\.?\s+", "", description, flags=re.I))


def _differences(rows, items, used, months, categories_by_year, rules, notes_index, accounts=(), elsewhere=frozenset()) -> list[dict]:
    """After the exact one-to-one matching, explain what is left:

    - a credit that is a refund already registered as a negative expense  → devolucao_registada
    - a purchase minus its refund (same merchant, ≤30 days) = one expense  → com_devolucao (+ devolucao)
    - a movement equal to the sum of 2–3 expenses of the month            → dividida
    - a movement close to one expense of the month (≤ 1 € or 3 %)          → valor_diferente
    Returns the sheet items of the statement's months that no movement explains.
    Only expenses of the same month are combined, so a guess never crosses months. The ones of `elsewhere` (by position)
    were paid by another account: they explain nothing here, and are listed with the others."""
    free = {i for i, c in enumerate(items) if i not in used and (c["year"], c["month"]) in months and c["amount"]}
    others = free & elsewhere
    free -= others
    ym = lambda r: (r["year"], r["month"])  # noqa: E731
    same = lambda r, i: (items[i]["year"], items[i]["month"]) == ym(r)  # noqa: E731

    def fit_rank(r, idxs):
        fits = _category_fit(r["description"], categories_by_year.get(r["year"]) or [], rules, notes_index)
        cats = {(items[i]["section"], items[i]["category"]) for i in idxs}
        return (0 if cats <= fits else 1 if cats & fits else 2) if fits else (0 if len(cats) == 1 else 2)

    # 1. refunds registered as a negative expense
    for r in rows:
        if r["status"] != "receita":
            continue
        cands = [i for i in free if items[i]["amount"] < 0 and abs(-items[i]["amount"] - r["amount"]) <= 0.005
                 and _month_distance(ym(r), (items[i]["year"], items[i]["month"])) <= 1]
        if cands:
            i = min(cands, key=lambda i: (not same(r, i), fit_rank(r, [i])))
            free.discard(i)
            r.update(status="devolucao_registada", match=items[i])
    # 2. purchase and its refund registered as one net expense
    for r in rows:
        if r["status"] != "em_falta":
            continue
        d = date.fromisoformat(r["date"])
        for cr in rows:
            if cr["status"] != "receita" or _merchant(cr["description"]) != _merchant(r["description"]):
                continue
            if not 0 <= (date.fromisoformat(cr["date"]) - d).days <= 30:
                continue
            net = round(-r["amount"] - cr["amount"], 2)
            cands = [i for i in free if same(r, i) and abs(items[i]["amount"] - net) <= 0.005]
            if cands:
                i = min(cands, key=lambda i: fit_rank(r, [i]))
                free.discard(i)
                r.update(status="com_devolucao", match=items[i], refund={"id": cr["id"], "date": cr["date"], "amount": cr["amount"]})
                cr.update(status="devolucao", refund_of={"id": r["id"], "date": r["date"], "amount": r["amount"]}, match=items[i])
                break
    # Money sent to one of the accounts is not a guess of expenses: the user chooses that account
    texts = {r["id"]: normalize(r["description"]) for r in rows}
    to_account = {i for i, text in texts.items() if _TRANSFER.search(text) and any(_says(text, a) for a in accounts)}
    # 3. one movement split over 2–3 expenses of the month
    from itertools import combinations
    for r in rows:
        if r["status"] != "em_falta" or r["id"] in to_account:
            continue
        a = -r["amount"]
        cands = sorted(i for i in free if same(r, i) and 0 < items[i]["amount"] < a)[:40]
        best = None
        for n in (2, 3):
            for combo in combinations(cands, n):
                if abs(sum(items[i]["amount"] for i in combo) - a) <= 0.005:
                    key = (fit_rank(r, combo), n)
                    if best is None or key < best[0]:
                        best = (key, combo)
            if best:
                break
        if best:
            for i in best[1]:
                free.discard(i)
            r.update(status="dividida", matches=[items[i] for i in best[1]])
    # 4. close but different value
    for r in rows:
        if r["status"] != "em_falta" or r["id"] in to_account:
            continue
        a = -r["amount"]
        cands = [i for i in free if same(r, i) and items[i]["amount"] > 0 and abs(items[i]["amount"] - a) <= max(1.0, 0.03 * a)]
        if cands:
            i = min(cands, key=lambda i: (fit_rank(r, [i]), abs(items[i]["amount"] - a)))
            free.discard(i)
            r.update(status="valor_diferente", match=items[i], diff=round(items[i]["amount"] - a, 2))
    for r in rows:
        if r["status"] in ("dividida", "valor_diferente", "com_devolucao"):
            r.pop("hint", None)  # it was about choosing where to record it
    return sorted((items[i] for i in free | others), key=lambda c: (c["year"], c["month"], c["category"]))


_INCOME_KEYWORDS = [
    (("juros", "dividend", "remuneracao", "interest"), "Juros e dividendos"),
    (("reembolso irs", "autoridade tributaria", "at reemb", "reemb irs", "financas"), "Reembolso IRS"),
    (("cashback",), "Cashback"),
    (("vinted", "olx", "wallapop", "custojusto", "venda"), "Vendas"),
    (("devol", "reembolso", "estorno", "refund", "cred "), "Reembolsos"),
    (("mb way", "mbway", "trf", "transf"), "Transferências"),
]


def suggest_income_category(description: str, income_rules: dict | None = None) -> str | None:
    """Learned rule (merchant → category) first, then keywords. None when unsure."""
    key = merchant_key(description)
    if income_rules and key in income_rules:
        return income_rules[key]
    n = normalize(description) + " "
    for words, cat in _INCOME_KEYWORDS:
        if any(w in n for w in words):
            return cat
    return None


def note_text(description: str, note: str | None = None) -> str:
    """The description written in the item's note: the user's, or the bank's (60 characters).
    The movement's date goes apart (`date`), and the write joins them as «dd/mm descrição»."""
    return (note if note is not None else re.sub(r"\s+", " ", description).strip()[:60]).strip()


def note_for(tx_date: str, description: str, note: str | None = None) -> str:
    """The full note text of an imported movement: «dd/mm descrição» (ADR-0006)."""
    return join_item_note(None, date.fromisoformat(tx_date), note_text(description, note)) or ""
