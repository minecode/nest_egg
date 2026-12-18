import { fmt } from '../api'
import { useCountUp } from '../useCountUp'

export type MoneySize = 'body' | 'kpi' | 'display'

/** fmt.eur with an explicit + when asked: the sign carries the meaning, colour only repeats it. */
const moneyText = (n: number, signed: boolean, format: (n: number) => string = fmt.eur) => `${signed && n > 0 ? '+' : ''}${format(n)}`

/**
 * An amount of money, always formatted by fmt.eur (api.ts) and with tabular digits.
 *
 * - `animate`: a headline number (Património, Saldo do mês…). It counts from 0 when it mounts or when
 *   `resetKey` changes (page or period loaded), and from the old to the new value after a change
 *   (movimento.md §3). It respects «Animações» (useMotionOK) and the page budget of 6 count-ups
 *   (useCountUp `budget`). Screen readers get only the final value: the counting text is aria-hidden
 *   and the value sits next to it in a visually hidden span (fundacao-frontend.md §3.3).
 *   Table cells never animate: leave `animate` off.
 * - `tone="auto"` colours positives and negatives; with `signed` positives get a `+`. Expenses stay in
 *   the normal text colour (tokens-proposta.md §1): only use tone for gains and losses.
 */
export function MoneyDisplay({ value, animate = false, countChanges = true, format, resetKey, size = 'body', tone = 'neutral', signed = false, className }: {
  value: number
  animate?: boolean
  /** With `animate`: count from the old to the new value on a change (default), or swap it at once
   *  (the dashboard: only a page or period load counts, never an automatic re-read; painel.md §6.2). */
  countChanges?: boolean
  /** The money formatter, fmt.eur by default (fmt.eur0 for whole euros on the dashboard). */
  format?: (n: number) => string
  resetKey?: unknown
  size?: MoneySize
  tone?: 'neutral' | 'auto'
  signed?: boolean
  className?: string
}) {
  const text = moneyText(value, signed, format)
  const toneClass = tone === 'auto' && value !== 0 ? (value > 0 ? 'ui-money--positive' : 'ui-money--negative') : ''
  const cls = ['ui-money', size !== 'body' && `ui-money--${size}`, toneClass, className].filter(Boolean).join(' ')
  if (!animate) return <span className={cls}>{text}</span>
  return <AnimatedMoney value={value} resetKey={resetKey} signed={signed} className={cls} text={text} countChanges={countChanges} format={format} />
}

function AnimatedMoney({ value, resetKey, signed, className, text, countChanges, format }: { value: number; resetKey?: unknown; signed: boolean; className: string; text: string; countChanges: boolean; format?: (n: number) => string }) {
  const ref = useCountUp<HTMLSpanElement>(value, { format: (n) => moneyText(n, signed, format), resetKey, budget: true, countChanges })
  return (
    <span className={className}>
      <span ref={ref} aria-hidden className="ui-money__count" />
      <span className="sr-only">{text}</span>
    </span>
  )
}
