import { EngineError, getTransport, type EngineFile, type EngineRequest, type Method, type RequestOptions } from './transport'

export type SheetMonth = {
  balance: number | null
  savings: number | null
  investments: number | null
  available: number | null
  total: number | null
  total_forecast: number | null
  profit_total: number | null
}

export type MonthRow = {
  month: number
  label: string
  is_future: boolean
  event: string | null
  expenses_regular: number
  expenses_temporary: number
  expenses_forecast: number | null
  sheet: SheetMonth | null
  income_by_person: Record<string, number>
  income_by_person_expected: Record<string, number>
  other_income: number
  income: number
  income_expected: number
  income_forecast: number
  pending: number
  expenses: number
  balance: number
  cumulative_balance: number
}

export type Summary = {
  year: number
  people: string[]
  has_income: boolean
  has_expenses: boolean
  has_sheet: boolean
  today: string
  net_worth: (SheetMonth & { month: number }) | null
  months: MonthRow[]
  totals: {
    income: number
    income_expected: number
    income_forecast: number
    pending: number
    expenses: number
    expenses_regular: number
    expenses_temporary: number
    balance: number
    savings_rate: number | null
    income_by_person: Record<string, number>
    other_income: number
    gross_by_person: Record<string, number>
    irs_withheld_by_person: Record<string, number>
    social_security_by_person: Record<string, number>
  }
  expenses_by_category: { section: 'regular' | 'temporaria'; group: string | null; category: string; amount: number }[]
  warnings: string[]
}

export type Payslip = {
  month: number
  person: string
  base: number | null
  taxa_irs: number | null
  retencao_irs: number | null
  taxa_ss: number | null
  contribuicao_ss: number | null
  liquido: number | null
  duodecimos: boolean | null
  recebido: boolean | null
  status: 'recebido' | 'por_receber'
  extra_items: SalaryExtra[]
  extra_total: number
  /** withholding written as tables + adjustment (payslip ≠ tables), positive amounts */
  irs_tabela: number | null
  irs_acerto: number | null
  irs_acerto_note: string | null
}

export type SalaryExtra = { amount: number; note: string | null; expr?: string }

export type IncomeDetail = {
  year: number
  tab: string
  people: string[]
  payslips: Payslip[]
  irs_table: { limite: number; taxa: number; parcela_abater: number }[]
}

export type IrsProfile = {
  situacao: Situacao | null
  deficiencia: boolean
  table: string
  dependentes: number
  dependentes_deficiencia?: number
  conjuge_deficiencia?: boolean
  duodecimos: boolean
  taxa_ss: number
  outros: number
  gross: number | null
}

export type Workspace = {
  id: string
  name: string
  created_at: string
  updated_at: string
  original_filename: string | null
  settings: { irs_profiles?: Record<string, IrsProfile>; colors?: ColorMap; salary_mode?: SalaryMode }
}

export type ColorKind = 'people' | 'accounts' | 'types' | 'groups' | 'categories' | 'temporary'
export type ColorMap = Partial<Record<ColorKind, Record<string, string>>>
/** 'bruto': gross pay with IRS tables; 'liquido': net pay only, no IRS anywhere in the UI. */
export type SalaryMode = 'bruto' | 'liquido'
export type Meta = { workspace: Workspace; years: number[]; tabs: string[]; people: string[]; today: string; salary_mode: SalaryMode }

export type Situacao = 'nao_casado' | 'casado_dois_titulares' | 'casado_unico_titular'

export type IrsResult = {
  year: number
  table: string
  table_name: string
  base: number
  taxa: number
  parcela: number
  retencao: number
  taxa_ss: number
  seguranca_social: number
  duodecimos: boolean
  outros: number
  liquido: number
  notes: string[]
}

export type IrsBracket = { ate: number | null; taxa: number; parcela?: number | { taxa: number; coef: number; const: number }; parcela_dependente?: number }
export type IrsPeriod = {
  id: string; name: string; source: string; effective_from: string; effective_to: string | null
  factor: number | null; factor_except_last?: boolean; custom: boolean; overrides?: boolean; tables: Record<string, { name: string; brackets: IrsBracket[] }>
}
export type IrsTables = Record<string, IrsPeriod>
/** The period in force on the 1st of the month (latest effective_from that covers it). */
export function periodFor(tables: IrsTables, year: number, month: number): IrsPeriod | null {
  const day = `${year}-${String(month).padStart(2, '0')}-01`
  const all = Object.values(tables).sort((a, b) => a.effective_from.localeCompare(b.effective_from))
  const inForce = all.filter((p) => p.effective_from <= day && (!p.effective_to || p.effective_to >= day))
  return inForce.at(-1) ?? all.filter((p) => p.effective_from <= day).at(-1) ?? all[0] ?? null
}
export type GoalMetric = 'total' | 'poupanca' | 'investimento' | 'disponivel' | 'outras_contas'
export type GoalPoint = { year: number; month: number; expected: number | null; actual: number | null; projected: number | null; history?: boolean }
export type GoalTracking = {
  created: string; inferred: boolean
  baseline: { year: number; month: number; value: number }
  monthly_needed: number; months_tracked: number; series: GoalPoint[]
  expected_now?: number; actual_now?: number; delta?: number; pace?: number
  eta?: string | null; eta_diff_months?: number | null
  projection_eta: string | null; projection_eta_diff_months: number | null; reliable_pace?: boolean
  pace_months?: number; pace_from?: { year: number; month: number }; pace_history_months?: number
}
export type Goal = {
  row: number
  name: string
  value: number
  date: string
  target_date: string
  precision: 'ano' | 'mes' | 'dia'
  metric: GoalMetric
  metric_label: string
  note: string | null
  current: number | null
  progress: number | null
  projected: number | null
  beyond_projection: boolean
  months_left: number
  missing: number | null
  monthly_needed: number | null
  status: 'atingido' | 'no_caminho' | 'em_risco' | 'falhado' | 'sem_projecao'
  created: string | null
  tracking: GoalTracking | null
}

/** One item of an expense cell. `date` (ISO or null) is read from the «dd/mm» at the start of the note in the
 *  sheet, and `note` comes without it (#189, ADR-0006). */
export type ExpenseItem = { expr: string; amount: number; note: string | null; date?: string | null }
export type ExpenseCell = { amount: number; items: ExpenseItem[] | null }
export type ExpensesDetail = {
  year: number
  tab: string
  rows: {
    section: 'regular' | 'temporaria'
    group: string | null
    category: string
    months: Record<string, ExpenseCell | null>
    total: number
  }[]
}

export type ExpenseItemEdit = {
  year: number; month: number; section: 'regular' | 'temporaria'; category: string; index: number; expected: number
  delete?: boolean; amount?: number; note?: string
  to_year?: number; to_month?: number; to_category?: string; to_section?: 'regular' | 'temporaria'
  /** absent: the item keeps its date (a move to a month outside its window clears it: `date_cleared`); null: no date */
  date?: string | null
}
export type ExpenseIn = { year: number; month: number; category: string; amount: number; section: 'regular' | 'temporaria'; note?: string; new_category?: boolean; date?: string | null }

export type StatementStatus = 'registada' | 'em_falta' | 'receita' | 'receita_registada' | 'sem_separador'
  | 'dividida' | 'com_devolucao' | 'devolucao' | 'devolucao_registada' | 'valor_diferente'
export type StatementItem = { year: number; month: number; section: 'regular' | 'temporaria'; category: string; index: number; amount: number; note?: string | null; date?: string | null }
export type StatementTx = {
  id: number; date: string; description: string; amount: number; balance: number | null; sign_source: string
  year: number; month: number; status: StatementStatus; merchant: string
  confidence?: 'alta' | 'media' | 'baixa'
  match?: { year: number; month: number; section?: string; category?: string | null; index?: number; amount: number; note?: string | null; kind?: string; who?: string | null; description?: string | null; date?: string | null }
  income_suggestion?: string | null
  /** a credit registered as a negative expense that looks like income: suggest moving it */
  income_move?: { income_category: string | null; note: string }
  learned?: boolean
  /** yearly statement only: a late-year movement listed before January, so maybe of the previous year */
  maybe_previous_year?: boolean
  suggestion?: { category: string; section: 'regular' | 'temporaria'; source: string } | null
  hint?: string
  note_suggestion?: string
  matches?: StatementItem[]
  diff?: number
  refund?: { id: number; date: string; amount: number }
  refund_of?: { id: number; date: string; amount: number }
}
/** The period the user says the statement covers (STMT-1): month null = a yearly statement. */
export type StatementPeriod = { year: number; month: number | null }
/** A movement read from the PDF but dated outside the chosen period: never recorded. */
export type StatementExcluded =
  | { date: string; description: string; amount: number; reason: 'outside_period' }
  /** the PDF has a date that does not exist (e.g. 29.02 in a non-leap year): date_text is what it says */
  | { date: null; date_text?: string | null; description: string; amount: number; reason: 'invalid_date' }
export type StatementResult = {
  month_end: { year: number; month: number; date: string; balance: number }[]
  /** [first, last] valid date of every movement read, the excluded ones included; nulls when no date is valid */
  period: [string, string] | [null, null]; warnings: string[]; counts: Partial<Record<StatementStatus, number>>
  /** only the movements dated in assigned_period (may be empty) */
  transactions: StatementTx[]
  assigned_period: StatementPeriod
  excluded: StatementExcluded[]
  unmatched_items?: StatementItem[]
  categories: Record<string, { section: 'regular' | 'temporaria'; group: string | null; category: string }[]>
}
export type OtherIncomeItem = {
  year: number; month: number; is_future: boolean; index: number; expr: string; amount: number
  note: string | null; category: string | null; description: string | null
  /** read from the «dd/mm» after the category in the sheet (#189); `description` comes without it */
  date?: string | null
}
export type IncomeHistory = {
  today: string; people: string[]; categories: string[]
  years: { year: number; by_person: Record<string, { received: number; projected: number }>; other: { received: number; projected: number }; other_by_category: Record<string, number> }[]
  items: OtherIncomeItem[]
}
export type IrsSituation = {
  row?: number; year: number; month: number; person: string; situacao: Situacao; dependentes: number
  dependentes_deficiencia: number; deficiencia: boolean; conjuge_deficiencia: boolean; table?: string; note?: string | null
}
export type IrsCheckMonth = {
  year: number; month: number; person: string; person_index: number
  situation: (Omit<IrsSituation, 'person' | 'note' | 'row'> & { table: string }) | null
  sheet: { taxa: number | null; retencao: number | null; liquido: number | null }
  expected: { taxa: number; retencao: number; table: string; period: string } | null
  /** unexplained difference (sheet − adjustment − tables) and what would explain all of it */
  diff: number | null
  suggested_acerto: number | null
  acerto: number | null
  acerto_note: string | null
  status: 'ok' | 'acerto' | 'arredondamento' | 'diferente' | 'sem_tabela' | 'sem_situacao'
}
export type IrsRecalcItem = { year: number; month: number; person_index: number; person: string; acerto?: number; note?: string }
export type IrsCheck = { first_official: string; months: IrsCheckMonth[] }
export type StatementNote = {
  year: number; month: number; section: 'regular' | 'temporaria'; category: string; index: number; expected: number; note: string
  /** the movement's day; absent keeps the item's date */
  date?: string
}
export type StatementLine = {
  date: string; description: string; amount: number; year: number; month: number
  category: string; section: 'regular' | 'temporaria'; note?: string; new_category?: boolean; learn?: boolean
}

export type AnalyticsMonth = {
  year: number; month: number; is_future: boolean; is_current: boolean
  income: number; income_forecast: number; income_expected: number; pending: number
  by_person: Record<string, number>; other_income: number; other_by_category: Record<string, number>
  expenses: number; expenses_regular: number; expenses_temporary: number; expenses_projected: number
  expenses_forecast_avg: number | null; by_category: Record<string, number>
  net_worth: number | null; savings: number | null; investments: number | null; available: number | null; event: string | null
}
export type Analytics = {
  today: string; people: string[]; other_categories: string[]
  categories: { key: string; section: 'regular' | 'temporaria'; group: string | null; category: string }[]
  months: AnalyticsMonth[]
}
export type Categories = {
  managed: boolean
  reason?: string
  groups: { name: string; row: number | null; categories: { name: string; row: number }[] }[]
  temporary: Record<string, string[]>
}

export type TimelineRow = {
  year: number
  month: number
  is_future: boolean
  event: string | null
  income: number | null
  expenses: number | null
  expenses_forecast: number | null
  balance: number | null
  savings: number | null
  investments: number | null
  available: number | null
  other_accounts: number | null
  total: number | null
  total_forecast: number | null
  /** month after the end of the Sumário, projected by the app (not in the file) */
  extrapolated?: boolean
}
export type Projection = { until: number | null; income_growth: number; expense_growth: number; return_savings: number; return_investments: number }
export type Timeline = { today: string; rows: TimelineRow[]; sheet_end: { year: number; month: number } | null; projection: Projection }
export type ReconRow = { year: number; month: number; is_future: boolean; sheet: number | null; real: number | null; diff: number | null; note: string | null; diff_change: number | null }
export type Reconciliation = { accounts: string[]; main: string; rows: Record<string, ReconRow[]>; today: string }
/** The Disponível's limit (Configurações A5; #216) and, while an old workbook still moves money to savings on its
 *  own (`legacy`), what the one-time conversion keeps: the transfers of the months before `from` (the current month). */
export type SavingsRule = {
  configurable: boolean; limit: number | null; legacy: boolean
  from: { year: number; month: number }
  past_transfers: { year: number; month: number; amount: number; previous_available: number }[]
  dropped_count: number; accounts_enabled: boolean; savings_accounts: string[]
}
export type Bucket = 'Investimento' | 'Poupança' | 'Outras contas'
export type AccountType = { row: number; name: string; bucket: Bucket | ''; note: string | null }
export type Account = { row: number; name: string; type: string; bucket: Bucket | ''; initial: number; active: boolean; note: string | null }
export type LiqKind = 'principal' | 'receita' | 'transferencia' | 'levantamento'
export type Movement = {
  row: number; year: number; month: number; account: string; reforco: number; rendimento: number; note: string | null
  kind: LiqKind | null; link: string | null
}
export type AccountPoint = { year: number; month: number; reforco: number; rendimento: number; liquidacao: number; saldo: number }
export type Accounts = {
  enabled: boolean; types: AccountType[]; accounts: Account[]; movements: Movement[]; buckets: Bucket[]
  balances: Record<string, AccountPoint[]>
  main: { year: number; month: number; saldo: number | null; is_future: boolean }[]
  today: string
}

// ---- requests go through the transport seam (src/transport): HTTP today, the engine worker in Phase 2.
// Pages call these functions with plain values and File objects; they never build requests or URLs.

async function call<T>(req: EngineRequest, opts?: RequestOptions): Promise<T> {
  return (await getTransport().request(req, opts)).body as T
}
const get = <T,>(path: string, opts?: RequestOptions, query?: Record<string, string>) =>
  call<T>(query ? { method: 'GET', path, query } : { method: 'GET', path }, opts)
const send = <T,>(method: Method, path: string, body?: unknown, opts?: RequestOptions) =>
  call<T>(body === undefined ? { method, path } : { method, path, body }, opts)
const upload = <T,>(method: Method, path: string, files: Record<string, File>, fields?: Record<string, string>, opts?: RequestOptions) =>
  call<T>(fields ? { method, path, files, fields } : { method, path, files }, opts)
async function download(path: string, opts?: RequestOptions): Promise<EngineFile> {
  const { file } = await getTransport().request({ method: 'GET', path, expect: 'file' }, opts)
  if (!file) throw new EngineError('unknown', 'O ficheiro não chegou.')
  return file
}

/** The emergency fund (#182, ADR-0006 decision 2): one, in the workbook's '_app'. A target in money or in months of
 *  the monthly expense (autonomy.ts expenseBasis), and where the money lives. */
export type FundTarget = { kind: 'amount' | 'months'; value: number }
export type FundSource = { kind: 'available' | 'savings' | 'investments' } | { kind: 'account'; name: string }
export type EmergencyFund = { target: FundTarget; source: FundSource }
/** `missing`: the fund's account is no longer a savings or investment account (deleted): ask for another source. */
export type EmergencyFundState = { fund: EmergencyFund | null; missing: boolean }

export type WriteResult = { recalculated: number; backup: string; date_cleared?: boolean; warnings?: string[]; [k: string]: unknown }

export const api = {
  workspaces: (opts?: RequestOptions) => get<{ workspaces: Workspace[] }>('/api/workspaces', opts),
  createWorkspace: (name: string, file: File) =>
    upload<Workspace & { validation: { years: number[]; people: string[]; warnings: string[] } }>('POST', '/api/workspaces', { file }, { name }),
  renameWorkspace: (id: string, name: string) => send<Workspace>('PATCH', `/api/workspaces/${id}`, { name }),
  replaceWorkspaceFile: (id: string, file: File) => upload<Workspace>('PUT', `/api/workspaces/${id}/file`, { file }),
  deleteWorkspace: (id: string) => send<{ ok: boolean }>('DELETE', `/api/workspaces/${id}`),
  /** The workspace's .xlsx, to save with saveFile() (download.ts). */
  downloadWorkspaceFile: (id: string, opts?: RequestOptions) => download(`/api/workspaces/${id}/file`, opts),

  meta: (ws: string, opts?: RequestOptions) => get<Meta>(`/api/w/${ws}/meta`, opts),
  summary: (ws: string, year: number, opts?: RequestOptions) => get<Summary>(`/api/w/${ws}/summary/${year}`, opts),
  income: (ws: string, year: number, opts?: RequestOptions) => get<IncomeDetail>(`/api/w/${ws}/income/${year}`, opts),
  expenses: (ws: string, year: number, opts?: RequestOptions) => get<ExpensesDetail>(`/api/w/${ws}/expenses/${year}`, opts),
  timeline: (ws: string, opts?: RequestOptions) => get<Timeline>(`/api/w/${ws}/timeline`, opts),
  analytics: (ws: string, opts?: RequestOptions) => get<Analytics>(`/api/w/${ws}/analytics`, opts),
  goals: (ws: string, opts?: RequestOptions) => get<{ goals: Goal[] }>(`/api/w/${ws}/goals`, opts),
  refresh: (ws: string) => send('POST', `/api/w/${ws}/refresh`),

  addExpense: (ws: string, body: ExpenseIn) => send<WriteResult>('POST', `/api/w/${ws}/expenses`, body),
  editExpenseItem: (ws: string, body: ExpenseItemEdit) => send<WriteResult>('POST', `/api/w/${ws}/expenses/item`, body),
  readStatement: (ws: string, file: File, period: StatementPeriod, password?: string, opts?: RequestOptions) =>
    upload<StatementResult>('POST', `/api/w/${ws}/statement`, { file }, {
      year: String(period.year),
      ...(period.month != null ? { month: String(period.month) } : {}),
      ...(password ? { password } : {}),
    }, opts),
  statementNotes: (ws: string, items: StatementNote[]) =>
    send<WriteResult & { updated: number; skipped: string[] }>('POST', `/api/w/${ws}/statement/notes`, { items }),
  applyStatement: (ws: string, items: StatementLine[]) =>
    send<WriteResult & { added: unknown[] }>('POST', `/api/w/${ws}/statement/apply`, { items }),
  setSalaryExtras: (ws: string, body: { year: number; month: number; person_index: number; extras: SalaryExtra[] }) =>
    send<WriteResult>('POST', `/api/w/${ws}/income/extras`, body),
  setSalaryMode: (ws: string, mode: SalaryMode) => send<WriteResult & { salary_mode: SalaryMode }>('PUT', `/api/w/${ws}/salary-mode`, { mode }),
  setSalary: (ws: string, body: Record<string, unknown>) => send<WriteResult & { irs: IrsResult | null }>('POST', `/api/w/${ws}/income/salary`, body),
  categories: (ws: string, opts?: RequestOptions) => get<Categories>(`/api/w/${ws}/categories`, opts),
  addCategory: (ws: string, body: { name: string; section: 'regular' | 'temporaria'; group?: string; new_group?: string; year?: number }) =>
    send<WriteResult>('POST', `/api/w/${ws}/categories`, body),
  renameCategory: (ws: string, body: { old: string; new: string; section: 'regular' | 'temporaria'; year?: number }) =>
    send<WriteResult & { changed: string[] }>('POST', `/api/w/${ws}/categories/rename`, body),
  markFuturePending: (ws: string) => send<WriteResult & { changed: number }>('POST', `/api/w/${ws}/income/future-pending`),
  setReceived: (ws: string, body: { year: number; month: number; person_index: number; recebido: boolean }) =>
    send<WriteResult>('POST', `/api/w/${ws}/income/received`, body),
  addOtherIncome: (ws: string, body: { year: number; month: number; amount: number; note?: string; category?: string; date?: string | null }) =>
    send<WriteResult>('POST', `/api/w/${ws}/income/other`, body),
  irsSituation: (ws: string, opts?: RequestOptions) => get<{ entries: IrsSituation[]; labels: Record<Situacao, string>; people: string[] }>(`/api/w/${ws}/irs/situation`, opts),
  setIrsSituation: (ws: string, entries: IrsSituation[]) => send<WriteResult>('PUT', `/api/w/${ws}/irs/situation`, { entries }),
  irsCheck: (ws: string, opts?: RequestOptions) => get<IrsCheck>(`/api/w/${ws}/irs/check`, opts),
  /** mode 'acerto': keep the sheet's amount, record the difference; 'tabela': amount = tables (+ adjustment). */
  irsRecalc: (ws: string, items: IrsRecalcItem[], mode: 'acerto' | 'tabela' = 'acerto') =>
    send<WriteResult & { recalculated_months: { year: number; month: number; person: string; tabela: number; acerto: number; retencao: number }[] }>('POST', `/api/w/${ws}/irs/recalc`, { items, mode }),
  incomeHistory: (ws: string, opts?: RequestOptions) => get<IncomeHistory>(`/api/w/${ws}/income-history`, opts),
  editOtherIncome: (ws: string, body: { year: number; month: number; index: number; expected: number; delete?: boolean; amount?: number; note?: string; category?: string; to_year?: number; to_month?: number; date?: string | null }) =>
    send<WriteResult>('POST', `/api/w/${ws}/income/other/item`, body),
  statementIncome: (ws: string, body: {
    add: { year: number; month: number; amount: number; note?: string; category?: string; merchant?: string; date?: string }[]
    notes: { year: number; month: number; index: number; expected: number; note?: string; category?: string; merchant?: string; date?: string }[]
  }) => send<WriteResult & { added?: unknown[]; updated?: number; skipped?: unknown[] }>('POST', `/api/w/${ws}/statement/income`, body),
  statementToIncome: (ws: string, items: { year: number; month: number; section: string; category: string; index: number; expected: number; note?: string; income_category?: string; merchant?: string; date?: string }[]) =>
    send<WriteResult & { moved: unknown[] }>('POST', `/api/w/${ws}/statement/to-income`, { items }),
  setEvent: (ws: string, body: { year: number; month: number; text: string }) => send<WriteResult>('POST', `/api/w/${ws}/events`, body),
  addGoal: (ws: string, body: { name: string; value: number; when: string; metric: GoalMetric; note?: string }) =>
    send<WriteResult>('POST', `/api/w/${ws}/goals`, body),
  updateGoal: (ws: string, row: number, body: { name: string; value: number; when: string; metric: GoalMetric; note?: string }) =>
    send<WriteResult>('PUT', `/api/w/${ws}/goals/${row}`, body),
  deleteGoal: (ws: string, row: number) => send<WriteResult>('DELETE', `/api/w/${ws}/goals/${row}`),
  setColor: (ws: string, body: { kind: ColorKind; name: string; color: string | null }) => send<{ colors: ColorMap }>('PUT', `/api/w/${ws}/colors`, body),
  emergencyFund: (ws: string, opts?: RequestOptions) => get<EmergencyFundState>(`/api/w/${ws}/emergency-fund`, opts),
  setEmergencyFund: (ws: string, fund: EmergencyFund) => send<WriteResult & EmergencyFundState>('PUT', `/api/w/${ws}/emergency-fund`, fund),
  removeEmergencyFund: (ws: string) => send<WriteResult & EmergencyFundState>('DELETE', `/api/w/${ws}/emergency-fund`),
  projection: (ws: string, opts?: RequestOptions) => get<Projection>(`/api/w/${ws}/projection`, opts),
  setProjection: (ws: string, p: Projection) => send<Projection>('PUT', `/api/w/${ws}/projection`, p),
  savingsRule: (ws: string, opts?: RequestOptions) => get<SavingsRule>(`/api/w/${ws}/savings-rule`, opts),
  setAvailableLimit: (ws: string, limit: number | null) => send<WriteResult>('PUT', `/api/w/${ws}/savings-rule`, { limit }),
  convertSavingsRule: (ws: string, account: string | null) =>
    send<WriteResult & { kept: unknown[]; account: string | null; mode: 'accounts' | 'formula' }>('POST', `/api/w/${ws}/savings-rule/convert`, { account }),
  reconciliation: (ws: string, opts?: RequestOptions) => get<Reconciliation>(`/api/w/${ws}/reconciliation`, opts),
  setRealBalances: (ws: string, items: { year: number; month: number; account: string; real: number | null; note?: string }[]) =>
    send<WriteResult>('POST', `/api/w/${ws}/reconciliation`, { items }),
  undo: (ws: string) => send<{ restored: string }>('POST', `/api/w/${ws}/undo`),

  irsTables: (ws?: string, opts?: RequestOptions) => get<IrsTables>('/api/irs/tables', opts, ws ? { ws } : undefined),
  addIrsPeriod: (ws: string, body: { name: string; effective_from: string; effective_to?: string | null; factor?: number | null; factor_except_last?: boolean; copy_from: string }) =>
    send<{ id: string }>('POST', `/api/w/${ws}/irs/periods`, body),
  updateIrsPeriod: (ws: string, id: string, body: { name: string; effective_from: string; effective_to?: string | null; factor?: number | null; factor_except_last?: boolean; tables?: IrsPeriod['tables'] }) =>
    send<{ id: string }>('PUT', `/api/w/${ws}/irs/periods/${id}`, body),
  deleteIrsPeriod: (ws: string, id: string) => send<{ ok: boolean }>('DELETE', `/api/w/${ws}/irs/periods/${id}`),
  people: (ws: string, opts?: RequestOptions) => get<{ people: string[] }>(`/api/w/${ws}/people`, opts),
  addPerson: (ws: string, name: string) => send<WriteResult>('POST', `/api/w/${ws}/people`, { name }),
  renamePerson: (ws: string, old: string, name: string) => send<WriteResult>('POST', `/api/w/${ws}/people/rename`, { old, new: name }),
  removePerson: (ws: string, name: string) => send<WriteResult>('POST', `/api/w/${ws}/people/remove`, { name }),
  accounts: (ws: string, opts?: RequestOptions) => get<Accounts>(`/api/w/${ws}/accounts`, opts),
  enableAccounts: (ws: string) => send<WriteResult>('POST', `/api/w/${ws}/accounts/enable`),
  addAccountType: (ws: string, body: { name: string; bucket: Bucket; note?: string }) => send<WriteResult>('POST', `/api/w/${ws}/accounts/types`, body),
  updateAccountType: (ws: string, body: { old: string; name?: string; bucket?: Bucket; note?: string }) => send<WriteResult>('PUT', `/api/w/${ws}/accounts/types`, body),
  deleteAccountType: (ws: string, name: string) => send<WriteResult>('POST', `/api/w/${ws}/accounts/types/delete`, { name }),
  addAccount: (ws: string, body: { name: string; type: string; initial: number; note?: string }) => send<WriteResult>('POST', `/api/w/${ws}/accounts`, body),
  updateAccount: (ws: string, body: { old: string; name?: string; type?: string; initial?: number; active?: boolean; note?: string }) =>
    send<WriteResult>('PUT', `/api/w/${ws}/accounts`, body),
  deleteAccount: (ws: string, name: string) => send<WriteResult>('POST', `/api/w/${ws}/accounts/delete`, { name }),
  setMovement: (ws: string, body: { year: number; month: number; account: string; reforco?: number; rendimento?: number; note?: string }) =>
    send<WriteResult>('POST', `/api/w/${ws}/accounts/movements`, body),
  setMovements: (ws: string, items: { year: number; month: number; account: string; reforco?: number; rendimento?: number }[]) =>
    send<WriteResult>('POST', `/api/w/${ws}/accounts/movements/batch`, { items }),
  addLiquidation: (ws: string, body: { year: number; month: number; account: string; amount: number; kind: LiqKind; target?: string; link?: string; note?: string }) =>
    send<WriteResult>('POST', `/api/w/${ws}/accounts/liquidations`, body),
  updateLiquidation: (ws: string, row: number, body: { year: number; month: number; account: string; amount: number; kind: LiqKind; target?: string; link?: string; note?: string }) =>
    send<WriteResult>('PUT', `/api/w/${ws}/accounts/liquidations/${row}`, body),
  deleteLiquidation: (ws: string, row: number) => send<WriteResult>('DELETE', `/api/w/${ws}/accounts/liquidations/${row}`),
  simulate: (body: Record<string, unknown>) => send<IrsResult>('POST', '/api/irs/simulate', body),
}

// Money is always grouped, also with 4 digits (`1 234,50 €`, voz.md V2): Intl pt-PT leaves 1234,50 alone,
// and amounts in a column would not line up. The group separator is Intl's no-break space (U+00A0).
const eur = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR', useGrouping: 'always' })
const eurShort = new Intl.NumberFormat('pt-PT', {
  style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1,
})
// grouped like `eur`, so a page never mixes «8 766,65 €» with «2171,60»
const num = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' })
const pct = new Intl.NumberFormat('pt-PT', { style: 'percent', maximumFractionDigits: 1 })
const pct2 = new Intl.NumberFormat('pt-PT', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Cents, half away from zero on both sides (Math.round sends −0,005 to −0), and −0 as 0. */
const roundCents = (n: number) => (Math.sign(n) * Math.round(Math.abs(n) * 100)) / 100 || 0

export const fmt = {
  eur: (n: number | null | undefined) => (n == null ? '—' : eur.format(n)),
  eurShort: (n: number) => eurShort.format(n),
  /** A difference with its sign always written, the sign of the value rounded to cents (voz.md: minus is
   *  U+2212): «+285,40 €», «−20,00 €», «0,00 €» (−0,004 € is «0,00 €», never «−0,00 €»). */
  eurSigned: (n: number) => {
    const r = roundCents(n)
    return `${r > 0 ? '+' : r < 0 ? '\u2212' : ''}${eur.format(Math.abs(r))}`
  },
  num: (n: number | null | undefined) => (n == null ? '—' : num.format(n)),
  pct: (n: number | null | undefined) => (n == null ? '—' : pct.format(n)),
  pct2: (n: number | null | undefined) => (n == null ? '—' : pct2.format(n)),
}

export const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** Categorical slots in fixed order; people take slots 1..n, "Outras receitas" the next one. */
export const SERIES = Array.from({ length: 8 }, (_, i) => `var(--series-${i + 1})`)
