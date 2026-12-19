import { useQuery } from '@tanstack/react-query'
import { useId, useState, useSyncExternalStore } from 'react'
import { api, fmt, MONTH_SHORT, type Meta } from './api'
import {
  basisLine, expenseBasis, fundSourceKey, monthsDecimal, NO_FORECAST_MONTHS, RANGE_FEW, RANGE_FLAT, RANGE_WHY, rangeText, reserveParts, runwayBySource, runwayHistory,
  runwayRange, untilShort, untilText, type SourceRunway,
} from './autonomy'
import { AXIS, CHART, type ChartTable } from './chartKit'
import { ChartFrame, TableToggle } from './ChartFrame'
import { DashCard, DashGrid, NoForecast, PagedList } from './DashGrid'
import { FundCard } from './EmergencyFund'
import { availableNow } from './overviewData'
import { Button } from './primitives/Button'
import { Skeleton } from './primitives/Feedback'
import { Icon } from './primitives/Icon'
import { qk } from './queryKeys'
import type { Go } from './routing'
import { NavLink } from './TopBar'

/** The assumptions the numbers rest on, said on the page (#181). */
export const ALONE_NOTE = 'Cada origem conta sozinha, como se fosse o único dinheiro.'
export const SELL_NOTE = 'Conta com a venda dos investimentos pelo valor de hoje.'
export const NO_ACCOUNTS_NOTE = 'Para ver cada conta à parte, acrescenta as tuas contas em Contas.'
/** Under the sources when a bucket has money in no account («Outras poupanças», #209). */
export const OTHER_NOTE = '«Outras poupanças» e «Outros investimentos» são dinheiro que o ficheiro conta mas que não está em nenhuma conta, como um valor escrito à mão.'
export const HISTORY_NOTE = 'Com o dinheiro de cada mês, ao ritmo de hoje.'

function Wait({ error, retry }: { error: unknown; retry: () => void }) {
  if (!error) return <div className="dash-wait" aria-busy="true"><Skeleton lines={2} /></div>
  return (
    <div className="dash-wait" role="alert">
      <p>Não foi possível carregar estes dados.</p>
      <Button size="sm" onClick={retry}>Tentar novamente</Button>
    </div>
  )
}

/** The compact density of the dashboard (dashboard.css: --breakpoint-h-compact, 760 px): media queries cannot read
 *  tokens, so the value is repeated, as in the CSS. */
const COMPACT = '(max-height: 759px)'
function useCompact(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(COMPACT) : null
      m?.addEventListener('change', cb)
      return () => m?.removeEventListener('change', cb)
    },
    () => typeof window !== 'undefined' && !!window.matchMedia?.(COMPACT).matches,
    () => false,
  )
}

/**
 * Planear › Autonomia (#181, painel.md §4.7; ADR-0006 decision 3): if all income stopped today, how long would each
 * source last? Read-only and on the no-scroll grid: the total (the same number as the overview's Autonomia card, with
 * its interval and the monthly expense it uses), its evolution over the last 12 months (a chart with its table), and
 * each source on its own (owner decision 7). Every number comes from autonomy.ts.
 * The emergency fund (#182, fundo-emergencia.md, owner decisions of 2026-12-18) takes the chart's place under the total;
 * the chart moves down the same column: three cards of 2 rows on the left.
 */
export function AutonomyPage({ ws, meta, go, notify }: { ws: string; meta: Meta; go: Go; notify?: (message: string) => void }) {
  const timeline = useQuery({ queryKey: qk.timeline(ws), queryFn: () => api.timeline(ws) })
  const analytics = useQuery({ queryKey: qk.analytics(ws), queryFn: () => api.analytics(ws) })
  const accounts = useQuery({ queryKey: qk.accounts(ws), queryFn: () => api.accounts(ws) })
  const fund = useQuery({ queryKey: qk.emergencyFund(ws), queryFn: () => api.emergencyFund(ws) })
  const t = timeline.data
  const a = analytics.data
  // without /accounts (an error), the Sumário's totals: the same fallback as the overview card
  const accReady = !!accounts.data || accounts.isError
  const ready = !!t && !!a && accReady
  // a fund in one account needs /accounts: without it (an error) its balance is unknown, not 0 (#182 review)
  const fundWantsAccounts = fund.data?.fund?.source.kind === 'account' && !accounts.data
  const error = timeline.error ?? analytics.error
  const retry = () => { timeline.refetch(); analytics.refetch(); accounts.refetch(); fund.refetch() }

  const today = meta.today
  // the forecast monthly expense only (ADR-0006, owner decision 13): without it, «Sem previsão» and no months
  const basis = ready ? expenseBasis(t.rows, today) : null
  const disp = t ? availableNow(t) : null
  const acc = accounts.data
  const sources = ready && disp ? runwayBySource(disp, acc, basis?.value ?? null, today) : null
  const total = sources?.at(-1) ?? null
  const reserve = ready && disp ? reserveParts(disp, acc, today).reduce((s, p) => s + p.value, 0) : null
  const range = ready && basis && reserve != null ? runwayRange(a.months, today, reserve, basis.value) : null
  const history = ready ? runwayHistory(t, acc, basis?.value ?? null) : []
  const byAccounts = !!acc && acc.accounts.length > 0
  const fundKey = fund.data?.fund && !fund.data.missing ? fundSourceKey(fund.data.fund.source) : null

  return (
    <DashGrid className="dash--autonomia">
      <DashCard className="dash-autonomia__total" label title="Se as receitas parassem hoje">
        {!ready ? <Wait error={error} retry={retry} />
          : !disp ? <p className="dash-empty">O ficheiro não tem o Disponível deste mês.</p>
            : !basis || total?.months == null ? <NoForecast why={NO_FORECAST_MONTHS} />
              : <>
                <p className="dash-autonomia__kpi">
                  <span className="dash-num dash-num--hero-sm">{monthsDecimal(total.months)}</span>
                  <span className="dash-autonomia__until">{total.until ? untilText(total.until) : 'sem reserva'}</span>
                </p>
                <p className="dash-range__text">
                  {!range ? <span className="dash-muted">{RANGE_FEW}</span>
                    : range.lo === range.hi ? <span className="dash-muted">{RANGE_FLAT}</span>
                      : <><b>{rangeText(range.lo, range.hi)}</b><span className="dash-muted dash-y1">{RANGE_WHY}</span></>}
                </p>
                {/* the investments note moved to the sources' footer (owner decision 2, #182): it holds for both */}
                <p className="dash-autonomia__basis">{basisLine(basis)}<span className="dash-y1">, com o Disponível, as poupanças e os investimentos</span>.</p>
              </>}
      </DashCard>

      <FundCard ws={ws} state={fund.data} sources={sources ?? []} basis={basis} acc={acc} notify={notify}
        wait={!ready || !fund.data || fundWantsAccounts
          ? <Wait error={error ?? fund.error ?? (fundWantsAccounts ? accounts.error : null)} retry={retry} /> : null} />

      <HistoryCard ready={ready} error={error} retry={retry} history={history} forecast={basis != null} />

      <DashCard className="dash-autonomia__sources" title="Quanto dura cada origem"
        actions={<NavLink page="contas" current={false} go={go} className="dash-more" focusHeading>Ver contas<Icon name="chevronRight" size={16} /></NavLink>}>
        {!ready ? <Wait error={error} retry={retry} />
          : !sources ? <p className="dash-empty">O ficheiro não tem o Disponível deste mês.</p>
            : <>
              <p className="dash-autonomia__head" aria-hidden>
                <span>Origem</span><span>Valor</span><span>Dura</span><span>Acaba</span>
              </p>
              <PagedList items={sources} keyOf={(s) => s.key} label="Quanto dura cada origem" render={(s) => <SourceRow s={s} fund={s.key === fundKey} />} />
              <p className="dash-foot">{!basis && <>{NO_FORECAST_MONTHS} </>}{ALONE_NOTE} {SELL_NOTE}{!byAccounts && <> {NO_ACCOUNTS_NOTE}</>}{sources.some((s) => s.kind === 'other') && <> {OTHER_NOTE}</>}</p>
            </>}
      </DashCard>
    </DashGrid>
  )
}

/** One source: its name, its value, its months and the month it runs out, in words (no colour alone). */
function SourceRow({ s, fund }: { s: SourceRunway; fund: boolean }) {
  const money = s.value < 0 ? fmt.eurSigned(s.value) : fmt.eur(s.value)
  return (
    <div className={`dash-row dash-autonomia__row dash-autonomia__row--${s.kind}`}>
      <span className="dash-row__name">
        <span className="dash-autonomia__label">{s.label}</span>
        {/* where the emergency fund lives (#182): icon + word, so the two cards read together */}
        {fund && <span className="dash-autonomia__tag"><Icon name="umbrella" size={16} />fundo</span>}
      </span>
      <span className="dash-row__value">{money}</span>
      <span className="dash-autonomia__months">{s.months == null ? '—' : monthsDecimal(s.months)}</span>
      <span className="dash-autonomia__end">{s.until ? `até ${untilShort(s.until)}` : s.months == null ? '—' : 'sem reserva'}</span>
    </div>
  )
}

/** The total runway over the last 12 months (owner's option 1), a line with its table; the table toggle is in the
 *  card's header and the table takes the plot's place, so nothing around moves. */
function HistoryCard({ ready, error, retry, history, forecast }: { ready: boolean; error: unknown; retry: () => void; history: ReturnType<typeof runwayHistory>; forecast: boolean }) {
  const [shown, setShown] = useState(false)
  const tableId = useId()
  const title = 'Autonomia nos últimos 12 meses'
  const data = history.map((p) => ({ name: `${MONTH_SHORT[p.month - 1]} ${p.year}`, short: MONTH_SHORT[p.month - 1], months: p.months }))
  const table: ChartTable = {
    columns: ['Mês', 'Autonomia', 'Dinheiro'],
    rows: history.map((p) => ({ label: `${MONTH_SHORT[p.month - 1]} ${p.year}`, values: [monthsDecimal(p.months), p.reserve] })),
  }
  const has = history.length > 1
  const compact = useCompact()
  const first = history[0], last = history.at(-1)
  return (
    <DashCard className="dash-autonomia__history" title="Nos últimos 12 meses"
      actions={ready && has && <TableToggle shown={shown} onToggle={() => setShown((v) => !v)} controls={tableId} iconOnly />}>
      {!ready ? <Wait error={error} retry={retry} />
        : !forecast ? <NoForecast why={NO_FORECAST_MONTHS} />
          : !has ? <p className="dash-empty">Ainda não há meses suficientes para mostrar a evolução.</p>
          : compact && !shown && first && last ? <>
            {/* compact (fundo-emergencia.md §1, owner decision 1): under 120 px of plot, a plain line without axes and its
                two ends in words; the table stays behind the header's button */}
            <div className="dash-autonomia__spark">
              <Spark points={history.map((p) => p.months)} />
              <p>De <b>{monthsDecimal(first.months)}</b> em {MONTH_SHORT[first.month - 1]} {first.year} para <b>{monthsDecimal(last.months)}</b> hoje.</p>
            </div>
          </>
          : <>
            <ChartFrame title={title} table={table} height="100%" tableShown={shown} tableId={tableId} className="dash-autonomia__chart">
              {/* while the table shows, the hidden plot is not drawn (a 0 × 0 container) */}
              {(R, anim) => shown ? null : (
                <R.ResponsiveContainer width="100%" height="100%">
                  <R.LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <R.CartesianGrid vertical={false} />
                    <R.XAxis dataKey="short" {...AXIS} />
                    <R.YAxis {...AXIS} allowDecimals={false} width={32} />
                    <R.Tooltip cursor={{ stroke: CHART.muted, strokeDasharray: '3 3' }}
                      content={({ active, payload }) => !active || !payload?.length ? null : (
                        <div className="tooltip">
                          <div className="t">{(payload[0].payload as { name: string }).name}</div>
                          <div className="row"><span>{monthsDecimal(Number(payload[0].value))}</span></div>
                        </div>
                      )} />
                    <R.Line type="monotone" dataKey="months" stroke={CHART.primary} strokeWidth={2}
                      dot={{ r: 3, fill: CHART.primary, stroke: CHART.surface, strokeWidth: 2 }} activeDot={{ r: 5, stroke: CHART.surface, strokeWidth: 2 }} {...anim} />
                  </R.LineChart>
                </R.ResponsiveContainer>
              )}
            </ChartFrame>
            <p className="dash-foot dash-y1">{HISTORY_NOTE}</p>
          </>}
    </DashCard>
  )
}

/** A plain line of the points (no axes, no Recharts): decorative, the words next to it and the table say the values. */
function Spark({ points }: { points: number[] }) {
  const max = Math.max(...points, 0) || 1
  const step = points.length > 1 ? 100 / (points.length - 1) : 0
  const d = points.map((v, i) => `${(i * step).toFixed(2)},${(40 - (v / max) * 36 - 2).toFixed(2)}`).join(' ')
  return (
    <svg className="dash-autonomia__sparkline" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden focusable="false">
      <polyline points={d} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
