import type { ReactNode } from 'react'

/** Steps of the --space-* scale (4, 8, 12, 16, 20, 24, 32, 40, 56, 80 px). */
export type Space = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10
type Tag = 'div' | 'section' | 'ul' | 'ol' | 'li' | 'form' | 'span'

/** Children in a column, `gap` apart (replaces ad-hoc style={{ display: 'flex', gap }}). */
export function Stack({ gap = 4, as: T = 'div', align, className, children }: {
  gap?: Space; as?: Tag; align?: 'start' | 'center' | 'end' | 'stretch'; className?: string; children: ReactNode
}) {
  return <T className={['ui-stack', `ui-gap-${gap}`, align && `ui-align-${align}`, className].filter(Boolean).join(' ')}>{children}</T>
}

/** Children in a row that wraps, `gap` apart (buttons, badges, filters). */
export function Cluster({ gap = 2, as: T = 'div', justify, align = 'center', wrap = true, className, children }: {
  gap?: Space; as?: Tag; justify?: 'start' | 'center' | 'end' | 'between'; align?: 'start' | 'center' | 'end' | 'baseline'
  wrap?: boolean; className?: string; children: ReactNode
}) {
  return (
    <T className={['ui-cluster', `ui-gap-${gap}`, `ui-align-${align}`, justify && `ui-justify-${justify}`, !wrap && 'ui-nowrap', className].filter(Boolean).join(' ')}>
      {children}
    </T>
  )
}
