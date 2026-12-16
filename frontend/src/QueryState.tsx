import type { ReactNode } from 'react'
import { Skeleton } from './primitives/Feedback'

type QueryLike<T> = { data: T | undefined; error: unknown; refetch?: () => unknown; isFetching?: boolean }

/** Loading / error (with retry) / empty / data for one query. While loading: a skeleton (M3), which
 *  appears only if loading takes more than 300 ms and says "A carregar…" to screen readers; the region
 *  is aria-busy. The error and empty placeholders keep the old `.empty` look. */
export function QueryState<T>({ query, children, isEmpty, empty = 'Sem dados.', className = 'span-12 empty' }: {
  query: QueryLike<T>
  children: (data: T) => ReactNode
  isEmpty?: (data: T) => boolean
  empty?: ReactNode
  className?: string
}) {
  if (query.data !== undefined) {
    if (isEmpty?.(query.data)) return <div className={className}>{empty}</div>
    return <>{children(query.data)}</>
  }
  if (query.error) {
    return (
      <div className={className} role="alert">
        <p>Não foi possível carregar estes dados: {query.error instanceof Error ? query.error.message : String(query.error)}</p>
        {query.refetch && (
          <button onClick={() => query.refetch!()} disabled={query.isFetching}>{query.isFetching ? 'A tentar…' : 'Tentar novamente'}</button>
        )}
      </div>
    )
  }
  return (
    <div className={`${className.replace(/\bempty\b/, '').trim()} query-loading`} aria-busy="true">
      <Skeleton lines={3} />
    </div>
  )
}
