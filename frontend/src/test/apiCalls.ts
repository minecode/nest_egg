import type { api as Api, EntryBody, GoalShown } from '../api'

/** One call of every api.ts function, with invented values. The parity suite runs them through each
 *  transport; a test fails when api.ts gains a function that is missing here. */
export const xlsx = () => new File(['PK invented workbook bytes'], 'exemplo.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
export const pdf = () => new File(['%PDF-1.7 invented'], 'extrato.pdf', { type: 'application/pdf' })

const W = 'w1'
const yearMonth = { year: 2026, month: 3 }
const entry: EntryBody = { type: 'movimento', ...yearMonth, amount: 20, source: { kind: 'main', name: null }, target: { kind: 'account', name: 'Conta B' }, note: 'Plano', income: null }
const goalShown: GoalShown = { name: 'Férias', value: 900, when: '2027-06', metric: 'total', note: null }

export function apiCalls(api: typeof Api): [name: keyof typeof Api, call: () => Promise<unknown>][] {
  return [
    ['workspaces', () => api.workspaces()],
    ['createWorkspace', () => api.createWorkspace('Casa Exemplo', xlsx())],
    ['renameWorkspace', () => api.renameWorkspace(W, 'Outra casa')],
    ['replaceWorkspaceFile', () => api.replaceWorkspaceFile(W, xlsx())],
    ['deleteWorkspace', () => api.deleteWorkspace(W)],
    ['downloadWorkspaceFile', () => api.downloadWorkspaceFile(W)],
    ['meta', () => api.meta(W)],
    ['summary', () => api.summary(W, 2026)],
    ['income', () => api.income(W, 2026)],
    ['expenses', () => api.expenses(W, 2026)],
    ['timeline', () => api.timeline(W)],
    ['analytics', () => api.analytics(W)],
    ['goals', () => api.goals(W)],
    ['refresh', () => api.refresh(W)],
    ['addExpense', () => api.addExpense(W, { ...yearMonth, category: 'Renda', amount: 12.5, note: 'teste', date: '2026-03-04' } as never)],
    ['editExpenseItem', () => api.editExpenseItem(W, { ...yearMonth, category: 'Renda', index: 0, expected: 12.5, amount: 10, date: null } as never)],
    ['replaceExpenseCellWithValue', () => api.replaceExpenseCellWithValue(W, { ...yearMonth, section: 'regular', category: 'Renda', expected: 90.5 })],
    ['readStatement', () => api.readStatement(W, pdf(), yearMonth, 'segredo', 'Investimentos')],
    ['applyStatement', () => api.applyStatement(W, {
      items: [{ date: '2026-03-02', description: 'Mercado', amount: 7, category: null }],
      notes: [{ ...yearMonth, category: 'Luz', index: 1, note: 'conta', date: '2026-03-02' }],
      income: { add: [{ ...yearMonth, amount: 5, date: '2026-03-06' }], notes: [] },
      moves: [{ ...yearMonth, date: '2026-03-07', description: 'Transferência', amount: -50, account: 'Poupança' }, { ...yearMonth, date: '2026-03-08', description: 'Juros', amount: 2, kind: 'rendimento' }],
      salaries: [{ ...yearMonth, person_index: 0, amount: 1000 }],
      account: 'Investimentos',
    } as never)],
    ['setSalaryExtras', () => api.setSalaryExtras(W, { ...yearMonth, person_index: 0, extras: [{ amount: 50, note: 'prémio' }] as never })],
    ['setSalary', () => api.setSalary(W, { ...yearMonth, person_index: 0, net: 1000 })],
    ['categories', () => api.categories(W)],
    ['addCategory', () => api.addCategory(W, { name: 'Ginásio', section: 'regular', group: 'Lazer' })],
    ['renameCategory', () => api.renameCategory(W, { old: 'Ginásio', new: 'Desporto', section: 'regular' })],
    ['markFuturePending', () => api.markFuturePending(W)],
    ['setReceived', () => api.setReceived(W, { ...yearMonth, person_index: 1, recebido: true })],
    ['addOtherIncome', () => api.addOtherIncome(W, { ...yearMonth, amount: 30, note: 'venda', date: '2026-03-05' })],
    ['incomeHistory', () => api.incomeHistory(W)],
    ['editOtherIncome', () => api.editOtherIncome(W, { ...yearMonth, index: 0, expected: 30, delete: true })],
    ['convertOtherIncome', () => api.convertOtherIncome(W, { ...yearMonth, index: 0, expected: 30, account: 'Poupança', date: '2026-03-05' })],
    ['statementToIncome', () => api.statementToIncome(W, [{ ...yearMonth, section: 'regular', category: 'Luz', index: 0, expected: -5, date: '2026-03-07' }])],
    ['setEvent', () => api.setEvent(W, { ...yearMonth, text: 'Mudança' })],
    ['addGoal', () => api.addGoal(W, { name: 'Férias', value: 900, when: '2027-06', metric: 'savings' as never })],
    ['updateGoal', () => api.updateGoal(W, 7, { name: 'Férias', value: 1000, when: '2027-06', metric: 'savings' as never, expected: goalShown })],
    ['deleteGoal', () => api.deleteGoal(W, 7, goalShown)],
    ['setColor', () => api.setColor(W, { kind: 'people', name: 'Ana', color: '#123456' })],
    ['emergencyFund', () => api.emergencyFund(W)],
    ['setEmergencyFund', () => api.setEmergencyFund(W, { target: { kind: 'months', value: 6 }, source: { kind: 'account', name: 'Conta Poupança' } })],
    ['removeEmergencyFund', () => api.removeEmergencyFund(W)],
    ['projection', () => api.projection(W)],
    ['setProjection', () => api.setProjection(W, { until: 2030, income_growth: 0.02, expense_growth: 0.02, return_savings: 0.01, return_investments: 0.04 })],
    ['setYearHorizon', () => api.setYearHorizon(W, 5)],
    ['savingsRule', () => api.savingsRule(W)],
    ['setAvailableLimit', () => api.setAvailableLimit(W, 5000)],
    ['reconciliation', () => api.reconciliation(W)],
    ['setRealBalances', () => api.setRealBalances(W, [{ ...yearMonth, account: 'Principal', real: 100 }])],
    ['undo', () => api.undo(W)],
    ['people', () => api.people(W)],
    ['addPerson', () => api.addPerson(W, 'Rui')],
    ['renamePerson', () => api.renamePerson(W, 'Rui', 'Rita')],
    ['removePerson', () => api.removePerson(W, 'Rita')],
    ['accounts', () => api.accounts(W)],
    ['addAccountType', () => api.addAccountType(W, { name: 'Depósito', bucket: 'Poupança' })],
    ['updateAccountType', () => api.updateAccountType(W, { old: 'Depósito', name: 'Prazo' })],
    ['deleteAccountType', () => api.deleteAccountType(W, 'Prazo')],
    ['addAccount', () => api.addAccount(W, { name: 'Conta B', type: 'Depósito', initial: 0 })],
    ['updateAccount', () => api.updateAccount(W, { old: 'Conta B', active: false })],
    ['setMainOpening', () => api.setMainOpening(W, -80.5)],
    ['deleteAccount', () => api.deleteAccount(W, 'Conta B')],
    ['addMovement', () => api.addMovement(W, { ...entry, until_month: 6 })],
    ['updateMovement', () => api.updateMovement(W, 9, { ...entry, amount: 25, note: null, expected: entry })],
    ['deleteMovement', () => api.deleteMovement(W, 9, entry)],
    // the variants that change the request shape
    ['readStatement', () => api.readStatement(W, pdf(), { year: 2026, month: null })],
  ]
}
