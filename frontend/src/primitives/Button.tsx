import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react'
import { Icon, type IconName } from './Icon'
import { Tooltip } from './Popover'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link'
export type ButtonSize = 'sm' | 'md'

type Base = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & {
  type?: 'button' | 'submit' | 'reset'
  ref?: Ref<HTMLButtonElement>
}

const cls = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

/** Blocks the click of a button that is busy or aria-disabled (it stays focusable, so a tooltip or a
 *  reason next to it can still be reached; FE-6 `useCanWrite`). */
function guard(blocked: boolean, onClick?: (e: MouseEvent<HTMLButtonElement>) => void) {
  return (e: MouseEvent<HTMLButtonElement>) => {
    if (blocked) { e.preventDefault(); return }
    onClick?.(e)
  }
}

/**
 * A button. `secondary` is the default (bordered with --color-border-strong, ≥ 3:1). `loading` keeps
 * the label (pass the "A guardar…" text yourself), sets aria-busy and blocks clicks.
 * `type` defaults to "button" (never submits a form by accident).
 */
export function Button({ variant = 'secondary', size = 'md', loading = false, icon, className, children, type = 'button', onClick, ...rest }: Base & {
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

/** A button that shows only an icon. `label` is required: it is the accessible name, and it shows as
 *  a tooltip on hover and keyboard focus (not read twice). `tip` replaces the tooltip's text when it
 *  should say more than the name (a disabled button's reason, also given by aria-describedby). */
export function IconButton({ icon, label, tip, size = 'md', variant = 'ghost', className, type = 'button', onClick, ...rest }: Omit<Base, 'children' | 'aria-label'> & {
  icon: IconName
  label: string
  tip?: string
  size?: ButtonSize
  variant?: 'ghost' | 'secondary'
}) {
  const blocked = rest['aria-disabled'] === true || rest['aria-disabled'] === 'true'
  return (
    <Tooltip content={tip ?? label} kind="label">
      <button {...rest} type={type} aria-label={label} onClick={guard(blocked, onClick)}
        className={cls('ui-icon-button', `ui-icon-button--${variant}`, size === 'sm' && 'ui-icon-button--sm', className)}>
        <Icon name={icon} size={size === 'sm' ? 18 : 20} />
      </button>
    </Tooltip>
  )
}
