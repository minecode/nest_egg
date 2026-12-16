import { ICON_PATHS, type IconName } from './icons'

export type { IconName }

/** Inline SVG icons on a 24 px grid, drawn with the current colour. Stroke width, caps and joins come
 *  from the tokens (--icon-stroke, --icon-cap, --icon-join) through `.ui-icon` (styles/components.css).
 *  Decorative by default (aria-hidden); give `label` when the icon is the only content that says what
 *  something is. */
export function Icon({ name, size = 20, label, className }: {
  name: IconName
  /** Rendered size in px (24 px grid). */
  size?: 16 | 18 | 20 | 24
  /** Accessible name, only when the icon stands alone; otherwise the icon is hidden from assistive tech. */
  label?: string
  className?: string
}) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} focusable="false"
      className={`ui-icon icon-svg${className ? ` ${className}` : ''}`}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <path d={ICON_PATHS[name]} />
    </svg>
  )
}
