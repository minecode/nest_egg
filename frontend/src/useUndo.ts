import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { api } from './api'
import { qk } from './queryKeys'
import { useToast } from './toastContext'

/** Undo (restore the file as it was before the last change) and the toast that follows a write.
 *  The workspace is captured when the toast is shown, so "Desfazer" can't hit another workspace
 *  the user switched to in the meantime. Undo is still "last backup", not the action shown (FE-7). */
export function useUndo(ws: string | null) {
  const qc = useQueryClient()
  const toast = useToast()
  const undo = useMutation({
    mutationFn: (id: string) => api.undo(id),
    onSuccess: async (_r, id) => {
      await qc.invalidateQueries({ queryKey: qk.ws(id) })
      toast.show({ message: 'Última alteração desfeita.', tone: 'info' })
    },
    onError: (e) => toast.show({ message: e instanceof Error ? e.message : String(e), tone: 'error' }),
  })
  const { mutate } = undo
  /** Report a successful write; offers "Desfazer". */
  const notifyWrite = useCallback((message: string) => {
    toast.show(ws ? { message, tone: 'success', onUndo: () => mutate(ws) } : { message, tone: 'info' })
  }, [toast, mutate, ws])
  return { undo: () => { if (ws) mutate(ws) }, undoPending: undo.isPending, notifyWrite }
}
