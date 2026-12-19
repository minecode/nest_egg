import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { api, fmt, MONTH_SHORT, type Goal, type Meta, type Timeline } from './api'
import { NetWorthChart, YearsChart, type YearPoint } from './charts'
import { DashCard, DashGrid, Donut, Meter, NoForecast, PagedList } from './DashGrid'
import { goalPlan } from './goalPlan'
import { dayMonth, splitByDate } from './itemDates'
import { GOAL_STATE_BADGE, goalDateLabel, verdict } from './goalText'
import { expenseBasis, monthsText, NO_FORECAST, NO_FORECAST_MONTHS, RANGE_FEW, RANGE_FLAT, RANGE_WHY, rangeText, runwayParts, runwayRange, type RunwayPart } from './autonomy'
import { CHART } from './chartKit'
import {
  availableNow, availableOf, compareTitle, dayOf, explanation, extraLine, goalRows, in12Months, incomeTitle, MONTH_INCOMPLETE,
  MONTHS_LONG, monthIncome, MOVERS_LABEL, NO_FORECAST_COMPARE, paceReading, reserveParts,
  MONTH_END_HOW, MONTH_END_HOW_NONE, MONTH_END_NEGATIVE, MONTH_END_NO_FORECAST, monthEndChange, monthEndForecast, monthEndLine, monthEndReading,
  monthPace, monthTitle, netWorth, overLimit, overLimitText, partShares, type MonthEnd, untilDay, monthTotal, paceText, realRows,
  receivedOf, sinceMonthStart, type CategoryPace, type GoalRow, type MonthPace, type NetWorth, type PaceState,
} from './overviewData'
import { ProjectionPicker } from './Projection'
import { Button } from './primitives/Button'
import { Card, CardHeader } from './primitives/Card'
import { Badge, Skeleton } from './primitives/Feedback'
import { Icon, type IconName } from './primitives/Icon'
import { MoneyDisplay } from './primitives/MoneyDisplay'
import { SidePanel } from './primitives/SidePanel'
import { qk } from './queryKeys'
import { NEW_GOAL_HASH, type Go } from './routing'
import { NavLink } from './TopBar'

type Panel = { kind: 'disp' } | { kind: 'month' } | { kind: 'cat'; key: string } | { kind: 'goal'; row: number }

/** «Ver …» that opens a side panel: a button with a name and the panel icon (painel.md §5.1). */
function PanelButton({ label, onClick, expanded }: { label: string; onClick: () => void; expanded: boolean }) {
  return (
    <button type="button" className="dash-more" aria-expanded={expanded} onClick={onClick}>
      {label}<Icon name="panel" size={16} />
    </button>
  )
}

/** «Ver …» that goes to another page or a detail page: a real link with the arrow. */
function MoreLink({ go, page, sub, children }: { go: Go; page: Parameters<Go>[0]; sub?: string; children: ReactNode }) {
  return (
    <NavLink page={page} sub={sub} current={false} go={go} className="dash-more" focusHeading>
      {children}<Icon name="chevronRight" size={16} />
    </NavLink>
  )
}

/** A delta in words with its sign and an arrow (never colour alone). */
function Delta({ value, text }: { value: number; text: string }) {
  const r = Math.round(value)
  return (
    <Badge tone={r > 0 ? 'positive' : r < 0 ? 'negative' : 'neutral'} icon={r > 0 ? 'arrowUp' : r < 0 ? 'arrowDown' : 'equal'}>
      {text}
    </Badge>
  )
}

/** A card whose data is on its way or failed: the skeleton, or a short message with «Tentar novamente»
 *  (never the error's text: it may carry values). */
function CardWait({ error, retry }: { error: unknown; retry: () => void }) {
  if (!error) return <div className="dash-wait" aria-busy="true"><Skeleton lines={2} /></div>
  return (
    <div className="dash-wait" role="alert">
      <p>Não foi possível carregar estes dados.</p>
      <Button size="sm" onClick={retry}>Tentar novamente</Button>
    </div>
  )
}

// «Abaixo» is a clock in a neutral colour: still running, not good news (cartao-mes.md R5)
const PACE_ICON: Record<PaceState, IconName> = { dentro: 'check', acima: 'arrowUp', abaixo: 'arrowDown' }

/**
 * Visão geral › Geral (#197; painel.md §4.1): the home screen, on the no-scroll 12 × 6 grid. Read from
 * afar, the top row (Disponível, Património, the month so far with its state in words); from close by,
 * the bottom row (the month's income, every goal, autonomy). Detail opens in the non-modal side panel
 * (P2) or on the detail page «Evolução do património» (P3).
 * Headline numbers count from 0 when the page loads (4 of the 6 allowed), never when the file is read
 * again on its own (countChanges off), and never under reduced motion (MoneyDisplay).
 */
export function OverviewGeneral({ ws, meta, go }: { ws: string; meta: Meta; go: Go }) {
  const today = dayOf(meta.today)
  const hasYear = meta.years.includes(today.year)
  const timeline = useQuery({ queryKey: qk.timeline(ws), queryFn: () => api.timeline(ws) })
  const analytics = useQuery({ queryKey: qk.analytics(ws), queryFn: () => api.analytics(ws) })
  const goals = useQuery({ queryKey: qk.goals(ws), queryFn: () => api.goals(ws) })
  const summary = useQuery({ queryKey: qk.summary(ws, today.year), queryFn: () => api.summary(ws, today.year), enabled: hasYear })
  // Autonomia's parts by account type (owner, 2026-12-18); without the accounts sheet, the Sumário's totals
  const accounts = useQuery({ queryKey: qk.accounts(ws), queryFn: () => api.accounts(ws) })
  // the Disponível's limit (#216): above it, the card says so; without it (or if it fails), no alert
  const rule = useQuery({ queryKey: qk.savingsRule(ws), queryFn: () => api.savingsRule(ws) })
  const [panel, setPanel] = useState<Panel | null>(null)
  const toggle = (p: Panel) => setPanel((cur) => (cur && JSON.stringify(cur) === JSON.stringify(p) ? null : p))
  const is = (k: Panel['kind']) => panel?.kind === k

  const t = timeline.data
  const disp = t ? availableNow(t) : null
  // while the old automatic transfer is still on, the Sumário moves the money itself: no alert, or a reforço made
  // after it would count twice (#216 review)
  const limit = rule.data && !rule.data.legacy ? rule.data.limit : null
  const over = overLimit(disp, limit)
  const nw = t ? netWorth(t) : null
  // the monthly expense of every count of months (ADR-0006, owner decision 13): the Sumário's forecast only; the
  // month card needs the analytics too, so the cards that use the basis wait for both
  const basisReady = !!t && !!analytics.data
  const basis = basisReady ? expenseBasis(t.rows, meta.today) : null
  const pace = basisReady ? monthPace(analytics.data!, meta.today, basis) : null
  const income = summary.data ? monthIncome(summary.data, today.month) : null
  const goalList = goals.data && t ? goalRows(goals.data.goals, t.rows, meta.today) : null
  // the reserve: the Disponível, the savings and the investments (owner, 2026-12-18), by account type
  const reserve = disp && (accounts.data || accounts.isError) ? reserveParts(disp, accounts.data, meta.today) : null
  const split = reserve ? runwayParts(reserve, basis?.value ?? null) : null
  const runway = split?.total ?? null
  // the interval around the same number: centred on the basis, its spread from the history
  const range = analytics.data && reserve && basis ? runwayRange(analytics.data.months, meta.today, reserve.reduce((s, p) => s + p.value, 0), basis.value) : null
  // the Disponível at the end of the month (owner decision 5): with the incomes still pending (Receitas' data) and
  // what is still missing of the month's spending to reach its reference (the month card's pace)
  const pending = income?.pending ?? 0
  const endReady = basisReady && (!hasYear || !!summary.data)
  const monthEnd = endReady ? monthEndForecast(disp, pending, pace) : null
  const money = { animate: true, countChanges: false, resetKey: ws } as const

  return (
    <>
      <DashGrid className="dash--geral">
        <DashCard className="dash-card--hero dash-geral__disp" label title="Disponível agora" open={is('disp')}
          actions={disp && <PanelButton label="Ver últimos meses" expanded={is('disp')} onClick={() => toggle({ kind: 'disp' })} />}>
          {!t ? <CardWait error={timeline.error} retry={() => timeline.refetch()} />
            : !disp ? <p className="dash-empty">O ficheiro não tem o Disponível deste mês.</p>
              : <>
                <MoneyDisplay value={disp.value} {...money} className="dash-num dash-num--hero" />
                {/* the alert takes the place of the change since the start of the month (secondary; it is in «Ver últimos
                    meses»). In the compact density (up to 759 px high, e.g. 1280×650) it takes its short form and the
                    forecast's «mais/menos … do que hoje» yields (dashboard.css), so the card keeps its height */}
                {over != null && limit != null
                  ? <p className="dash-line dash-limit"><Icon name="warning" size={16} />
                    <span className="dash-limit__long">{overLimitText(over, limit)}</span>
                    <span className="dash-limit__short">{overLimitText(over, limit, true)}</span></p>
                  : disp.current
                    ? disp.delta != null && <p className="dash-line"><Delta value={disp.delta} text={sinceMonthStart(disp.delta)} /></p>
                    : <p className="dash-line">{availableOf(disp.year, disp.month)}</p>}
                {disp.current && endReady && <MonthEndBlock month={today.month} f={monthEnd} />}
              </>}
        </DashCard>

        <DashCard className="dash-geral__nw" label title="Património"
          actions={nw && <MoreLink go={go} page="dashboard" sub="patrimonio">Ver evolução</MoreLink>}>
          {!t ? <CardWait error={timeline.error} retry={() => timeline.refetch()} />
            : !nw ? <p className="dash-empty">O ficheiro ainda não tem o património.</p>
              : <>
                <MoneyDisplay value={nw.value} {...money} className="dash-num dash-num--hero-sm" />
                {nw.delta12 != null && <p className="dash-line"><Delta value={nw.delta12} text={in12Months(nw.delta12)} /></p>}
                {nw.parts.length > 0 && <NetWorthRing nw={nw} />}
              </>}
        </DashCard>

        <DashCard className="dash-geral__month" label title="Despesas mensais" open={is('month') || is('cat')}
          actions={pace && <PanelButton label="Ver categorias e últimas despesas" expanded={is('month')} onClick={() => toggle({ kind: 'month' })} />}>
          {!basisReady ? <CardWait error={analytics.error ?? timeline.error} retry={() => { analytics.refetch(); timeline.refetch() }} />
            : !pace ? <p className="dash-empty">Ainda não há despesas registadas em {MONTHS_LONG[today.month - 1]}.</p>
              : <MonthBody pace={pace} money={money} onCategory={(key) => toggle({ kind: 'cat', key })} />}
        </DashCard>

        <DashCard className="dash-geral__income" label title="Receitas mensais"
          actions={<MoreLink go={go} page="receitas">Ver receitas</MoreLink>}>
          {!hasYear ? <p className="dash-empty">{today.year} ainda não está preparado.</p>
            : !summary.data ? <CardWait error={summary.error} retry={() => summary.refetch()} />
              : !income || !income.sources.length ? <p className="dash-empty">Ainda não há receitas este mês.</p>
                : <>
                  <p className="dash-kpi-line">
                    <MoneyDisplay value={income.received} {...money} className="dash-num dash-num--kpi" />
                    <span className="dash-muted" aria-hidden>de {fmt.eur(income.expected)} recebidos</span>
                    <span className="sr-only">{receivedOf(income.received, income.expected)}</span>
                  </p>
                  {/* received against what is still to come (owner, 2026-12-18); the words above say the same */}
                  <Meter value={income.received} max={income.expected} className="dash-meter--income" />
                  <PagedList items={income.sources} keyOf={(s) => s.key} label={incomeTitle(today.month)} render={(s) => (
                    <div className="dash-row">
                      <span className="dash-row__name">{s.name}{s.kind === 'vencimento' && <span className="dash-muted"> · vencimento</span>}</span>
                      <span className={`dash-row__state${s.done ? '' : ' dash-row__state--pending'}`}>
                        <Icon name={s.done ? 'check' : 'clock'} size={16} />{s.done ? 'recebido' : 'por receber'}
                      </span>
                      <span className="dash-row__value">{fmt.eur(s.expected)}</span>
                    </div>
                  )} />
                </>}
        </DashCard>

        <DashCard className="dash-geral__goals" label title="Objetivos" open={is('goal')}
          actions={<MoreLink go={go} page="planear" sub="objetivos">Ver objetivos</MoreLink>}>
          {!goalList ? <CardWait error={goals.error ?? timeline.error} retry={() => { goals.refetch(); timeline.refetch() }} />
            : !goalList.length ? (
              <div className="dash-goals-empty">
                <span className="dash-goals-empty__icon" aria-hidden><Icon name="planear" size={24} /></span>
                <p className="dash-empty">Ainda não há objetivos.</p>
                {/* to Planear › Objetivos with the form open and the focus in it (#201) */}
                <a className="ui-button ui-button--primary ui-button--sm" href={NEW_GOAL_HASH}
                  onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); go('planear', 'objetivos', null, { intent: 'novo' }) }}>
                  <Icon name="plus" size={16} />Adicionar objetivo
                </a>
              </div>
            )
              : <PagedList items={goalList} keyOf={(g) => String(g.goal.row)} label="Objetivos" className="dash-list--tall" render={(g) => (
                <GoalItem g={g} open={panel?.kind === 'goal' && panel.row === g.goal.row} onOpen={() => toggle({ kind: 'goal', row: g.goal.row })} />
              )} />}
        </DashCard>

        <DashCard className="dash-geral__auto" label title="Autonomia"
          actions={<MoreLink go={go} page="planear" sub="autonomia">Ver autonomia</MoreLink>}>
          {!t || !analytics.data || (!accounts.data && !accounts.isError) ? <CardWait error={timeline.error ?? analytics.error} retry={() => { timeline.refetch(); analytics.refetch() }} />
            : !basis ? <NoForecast why={NO_FORECAST_MONTHS} />
              : runway == null ? <p className="dash-empty">O ficheiro não tem o Disponível deste mês.</p>
              : <>
                <p className="dash-num dash-num--kpi">{monthsText(runway)}</p>
                <RangeLine range={range} runway={runway} />
                {split && <RunwayRing parts={split.parts} />}
              </>}
        </DashCard>
      </DashGrid>

      {panel?.kind === 'disp' && t && disp && <AvailablePanel t={t} how={basis ? MONTH_END_HOW : MONTH_END_HOW_NONE} onClose={() => setPanel(null)} />}
      {panel?.kind === 'month' && pace && <MonthPanel ws={ws} pace={pace} hasYear={hasYear} onClose={() => setPanel(null)} />}
      {panel?.kind === 'cat' && pace && analytics.data && (
        <CategoryPanel pace={pace} catKey={panel.key} months={analytics.data.months} onClose={() => setPanel(null)} />
      )}
      {panel?.kind === 'goal' && goalList && t && (() => {
        const g = goalList.find((x) => x.goal.row === panel.row)
        return g ? <GoalPanel g={g} t={t} todayIso={meta.today} go={go} onClose={() => setPanel(null)} /> : null
      })()}
    </>
  )
}

/** The Disponível at the end of the month (cartoes-geral.md §2, owner decision 5): «Previsão de X no final de {mês}»
 *  («… do mês» in the compact density), then a thin decorative line from today to the end of the month and
 *  «mais/menos X do que hoje» with its icon; a warning when the forecast is negative; without the forecast expense,
 *  «Sem previsão» and why (owner decision 13).
 *  The second line keeps two lines of room, so nothing moves across states. No count-up. */
function MonthEndBlock({ month, f }: { month: number; f: MonthEnd | null }) {
  const negative = f != null && f.value < 0
  const kind = !f ? 'none' : negative ? 'negative' : f.delta >= 0 ? 'up' : 'down'
  const icon: IconName = { none: 'info', negative: 'warning', up: 'arrowUp', down: 'arrowDown' }[kind] as IconName
  // the line's end, up or down in proportion to the change (capped): decorative, the words carry it
  const slope = f && f.delta !== 0 ? Math.max(-6, Math.min(6, (f.delta / Math.max(1, Math.abs(f.value - f.delta))) * 30)) : 0
  return (
    <div className={`dash-end dash-end--${kind}`} role="group" aria-label={monthEndReading(month, f)}>
      <p className="dash-end__line" aria-hidden>
        <span className="dash-end__long">{monthEndLine(month, f)}</span>
        <span className="dash-end__short">{monthEndLine(month, f, true)}</span>
      </p>
      <p className="dash-end__change" aria-hidden>
        {f && !negative && (
          <svg className="dash-end__spark" viewBox="0 0 56 18" focusable="false">
            <line x1="4" y1="9" x2="52" y2={9 - slope} />
            <circle cx="4" cy="9" r="3" className="dash-end__dot" />
            <circle cx="52" cy={9 - slope} r="3" className="dash-end__dot dash-end__dot--open" />
          </svg>
        )}
        <Icon name={icon} size={16} />
        <span>{!f ? MONTH_END_NO_FORECAST : negative ? MONTH_END_NEGATIVE : monthEndChange(f)}</span>
      </p>
    </div>
  )
}

/** The net worth's four totals as a ring (cartoes-geral.md §1, owner decision 2): the positive parts make the
 *  ring, largest first; a negative balance is only in the legend and the table. The table toggle is in the card's
 *  header (no room for the frame's bar), and the table takes the ring's place. */
/** Where the net worth is (owner, 2026-12-18): a plain-SVG ring (it shows with the card) and its legend, which
 *  carries the values (no table toggle: the owner took it out; the history is in «Ver evolução»). */
function NetWorthRing({ nw }: { nw: NetWorth }) {
  const shares = partShares(nw.parts)
  const ring = nw.parts.filter((p) => p.value > 0)
  const title = 'Onde está o património'
  return (
    <div className="dash-ring">
      <div className="dash-ring__chart">
        <Donut parts={ring.map((p) => ({ key: p.key, value: p.value, color: CHART.series[p.series] }))} className="dash-ring__donut" />
      </div>
      <ul className="dash-ring__legend" aria-label={title}>
          {nw.parts.map((p) => {
            const share = shares.get(p.key)
            return (
              <li key={p.key}>
                <svg className="dash-ring__swatch" aria-hidden focusable="false">
                  {share != null && <rect width="100%" height="100%" rx="2" fill={CHART.series[p.series]} />}
                </svg>
                <span className="dash-ring__name">{p.label}</span>
                {share != null && <span className="dash-ring__value dash-y1">{fmt.eur(p.value)}</span>}
                <span className="dash-ring__share">{share == null ? fmt.eurSigned(p.value) : fmt.pct(share)}</span>
              </li>
            )
          })}
      </ul>
    </div>
  )
}

/** Where the months come from (owner, 2026-12-18): a donut of the reserve by account type (the Disponível, each
 *  type of savings and investment account), with the months of each in words beside it (never the colour alone).
 *  The ring is drawn here (no Recharts on the overview's first paint); the legend is its data. */
const RUNWAY_SERIES = [0, 2, 3, 4, 5, 1]
function RunwayRing({ parts }: { parts: RunwayPart[] }) {
  const color = (i: number) => CHART.series[RUNWAY_SERIES[i % RUNWAY_SERIES.length]]
  return (
    <div className="dash-runway">
      <Donut parts={parts.map((p, i) => ({ key: p.key, value: p.value, color: color(i) }))} className="dash-runway__ring" />
      <ul className="dash-runway__legend" aria-label="De onde vêm os meses">
        {parts.map((p, i) => (
          <li key={p.key}>
            <svg className="dash-ring__swatch" aria-hidden focusable="false"><rect width="100%" height="100%" rx="2" fill={color(i)} /></svg>
            <span className="dash-runway__name">{p.label}</span>
            <span className="dash-runway__months">{monthsText(p.months)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Autonomia's interval (cartoes-geral.md §4, owner decision 3): «entre X e Y meses», a decorative segment from X to
 *  Y with a dot on the number; the same place with fewer than 6 months (the note) or no variation. */
function RangeLine({ range, runway }: { range: { lo: number; hi: number } | null; runway: number }) {
  const max = range ? Math.max(range.hi, runway, 1) * 1.15 : 1
  const pct = (v: number) => `${(v / max) * 100}%`
  const flat = range != null && range.lo === range.hi
  return (
    <div className="dash-range">
      <p className="dash-range__text">
        {!range ? <span className="dash-muted">{RANGE_FEW}</span>
          : flat ? <span className="dash-muted">{RANGE_FLAT}</span>
            : <>{rangeText(range.lo, range.hi)}<span className="dash-muted dash-y1">{RANGE_WHY}</span></>}
      </p>
      <svg className={`dash-range__chart${range && !flat ? '' : ' dash-range__chart--empty'}`} aria-hidden focusable="false">
        <line className="dash-range__track" x1="0" x2="100%" y1="50%" y2="50%" />
        {range && !flat && <line className="dash-range__seg" x1={pct(range.lo)} x2={pct(range.hi)} y1="50%" y2="50%" />}
        {range && !flat && <circle className="dash-range__dot" cx={pct(runway)} cy="50%" r="4" />}
      </svg>
    </div>
  )
}

/**
 * The month card's body, option B «Conta e comparação» (cartao-mes.md, owner decisions 2026-12-18):
 * - left, the sum: «Despesas regulares» and its number, «+ X € de despesas extraordinárias» (with 0,00 € when there are
 *   none), a rule, then «Total» and its number, the same size (the two count-ups of the card);
 * - right, a sunken box named after the comparison (ADR-0006 decisions 9 and 13): «Total face ao previsto de X», the
 *   month's total against the Sumário's forecast; the state (word + icon), the bar against it, and one explanation
 *   place (the categories against their own forecast), always the same height. Without a forecast, «Sem previsão», an
 *   empty bar and why: no other estimate.
 * Nothing moves across states: the places are the same with and without extraordinary spending or a forecast.
 */
function MonthBody({ pace, money, onCategory }: { pace: MonthPace; money: { animate: true; countChanges: false; resetKey: string }; onCategory: (key: string) => void }) {
  // a tenth of room past the larger of the two, so the mark of the reference is always seen
  const top = Math.max(pace.basis?.value ?? 0, pace.compared) * 1.1
  const why = explanation(pace)
  const state = pace.state
  return (
    <div className="dash-month">
      <div className="dash-month__sum">
        <div>
          <p className="dash-month__label">Despesas regulares</p>
          <MoneyDisplay value={pace.spent} {...money} className="dash-num dash-num--month" />
          <p className="dash-month__extra">{extraLine(pace.temporary)}</p>
        </div>
        <div>
          <p className="dash-month__label">Total</p>
          <MoneyDisplay value={monthTotal(pace)} {...money} className="dash-num dash-num--month" />
        </div>
      </div>
      <div className="dash-month__cmp">
        <p className="dash-month__cmp-title">{compareTitle(pace.basis)}</p>
        <p className={`dash-state dash-state--${state ?? 'none'}`}>
          <Icon name={state ? PACE_ICON[state] : 'info'} size={18} />{state ? paceText(state, pace.diff) : NO_FORECAST}
        </p>
        {pace.basis != null
          ? (
            <div className="dash-pace" role="img" aria-label={paceReading(pace.compared, pace.basis)}>
              <Meter value={pace.compared} max={top} mark={pace.basis.value} className="dash-meter--pace" />
            </div>
          )
          : <div className="dash-pace dash-pace--empty" aria-hidden />}
        <div className="dash-month__why" aria-hidden={why.kind === 'empty' || undefined}>
          {why.kind === 'no-forecast' && <p>{NO_FORECAST_COMPARE}</p>}
          {why.kind === 'movers' && (
            /* like the income rows: the category, its direction in word and icon, the gap (owner, 2026-12-18);
               above first, then below, the furthest first; data-rank lets the lower rows yield on short screens */
            <ul className="dash-movers" aria-label={MOVERS_LABEL}>
              {([['rises', why.rises], ['falls', why.falls]] as const).flatMap(([k, list]) => list.map((c, i) => (
                <li key={c.key} className={`dash-movers__row dash-movers__row--${k}`} data-rank={i + 1}>
                  <button type="button" className="dash-link dash-movers__name" onClick={() => onCategory(c.key)}>{c.category}</button>
                  <span className="dash-movers__state">
                    <Icon name={k === 'rises' ? 'arrowUp' : 'arrowDown'} size={16} />{k === 'rises' ? 'acima' : 'abaixo'}
                  </span>
                  <span className="dash-movers__diff">{fmt.eurSigned(c.diff)}</span>
                </li>
              )))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

function GoalItem({ g, open, onOpen }: { g: GoalRow; open: boolean; onOpen: () => void }) {
  const b = GOAL_STATE_BADGE[g.state]
  return (
    <button type="button" className="dash-goal" aria-expanded={open} onClick={onOpen}>
      <span className="dash-goal__top">
        <span className="dash-goal__name">{g.goal.name}</span>
        <Badge tone={b.tone} icon={b.icon}>{g.state}</Badge>
      </span>
      <span className="dash-goal__line">
        <Meter value={g.progress} max={1} className="dash-meter--goal" />
        <span className="dash-goal__foot">{fmt.eur(g.current)} de {fmt.eur(g.goal.value)}{g.goal.target_date ? ` · ${goalDateLabel(g.goal)}` : ''}</span>
      </span>
    </button>
  )
}

// ── side panels (P2) ──

function AvailablePanel({ t, how, onClose }: { t: Timeline; how: string; onClose: () => void }) {
  const { year, month } = dayOf(t.today)
  const ix = (r: { year: number; month: number }) => r.year * 12 + r.month - 1
  const now = year * 12 + month - 1
  // only months the file has (never the app's projection), the last 6 up to today, newest first
  const real = realRows(t).filter((r) => r.available != null && ix(r) <= now)
  const byIx = new Map(real.map((r) => [ix(r), r]))
  const shown = real.slice(-6).reverse()
  return (
    <SidePanel title="Disponível agora" description="Na conta principal, mês a mês. O mês atual vai até hoje." onClose={onClose}>
      <p className="dash-foot dash-panel-note">{how}</p>
      <table className="dash-table">
        <caption className="sr-only">Disponível nos últimos meses</caption>
        <thead><tr><th scope="col">Mês</th><th scope="col" className="num">Disponível</th><th scope="col" className="num">Variação</th></tr></thead>
        <tbody>
          {shown.map((r) => {
            // the previous calendar month; «—» when the file does not have it
            const prev = byIx.get(ix(r) - 1)
            const d = prev ? r.available! - prev.available! : null
            return (
              <tr key={`${r.year}-${r.month}`}>
                <th scope="row">{MONTH_SHORT[r.month - 1]} {r.year}</th>
                <td className="num">{fmt.eur(r.available)}</td>
                <td className="num">{d == null ? '—' : fmt.eurSigned(d)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </SidePanel>
  )
}

/** The month's categories: what was spent and, with a forecast, each one's forecast and the difference (the
 *  «Previsto» column, ADR-0006 decision 13); without a forecast, only what was spent. */
function CategoryTable({ caption, rows, compare, total }: {
  caption: string; rows: CategoryPace[]; compare: boolean; total?: { label: string; spent: number; forecast: number }
}) {
  return (
    <table className="dash-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Categoria</th><th scope="col" className="num">Gasto</th>
          {compare && <><th scope="col" className="num">Previsto</th><th scope="col" className="num">Diferença</th></>}
        </tr>
      </thead>
      <tbody>
        {rows.map((c) => (
          <tr key={c.key}>
            <th scope="row">{c.category}</th>
            <td className="num">{fmt.eur(c.spent)}</td>
            {compare && <><td className="num">{fmt.eur(c.forecast)}</td><td className="num">{fmt.eurSigned(c.diff)}</td></>}
          </tr>
        ))}
      </tbody>
      {total && (
        <tfoot>
          <tr>
            <th scope="row">{total.label}</th>
            <td className="num">{fmt.eur(total.spent)}</td>
            {compare && <><td className="num">{fmt.eur(total.forecast)}</td><td className="num">{fmt.eurSigned(total.spent - total.forecast)}</td></>}
          </tr>
        </tfoot>
      )}
    </table>
  )
}

function MonthPanel({ ws, pace, hasYear, onClose }: { ws: string; pace: MonthPace; hasYear: boolean; onClose: () => void }) {
  const expenses = useQuery({ queryKey: qk.expenses(ws, pace.year), queryFn: () => api.expenses(ws, pace.year), enabled: hasYear })
  const items = (expenses.data?.rows ?? []).flatMap((r) => {
    const cell = r.months[String(pace.month)]
    if (!cell) return []
    const list = cell.items ?? [{ expr: '', amount: cell.amount, note: null, date: null }]
    return list.filter((i) => Math.abs(i.amount) > 0.004).map((i, k) => ({ key: `${r.section}|${r.category}|${k}`, category: r.category, note: i.note, date: i.date ?? null, amount: i.amount, temporary: r.section === 'temporaria' }))
  }).reverse()
  // #189: the dated ones are the latest, newest first; the undated ones apart, never as day 1
  const { dated, undated } = splitByDate(items, 'desc')
  const what = (i: (typeof items)[number]) => (
    <span className="dash-panel-list__what">
      {i.note || i.category}{i.note && <span className="dash-muted"> · {i.category}</span>}
      {i.temporary && <span className="dash-muted"> · extraordinária</span>}
    </span>
  )
  return (
    <SidePanel title={monthTitle(pace.month)} description={<>{pace.basis ? 'Categorias face ao previsto.' : NO_FORECAST_COMPARE} {MONTH_INCOMPLETE}</>} onClose={onClose}>
      <h3 className="dash-panel-h">Categorias</h3>
      <CategoryTable caption={pace.basis ? 'Categorias do mês face ao previsto' : 'Categorias do mês'} rows={pace.categories.filter((c) => !c.extraordinary)} compare={pace.basis != null} />
      {pace.extraordinary.length > 0 && (
        <>
          {/* #200: the extraordinary categories, their own group after the regular ones; in the forecast like the
              others (ADR-0006 decision 13) */}
          <h3 className="dash-panel-h">Extraordinárias</h3>
          <CategoryTable caption="Categorias extraordinárias do mês" rows={pace.extraordinary} compare={pace.basis != null}
            total={{ label: 'Total das extraordinárias', spent: pace.temporary, forecast: pace.extraordinary.reduce((s, c) => s + c.forecast, 0) }} />
        </>
      )}
      {/* the whole month, regular + extraordinary (#200) */}
      <table className="dash-table dash-table--total">
        <caption className="sr-only">Resumo do mês</caption>
        <tbody>
          <tr><th scope="row">Despesas regulares</th><td className="num">{fmt.eur(pace.spent)}</td></tr>
          {pace.temporary > 0.004 && <tr><th scope="row">Extraordinárias</th><td className="num">{fmt.eur(pace.temporary)}</td></tr>}
          <tr className="dash-table__total"><th scope="row">Total</th><td className="num">{fmt.eur(monthTotal(pace))}</td></tr>
        </tbody>
      </table>
      {/* #189: with dates, «Últimas despesas» newest first and the undated ones apart; with none, the month's
          expenses without a date column, as before */}
      <h3 className="dash-panel-h">{dated.length ? 'Últimas despesas' : `Despesas de ${MONTHS_LONG[pace.month - 1]}`}</h3>
      {!expenses.data ? <CardWait error={expenses.error} retry={() => expenses.refetch()} />
        : !items.length ? <p className="dash-foot">Ainda não há despesas este mês.</p>
          : <>
            {dated.length > 0 && (
              <ul className="dash-panel-list">
                {dated.map((i) => (
                  <li key={i.key}>
                    <span className="dash-muted num">{dayMonth(i.date!)}</span>
                    {what(i)}
                    <span className="dash-row__value">{fmt.eur(i.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
            {dated.length > 0 && undated.length > 0 && <h3 className="dash-panel-h">Sem data</h3>}
            {undated.length > 0 && (
              <ul className="dash-panel-list dash-panel-list--two">
                {undated.map((i) => (
                  <li key={i.key}>
                    {what(i)}
                    <span className="dash-row__value">{fmt.eur(i.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>}
    </SidePanel>
  )
}

function CategoryPanel({ pace, catKey, months, onClose }: { pace: MonthPace; catKey: string; months: { year: number; month: number; is_future: boolean; by_category: Record<string, number> }[]; onClose: () => void }) {
  const c = pace.categories.find((x) => x.key === catKey)
  if (!c) return null
  const now = pace.year * 12 + pace.month - 1
  // the 12 months before this one and this month, newest first
  const rows = months.filter((m) => { const i = m.year * 12 + m.month - 1; return i <= now && i >= now - 12 }).reverse()
  const top = Math.max(c.forecast * 2, ...rows.map((m) => m.by_category[catKey] ?? 0))
  // the category's forecast (ADR-0006 decision 13: the Sumário's rule); without a forecast, no other estimate
  const description = pace.basis ? `Últimos 12 meses · previsto ${fmt.eur(c.forecast)} por mês` : 'Últimos 12 meses · sem previsão'
  return (
    <SidePanel title={c.category} description={description} onClose={onClose}>
      <ul className="dash-panel-list">
        {rows.map((m) => {
          const v = m.by_category[catKey] ?? 0
          const cur = m.year === pace.year && m.month === pace.month
          return (
            <li key={`${m.year}-${m.month}`}>
              <span>{MONTH_SHORT[m.month - 1]} {m.year}{cur ? ` (${untilDay(pace.day, pace.month)})` : ''}</span>
              <Meter value={v} max={top} className="dash-meter--row" />
              <span className="dash-row__value">{fmt.eur(v)}</span>
            </li>
          )
        })}
      </ul>
    </SidePanel>
  )
}

function GoalPanel({ g, t, todayIso, go, onClose }: { g: GoalRow; t: Timeline; todayIso: string; go: Go; onClose: () => void }) {
  const goal: Goal = g.goal
  const p = goalPlan(goal, t.rows, todayIso)
  const reached = g.state === 'atingido'
  const lines: [string, string][] = [
    ['Estado', g.state],
    ['Tens', fmt.eur(g.current)],
    ['Objetivo', fmt.eur(goal.value)],
    ...(reached ? [] : [['Falta', fmt.eur(p.missing)] as [string, string]]),
    ...(goal.target_date ? [['Prazo', goalDateLabel(goal)] as [string, string]] : []),
    ...(!reached && p.needed != null ? [['Precisas de pôr', `${fmt.eur(p.needed)} por mês`] as [string, string]] : []),
    ...(p.pace != null ? [['Estás a pôr', p.pace > 0 ? `${fmt.eur(p.pace)} por mês, média de 12 meses` : 'Não subiu nos últimos 12 meses'] as [string, string]] : []),
    ['Com base em', goal.metric_label],
  ]
  return (
    <SidePanel title={goal.name} description={verdict(goal, p).text} onClose={onClose}>
      <dl className="dash-facts">
        {lines.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <p><MoreLink go={go} page="planear" sub="objetivos">Ver objetivos</MoreLink></p>
    </SidePanel>
  )
}

// ── P3: Evolução do património (#dashboard/patrimonio) ──

/** The detail page of the net worth (painel.md §4.1 P3): the chart with the projection and «Projetar
 *  até», Total / Por tipo, each year, and the month-by-month table (the chart's «Ver como tabela»). It
 *  scrolls; «‹ Visão geral» is in the header. */
export function NetWorthDetail({ ws, go }: { ws: string; go: Go }) {
  const timeline = useQuery({ queryKey: qk.timeline(ws), queryFn: () => api.timeline(ws) })
  const goals = useQuery({ queryKey: qk.goals(ws), queryFn: () => api.goals(ws) })
  const t = timeline.data
  return (
    <div className="dash-detail">
      <Card className="dash-detail__card">
        <CardHeader title="Património mês a mês"
          description="Até hoje, os valores registados. Depois, a projeção, com a despesa igual à média dos últimos 12 meses. Os círculos são os objetivos."
          actions={t && <ProjectionPicker ws={ws} t={t} onSettings={() => go('definicoes', 'projecao')} />} />
        {!t ? <CardWait error={timeline.error} retry={() => timeline.refetch()} />
          : <NetWorthChart rows={t.rows} today={t.today} goals={goals.data?.goals ?? []} sheetEnd={t.sheet_end} title="Evolução do património" />}
      </Card>
      {t && <YearsCard ws={ws} t={t} />}
    </div>
  )
}

/** Each year: income and expenses (the projected part hatched), net worth at the end and its change. */
function YearsCard({ ws, t }: { ws: string; t: Timeline }) {
  const { year: cy } = dayOf(t.today)
  // income still to be received this year (months up to today marked "n") is part of the projection
  const current = useQuery({ queryKey: qk.summary(ws, cy), queryFn: () => api.summary(ws, cy), enabled: t.rows.some((r) => r.year === cy) })
  const pending = current.data?.totals.pending ?? 0
  const byYear = new Map<number, typeof t.rows>()
  for (const r of t.rows) byYear.set(r.year, [...(byYear.get(r.year) ?? []), r])
  const sum = (rows: typeof t.rows, k: 'income' | 'expenses') => rows.reduce((a, r) => a + (r[k] ?? 0), 0)
  const data: YearPoint[] = [...byYear.entries()].map(([y, rows], i, all) => {
    const past = rows.filter((r) => !r.is_future), fut = rows.filter((r) => r.is_future)
    const end = rows.at(-1)?.total ?? null
    const prevEnd = i > 0 ? all[i - 1][1].at(-1)?.total ?? null : rows[0].total ?? null
    const pend = y === cy ? pending : 0
    return {
      year: y,
      income: sum(past, 'income'), incomeProj: sum(fut, 'income') + pend,
      expenses: sum(past, 'expenses'), expensesProj: sum(fut, 'expenses'),
      end, change: end != null && prevEnd != null ? end - prevEnd : null,
      status: !past.length ? 'projecao' : fut.length || pend ? 'parcial' : 'real',
    }
  })
  return (
    <Card className="dash-detail__card">
      <CardHeader title="Cada ano" description="Todos os anos registados. A parte às riscas é previsão." />
      <YearsChart data={data} title="Receitas e despesas por ano" />
    </Card>
  )
}
