import { Component, Suspense, use, useEffect, useId, useState, type ErrorInfo, type ReactNode } from 'react'
import { fmt, SERIES } from './api'
import { CHART_ENTER_MS, loadRecharts, type ChartAnim, type ChartTable, type RechartsModule } from './chartKit'
import { useMotionOK } from './motion'
import { IconButton } from './primitives/IconButton'
import { Icon } from './primitives/Icon'
import { PHONE, useMedia } from './useMedia'

/**
 * Every chart is drawn inside a ChartFrame (redesign M3, FE-3, FE-7; fundacao-frontend.md §4.1):
 *  - a <figure> named after the chart; on top, the legend on the left and the actions (a segmented
 *    control, then the "Ver como tabela" toggle) together on the right;
 *  - Recharts comes from its own lazy chunk: the plot renders once it is loaded, with a placeholder
 *    of the same height meanwhile (no layout shift), and a failed load leaves the table usable;
 *  - the alternative data table (FE-7), reachable with the keyboard, money through fmt.eur;
 *  - the entrance animation: first mount only, ≤ 400 ms, none under reduced motion.
 * The theme of axes and grid is CSS on Recharts' classes (styles/charts.css); colours per element
 * come from tokens (chartKit.ts CHART).
 */
/** The «Ver como tabela» / «Esconder tabela» toggle of a chart (aria-expanded, aria-controls the table). The
 *  ChartFrame draws its own; a card without room for the frame's bar puts this one in its header (#201). */
export function TableToggle({ shown, onToggle, controls, iconOnly = false }: {
  shown: boolean; onToggle: () => void; controls: string
  /** only the icon, the same name as its label (and as a tooltip): a card's header with no room for the text */
  iconOnly?: boolean
}) {
  if (iconOnly) {
    return (
      <IconButton icon="table" size="sm" label={shown ? 'Esconder tabela' : 'Ver como tabela'} className="chart-frame__toggle-icon"
        aria-expanded={shown} aria-controls={controls} onClick={onToggle} />
    )
  }
  return (
    <button type="button" className="chart-frame__toggle" aria-expanded={shown} aria-controls={controls} onClick={onToggle}>
      <Icon name="table" size={16} />
      {shown ? 'Esconder tabela' : 'Ver como tabela'}
    </button>
  )
}

export function ChartFrame({ title, table, height, legend, actions, className, tableShown, tableId: givenTableId, children }: {
  /** Accessible name of the chart and caption of its table. */
  title: string
  /** The values behind the chart; null when they are already on screen next to it (donut legend). */
  table: ChartTable | null
  /** Plot height in px, or '100%' to fill a parent with its own height. */
  height: number | '100%'
  /** The legend, above the plot on the left. */
  legend?: ReactNode
  /** Controls (a segmented control), above the plot on the right, next to the table toggle. */
  actions?: ReactNode
  className?: string
  /** Controlled by a TableToggle outside the frame (a dashboard card's header): the frame draws no bar, and the
   *  table takes the plot's place while it shows, so nothing around moves. */
  tableShown?: boolean
  /** the table's id, for the outside toggle's aria-controls */
  tableId?: string
  /** A Recharts render (loaded lazily), or a chart already drawn (a plain SVG: no wait for Recharts). */
  children: ((R: RechartsModule, anim: ChartAnim) => ReactNode) | ReactNode
}) {
  const [ownShow, setShowTable] = useState(false)
  const ownId = useId()
  const tableId = givenTableId ?? ownId
  const controlled = tableShown !== undefined
  const showTable = controlled ? tableShown : ownShow
  if (controlled) {
    return (
      <figure className={`chart-frame chart-frame--in-place${className ? ` ${className}` : ''}`} aria-label={title}>
        <div className={`chart-frame__plot${height === '100%' ? ' chart-frame__plot--fill' : ''}`} hidden={showTable}>
          {typeof children === 'function'
            ? (
              <ChartBoundary hasTable={!!table}>
                <Suspense fallback={<ChartPlaceholder height={height} />}>
                  <Plot render={children} />
                </Suspense>
              </ChartBoundary>
            )
            : children}
        </div>
        {table && (
          <div id={tableId} className="chart-frame__table" hidden={!showTable}>
            {showTable && <DataTable title={title} table={table} />}
          </div>
        )}
      </figure>
    )
  }
  return (
    <figure className={`chart-frame${className ? ` ${className}` : ''}`} aria-label={title}>
      {(legend || actions || table) && (
        <div className="chart-frame__bar">
          {legend && <div className="chart-frame__legend">{legend}</div>}
          {(actions || table) && (
            <div className="chart-frame__actions">
              {actions}
              {table && <TableToggle shown={showTable} onToggle={() => setShowTable((v) => !v)} controls={tableId} />}
            </div>
          )}
        </div>
      )}
      <div className={`chart-frame__plot${height === '100%' ? ' chart-frame__plot--fill' : ''}`}>
        {typeof children === 'function'
          ? (
            <ChartBoundary hasTable={!!table}>
              <Suspense fallback={<ChartPlaceholder height={height} />}>
                <Plot render={children} />
              </Suspense>
            </ChartBoundary>
          )
          : children}
      </div>
      {table && (
        <div id={tableId} className="chart-frame__table" hidden={!showTable}>
          {showTable && <DataTable title={title} table={table} />}
        </div>
      )}
    </figure>
  )
}

/** The plot, once Recharts is loaded. Animates on its first mount only (the timer ends the entrance,
 *  so later data changes, e.g. a segmented control, redraw at once). */
function Plot({ render }: { render: (R: RechartsModule, anim: ChartAnim) => ReactNode }) {
  const R = use(loadRecharts())
  const motionOK = useMotionOK()
  const [entering, setEntering] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setEntering(false), CHART_ENTER_MS + 50)
    return () => clearTimeout(t)
  }, [])
  return <>{render(R, { isAnimationActive: entering && motionOK, animationDuration: CHART_ENTER_MS, animationEasing: 'ease-out' })}</>
}

/** Same height as the plot, so the page does not jump when Recharts arrives. An SVG keeps the height
 *  without an inline style. Appears only after a short delay (styles/charts.css). */
function ChartPlaceholder({ height }: { height: number | '100%' }) {
  return (
    <div className="chart-frame__placeholder" role="status">
      <span className="sr-only">A carregar o gráfico…</span>
      <svg width="100%" height={height} aria-hidden focusable="false"><rect width="100%" height="100%" /></svg>
    </div>
  )
}

/** A chart that cannot be drawn (its chunk failed to load) must not take the page down: the table
 *  toggle above keeps working (or, for a donut, the list of values next to it). The error text is
 *  never shown (it may carry values). */
class ChartBoundary extends Component<{ children: ReactNode; hasTable: boolean }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Chart error', error.name, info.componentStack) }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <p className="chart-frame__error" role="alert">
        <Icon name="warning" size={16} />
        {this.props.hasTable
          ? 'Não foi possível mostrar o gráfico. Para ver os valores, carrega em «Ver como tabela».'
          : 'Não foi possível mostrar o gráfico. Os valores estão na lista ao lado.'}
      </p>
    )
  }
}

const cell = (v: number | string | null) => (typeof v === 'number' ? fmt.eur(v) : v ?? '—')

/** The chart's values as a table. Scrolls inside its own region (focusable, so the keyboard can
 *  scroll it); the header row stays visible. On a phone, a table of more than 3 columns does not fit:
 *  each row becomes a block with its values, each next to its column's name (telemovel.md §6.2). */
function DataTable({ title, table }: { title: string; table: ChartTable }) {
  const blocks = useMedia(PHONE) && table.columns.length > 3
  if (blocks) {
    return (
      <div className="chart-frame__scroll" tabIndex={0} role="region" aria-label={`Tabela: ${title}`}>
        <ul className="phone-list data-blocks chart-blocks" aria-label={title}>
          {table.rows.map((r, i) => (
            <li key={i} className="phone-list__row">
              <span className="phone-list__name">{r.label}</span>
              <dl>
                {r.values.map((v, j) => <div key={j}><dt>{table.columns[j + 1]}</dt><dd>{cell(v)}</dd></div>)}
              </dl>
            </li>
          ))}
        </ul>
      </div>
    )
  }
  return (
    <div className="chart-frame__scroll" tabIndex={0} role="region" aria-label={`Tabela: ${title}`}>
      <table className="chart-table">
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr>{table.columns.map((c, i) => <th key={i} scope="col" className={i ? 'num' : undefined}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i}>
              <th scope="row">{r.label}</th>
              {r.values.map((v, j) => <td key={j} className="num">{cell(v)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Hatch patterns shared by every chart (projected or still-to-receive parts), defined once in the
 *  shell: one per series colour and one in the muted text colour. Referenced as url(#…) by chartKit's
 *  `hatch()`. Kept in the layout (not display:none), which some browsers need to paint patterns. */
export function ChartDefs() {
  const pattern = (id: string, color: string, width: number) => (
    <pattern key={id} id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" fill="var(--color-surface)" />
      <line x1="0" y1="0" x2="0" y2="6" stroke={color} strokeWidth={width} />
    </pattern>
  )
  return (
    <svg className="chart-defs" width="0" height="0" aria-hidden focusable="false">
      <defs>
        {pattern('pdm-hatch-muted', 'var(--color-text-muted)', 2)}
        {SERIES.map((c, i) => pattern(`pdm-hatch-s${i}`, c, 2.5))}
      </defs>
    </svg>
  )
}
