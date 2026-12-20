import type { ReactNode } from 'react'

/** A titled block of cards inside a page. */
export function Section({ title, hint, children, action }: { title: string; hint?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <>
      <div className="section-head span-12">
        <div>
          <h2>{title}</h2>
          {hint && <p>{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </>
  )
}
