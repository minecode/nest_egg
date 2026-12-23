/** `?demo` (the site's «Experimentar com dados de exemplo»): true when the address asks for the demo. The
 *  parameter is taken off the address at once, so a reload or «Começar com os meus dados» does not reopen it. */
export function takeDemoParam(loc: Pick<Location, 'href'>, history: Pick<History, 'replaceState' | 'state'>): boolean {
  const url = new URL(loc.href)
  if (!url.searchParams.has('demo')) return false
  url.searchParams.delete('demo')
  history.replaceState(history.state, '', url.pathname + url.search + url.hash)
  return true
}
