import { createContext, useContext } from 'react'
import type { FolderState, FolderStore } from './folderStore'

/** Worker mode, a folder (or a file) open: its state and the store, for the top bar's storage indicator
 *  and the notices under it (#173, #175). The FolderGate provides it; in the dev harness there is none. */
export type FolderContextValue = { state: Extract<FolderState, { ws: string }>; store: FolderStore }

export const FolderContext = createContext<FolderContextValue | null>(null)

/** The open folder, or null in the dev harness (no folder layer: the API server holds the workspaces). */
export const useFolder = (): FolderContextValue | null => useContext(FolderContext)

export const PRIVACY = 'Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Pé-de-meia.'
/** Without a folder the sentence above is not true (owner, 2026-12-28, #294): the file is opened, and downloaded. */
export const PRIVACY_LIMITED = 'Os teus dados financeiros ficam neste navegador e no ficheiro que descarregares, e não são enviados para os servidores do Pé-de-meia.'
/** The sentence that is true for what is open: a browser with no folders, or a file opened without one. */
export const privacySentence = (state: FolderState, store: Pick<FolderStore, 'limitedOnly'>) =>
  (store.limitedOnly || (state.status === 'limited' && !state.demo) ? PRIVACY_LIMITED : PRIVACY)
