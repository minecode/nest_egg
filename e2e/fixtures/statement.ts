/** What the engine answers for a bank statement (POST …/statement), with every kind of line and invented movements.
 *  The screens are tested against it without a PDF; the parsing has its own tests (backend/tests/test_statement.py). */
const tx = (id: number, day: string, description: string, amount: number, status: string, extra: object = {}) => ({
  id, date: `2026-11-${day}`, description, amount, balance: null, sign_source: 'coluna', year: 2026, month: 11, status,
  merchant: description.toLowerCase(), ...extra,
})
const item = (category: string, amount: number, extra: object = {}) => ({ year: 2026, month: 11, section: 'regular', category, index: 0, amount, ...extra })
/** A movement between accounts, as Contas lists it. */
const entry = { type: 'movimento', year: 2026, month: 11, amount: 150, source: { kind: 'main', name: null }, target: { kind: 'account', name: 'Poupanças' },
  note: '14/11 poupança de exemplo', income: null, row: 2, editable: true, fixed_note: false }

const transactions = [
  tx(1, '02', 'COMPRA 1234 SUPERMERCADO DE EXEMPLO COM UM NOME COMPRIDO', -45.3, 'em_falta', { suggestion: { category: 'Supermercados', section: 'regular', source: 'histórico' } }),
  tx(2, '04', 'PORTAGENS/AUTOESTRADA-DE-EXEMPLO-SEM-ESPACOS-123456', -4.1, 'em_falta', { hint: 'Há outra despesa igual no mesmo dia.' }),
  tx(3, '10', 'POSTO DE EXEMPLO', -1260, 'em_falta', { maybe_previous_year: true }),
  tx(4, '11', 'FARMACIA DE EXEMPLO', -12.5, 'registada', { confidence: 'baixa', note_suggestion: 'farmácia de exemplo', match: item('Farmácia', 12.5) }),
  tx(5, '12', 'RESTAURANTE DE EXEMPLO', -30, 'valor_diferente', { diff: -0.5, match: item('Restauração', 29.5) }),
  tx(6, '13', 'LOJA DE EXEMPLO', -50, 'dividida', { matches: [item('Supermercados', 20), item('Farmácia', 30)] }),
  tx(7, '20', 'TRANSFERENCIA DE EXEMPLO', 125, 'receita', { note_suggestion: 'transferência de exemplo' }),
  tx(8, '21', 'VENDA DE EXEMPLO', 80, 'devolucao_registada', { match: item('Supermercados', -80), income_move: { income_category: null, note: 'venda de exemplo' } }),
  tx(9, '14', 'TRANSFERENCIA PROGRAMADA DE EXEMPLO', -150, 'registada', { confidence: 'alta', match: { year: 2026, month: 11, kind: 'conta', amount: 150, note: entry.note, entry } }),
  tx(10, '25', 'ORDENADO DE EXEMPLO', 2612.4, 'receita', { note_suggestion: 'ordenado de exemplo', salary_suggestion: { year: 2026, month: 11, person_index: 0, sure: true } }),
]

/** The statement of another account (#344): nothing recorded yet, one of each kind. */
export const ACCOUNT_SAMPLE = {
  account: 'Poupanças', accounts: ['Investimentos'], people: {}, salaries: [], unmatched_items: [], excluded: [], warnings: [],
  month_end: [{ year: 2026, month: 11, date: '2026-11-28', balance: 1383.21 }], period: ['2026-11-05', '2026-11-28'], assigned_period: { year: 2026, month: 11 },
  counts: { em_falta: 2, receita: 3 },
  transactions: [
    tx(0, '05', 'LOJA DE EXEMPLO PAGA PELA POUPANCA', -35.2, 'em_falta'),
    tx(1, '06', 'ORDEM DE EXEMPLO', -61.7, 'em_falta', { hint: 'Parece uma transferência. Se o dinheiro foi para outra conta tua, escolhe essa conta.' }),
    tx(2, '12', 'DEPOSITO DE EXEMPLO', 84.3, 'receita', { note_suggestion: 'depósito de exemplo' }),
    tx(3, '20', 'TRANSFERENCIA DE EXEMPLO', 92.6, 'receita', { note_suggestion: 'transferência de exemplo' }),
    tx(4, '28', 'JUROS DE EXEMPLO', 3.4, 'receita', { note_suggestion: 'juros de exemplo', hint: 'Parece um rendimento. Se for, escolhe «Rendimento».' }),
  ],
  categories: { 2026: [{ section: 'regular', group: null, category: 'Supermercados' }] },
}

export const STATEMENT_SAMPLE = {
  month_end: [{ year: 2026, month: 11, date: '2026-11-28', balance: 3383.21 }],
  period: ['2026-10-31', '2026-11-28'], warnings: [],
  counts: { em_falta: 3, registada: 2, valor_diferente: 1, dividida: 1, receita: 2, devolucao_registada: 1 },
  transactions, assigned_period: { year: 2026, month: 11 },
  excluded: [
    { date: '2026-10-31', description: 'COMPRA DO MES ANTERIOR DE EXEMPLO', amount: -18.9, reason: 'outside_period' },
    { date: null, date_text: '31.11', description: 'MOVIMENTO COM DATA IMPOSSIVEL', amount: -3, reason: 'invalid_date' },
  ],
  accounts: ['Investimentos', 'Poupanças'], people: { 2026: ['Ana', 'Bruno'] },
  salaries: [
    { year: 2026, month: 11, person_index: 0, amount: 2500, extras: 500, received: false }, { year: 2026, month: 11, person_index: 1, amount: 1800, extras: 0, received: true },
  ],
  unmatched_items: [item('Viagens', 240, { note: 'reserva de exemplo' })],
  categories: {
    2026: [
      ...['Supermercados', 'Farmácia', 'Restauração', 'Viagens'].map((category) => ({ section: 'regular', group: null, category })),
      { section: 'temporaria', group: null, category: 'Férias' },
    ],
  },
}
