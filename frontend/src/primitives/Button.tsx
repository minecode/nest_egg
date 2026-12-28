import type { ReactNode } from 'react'
import { cls, guard, type ButtonBase } from './buttonBase'
import { Icon, type IconName } from './Icon'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link'
export type ButtonSize = 'sm' | 'md'

/**
 * A button. `secondary` is the default (bordered with --color-border-strong, ≥ 3:1). `loading` keeps
 * the label (pass the "A guardar…" text yourself), sets aria-busy and blocks clicks.
 * `type` defaults to "button" (never submits a form by accident).
 */
export function Button({ variant = 'secondary', size = 'md', loading = false, icon, className, children, type = 'button', onClick, ...rest }: ButtonBase & {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: IconName
  children: ReactNode
}) {
  const blocked = loading || rest['aria-disabled'] === true || rest['aria-disabled'] === 'true'
  return (
    <button {...rest} type={type} aria-busy={loading || undefined} onClick={guard(blocked, onClick)}
      className={cls('ui-button', `ui-button--${variant}`, size === 'sm' && 'ui-button--sm', className)}>
      {loading ? <span className="ui-spinner" aria-hidden /> : icon && <Icon name={icon} size={size === 'sm' ? 16 : 18} />}
      {children}
    </button>
  )
}
