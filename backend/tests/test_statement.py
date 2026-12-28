"""Bank statement parsing on synthetic PDFs (fpdf2) and reconciliation with the workbook."""
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest

fpdf = pytest.importorskip("fpdf")

from app import statement as stmt  # noqa: E402
from app.legacy_reader import ExpenseLine, ExpenseYear  # noqa: E402


def _pdf(rows, header=None, widths=(22, 22, 80, 22, 22, 22), password=None, preamble=()):
    pdf = fpdf.FPDF()
    if password:
        pdf.set_encryption(owner_password="o", user_password=password)
    pdf.add_page()
    pdf.set_font("Helvetica", size=8)
    for line in preamble:
        pdf.cell(0, 6, line, new_x="LMARGIN", new_y="NEXT")
    for r in ([header] if header else []) + rows:
        for i, (w, v) in enumerate(zip(widths, r)):
            align = "R" if i >= len(widths) - 3 and widths[-1] < 40 else "L"
            pdf.cell(w, 6, v, align=align)
        pdf.ln(6)
    return bytes(pdf.output())


PT_HEADER = ["Data Mov.", "Data Valor", "Descrição", "Débito", "Crédito", "Saldo"]
PT_ROWS = [
    ["", "", "Saldo anterior", "", "", "2.000,00"],
    ["02-11-2026", "02-11-2026", "COMPRA CONTINENTE LISBOA", "45,30", "", "1.954,70"],
    ["", "", "CARTAO 1234", "", "", ""],
    ["05-11-2026", "05-11-2026", "TRF SALARIO EMPRESA", "", "1.500,00", "3.454,70"],
    ["10-11-2026", "10-11-2026", "GALP ENERGIA A1", "60,00", "", "3.394,70"],
    ["28-11-2026", "28-11-2026", "NETFLIX.COM", "11,49", "", "3.383,21"],
]


def test_parse_pt_columns():
    p = stmt.parse_pdf(_pdf(PT_ROWS, PT_HEADER), year=2026, month=11)
    t = p["transactions"]
    assert [x["amount"] for x in t] == [-45.30, 1500.0, -60.0, -11.49]
    assert t[0]["description"].startswith("COMPRA CONTINENTE LISBOA") and "CARTAO 1234" in t[0]["description"]
    assert t[0]["date"] == "2026-11-02" and t[0]["balance"] == 1954.70
    assert p["period"] == ["2026-11-02", "2026-11-28"]
    assert p["warnings"] == []


def test_parse_signed_short_dates_and_the_turn_of_the_year():
    rows = [
        ["28.12", "PINGO DOCE PORTO", "-23,45", "977,00"],
        ["30.12", "REEMBOLSO", "+10,00", "987,00"],
        ["03.01", "VIA VERDE PORTUGAL", "-4,10", "982,90"],
    ]
    pdf = _pdf(rows, ["Data", "Descrição", "Montante", "Saldo"], widths=(20, 90, 30, 30),
               preamble=["Extrato de 2026-12-01 a 2027-01-05"])
    p = stmt.parse_pdf(pdf, year=2026, month=12)
    assert [(x["date"], x["amount"]) for x in p["transactions"]] == [("2026-12-28", -23.45), ("2026-12-30", 10.0)]
    assert p["excluded"] == [{"date": "2027-01-03", "description": "VIA VERDE PORTUGAL", "amount": -4.10,
                              "reason": "outside_period"}]


def test_sign_from_balance_without_header():
    rows = [
        ["", "", "Saldo anterior", "", "100,00"],
        ["01/03/2026", "", "LIDL", "20,00", "80,00"],
        ["02/03/2026", "", "DEPOSITO", "50,00", "130,00"],
    ]
    t = stmt.parse_pdf(_pdf(rows, widths=(22, 10, 80, 25, 25)), year=2026, month=3)["transactions"]
    assert [(x["amount"], x["sign_source"]) for x in t] == [(-20.0, "balance"), (50.0, "balance")]


def test_password_protected():
    data = _pdf(PT_ROWS, PT_HEADER, password="1234")
    with pytest.raises(stmt.StatementError, match="palavra-passe") as err:
        stmt.parse_pdf(data, year=2026, month=11)
    assert err.value.code == "pdf_protected"
    assert len(stmt.parse_pdf(data, "1234", year=2026, month=11)["transactions"]) == 4


def test_parse_amount():
    assert stmt.parse_amount("1.234,56") == 1234.56
    assert stmt.parse_amount("1,234.56") == 1234.56
    assert stmt.parse_amount("-12,30") == -12.30
    assert stmt.parse_amount("12,30-") == -12.30
    assert stmt.parse_amount("1 234,56") == 1234.56
    assert stmt.parse_amount("1'234.50") == stmt.parse_amount("1’234.50") == 1234.50
    assert stmt.parse_amount("-1'234'567.05") == -1234567.05
    assert stmt.parse_amount("1'23.45") is None
    assert stmt.parse_amount("2026") is None
    assert stmt.parse_amount("COMPRA") is None


class FakeRepo:
    def __init__(self):
        cats = [{"section": "regular", "group": "Casa", "category": c}
                for c in ("Supermercados", "Combustível", "Subscrições")]
        self.exp = ExpenseYear(2026, "Despesas 26", cats, [
            ExpenseLine(2026, 11, "regular", "Casa", "Supermercados", 45.3,
                        [{"expr": "45.3", "amount": 45.3, "note": "02/11 Continente"}]),
            ExpenseLine(2026, 10, "regular", "Casa", "Combustível", 60,
                        [{"expr": "60", "amount": 60, "note": None}]),
        ], {})

    def expenses(self, y):
        return self.exp if y == 2026 else None

    def income(self, y):
        return None


def test_reconcile_matches_and_suggests():
    parsed = stmt.parse_pdf(_pdf(PT_ROWS, PT_HEADER), year=2026, month=11)
    r = stmt.reconcile(parsed, FakeRepo())
    by = {t["description"].split()[1] if t["description"].startswith(("COMPRA", "TRF")) else t["description"].split()[0]: t
          for t in r["transactions"]}
    assert by["CONTINENTE"]["status"] == "registada" and by["CONTINENTE"]["confidence"] == "alta"
    # 60€ on 10/11 is not October's 60€ fuel: mid-month, the month next door doesn't count
    assert by["GALP"]["status"] == "em_falta"
    assert by["NETFLIX.COM"]["status"] == "em_falta"
    assert by["NETFLIX.COM"]["suggestion"]["category"] == "Subscrições"
    assert by["SALARIO"]["status"] == "receita"
    learned = stmt.reconcile(parsed, FakeRepo(), {"netflix com": {"category": "Supermercados", "section": "regular"}})
    nf = next(t for t in learned["transactions"] if t["description"].startswith("NETFLIX"))
    assert nf["suggestion"] == {"category": "Supermercados", "section": "regular", "source": "regra aprendida"}


def test_note_for():
    assert stmt.note_for("2026-11-02", "COMPRA  CONTINENTE") == "02/11 COMPRA CONTINENTE"


def test_parse_month_first_dates_and_spaced_thousands():
    """Millennium bcp layout: "mm.dd" dates, a "yy/mm/dd" date in the header and "1 241.60"."""
    rows = [
        ["", "", "SALDO INICIAL", "", "", "1 250.00"],
        ["11.03", "11.03", "COMPRA 1111 PADARIA CONTACTLESS", "8.40", "", "1 241.60"],
        ["11.18", "11.18", "LIQ PARCIAL POUPANCA", "", "210.00", "1 451.60"],
        ["11.27", "11.27", "REFORCO POUPANCA", "1 500.00", "", "-48.40"],
    ]
    pdf = _pdf(rows, ["DATA LANC.", "DATA VALOR", "DESCRITIVO", "DEBITO", "CREDITO", "SALDO"],
               preamble=["26/11/30 CONTA: 45491021977", "EXTRATO DE 2026/11/02 A 2026/11/30"])
    p = stmt.parse_pdf(pdf, year=2026, month=11)
    assert [(x["date"], x["amount"], x["balance"]) for x in p["transactions"]] == [
        ("2026-11-03", -8.40, 1241.60), ("2026-11-18", 210.00, 1451.60), ("2026-11-27", -1500.0, -48.40)]
    assert p["warnings"] == []


def test_clean_description():
    c = stmt.clean_description
    assert c("COMPRA 1111 WWW.AMAZON AB12CD34E amzn.com billL") == "WWW.AMAZON amzn.com billL"
    assert c("DD PayPal Europe 58N22253PLGDJ LU960000000000") == "PayPal Europe"
    assert c("TRF MB WAY P/ KATIA PINHO") == "MB WAY p/ KATIA PINHO"
    assert c("LEV ATM 1111 BTA CENTRO") == "Levantamento BTA CENTRO"
    assert c("COMPRA 1111 CAFE CENTRAL 1000-001 CONTACTLESS") == "CAFE CENTRAL"


def test_differences_split_refund_and_close_values():
    def tx(i, d, desc, amount, status):
        return {"id": i, "date": d, "year": int(d[:4]), "month": int(d[5:7]), "description": desc, "amount": amount, "status": status}

    def it(cat, amount, i=0):
        return {"year": 2026, "month": 8, "section": "regular", "category": cat, "index": i, "amount": amount, "note": None}

    items = [it("Carro", 612.35), it("Carro", 9.40, 1), it("Aniversário", 127.32), it("Supermercados", 64.29),
             it("Saúde", -41.20), it("Livros", 12.00)]
    rows = [tx(0, "2026-08-05", "DD AUTO CREDITO", -621.75, "em_falta"),
            tx(1, "2026-08-19", "COMPRA 2222 PINGO DOCE .", -150.12, "em_falta"),
            tx(2, "2026-08-20", "CRED. 2222 PINGO DOCE .", 22.80, "receita"),
            tx(3, "2026-08-24", "COMPRA 1111 MERCADONA", -64.30, "em_falta"),
            tx(4, "2026-08-11", "TRF. P/O SEGURO", 41.20, "receita"),
            tx(5, "2026-08-12", "COMPRA OUTRA LOJA", -99.00, "em_falta")]
    left = stmt._differences(rows, items, set(), {(2026, 8)}, {}, {}, {})
    st = {r["id"]: r["status"] for r in rows}
    assert st == {0: "dividida", 1: "com_devolucao", 2: "devolucao", 3: "valor_diferente", 4: "devolucao_registada", 5: "em_falta"}
    assert [m["amount"] for m in rows[0]["matches"]] == [612.35, 9.40]
    assert rows[3]["diff"] == -0.01 and rows[1]["refund"]["amount"] == 22.80
    assert [x["category"] for x in left] == ["Livros"]


def test_suggest_income_category():
    from app.statement import merchant_key, suggest_income_category
    assert suggest_income_category("TRF MB WAY DE JOAO SILVA") == "Transferências"
    assert suggest_income_category("JUROS CREDORES") == "Juros e dividendos"
    assert suggest_income_category("PAGAMENTO XYZ") is None
    assert suggest_income_category("VINTED LTD 123", {merchant_key("VINTED LTD 123"): "Vendas"}) == "Vendas"


def test_clean_description_incoming_transfer():
    from app.statement import clean_description
    assert clean_description("TRF. P/O MARIA SILVA") == "Transf. de MARIA SILVA"
    assert clean_description("TRF P/ Ana Gomes") == "Transf. p/ Ana Gomes"


def test_suggest_income_moves():
    def tx(i, d, desc, amount, match=None):
        return {"id": i, "date": d, "description": desc, "amount": amount,
                "status": "devolucao_registada" if match else "em_falta", "match": match}
    neg = {"year": 2026, "month": 8, "section": "regular", "category": "Restauração", "index": 0, "amount": -25.0}
    rows = [tx(0, "2026-08-11", "TRF MB WAY DE JOAO SILVA", 25.0, neg),          # friend paying back → income
            tx(1, "2026-08-12", "DEVOL. ZARA LISBOA", 25.0, neg),                # shop refund → stays
            tx(2, "2026-08-01", "COMPRA 1234 PINGO DOCE", -40.0),
            tx(3, "2026-08-03", "CRED. 1234 PINGO DOCE", 25.0, neg),             # refund of a purchase above → stays
            tx(4, "2026-08-20", "REEMBOLSO MEDIS SEGUROS", 25.0, neg)]           # insurance → income
    stmt._suggest_income_moves(rows, {})
    assert [r["id"] for r in rows if "income_move" in r] == [0, 4]
    assert rows[0]["income_move"]["income_category"] == "Transferências"


def test_income_note_with_category_keeps_its_day():
    """An other-income item "[Reembolsos] 19/02 …" belongs to the movement of 19/02: an equal credit
    on 02/03 is a different movement (missing), not that item one month later."""
    from types import SimpleNamespace as NS

    class Repo(FakeRepo):
        def income(self, y):
            if y != 2026:
                return None
            item = {"index": 0, "amount": 30.0, "note": "[Reembolsos] 19/02 Transf. de SEGURO",
                    "category": "Reembolsos", "description": "19/02 Transf. de SEGURO"}
            return NS(payslips=[], household=[NS(month=2, items=[item])])
    parsed = {"transactions": [
        {"date": "2026-02-19", "description": "TRF. P/O SEGURO", "amount": 30.0, "balance": None},
        {"date": "2026-03-02", "description": "TRF. P/O SEGURO", "amount": 30.0, "balance": None}],
        "period": ["2026-02-19", "2026-03-02"], "warnings": []}
    parsed = stmt.select_period(parsed, 2026)  # a yearly statement: each movement in its own month
    st = [t["status"] for t in stmt.reconcile(parsed, Repo())["transactions"]]
    assert st == ["receita_registada", "receita"]
    only_march = stmt.select_period({**parsed, "transactions": parsed["transactions"][1:]}, 2026)
    assert [t["status"] for t in stmt.reconcile(only_march, Repo())["transactions"]] == ["receita"]


def test_near_turn_of_month():
    d = date
    assert stmt._near_turn(d(2026, 11, 3), (2026, 10)) and not stmt._near_turn(d(2026, 11, 10), (2026, 10))
    assert stmt._near_turn(d(2025, 12, 29), (2026, 1)) and not stmt._near_turn(d(2025, 12, 29), (2025, 11))
    assert not stmt._near_turn(d(2025, 12, 12), (2025, 11)) and not stmt._near_turn(d(2025, 12, 12), (2026, 1))


def _placed(pages, line_gap=4):
    """A PDF with text at given x positions (mm): pages -> lines -> [(x, text)]. Lines are
    `line_gap` mm apart (4 mm ≈ 11 pt, the gap of a header wrapped over two lines)."""
    pdf = fpdf.FPDF()
    pdf.set_font("Helvetica", size=8)
    for lines in pages:
        pdf.add_page()
        y = 20
        for line in lines:
            for x, text in line:
                pdf.text(x, y, text)
            y += line_gap
    return bytes(pdf.output())


SMALL_PRINT = [(15, "Este extrato não substitui o contrato de crédito nem as condições gerais "
                    "aplicáveis à sua conta e aos seus cartões em vigor")]


def test_left_aligned_columns_titled_in_a_phrase_over_several_pages():
    """Amounts left-aligned under "Dinheiro retirado"/"Dinheiro recebido", the header wrapped over
    two lines, small print that says "crédito", and the same layout on every page. A short
    amount under "recebido" ends nearer the right edge of "retirado": it is still money in."""
    header = [[(15, "Data"), (170, "Saldo")],
              [(40, "Descrição"), (100, "Dinheiro retirado"), (130, "Dinheiro recebido")]]
    page1 = header + [
        [(15, "03/01/2026"), (40, "PADARIA CENTRAL"), (100, "4,20"), (170, "995,80")],
        [(15, "04/01/2026"), (40, "JUROS"), (130, "9,99"), (170, "1.005,79")],
        [], SMALL_PRINT]
    page2 = header + [
        [(15, "05/01/2026"), (40, "TRANSFERENCIA RECEBIDA"), (130, "250,00"), (170, "1.255,79")],
        [(15, "06/01/2026"), (40, "FARMACIA"), (100, "12,30"), (170, "1.243,49")],
        [], SMALL_PRINT]
    p = stmt.parse_pdf(_placed([page1, page2]), year=2026, month=1)
    assert [(x["amount"], x["balance"], x["sign_source"]) for x in p["transactions"]] == [
        (-4.20, 995.80, "column"), (9.99, 1005.79, "column"),
        (250.00, 1255.79, "column"), (-12.30, 1243.49, "column")]
    assert p["warnings"] == []


def test_wrapped_money_in_out_header_newest_first_and_split_thousands():
    """"Entrada de / dinheiro" wrapped around the header line, "" before the amount, thousands
    split from the "2", "20 nov 2026" dates, newest movement first, and a summary above."""
    rows = [
        [(15, "Saída de dinheiro"), (60, "17.50")],
        [(15, "Entrada de dinheiro"), (60, "0.00")],
        [],
        [(130, "Entrada de")],
        [(15, "Data"), (40, "Descrição"), (100, "Saída de dinheiro"), (165, "Saldo")],
        [(130, "dinheiro")],
        [(15, "20 nov 2026"), (40, "Comissão"), (100, "5.00"), (160, "2 982.50")],
        [(15, "02 nov 2026"), (40, "Pagamento"), (100, "12.50"), (160, "2 987.50")],
        [], SMALL_PRINT]
    p = stmt.parse_pdf(_placed([rows]), year=2026, month=11)
    assert [(x["date"], x["description"], x["amount"], x["balance"]) for x in p["transactions"]] == [
        ("2026-11-20", "Comissão", -5.00, 2982.50), ("2026-11-02", "Pagamento", -12.50, 2987.50)]
    assert p["warnings"] == []


# A Swiss statement in French: "1'234.50", the value date after the text, the balance only on the
# last movement of the day, and a page header with the holder's data. Everything here is made up.
SWISS_TOP = [[(110, "Banque Exemple")], [(110, "Avenue Inventée 1, CH-1000 Exemple")],
             [(15, "Groupement de frais"), (45, "1 Exemple")], [(15, "IBAN"), (45, "CH00 0000 0000 0000 0000 0")],
             [(110, "Camille Exemple")], [(110, "rue Inventée 1")]]
SWISS_HEADER = [(15, "Date"), (30, "Texte"), (100, "Valeur"), (125, "Débit"), (145, "Crédit"), (165, "Solde CHF")]
SWISS_FOOTER = [[], [(15, "0000001 | 00000000000001 | 0000"), (170, "Page 1 / 2")], [(90, "30.11.2024 22:00:00")]]
SWISS_1 = [
    [(30, "Report à nouveau"), (165, "1'500.00")],
    [(15, "02.11.24"), (30, "Achat Mastercard 30.10.2024 10:11 ALFA Fil."), (100, "30.10.24"), (125, "34.90")],
    [(30, "999 Numéro de carte: 500000******0000")],
    [(15, "02.11.24"), (30, "Crédit TWINT Exemple, Dominique,"), (100, "31.10.24"), (145, "1'000.00")],
    [(30, "+41000000000 0400000000000001")],
    [(15, "02.11.24"), (30, "Débit TWINT Kiosque-TWINT"), (100, "02.11.24"), (125, "1.10"), (165, "2'464.00")],
    [(30, "0400000000000002")],
    [(15, "04.11.24"), (30, "Prélèvement automate 03.11.2024 10:12 Gare"), (100, "03.11.24"), (125, "52.00")],
    [(30, "Numéro de carte: 500000******0000")],
    [(30, "majoré de nos frais CHF 2.30")],
    [(15, "04.11.24"), (30, "Achat Mastercard 03.11.2024 00:00 JEUX EN"), (100, "03.11.24"), (125, "12.00")],
    [(30, "LIGNE Numéro de carte:")],
    [(30, "500000******0000 Montant: EUR 11.00")],
    [(30, "majoré de nos frais CHF 1.70"), (165, "2'400.00")],
    [(15, "05.11.24"), (30, "Achat Mastercard 04.11.2024 10:13 BETA AG"), (100, "04.11.24"), (125, "1'250.50")],
    [(30, "Exemple 777 Numéro de carte:")],
    [(30, "500000******0000")]]
SWISS_2 = [
    [(15, "05.11.24"), (30, "Remboursement: 04.11.2024 10:14 BETA AG"), (100, "05.11.24"), (145, "50.50"), (165, "1'200.00")],
    [(30, "Exemple 777 Numéro de carte:")],
    [(30, "500000******0000")],
    [(15, "09.11.24"), (30, "BEX Mobile banking"), (100, "09.11.24"), (125, "850.00")],
    [(30, "Régie Exemple")],
    [(30, "1000 Exemple"), (165, "350.00")],
    [(15, "25.11.24"), (30, "Crédit"), (100, "25.11.24"), (145, "3'000.00"), (165, "3'350.00")],
    [(30, "Atelier Exemple Sàrl")],
    [(30, "Solde au 30.11.2024"), (125, "2'200.50"), (145, "4'050.50"), (165, "3'350.00")],
    [(30, "Solde final"), (165, "3'350.00")],
    [(15, "Nous vous remercions de nous aviser de toute erreur")]]


def _swiss(page1=SWISS_1, page2=SWISS_2):
    summary = [[(15, "Solde initial"), (45, "CHF"), (60, "1'500.00")], [(15, "Débits"), (45, "CHF"), (60, "2'200.50")],
               [(15, "Crédits"), (45, "CHF"), (60, "4'050.50")], [(15, "Solde final"), (45, "CHF"), (60, "3'350.00")]]
    return _placed([SWISS_TOP + summary + [[], SWISS_HEADER] + page1 + SWISS_FOOTER,
                    SWISS_TOP + [[], SWISS_HEADER] + page2 + SWISS_FOOTER])


def test_swiss_statement_in_french_reads_every_movement():
    """#325: movements of 1'000 or more, or printed next to such a balance, were lost with no warning."""
    p = stmt.parse_pdf(_swiss(), year=2024, month=11)
    t = p["transactions"]
    assert [(x["date"][8:], x["amount"], x["balance"]) for x in t] == [
        ("02", -34.90, None), ("02", 1000.0, None), ("02", -1.10, 2464.0),
        ("04", -52.0, None), ("04", -12.0, 2400.0),  # this balance is on the last line of the text
        ("05", -1250.50, None), ("05", 50.50, 1200.0), ("09", -850.0, 350.0), ("25", 3000.0, 3350.0)]
    assert {x["sign_source"] for x in t} == {"column"}
    assert round(sum(x["amount"] for x in t if x["amount"] < 0), 2) == -2200.50  # the totals it prints
    assert round(sum(x["amount"] for x in t if x["amount"] > 0), 2) == 4050.50
    assert p["warnings"] == [] and p["excluded"] == []


def test_swiss_descriptions_start_at_the_merchant_without_personal_data():
    """No card number, phone or reference, and nothing of the page's footer or of the next page's
    header (name, address, IBAN): the first 60 characters are the note offered for a new expense."""
    t = stmt.parse_pdf(_swiss(), year=2024, month=11)["transactions"]
    assert [x["description"] for x in t] == [
        "ALFA Fil. 999", "Crédit TWINT Exemple, Dominique", "Débit TWINT Kiosque-TWINT", "Prélèvement automate Gare",
        "JEUX EN LIGNE", "BETA AG Exemple 777", "Remboursement BETA AG Exemple 777", "Régie Exemple 1000 Exemple",
        "Crédit Atelier Exemple Sàrl"]
    assert [stmt.clean_description(t[i]["description"]) for i in (1, 2, 3, 6)] == [
        "TWINT Exemple, Dominique", "TWINT Kiosque-TWINT", "Levantamento Gare", "Devolução BETA AG Exemple 777"]
    assert stmt.merchant_key(t[0]["description"]) == "alfa fil"
    assert stmt._merchant(t[6]["description"]) == stmt._merchant(t[5]["description"])  # a refund and its purchase


@pytest.mark.parametrize("lost, warning", [
    ("34.90", "02/11: o saldo do extrato não bate com os movimentos lidos. Confirma se falta algum."),
    ("1'000.00", "02/11: o saldo do extrato não bate com os movimentos lidos. Confirma se falta algum."),
    ("52.00", "04/11 JEUX EN LIGNE: o saldo não bate com o movimento"),  # only one is left since the last balance
    ("1'250.50", "05/11 Remboursement BETA AG Exemple : o saldo não bate com o movimento")])
def test_a_movement_missing_from_a_day_with_one_balance_is_warned_about(lost, warning):
    page1 = [line for line in SWISS_1 if not any(text == lost for _, text in line)]
    assert len(page1) == len(SWISS_1) - 1
    assert stmt.parse_pdf(_swiss(page1), year=2024, month=11)["warnings"] == [warning]


def test_an_amount_in_the_text_is_not_the_balance():
    cols = {"debit": (350.0, 370.0), "credit": (410.0, 432.0), "balance": (468.0, 505.0)}
    text = [{"text": "CHF", "x0": 150.0, "x1": 165.0}, {"text": "1.70", "x0": 167.0, "x1": 182.0}]
    balance = {"text": "2'400.00", "x0": 470.0, "x1": 503.0}
    assert stmt._balance_below(text, cols) is None and stmt._balance_below(text, None) is None
    assert stmt._balance_below(text + [balance], cols) == 2400.0
    total = {"text": "12.00", "x0": 351.0, "x1": 369.0}  # a line of totals is not a movement's balance
    assert stmt._balance_below([total, balance], cols) is None


def test_currency_before_split_thousands():
    words = [{"text": "€5.00", "x0": 100, "x1": 112}, {"text": "€2", "x0": 160, "x1": 165},
             {"text": "982.50", "x0": 166.5, "x1": 178}]
    merged = stmt._merge_amount_words(words)
    assert [w["text"] for w in merged] == ["€5.00", "€2 982.50"]
    assert [stmt.parse_amount(w["text"]) for w in merged] == [5.00, 2982.50]
    assert stmt.parse_amount("1.005,79€") == 1005.79


def test_small_print_is_not_a_header():
    assert stmt._find_columns([{"text": t, "x0": i * 10.0, "x1": i * 10.0 + 8} for i, t in
                               enumerate(SMALL_PRINT[0][1].split())]) is None


def test_reading_never_imports_the_page_renderer():
    """pypdfium2 (pdfplumber's page images) is not shipped to the browser: reading a statement
    must not need it, nor pdfplumber.display that imports it."""
    import sys
    stmt.parse_pdf(_pdf(PT_ROWS, PT_HEADER), year=2026)
    assert "pypdfium2" not in sys.modules and "pdfplumber.display" not in sys.modules


# ------------------------------------------------------------------ the period is the user's (STMT-1)

SHORT_HEADER = ["Data", "Descrição", "Montante", "Saldo"]
SHORT_WIDTHS = (20, 90, 30, 30)


class NoClock(date):
    """date, but reading "today" fails the test: the statement's period never comes from the clock."""
    @classmethod
    def today(cls):
        raise AssertionError("the statement read the clock")


@pytest.fixture
def no_clock(monkeypatch):
    monkeypatch.setattr(stmt, "date", NoClock)


def test_statement_module_never_reads_the_clock():
    import inspect
    src = inspect.getsource(stmt)
    assert "today(" not in src and "now(" not in src


def test_monthly_statement_keeps_only_the_chosen_month(no_clock):
    """A December statement that starts on 28 Nov: the November movements are not recorded and
    come back as excluded, with nothing but date, description, amount and the reason."""
    rows = [["", "", "Saldo anterior", "", "", "500,00"],
            ["28-11-2026", "28-11-2026", "COMPRA PADARIA", "4,20", "", "495,80"],
            ["30-11-2026", "30-11-2026", "COMPRA LIVRARIA", "12,00", "", "483,80"],
            ["05-12-2026", "05-12-2026", "COMPRA FARMACIA", "8,10", "", "475,70"]]
    p = stmt.parse_pdf(_pdf(rows, PT_HEADER), year=2026, month=12)
    assert p["assigned_period"] == {"year": 2026, "month": 12}
    assert [(t["date"], t["year"], t["month"]) for t in p["transactions"]] == [("2026-12-05", 2026, 12)]
    assert p["excluded"] == [
        {"date": "2026-11-28", "description": "COMPRA PADARIA", "amount": -4.2, "reason": "outside_period"},
        {"date": "2026-11-30", "description": "COMPRA LIVRARIA", "amount": -12.0, "reason": "outside_period"}]
    assert p["period"] == ["2026-11-28", "2026-12-05"]  # every date read, for display
    r = stmt.reconcile(p, FakeRepo())
    assert r["assigned_period"] == {"year": 2026, "month": 12} and r["excluded"] == p["excluded"]
    assert [t["date"] for t in r["transactions"]] == ["2026-12-05"]
    assert r["month_end"] == [{"year": 2026, "month": 12, "date": "2026-12-05", "balance": 475.70}]


def test_every_movement_outside_the_period_is_not_an_error():
    r = stmt.reconcile(stmt.parse_pdf(_pdf(PT_ROWS, PT_HEADER), year=2026, month=12), FakeRepo())
    assert r["transactions"] == [] and len(r["excluded"]) == 4
    assert r["counts"] == {} and r["month_end"] == [] and r["unmatched_items"] == []


def test_december_statement_imported_in_january_stays_in_the_chosen_year(no_clock):
    """Short dates and no year anywhere in the PDF, read on 2 Jan 2027: they are December 2026,
    never December 2027."""
    rows = [["03.12", "PADARIA", "-4,20", "995,80"], ["30.12", "LIVRARIA", "-12,00", "983,80"]]
    p = stmt.parse_pdf(_pdf(rows, SHORT_HEADER, widths=SHORT_WIDTHS), year=2026, month=12)
    assert [(t["date"], t["year"], t["month"]) for t in p["transactions"]] == [
        ("2026-12-03", 2026, 12), ("2026-12-30", 2026, 12)]
    assert p["excluded"] == []


def test_monthly_short_dates_of_another_month_are_excluded(no_clock):
    rows = [["28.12", "PADARIA", "-4,20", "995,80"], ["03.01", "LIVRARIA", "-12,00", "983,80"]]
    p = stmt.parse_pdf(_pdf(rows, SHORT_HEADER, widths=SHORT_WIDTHS), year=2027, month=1)
    assert [(t["date"], t["year"], t["month"]) for t in p["transactions"]] == [("2027-01-03", 2027, 1)]
    assert [x["date"] for x in p["excluded"]] == ["2026-12-28"]


def test_yearly_statement_keeps_the_chosen_year_each_in_its_own_month(no_clock):
    rows = [["30-12-2025", "30-12-2025", "COMPRA PADARIA", "4,20", "", ""],
            ["15-01-2026", "15-01-2026", "COMPRA LIVRARIA", "12,00", "", ""],
            ["02-06-2026", "02-06-2026", "COMPRA FARMACIA", "8,10", "", ""],
            ["31-12-2026", "31-12-2026", "COMPRA LOJA", "9,99", "", ""]]
    p = stmt.parse_pdf(_pdf(rows, PT_HEADER), year=2026)
    assert p["assigned_period"] == {"year": 2026, "month": None}
    assert [(t["date"], t["year"], t["month"]) for t in p["transactions"]] == [
        ("2026-01-15", 2026, 1), ("2026-06-02", 2026, 6), ("2026-12-31", 2026, 12)]
    assert [(x["date"], x["reason"]) for x in p["excluded"]] == [("2025-12-30", "outside_period")]


def test_yearly_short_dates_take_the_chosen_year(no_clock):
    rows = [["15.01", "PADARIA", "-4,20", "995,80"], ["02.06", "LIVRARIA", "-12,00", "983,80"]]
    p = stmt.parse_pdf(_pdf(rows, SHORT_HEADER, widths=SHORT_WIDTHS), year=2024)
    assert [(t["date"], t["month"]) for t in p["transactions"]] == [("2024-01-15", 1), ("2024-06-02", 6)]
    assert p["excluded"] == []


def test_dates_without_a_year_take_the_chosen_year_even_29_february(no_clock):
    rows = [["28.02", "PADARIA", "-4,20", "995,80"], ["29.02", "LIVRARIA", "-12,00", "983,80"]]
    pdf = _pdf(rows, SHORT_HEADER, widths=SHORT_WIDTHS)
    for month in (2, None):
        p = stmt.parse_pdf(pdf, year=2028, month=month)
        assert [t["date"] for t in p["transactions"]] == ["2028-02-28", "2028-02-29"]
        assert {(t["year"], t["month"]) for t in p["transactions"]} == {(2028, 2)}


def test_chosen_year_without_tabs_is_sem_separador():
    rows = [["03-05-2031", "03-05-2031", "COMPRA PADARIA", "4,20", "", ""]]
    r = stmt.reconcile(stmt.parse_pdf(_pdf(rows, PT_HEADER), year=2031, month=5), FakeRepo())
    assert [(t["status"], t["year"], t["month"]) for t in r["transactions"]] == [("sem_separador", 2031, 5)]
    assert r["categories"] == {}


def test_a_movement_recorded_in_the_month_next_to_its_own_is_recognised_by_its_date():
    """#327: the user can pick another month for a movement. With the same full date it is that one, so it is not
    offered again; without a date, or with another, a mid-month amount still belongs to its own month."""
    def status(tx, when, item_ym, income=False):
        parsed = {"transactions": [tx], "period": [tx["date"]] * 2, "assigned_period": {"year": tx["year"], "month": tx["month"]}}
        return stmt.reconcile(parsed, _OneItem(item_ym, when, income))["transactions"][0]["status"]

    def tx(day, amount):
        return {"date": day, "description": "LOJA DE EXEMPLO", "amount": amount, "year": int(day[:4]), "month": int(day[5:7])}
    assert status(tx("2026-03-15", -9.0), "2026-03-15", (2026, 4)) == "registada"
    assert status(tx("2026-03-15", 9.0), "2026-03-15", (2026, 2), income=True) == "receita_registada"
    assert status(tx("2026-12-15", -9.0), "2026-12-15", (2027, 1)) == "registada"  # across the turn of the year
    assert status(tx("2027-01-15", -9.0), "2027-01-15", (2026, 12)) == "registada"
    assert status(tx("2026-03-15", -9.0), None, (2026, 4)) == "em_falta"
    assert status(tx("2026-03-15", -9.0), "2026-04-15", (2026, 4)) == "em_falta"


def test_the_categories_of_the_years_next_to_the_statement_are_there_to_choose():
    parsed = {"transactions": [{"date": "2027-01-02", "description": "LOJA", "amount": -9.0, "year": 2027, "month": 1}],
              "period": ["2027-01-02"] * 2, "assigned_period": {"year": 2027, "month": 1}}
    assert set(stmt.reconcile(parsed, _OneItem((2026, 12), None))["categories"]) == {2026, 2027}


class _OneItem:
    """A workbook of 2026 and 2027 with one expense, or one other income, of 9,00 €."""
    def __init__(self, ym, when, income=False):
        self.ym, self.when, self.is_income = ym, when, income

    def expenses(self, year):
        if year not in (2026, 2027):
            return None
        items = [{"amount": 9.0, "note": "loja", "date": self.when}] if year == self.ym[0] and not self.is_income else []
        line = SimpleNamespace(month=self.ym[1], section="regular", category="Compras", items=items)
        return SimpleNamespace(categories=[{"section": "regular", "group": None, "category": "Compras"}], lines=[line])

    def income(self, year):
        if year not in (2026, 2027):
            return None
        items = [{"amount": 9.0, "index": 0, "note": "loja", "category": None, "description": "loja", "date": self.when}] \
            if year == self.ym[0] and self.is_income else []
        return SimpleNamespace(payslips=[], household=[SimpleNamespace(month=self.ym[1], items=items)])


# ------------------------------------------------------------------ review of STMT-1

def test_a_wrong_chosen_year_never_changes_how_a_date_is_read(no_clock):
    """"24-11-26" is 24 Nov 2026 whatever year the user picks: with 2024 chosen it is excluded,
    not re-read as 2024-11-26 and kept; "05-11-26" is not shown as 2005-11-26."""
    rows = [["05-11-26", "05-11-26", "COMPRA PADARIA", "4,20", "", ""],
            ["24-11-26", "24-11-26", "COMPRA LIVRARIA", "12,00", "", ""]]
    pdf = _pdf(rows, PT_HEADER)
    wrong = stmt.parse_pdf(pdf, year=2024, month=11)
    assert wrong["transactions"] == []
    assert [(x["date"], x["reason"]) for x in wrong["excluded"]] == [
        ("2026-11-05", "outside_period"), ("2026-11-24", "outside_period")]
    right = stmt.parse_pdf(pdf, year=2026, month=11)
    assert [t["date"] for t in right["transactions"]] == ["2026-11-05", "2026-11-24"]


def test_a_day_the_chosen_year_lacks_is_excluded_not_lost(no_clock):
    """29.02 in a non-leap chosen year: listed as excluded ("invalid_date"), and the line below
    it continues its description, not the movement before."""
    rows = [["28.02", "PADARIA", "-4,20", "995,80"], ["29.02", "LIVRARIA", "-12,00", "983,80"],
            ["", "CENTRAL", "", ""]]
    p = stmt.parse_pdf(_pdf(rows, SHORT_HEADER, widths=SHORT_WIDTHS), year=2027, month=2)
    assert [(t["date"], t["description"]) for t in p["transactions"]] == [("2027-02-28", "PADARIA")]
    assert p["excluded"] == [{"date": None, "date_text": "29.02", "description": "LIVRARIA CENTRAL",
                              "amount": -12.0, "reason": "invalid_date"}]
    assert p["period"] == ["2027-02-28", "2027-02-28"]  # only real dates


def test_warnings_only_cite_movements_in_the_period(no_clock):
    """A November balance that does not add up, in a December import, is not warned about; the
    December movement is checked against the balance printed before it (an excluded row's)."""
    rows = [["", "", "Saldo anterior", "", "", "500,00"],
            ["28-11-2026", "28-11-2026", "COMPRA PADARIA", "4,20", "", "400,00"],
            ["05-12-2026", "05-12-2026", "COMPRA FARMACIA", "8,10", "", "391,90"]]
    p = stmt.parse_pdf(_pdf(rows, PT_HEADER), year=2026, month=12)
    assert [t["date"] for t in p["transactions"]] == ["2026-12-05"] and p["warnings"] == []
    assert stmt.parse_pdf(_pdf(rows, PT_HEADER), year=2026, month=11)["warnings"]  # still caught in its month


def test_unsigned_movements_are_counted_only_in_the_period(no_clock):
    rows = [["28/11/2026", "LOJA", "4,20"], ["05/12/2026", "OUTRA LOJA", "8,10"]]
    p = stmt.parse_pdf(_pdf(rows, widths=(22, 80, 25)), year=2026, month=12)
    assert [t["sign_source"] for t in p["transactions"]] == ["default"]
    assert [w for w in p["warnings"] if "sem sinal" in w] == [
        "1 movimento(s) sem sinal claro foram tratados como débitos — confirma-os."]


def test_yearly_statement_that_seems_to_start_the_year_before_flags_its_rows(no_clock):
    """P2-1 (owner decision): the rows before the Dec → Jan turn stay in the chosen year, flagged
    maybe_previous_year so the UI can tag them; no sentence in warnings."""
    crossing = [["28.12", "PADARIA", "-4,20", "995,80"], ["30.12", "LOJA", "-1,00", "994,80"],
                ["03.01", "LIVRARIA", "-12,00", "982,80"]]
    def flags(p):
        return [(t["date"], t.get("maybe_previous_year", False)) for t in p["transactions"]]
    p = stmt.parse_pdf(_pdf(crossing, SHORT_HEADER, widths=SHORT_WIDTHS), year=2026)
    assert flags(p) == [("2026-12-28", True), ("2026-12-30", True), ("2026-01-03", False)]
    assert p["warnings"] == []
    newest_first = stmt.parse_pdf(_pdf(crossing[::-1], SHORT_HEADER, widths=SHORT_WIDTHS), year=2026)
    assert flags(newest_first) == [("2026-01-03", False), ("2026-12-30", True), ("2026-12-28", True)]
    aligned = [["03.01", "PADARIA", "-4,20", "995,80"], ["15.06", "LIVRARIA", "-12,00", "983,80"],
               ["28.12", "FARMACIA", "-8,10", "975,70"]]
    assert not any(v for _, v in flags(stmt.parse_pdf(_pdf(aligned, SHORT_HEADER, widths=SHORT_WIDTHS), year=2026)))
    monthly = stmt.parse_pdf(_pdf(crossing, SHORT_HEADER, widths=SHORT_WIDTHS), year=2027, month=1)
    assert flags(monthly) == [("2027-01-03", False)]


def test_previous_year_flags_need_a_real_turn_of_the_year(no_clock):
    """No flags for gaps of months, a listing order read from a single big jump, or a 13-month
    statement; a turn across a gap (Dec → Feb) still counts."""
    def flagged(rows, year=2026):
        p = stmt.parse_pdf(_pdf([[d, f"LOJA {i}", "-1,00", ""] for i, d in enumerate(rows)],
                                SHORT_HEADER, widths=SHORT_WIDTHS), year=year)
        return [t["date"][5:] for t in p["transactions"] if t.get("maybe_previous_year")]
    assert flagged(["02.01", "15.09", "20.10"]) == []                    # oldest first, months without movements
    assert flagged(["20.11", "05.03"]) == []                              # newest first, 11 → 3
    assert flagged(["05.01"] + [f"15.{m:02d}" for m in range(12, 0, -1)]) == []  # 13 months, newest first
    assert flagged(["10.12", "20.02", "15.06"]) == ["12-10"]            # Dec → Feb, oldest first
    assert flagged(["15.06", "20.02", "10.12"]) == ["12-10"]            # the same, newest first


def test_a_discarded_dated_line_does_not_count_for_the_turn_of_the_year(no_clock):
    """A dated line that is not a movement (its last word is not an amount) is neither a movement
    nor a date in the listing order: the January rows around it are not flagged."""
    rows = [["03.01", "PADARIA", "-4,20", ""], ["20.12", "NOTA 4,20 TEXTO", "", ""],
            ["10.01", "LIVRARIA", "-12,00", ""]]
    p = stmt.parse_pdf(_pdf(rows, SHORT_HEADER, widths=SHORT_WIDTHS), year=2026)
    assert [t["date"] for t in p["transactions"]] == ["2026-01-03", "2026-01-10"]
    assert not any(t.get("maybe_previous_year") for t in p["transactions"])


def test_a_day_no_calendar_has_is_excluded_in_every_date_format(no_clock):
    """"31.04", "30-02-2026", "2026-04-31", "31 abr 2026", "31-04-26": listed as invalid_date with
    the date as printed, never dropped, re-read as another date or crashing."""
    for tok in ("31.04", "30.02", "31-04-2026", "30/02/2026", "2026-04-31", "31 abr 2026", "31 abr", "31-04-26"):
        rows = [["01.03", "PADARIA", "-4,20", ""], [tok, "LIVRARIA", "-12,00", ""], ["", "CENTRAL", "", ""]]
        p = stmt.parse_pdf(_pdf(rows, SHORT_HEADER, widths=SHORT_WIDTHS), year=2026)
        assert [(t["date"], t["description"]) for t in p["transactions"]] == [("2026-03-01", "PADARIA")], tok
        assert p["excluded"] == [{"date": None, "date_text": tok, "description": "LIVRARIA CENTRAL",
                                  "amount": -12.0, "reason": "invalid_date"}], tok


def test_reconcile_a_day_left_in_the_text_never_pairs_with_another_day():
    """#189 review: a «dd/mm» outside the item's window stays in its text (not read as a date). It still names a
    day, so the item does not pair with a movement of another day of the same amount (as before #189)."""
    class Repo(FakeRepo):
        def __init__(self, note):
            super().__init__()
            self.exp.lines.append(ExpenseLine(2026, 11, "regular", "Casa", "Supermercados", 1.2,
                                              [{"expr": "1.2", "amount": 1.2, "note": note}]))
    tx = {"date": "2026-11-10", "description": "COMPRA 2222 PADARIA", "amount": -1.2, "year": 2026, "month": 11}
    parsed = {"transactions": [tx], "period": None, "assigned_period": None, "excluded": []}
    # «06/03» in a November column is outside the window: text, and another day than the movement's, so the
    # movement is not «registada» against it
    assert stmt.reconcile(parsed, Repo("06/03 PADARIA"))["transactions"][0]["status"] != "registada"
    # without a day in the text, the same amount pairs as before
    assert stmt.reconcile(parsed, Repo("PADARIA"))["transactions"][0]["status"] == "registada"
    # the movement's own day, even read as a date (10/11 is inside the window), pairs
    assert stmt.reconcile(parsed, Repo("10/11 PADARIA"))["transactions"][0]["status"] == "registada"
