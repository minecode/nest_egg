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
  }
  expenses_by_category: { section: 'regular' | 'temporaria'; group: string | null; category: string; amount: number }[]
  warnings: string[]
}

export type Payslip = {
  month: number
  person: string
  liquido: number | null
  recebido: boolean | null
  status: 'recebido' | 'por_receber'
  extra_items: SalaryExtra[]
  extra_total: number
}

export type SalaryExtra = { amount: number; note: string | null; expr?: string }

export type IncomeDetail = {
  year: number
  tab: string
  people: string[]
  payslips: Payslip[]
}

export type Workspace = {
  id: string
  name: string
  created_at: string
  updated_at: string
  original_filename: string | null
  settings: { colors?: ColorMap }
}

export type ColorKind = 'people' | 'accounts' | 'types' | 'groups' | 'categories' | 'temporary'
export type ColorMap = Partial<Record<ColorKind, Record<string, string>>>
// years: the years the app shows (the file's up to this year + year_horizon, then the ones still to come, which
// read as empty and are created by their first write); hidden_years: in the file but after the horizon (P0-2)
export type Meta = {
  workspace: Workspace; years: number[]; year_horizon: number; hidden_years: number[]
  tabs: string[]; people: string[]; today: string
  /** the household's name given when the file was created (P0-1), or null (a file from before) */
  household?: string | null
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
/** What the screen shows of a goal: the engine checks it before changing the row (#106). `when` is the goal's `date`. */
export type GoalShown = { name: string; value: number; when: string; metric: GoalMetric; note: string | null }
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
  match?: { year: number; month: number; section?: string; category?: string | null; index?: number; amount: number; note?: string | null; kind?: string; who?: string | null; description?: string | null; date?: string | null
    /** kind 'conta': the movement or the income of an account it is, as Contas lists it (#335). With a `category`, the
     *  movement is an expense that account paid (#344) */
    entry?: AccountEntry }
  /** a credit detected as a salary still to be received: it comes chosen, and saving marks it as received. `sure` false:
   *  it can be of the month before, so the user selects it */
  salary_suggestion?: { year: number; month: number; person_index: number; sure: boolean }
  income_suggestion?: string | null
  /** a credit registered as a negative expense that looks like income: suggest moving it */
  income_move?: { income_category: string | null; note: string }
  learned?: boolean
  /** yearly statement only: a late-year movement listed before January, so maybe of the previous year */
  maybe_previous_year?: boolean
  suggestion?: { category: string; section: 'regular' | 'temporaria'; source: string } | null
  hint?: string
  /** this money seems to be recorded already (#344), so it is never selected with the others. `entry`: it is in the other
   *  account as coming from outside or going there, and only needs this account in its place */
  already?: { text: string; entry?: AccountEntry }
  /** recognised by its day and amount alone: sure, but the user can still refuse it */
  loose?: boolean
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
  /** the one the statement is of; null or absent: the main account (#344) */
  account?: string | null
  month_end: { year: number; month: number; date: string; balance: number }[]
  /** [first, last] valid date of every movement read, the excluded ones included; nulls when no date is valid */
  period: [string, string] | [null, null]; warnings: string[]; counts: Partial<Record<StatementStatus, number>>
  /** only the movements dated in assigned_period (may be empty) */
  transactions: StatementTx[]
  assigned_period: StatementPeriod
  excluded: StatementExcluded[]
  unmatched_items?: StatementItem[]
  categories: Record<string, { section: 'regular' | 'temporaria'; group: string | null; category: string }[]>
  /** the active accounts, without the statement's: where a debit's money went, or a credit's came from (#335) */
  accounts?: string[]
  /** by year, in the order of person_index */
  people?: Record<string, string[]>
  /** what each month has now, the other payslip values (`extras`) included in `amount` */
  salaries?: { year: number; month: number; person_index: number; amount: number; extras: number; received: boolean }[]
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
export type StatementNote = {
  year: number; month: number; section: 'regular' | 'temporaria'; category: string; index: number; expected: number; note: string
  /** the movement's day; absent keeps the item's date */
  date?: string
}
export type StatementLine = {
  date: string; description: string; amount: number; year: number; month: number
  /** null: added with no category, to categorise later (#327) */
  category: string | null; section?: 'regular' | 'temporaria'; note?: string; new_category?: boolean; learn?: boolean
}
/** Money moved between the statement's account and another one: `account`, or the main one (`kind` main); `amount` with
 *  the statement's sign (#335). In the statement of another account also from or to outside, or an income of it (#344). */
export type StatementMove = { date: string; description: string; amount: number; year: number; month: number; kind?: 'account' | 'main' | 'outside' | 'rendimento'; account?: string; note?: string }
/** A credit that is somebody's salary: the month's total becomes `amount`, received. */
export type StatementSalary = { year: number; month: number; person_index: number; amount: number }
/** Credits: `add` as other income, and `notes` = the category and description of incomes already recorded. */
export type StatementIncome = {
  add?: { year: number; month: number; amount: number; note?: string; category?: string; merchant?: string; date?: string }[]
  notes?: { year: number; month: number; index: number; expected: number; note?: string; category?: string; merchant?: string; date?: string }[]
}

export type AnalyticsMonth = {
  year: number; month: number; is_future: boolean; is_current: boolean
  income: number; income_forecast: number; income_expected: number; pending: number
  by_person: Record<string, number>; other_income: number; other_by_category: Record<string, number>
  expenses: number; expenses_regular: number; expenses_temporary: number; expenses_projected: number
  expenses_forecast_avg: number | null; by_category: Record<string, number>
  net_worth: number | null; savings: number | null; investments: number | null; available: number | null; event: string | null
}
/** The forecast expense of a month (backend/app/forecast.py, ADR-0006 decision 15): its categories add up to `total`,
 *  extraordinary included; `months` is how many months it averages (up to 12). */
export type MonthForecast = { year: number; month: number; months: number; total: number; by_category: Record<string, number> }
export type Analytics = {
  today: string; people: string[]; other_categories: string[]
  categories: { key: string; section: 'regular' | 'temporaria'; group: string | null; category: string }[]
  months: AnalyticsMonth[]
  /** Every month with a forecast, in order, up to 12 after the last month of the file (or after today). */
  forecast: MonthForecast[]
}
export type Categories = {
  managed: boolean
  reason?: string
  /** The latest year's groups and categories first; `years` are the ones that have the category in that group. */
  groups: { name: string; categories: { name: string; years: number[] }[] }[]
  /** One entry for each year, even without any. */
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
/** The Disponível's limit (Configurações A5; #216). The current format has no automatic savings transfer (ADR-0007):
 *  an old workbook is converted once by the migration script, never by the app. */
export type SavingsRule = { configurable: boolean; limit: number | null }
export type Bucket = 'Investimento' | 'Poupança' | 'Outras contas'
export type AccountType = { row: number; name: string; bucket: Bucket | ''; note: string | null }
export type Account = { row: number; name: string; type: string; bucket: Bucket | ''; initial: number; active: boolean; note: string | null }
export type LiqKind = 'principal' | 'receita' | 'transferencia' | 'levantamento'
export type Movement = {
  row: number; year: number; month: number; account: string; reforco: number; rendimento: number; note: string | null
  kind: LiqKind | null; link: string | null
}
/** One end of a movement between accounts: the main account, one of the others by name, or outside every account. */
export type MoveEnd = { kind: 'main' | 'account' | 'outside'; name: string | null }
export type EntryType = 'movimento' | 'rendimento'
/** A movement (`amount` from `source` to `target`) or an income of `target` (no source, may be negative), #334.
 *  `income`: the income already recorded that this money is. */
export type EntryBody = {
  type: EntryType; year: number; month: number; amount: number; source: MoveEnd | null; target: MoveEnd; note: string | null; income: string | null
}
/** `editable`: false when it was written by hand in a way the app can only delete. `fixed_note`: the note cannot change. */
export type AccountEntry = EntryBody & { row: number; editable: boolean; fixed_note: boolean }
export type AccountPoint = { year: number; month: number; reforco: number; rendimento: number; liquidacao: number; entradas: number; saidas: number; saldo: number }
export type Accounts = {
  types: AccountType[]; accounts: Account[]; movements: Movement[]; entries: AccountEntry[]; buckets: Bucket[]
  balances: Record<string, AccountPoint[]>
  main: { year: number; month: number; saldo: number | null; is_future: boolean }[]
  main_opening: MainOpening | null
  today: string
}
/** The balance the main account started with, at the start of the first month with data (#311); null without a Sumário
 *  to read it from. editable: false when the file works it out in a way the engine can't change safely. */
export type MainOpening = { value: number; year: number; month: number; editable: boolean }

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

/** `skipped`: how many damaged copies Desfazer passed (#362); then more than one change may be undone */
export type UndoResult = { restored: string; skipped: number }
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
  /** S4 of ADR-0008 (#229): a value written by hand that the app cannot split becomes one expense with the same amount. */
  replaceExpenseCellWithValue: (ws: string, body: { year: number; month: number; section: 'regular' | 'temporaria'; category: string; expected: number }) =>
    send<WriteResult>('POST', `/api/w/${ws}/expenses/cell/replace-with-value`, body),
  /** `account`: the one the statement is of; absent, the main account. */
  readStatement: (ws: string, file: File, period: StatementPeriod, password?: string, account?: string, opts?: RequestOptions) =>
    upload<StatementResult>('POST', `/api/w/${ws}/statement`, { file }, {
      year: String(period.year),
      ...(period.month != null ? { month: String(period.month) } : {}),
      ...(password ? { password } : {}),
      ...(account ? { account } : {}),
    }, opts),
  /** Everything accepted in the review, in one save: expenses to add, descriptions of recorded ones, credits, movements
   *  between accounts and salaries. */
  applyStatement: (ws: string, body: { items?: StatementLine[]; notes?: StatementNote[]; income?: StatementIncome; moves?: StatementMove[]; salaries?: StatementSalary[]; account?: string }) =>
    send<WriteResult & { added: unknown[]; income_added: number; updated: number; skipped: number; moves_added: number; rendimentos_added: number; salaries_updated: number }>('POST', `/api/w/${ws}/statement/apply`, body),
  setSalaryExtras: (ws: string, body: { year: number; month: number; person_index: number; extras: SalaryExtra[] }) =>
    send<WriteResult>('POST', `/api/w/${ws}/income/extras`, body),
  /** A net salary (ADR-0009): the month's total, the other payslip values inside it. */
  setSalary: (ws: string, body: { year: number; month: number; person_index: number; net: number | null; recebido?: boolean; scope?: 'mes' | 'a_partir'; until_year?: number; until_month?: number }) =>
    send<WriteResult>('POST', `/api/w/${ws}/income/salary`, body),
  categories: (ws: string, opts?: RequestOptions) => get<Categories>(`/api/w/${ws}/categories`, opts),
  /** `years`: the ones a regular category (or a group) was added to, or renamed in. */
  addCategory: (ws: string, body: { name: string; section: 'regular' | 'temporaria'; group?: string; new_group?: string; year?: number }) =>
    send<WriteResult & { years?: number[] }>('POST', `/api/w/${ws}/categories`, body),
  renameCategory: (ws: string, body: { old: string; new: string; section: 'regular' | 'temporaria'; year?: number; kind?: 'group' | 'category'; group?: string }) =>
    send<WriteResult & { changed: string[]; years?: number[] }>('POST', `/api/w/${ws}/categories/rename`, body),
  markFuturePending: (ws: string) => send<WriteResult & { changed: number }>('POST', `/api/w/${ws}/income/future-pending`),
  setReceived: (ws: string, body: { year: number; month: number; person_index: number; recebido: boolean }) =>
    send<WriteResult>('POST', `/api/w/${ws}/income/received`, body),
  addOtherIncome: (ws: string, body: { year: number; month: number; amount: number; note?: string; category?: string; date?: string | null }) =>
    send<WriteResult>('POST', `/api/w/${ws}/income/other`, body),
  incomeHistory: (ws: string, opts?: RequestOptions) => get<IncomeHistory>(`/api/w/${ws}/income-history`, opts),
  editOtherIncome: (ws: string, body: { year: number; month: number; index: number; expected: number; delete?: boolean; amount?: number; note?: string; category?: string; to_year?: number; to_month?: number; date?: string | null }) =>
    send<WriteResult>('POST', `/api/w/${ws}/income/other/item`, body),
  statementToIncome: (ws: string, items: { year: number; month: number; section: string; category: string; index: number; expected: number; note?: string; income_category?: string; merchant?: string; date?: string }[]) =>
    send<WriteResult & { moved: unknown[] }>('POST', `/api/w/${ws}/statement/to-income`, { items }),
  setEvent: (ws: string, body: { year: number; month: number; text: string }) => send<WriteResult>('POST', `/api/w/${ws}/events`, body),
  addGoal: (ws: string, body: { name: string; value: number; when: string; metric: GoalMetric; note?: string }) =>
    send<WriteResult>('POST', `/api/w/${ws}/goals`, body),
  updateGoal: (ws: string, row: number, body: { name: string; value: number; when: string; metric: GoalMetric; note?: string; expected: GoalShown }) =>
    send<WriteResult>('PUT', `/api/w/${ws}/goals/${row}`, body),
  deleteGoal: (ws: string, row: number, expected: GoalShown) => send<WriteResult>('POST', `/api/w/${ws}/goals/${row}/delete`, { expected }),
  setColor: (ws: string, body: { kind: ColorKind; name: string; color: string | null }) => send<{ colors: ColorMap }>('PUT', `/api/w/${ws}/colors`, body),
  emergencyFund: (ws: string, opts?: RequestOptions) => get<EmergencyFundState>(`/api/w/${ws}/emergency-fund`, opts),
  setEmergencyFund: (ws: string, fund: EmergencyFund) => send<WriteResult & EmergencyFundState>('PUT', `/api/w/${ws}/emergency-fund`, fund),
  removeEmergencyFund: (ws: string) => send<WriteResult & EmergencyFundState>('DELETE', `/api/w/${ws}/emergency-fund`),
  projection: (ws: string, opts?: RequestOptions) => get<Projection>(`/api/w/${ws}/projection`, opts),
  setProjection: (ws: string, p: Projection) => send<Projection>('PUT', `/api/w/${ws}/projection`, p),
  setYearHorizon: (ws: string, years: number) => send<WriteResult>('PUT', `/api/w/${ws}/year-horizon`, { years }),
  savingsRule: (ws: string, opts?: RequestOptions) => get<SavingsRule>(`/api/w/${ws}/savings-rule`, opts),
  setAvailableLimit: (ws: string, limit: number | null) => send<WriteResult>('PUT', `/api/w/${ws}/savings-rule`, { limit }),
  reconciliation: (ws: string, opts?: RequestOptions) => get<Reconciliation>(`/api/w/${ws}/reconciliation`, opts),
  setRealBalances: (ws: string, items: { year: number; month: number; account: string; real: number | null; note?: string }[]) =>
    send<WriteResult>('POST', `/api/w/${ws}/reconciliation`, { items }),
  undo: (ws: string) => send<UndoResult>('POST', `/api/w/${ws}/undo`),

  /** An income already recorded that is the money of a movement with `account`, or the salary of a person (#348). */
  convertOtherIncome: (ws: string, body: { year: number; month: number; index: number; expected: number; account?: string; person_index?: number; amount?: number; note?: string; to_year?: number; to_month?: number; date?: string | null }) =>
    send<WriteResult>('POST', `/api/w/${ws}/income/other/convert`, body),
  people: (ws: string, opts?: RequestOptions) => get<{ people: string[] }>(`/api/w/${ws}/people`, opts),
  addPerson: (ws: string, name: string) => send<WriteResult>('POST', `/api/w/${ws}/people`, { name }),
  renamePerson: (ws: string, old: string, name: string) => send<WriteResult>('POST', `/api/w/${ws}/people/rename`, { old, new: name }),
  removePerson: (ws: string, name: string) => send<WriteResult>('POST', `/api/w/${ws}/people/remove`, { name }),
  accounts: (ws: string, opts?: RequestOptions) => get<Accounts>(`/api/w/${ws}/accounts`, opts),
  addAccountType: (ws: string, body: { name: string; bucket: Bucket; note?: string }) => send<WriteResult>('POST', `/api/w/${ws}/accounts/types`, body),
  updateAccountType: (ws: string, body: { old: string; name?: string; bucket?: Bucket; note?: string }) => send<WriteResult>('PUT', `/api/w/${ws}/accounts/types`, body),
  deleteAccountType: (ws: string, name: string) => send<WriteResult>('POST', `/api/w/${ws}/accounts/types/delete`, { name }),
  addAccount: (ws: string, body: { name: string; type: string; initial: number; note?: string }) => send<WriteResult>('POST', `/api/w/${ws}/accounts`, body),
  updateAccount: (ws: string, body: { old: string; name?: string; type?: string; initial?: number; active?: boolean; note?: string }) =>
    send<WriteResult>('PUT', `/api/w/${ws}/accounts`, body),
  /** null: 0,00 € */
  setMainOpening: (ws: string, value: number | null) => send<WriteResult>('PUT', `/api/w/${ws}/accounts/main`, { value }),
  deleteAccount: (ws: string, name: string) => send<WriteResult>('POST', `/api/w/${ws}/accounts/delete`, { name }),
  /** `until_month`: the same in each month up to that one, in one save. */
  addMovement: (ws: string, body: EntryBody & { until_month: number | null }) => send<WriteResult>('POST', `/api/w/${ws}/accounts/movements`, body),
  /** `expected`: what the screen showed; an entry that changed in the meantime is refused (`conflict`). */
  updateMovement: (ws: string, row: number, body: EntryBody & { expected: EntryBody }) => send<WriteResult>('PUT', `/api/w/${ws}/accounts/movements/${row}`, body),
  deleteMovement: (ws: string, row: number, expected: EntryBody) => send<WriteResult>('POST', `/api/w/${ws}/accounts/movements/${row}/delete`, { expected }),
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
