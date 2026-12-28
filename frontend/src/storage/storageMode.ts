/** True when the app has to stay in limited mode even if the browser can open folders.
 *
 *  Android is one of those until folder mode is checked on real phones (ADR-0011, #296). `orientation`
 *  is on `window` only in browsers for phones and tablets, and Chrome has it only on Android, also when
 *  the page is asked for as a desktop site and the user agent says Linux. A computer with a touch
 *  screen does not have it.
 *
 *  `?storage=limited` asks for limited mode anywhere. `?storage=folder` lets Android into folder mode,
 *  for those checks; it cannot give folders to a browser without them. */
export function forcesLimitedMode(search: string, win: object): boolean {
  const asked = new URLSearchParams(search).get('storage')
  if (asked === 'limited') return true
  return asked !== 'folder' && 'orientation' in win
}
