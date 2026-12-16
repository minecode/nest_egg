import type { ReactNode } from 'react'

/** A surface for a block of content: --pad-card inside, --shadow-1 and no border (in the dark theme
 *  shadow-1 is itself a 1 px outline, so a border would draw a double line). Clickable cards put a
 *  <button>/<a> inside; never an onClick on the card. */
export function Card({ as: Tag = 'section', className, children, ...rest }: {
  as?: 'section' | 'article' | 'div' | 'li'
  className?: string
  children: ReactNode
  'aria-labelledby'?: string
  'aria-label'?: string
}) {
  return <Tag {...rest} className={`ui-card${className ? ` ${className}` : ''}`}>{children}</Tag>
}

/** Title, optional description and actions of a card. */
export function CardHeader({ title, description, actions, level = 2, id }: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  level?: 2 | 3
  /** Id of the heading, for the card's aria-labelledby. */
  id?: string
}) {
  const H = level === 2 ? 'h2' : 'h3'
  return (
    <div className="ui-card__head">
      <div className="ui-card__titles">
        <H className="ui-card__title" id={id}>{title}</H>
        {description && <p className="ui-card__desc">{description}</p>}
      </div>
      {actions && <div className="ui-card__actions">{actions}</div>}
    </div>
  )
}
