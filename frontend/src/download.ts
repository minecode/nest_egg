import type { EngineFile } from './transport'

/** How long the object URL lives after the click (the browser has started the download by then). */
const REVOKE_AFTER_MS = 10_000

/** Saves a file the transport returned (no server URL: in Phase 2 the bytes come from the engine). */
export function saveFile({ name, blob }: EngineFile): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.hidden = true
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS)
}
