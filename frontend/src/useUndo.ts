import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { api } from './api'
import { qk } from './queryKeys'
import { useFolder } from './storage/folderContext'
import { hasUnsaved } from './storage/indicator'
import { useToast } from './toastContext'

/** Desfazer passed a copy that cannot be read (#362): the person has to know that it may have gone further back. */
export const UNDONE_PAST_DAMAGED = 'Uma cópia de segurança está danificada e voltámos à anterior. Podem ter sido desfeitas várias alterações.'

/** Undo (restore the file as it was before the last change) and the toast that follows a write.
 *  The workspace is captured when the toast is shown, so "Desfazer" can't hit another workspace
 *  the user switched to in the meantime. Undo is still "last backup", not the action shown (FE-7). */
export function useUndo(ws: string | null) {
  const qc = useQueryClient()
  const toast = useToast()
  const store = useFolder()?.store
  const undo = useMutation({
    mutationFn: (id: string) => api.undo(id),
    onSuccess: async (r, id) => {
      await qc.invalidateQueries({ queryKey: qk.ws(id) })
      // the first stays until it is closed: there may be changes to make again
      toast.show(r.skipped ? { message: UNDONE_PAST_DAMAGED, tone: 'error' } : { message: 'Última alteração desfeita.', tone: 'info' })
    },
    onError: (e) => toast.show({ message: e instanceof Error ? e.message : String(e), tone: 'error' }),
  })
  const { mutate } = undo
  /** Report a successful write; offers "Desfazer". Not when the change is not in the folder yet: the FolderGate's
   *  toast already says so, and a tick next to it would say the opposite (QA-D11). */
  const notifyWrite = useCallback((message: string) => {
    if (store && hasUnsaved(store.getState())) return
    toast.show(ws ? { message, tone: 'success', onUndo: () => mutate(ws) } : { message, tone: 'info' })
  }, [toast, mutate, ws, store])
  return { undo: () => { if (ws) mutate(ws) }, undoPending: undo.isPending, notifyWrite }
}
