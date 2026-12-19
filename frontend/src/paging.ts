/** Paging of the lists and tables of the no-scroll pages (painel.md §5.2, §4.3). Pure, for DashGrid and the tests. */

/** Groups in a paginated list (painel.md §4.3): which items are a group's name, and the name to repeat at the top of a
 *  page that starts inside a group («Saúde e bem-estar (cont.)»). */
export type Grouping<T> = { isHead: (item: T) => boolean; continued: (item: T) => T | null }

/**
 * The pages of a list of `per` rows each. With groups: a page that starts inside a group begins with the group's name
 * again (it takes a row), and a group's name never ends a page on its own (it moves to the next page). Pure, so the
 * list and the year grid page the same way.
 */
export function paginate<T>(items: T[], per: number, groups?: Grouping<T>): T[][] {
  if (per < 1 || !items.length) return [items]
  if (!groups) return Array.from({ length: Math.ceil(items.length / per) }, (_, i) => items.slice(i * per, (i + 1) * per))
  const pages: T[][] = []
  let page: T[] = []
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (!page.length && !groups.isHead(it)) {
      const head = groups.continued(it)
      if (head && per > 1) page.push(head)
    }
    // a group's name in the last row: start the next page with it
    if (groups.isHead(it) && page.length === per - 1 && per > 1) { pages.push(page); page = [] }
    page.push(it)
    if (page.length >= per) { pages.push(page); page = [] }
  }
  if (page.length) pages.push(page)
  return pages
}

/** «Linhas a–b de n» of a page: only the data rows count (not the groups' names). */
export function pageRange<T>(pages: T[][], page: number, isHead?: (item: T) => boolean) {
  const data = (p: T[]) => (isHead ? p.filter((x) => !isHead(x)).length : p.length)
  const before = pages.slice(0, page).reduce((s, p) => s + data(p), 0)
  const here = data(pages[page] ?? [])
  const total = pages.reduce((s, p) => s + data(p), 0)
  return { from: here ? before + 1 : before, to: before + here, total }
}

