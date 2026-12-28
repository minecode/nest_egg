/** Apart from Button.tsx: its tooltip (Popover.tsx) is not needed by the start bundle, which has buttons but none of these. */
import type { ButtonSize } from './Button'
import { cls, guard, type ButtonBase } from './buttonBase'
import { Icon, type IconName } from './Icon'
import { Tooltip } from './Popover'

/** A button that shows only an icon. `label` is required: it is the accessible name, and it shows as
 *  a tooltip on hover and keyboard focus (not read twice). `tip` replaces the tooltip's text when it
 *  should say more than the name (a disabled button's reason, also given by aria-describedby). */
export function IconButton({ icon, label, tip, size = 'md', variant = 'ghost', className, type = 'button', onClick, ...rest }: Omit<ButtonBase, 'children' | 'aria-label'> & {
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
