/** React Query keys. Everything read from a workspace starts with its id, so a write invalidates
 *  `qk.ws(ws)` and every view of that workspace refetches. */
type Ws = string | null

export const qk = {
  workspaces: () => ['workspaces'] as const,
  /** Prefix of every query of a workspace: what a write invalidates. */
  ws: (ws: Ws) => [ws] as const,
  meta: (ws: Ws) => [ws, 'meta'] as const,
  summary: (ws: Ws, year: number | null) => [ws, 'summary', year] as const,
  income: (ws: Ws, year: number | null) => [ws, 'income', year] as const,
  expenses: (ws: Ws, year: number | null) => [ws, 'expenses', year] as const,
  timeline: (ws: Ws) => [ws, 'timeline'] as const,
  goals: (ws: Ws) => [ws, 'goals'] as const,
  accounts: (ws: Ws) => [ws, 'accounts'] as const,
  emergencyFund: (ws: Ws) => [ws, 'emergency-fund'] as const,
  incomeHistory: (ws: Ws) => [ws, 'income-history'] as const,
  irsSituation: (ws: Ws) => [ws, 'irs-situation'] as const,
  irsTables: (ws: Ws) => [ws, 'irs-tables'] as const,
  irsCheck: (ws: Ws) => [ws, 'irs-check'] as const,
  analytics: (ws: Ws) => [ws, 'analytics'] as const,
  categories: (ws: Ws) => [ws, 'categories'] as const,
  people: (ws: Ws) => [ws, 'people'] as const,
  savingsRule: (ws: Ws) => [ws, 'savings-rule'] as const,
  reconciliation: (ws: Ws) => [ws, 'reconciliation'] as const,
  /** Payslip simulation: pure function of its input (which includes the workspace). */
  simulate: <T>(input: T) => ['simulate', input] as const,
  simulateAll: () => ['simulate'] as const,
}
