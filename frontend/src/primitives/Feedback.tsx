import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

/**
 * Placeholder while something loads. It says "A carregar…" to screen readers (role=status with
 * visually hidden text); the bars are decorative. Set aria-busy on the region that is loading, not here
 * (a busy live region would never be announced). Slow shimmer with full motion, static with
 * reduced motion (movimento.md §6). Show it only if loading takes more than ~300 ms.
 */
export function Skeleton({ lines = 3, variant = 'text', label = 'A carregar…' }: {
  lines?: number
  /** text: lines of varying width; row: icon + two lines + value (lists); block: one tall block. */
  variant?: 'text' | 'row' | 'block'
  label?: string
}) {
  return (
    <div className={`ui-skeleton ui-skeleton--${variant}`} role="status">
      <span className="sr-only">{label}</span>
      {variant === 'block'
        ? <i className="ui-skeleton__bar ui-skeleton__bar--block" aria-hidden />
        : Array.from({ length: lines }, (_, i) => variant === 'row'
          ? (
            <span className="ui-skeleton__row" key={i} aria-hidden>
              <i className="ui-skeleton__bar ui-skeleton__bar--icon" />
              <i className="ui-skeleton__bar" />
              <i className="ui-skeleton__bar ui-skeleton__bar--short" />
            </span>
          )
          : <i className="ui-skeleton__bar" key={i} aria-hidden />)}
    </div>
  )
}

/** Nothing to show yet: title, a sentence and the next step (mensagens.md). The illustration is
 *  decorative (aria-hidden, tokens-proposta.md §6.2). Enters with a short rise; static when reduced. */
export function EmptyState({ title, children, action, illustration, level = 3 }: {
  title: string
  children?: ReactNode
  action?: ReactNode
  illustration?: ReactNode
  level?: 2 | 3
}) {
  const H = level === 2 ? 'h2' : 'h3'
  return (
    <div className="ui-empty">
      {illustration && <div className="ui-empty__art" aria-hidden>{illustration}</div>}
      <H className="ui-empty__title">{title}</H>
      {children && <div className="ui-empty__text">{children}</div>}
      {action && <div className="ui-empty__action">{action}</div>}
    </div>
  )
}

export type Tone = 'neutral' | 'info' | 'positive' | 'warning' | 'negative' | 'accent'

const TONE_ICON: Record<Exclude<Tone, 'neutral' | 'accent'>, IconName> = { info: 'info', positive: 'check', warning: 'warning', negative: 'error' }

/** A short status label. Text is always --color-text (≥ 4.5:1 on every tinted background, both
 *  themes); the tone shows in the background and an icon, never in colour alone. */
export function Badge({ tone = 'neutral', icon, children }: { tone?: Tone; icon?: IconName | false; children: ReactNode }) {
  const name = icon === false ? null : icon ?? (tone === 'neutral' || tone === 'accent' ? null : TONE_ICON[tone])
  return (
    <span className={`ui-badge ui-badge--${tone}`}>
      {name && <Icon name={name} size={16} />}
      {children}
    </span>
  )
}

/**
 * A message inside the page: icon + text (+ an action). `role` is up to the caller: "alert" for an
 * error that just happened, "status" for a result; leave it out for something that is simply there
 * when the page loads (it would be announced on every visit).
 */
export function Notice({ tone = 'info', title, children, action, role }: {
  tone?: Exclude<Tone, 'neutral' | 'accent'>
  title?: ReactNode
  children?: ReactNode
  action?: ReactNode
  role?: 'alert' | 'status'
}) {
  return (
    <div className={`ui-notice ui-notice--${tone}`} role={role}>
      <Icon name={TONE_ICON[tone]} />
      <div className="ui-notice__body">
        {title && <p className="ui-notice__title">{title}</p>}
        {children && <div className="ui-notice__text">{children}</div>}
      </div>
      {action && <div className="ui-notice__action">{action}</div>}
    </div>
  )
}
