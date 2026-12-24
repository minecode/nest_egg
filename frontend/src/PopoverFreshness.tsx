import type { PageHeadProps, RefreshProps } from './PageHead'
import { freshnessText } from './pageHeadText'
import { useMinute } from './useMinute'

/** On a phone (telemovel.md §3.2, D3) the freshness and «Ler o ficheiro outra vez» leave the page header
 *  for the storage indicator's popover: the long text, then the button. */
export function PopoverFreshness({ fresh, refresh }: { fresh: NonNullable<PageHeadProps['fresh']>; refresh: RefreshProps }) {
  const now = useMinute()
  const { today, readAt, openedAt, limited, demo, lastExpense } = fresh
  const t = freshnessText({ today, readAt: new Date(readAt), openedAt: new Date(openedAt), now, limited, demo, lastExpense })
  return (
    <div className="storage-popover-section storage-fresh" data-slot="fresh">
      <p className="storage-muted">{t.long}</p>
      <button type="button" className={refresh.busy ? 'spinning' : undefined} data-slot="refresh"
        aria-disabled={refresh.disabled || refresh.busy || undefined}
        onClick={() => { if (!refresh.disabled && !refresh.busy) refresh.onClick() }}>Ler o ficheiro outra vez</button>
    </div>
  )
}

