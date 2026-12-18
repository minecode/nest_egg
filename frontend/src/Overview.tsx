import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { api, fmt, MONTH_SHORT, type Goal, type Meta, type Timeline } from './api'
import { NetWorthChart, YearsChart, type YearPoint } from './charts'
import { DashCard, DashGrid, Meter, PagedList, Sparkline } from './DashGrid'
import { goalPlan } from './goalPlan'
import { GOAL_STATE_BADGE, goalDateLabel, verdict } from './goalText'
import { monthsText, runwayMonths, usualMonth } from './autonomy'
import {
  availableNow, availableOf, compareTitle, dayOf, explanation, extraLine, goalRows, in12Months, incomeTitle, MONTH_INCOMPLETE,
  MONTH_NOT_OVER, MONTHS_LONG, monthIncome, NO_COMPARISON, NO_HISTORY, paceReading,
  monthPace, monthTitle, netWorth, untilDay, monthTotal, PACE_TEXT, realRows, receivedOf, runwayBasis, sinceMonthStart, sparkLabel,
  type GoalRow, type MonthPace, type PaceState,
} from './overviewData'
import { ProjectionPicker } from './Projection'
import { Button } from './primitives/Button'
import { Card, CardHeader } from './primitives/Card'
import { Badge, Skeleton } from './primitives/Feedback'
import { Icon, type IconName } from './primitives/Icon'
import { MoneyDisplay } from './primitives/MoneyDisplay'
import { SidePanel } from './primitives/SidePanel'
import { qk } from './queryKeys'
import type { Go } from './routing'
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
const PACE_ICON: Record<PaceState, IconName> = { dentro: 'check', acima: 'arrowUp', abaixo: 'clock' }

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
  const [panel, setPanel] = useState<Panel | null>(null)
  const toggle = (p: Panel) => setPanel((cur) => (cur && JSON.stringify(cur) === JSON.stringify(p) ? null : p))
  const is = (k: Panel['kind']) => panel?.kind === k

  const t = timeline.data
  const disp = t ? availableNow(t) : null
  const nw = t ? netWorth(t) : null
  const pace = analytics.data ? monthPace(analytics.data, meta.today) : null
  const income = summary.data ? monthIncome(summary.data, today.month) : null
  const goalList = goals.data && t ? goalRows(goals.data.goals, t.rows, meta.today) : null
  // Autonomia does not need the current month in the file (autonomy.ts)
  const usual = analytics.data ? usualMonth(analytics.data.months, meta.today) : null
  const runway = runwayMonths(disp?.value ?? null, disp?.savings ?? null, usual?.value ?? null)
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
                {disp.current
                  ? disp.delta != null && <p className="dash-line"><Delta value={disp.delta} text={sinceMonthStart(disp.delta)} /></p>
                  : <p className="dash-line">{availableOf(disp.year, disp.month)}</p>}
                <p className="dash-foot dash-y1">Na conta principal.</p>
              </>}
        </DashCard>

        <DashCard className="dash-geral__nw" label title="Património"
          actions={nw && <MoreLink go={go} page="dashboard" sub="patrimonio">Ver evolução</MoreLink>}>
          {!t ? <CardWait error={timeline.error} retry={() => timeline.refetch()} />
            : !nw ? <p className="dash-empty">O ficheiro ainda não tem o património.</p>
              : <>
                <MoneyDisplay value={nw.value} {...money} className="dash-num dash-num--hero-sm" />
                {nw.delta12 != null && <p className="dash-line"><Delta value={nw.delta12} text={in12Months(nw.delta12)} /></p>}
                <div className="dash-fill"><Sparkline values={nw.series.map((r) => r.total ?? 0)} label={sparkLabel(nw.series)} /></div>
              </>}
        </DashCard>

        <DashCard className="dash-geral__month" title={monthTitle(today.month)} open={is('month') || is('cat')}
          actions={pace && <PanelButton label="Ver categorias e últimas despesas" expanded={is('month')} onClick={() => toggle({ kind: 'month' })} />}>
          {!analytics.data ? <CardWait error={analytics.error} retry={() => analytics.refetch()} />
            : !pace ? <p className="dash-empty">Ainda não há despesas registadas em {MONTHS_LONG[today.month - 1]}.</p>
              : <MonthBody pace={pace} money={money} onCategory={(key) => toggle({ kind: 'cat', key })} />}
        </DashCard>

        <DashCard className="dash-geral__income" title={incomeTitle(today.month)}
          actions={<MoreLink go={go} page="receitas">Ver receitas</MoreLink>}>
          {!hasYear ? <p className="dash-empty">{today.year} ainda não está preparado.</p>
            : !summary.data ? <CardWait error={summary.error} retry={() => summary.refetch()} />
              : !income || !income.sources.length ? <p className="dash-empty">Ainda não há receitas este mês.</p>
                : <>
                  <p className="dash-kpi-line">
                    <MoneyDisplay value={income.received} {...money} className="dash-num dash-num--kpi" />
                    <span className="dash-muted" aria-hidden>de {fmt.eur(income.expected)} recebidos</span>
                    <span className="sr-only">{receivedOf(income.received, income.expected)}</span>
                    {income.pending > 0.004
                      ? <Badge tone="warning" icon="clock">Por receber</Badge>
                      : <Badge tone="positive" icon="check">Tudo recebido</Badge>}
                  </p>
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

        <DashCard className="dash-geral__goals" title="Objetivos" open={is('goal')}
          actions={<MoreLink go={go} page="planear" sub="objetivos">Ver objetivos</MoreLink>}>
          {!goalList ? <CardWait error={goals.error ?? timeline.error} retry={() => { goals.refetch(); timeline.refetch() }} />
            : !goalList.length ? <p className="dash-empty">Ainda não há objetivos.</p>
              : <PagedList items={goalList} keyOf={(g) => String(g.goal.row)} label="Objetivos" className="dash-list--tall" render={(g) => (
                <GoalItem g={g} open={panel?.kind === 'goal' && panel.row === g.goal.row} onOpen={() => toggle({ kind: 'goal', row: g.goal.row })} />
              )} />}
        </DashCard>

        <DashCard className="dash-geral__auto" title="Autonomia"
          actions={<MoreLink go={go} page="planear" sub="autonomia">Ver autonomia</MoreLink>}>
          {!t || !analytics.data ? <CardWait error={timeline.error ?? analytics.error} retry={() => { timeline.refetch(); analytics.refetch() }} />
            : runway == null || !usual ? <p className="dash-empty">Ainda não há meses anteriores para calcular a autonomia.</p>
              : <>
                <p className="dash-kpi-label">Sem receitas, dava para</p>
                <p className="dash-num dash-num--kpi">{monthsText(runway)}</p>
                <p className="dash-foot">{runwayBasis(usual.value)}</p>
              </>}
        </DashCard>
      </DashGrid>

      {panel?.kind === 'disp' && t && disp && <AvailablePanel t={t} onClose={() => setPanel(null)} />}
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

/**
 * The month card's body, option B «Conta e comparação» (cartao-mes.md, owner decisions 2026-12-18):
 * - left, the sum: «Despesas regulares» and its number, «+ X € de extraordinárias» (with 0,00 € when there are
 *   none), a rule, then «Total» and its number, the same size (the two count-ups of the card);
 * - right, a sunken box named «Regulares face ao mês habitual de X»: the state (word + icon), the bar of the
 *   regulars against the habitual month, and one explanation place, always the same height.
 * Nothing moves across states: the places are the same with and without extraordinary spending or history.
 */
function MonthBody({ pace, money, onCategory }: { pace: MonthPace; money: { animate: true; countChanges: false; resetKey: string }; onCategory: (key: string) => void }) {
  // a tenth of room past the larger of the two, so the mark of the habitual month is always seen
  const top = Math.max(pace.habitual ?? 0, pace.spent) * 1.1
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
        <p className="dash-month__cmp-title">{compareTitle(pace.habitual)}</p>
        <p className={`dash-state dash-state--${state ?? 'none'}`}>
          <Icon name={state ? PACE_ICON[state] : 'info'} size={18} />{state ? PACE_TEXT[state] : NO_COMPARISON}
        </p>
        {pace.habitual != null
          ? (
            <div className="dash-pace" role="img" aria-label={paceReading(pace.spent, pace.habitual)}>
              <Meter value={pace.spent} max={top} mark={pace.habitual} className="dash-meter--pace" />
            </div>
          )
          : <div className="dash-pace dash-pace--empty" aria-hidden />}
        <p className="dash-month__why" aria-hidden={why.kind === 'empty' || undefined}>
          {why.kind === 'not-over' && MONTH_NOT_OVER}
          {why.kind === 'no-history' && NO_HISTORY}
          {why.kind === 'rise' && (
            <>
              Mais do que o habitual:{' '}
              <button type="button" className="dash-link" onClick={() => onCategory(why.rise.key)}>{why.rise.category}</button>,{' '}
              {fmt.eurSigned(why.rise.diff)}
            </>
          )}
        </p>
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

function AvailablePanel({ t, onClose }: { t: Timeline; onClose: () => void }) {
  const { year, month } = dayOf(t.today)
  const ix = (r: { year: number; month: number }) => r.year * 12 + r.month - 1
  const now = year * 12 + month - 1
  // only months the file has (never the app's projection), the last 6 up to today, newest first
  const real = realRows(t).filter((r) => r.available != null && ix(r) <= now)
  const byIx = new Map(real.map((r) => [ix(r), r]))
  const shown = real.slice(-6).reverse()
  return (
    <SidePanel title="Disponível agora" description="Na conta principal, mês a mês. O mês atual vai até hoje." onClose={onClose}>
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

function MonthPanel({ ws, pace, hasYear, onClose }: { ws: string; pace: MonthPace; hasYear: boolean; onClose: () => void }) {
  const expenses = useQuery({ queryKey: qk.expenses(ws, pace.year), queryFn: () => api.expenses(ws, pace.year), enabled: hasYear })
  const items = (expenses.data?.rows ?? []).flatMap((r) => {
    const cell = r.months[String(pace.month)]
    if (!cell) return []
    const list = cell.items ?? [{ expr: '', amount: cell.amount, note: null }]
    return list.filter((i) => Math.abs(i.amount) > 0.004).map((i, k) => ({ key: `${r.section}|${r.category}|${k}`, category: r.category, note: i.note, amount: i.amount, temporary: r.section === 'temporaria' }))
  }).reverse()
  return (
    <SidePanel title={monthTitle(pace.month)} description={<>Categorias face ao mês habitual. {MONTH_INCOMPLETE}</>} onClose={onClose}>
      <h3 className="dash-panel-h">Categorias</h3>
      <table className="dash-table">
        <caption className="sr-only">Categorias do mês face ao mês habitual</caption>
        <thead><tr><th scope="col">Categoria</th><th scope="col" className="num">Gasto</th><th scope="col" className="num">Habitual</th><th scope="col" className="num">Diferença</th></tr></thead>
        <tbody>
          {pace.categories.map((c) => (
            <tr key={c.key}>
              <th scope="row">{c.category}</th>
              <td className="num">{fmt.eur(c.spent)}</td>
              <td className="num">{fmt.eur(c.habitual)}</td>
              <td className="num">{fmt.eurSigned(c.diff)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {pace.extraordinary.length > 0 && (
        <>
          {/* #200: the extraordinary categories, their own group after the regular ones, out of the habitual */}
          <h3 className="dash-panel-h">Extraordinárias</h3>
          <p className="dash-foot">Ficam fora das médias.</p>
          <table className="dash-table">
            <caption className="sr-only">Categorias extraordinárias do mês</caption>
            <thead><tr><th scope="col">Categoria</th><th scope="col" className="num">Gasto</th></tr></thead>
            <tbody>
              {pace.extraordinary.map((c) => (
                <tr key={c.key}><th scope="row">{c.category}</th><td className="num">{fmt.eur(c.spent)}</td></tr>
              ))}
            </tbody>
            <tfoot>
              <tr><th scope="row">Total das extraordinárias</th><td className="num">{fmt.eur(pace.temporary)}</td></tr>
            </tfoot>
          </table>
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
      {/* until entries have dates (#189) there is no «latest»: the month's expenses, without a date column */}
      <h3 className="dash-panel-h">Despesas de {MONTHS_LONG[pace.month - 1]}</h3>
      {!expenses.data ? <CardWait error={expenses.error} retry={() => expenses.refetch()} />
        : !items.length ? <p className="dash-foot">Ainda não há despesas este mês.</p>
          : (
            <ul className="dash-panel-list dash-panel-list--two">
              {items.map((i) => (
                <li key={i.key}>
                  <span className="dash-panel-list__what">
                    {i.note || i.category}{i.note && <span className="dash-muted"> · {i.category}</span>}
                    {i.temporary && <span className="dash-muted"> · extraordinária</span>}
                  </span>
                  <span className="dash-row__value">{fmt.eur(i.amount)}</span>
                </li>
              ))}
            </ul>
          )}
    </SidePanel>
  )
}

function CategoryPanel({ pace, catKey, months, onClose }: { pace: MonthPace; catKey: string; months: { year: number; month: number; is_future: boolean; by_category: Record<string, number> }[]; onClose: () => void }) {
  const c = pace.categories.find((x) => x.key === catKey)
  if (!c) return null
  const now = pace.year * 12 + pace.month - 1
  // the habitual's window (the 12 months before this one) and this month, newest first
  const rows = months.filter((m) => { const i = m.year * 12 + m.month - 1; return i <= now && i >= now - 12 }).reverse()
  const top = Math.max(c.habitual * 2, ...rows.map((m) => m.by_category[catKey] ?? 0))
  return (
    <SidePanel title={c.category} description={`Últimos 12 meses · habitual ${fmt.eur(c.habitual)} por mês`} onClose={onClose}>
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
