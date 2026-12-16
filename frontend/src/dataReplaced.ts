/** "The workbook behind the app was replaced" (another folder or file was opened): the folder layer
 *  (appBoot.ts) emits it, the app shell (AppShell.tsx, a later chunk) drops its cached queries. */
const listeners = new Set<() => void>()

export function onDataReplaced(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function emitDataReplaced(): void {
  listeners.forEach((l) => l())
}
