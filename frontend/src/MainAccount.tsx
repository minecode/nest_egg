import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, type MainOpening } from './api'
import { Button } from './primitives/Button'
import { Dialog } from './primitives/Dialog'
import { ErrorText, Field } from './primitives/Field'
import { NumberField } from './primitives/NumberField'
import { qk } from './queryKeys'
import { MAIN } from './mainAccountText'

/**
 * Change the balance the main account started with (#311): the same dialog from Contas and from Definições › Contas.
 * One save, one Desfazer; every month's Disponível and total move by the difference.
 */
export function MainOpeningDialog({ ws, opening, onClose, onDone }: {
  ws: string; opening: MainOpening; onClose: () => void; onDone: (msg: string) => void
}) {
  const qc = useQueryClient()
  const formId = useId()
  // what the field started with: the file may be read again while the dialog is open, and an untouched field must not
  // write the old value back
  const [initial] = useState(opening.value)
  const [value, setValue] = useState<number | null>(initial)
  const [invalid, setInvalid] = useState(false)
  const save = useMutation({
    mutationFn: () => api.setMainOpening(ws, value),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); onDone(MAIN.saved); onClose() },
  })
  const submit = () => {
    if (invalid || save.isPending) return
    if ((value ?? 0) === initial) onClose() // nothing to save: no copy, nothing to undo
    else save.mutate()
  }
  // a save under way can't be taken back here: the dialog waits for it (Desfazer is in the message after it)
  const close = () => { if (!save.isPending) onClose() }
  return (
    <Dialog onClose={close} title={MAIN.title} description={MAIN.effect} size="sm"
      footer={<>
        <Button onClick={close} aria-disabled={save.isPending || undefined}>Cancelar</Button>
        <Button variant="primary" type="submit" form={formId} loading={save.isPending} disabled={invalid}>Guardar</Button>
      </>}>
      <form id={formId} onSubmit={(e) => { e.preventDefault(); submit() }}>
        <Field label={MAIN.field(opening)} hint={MAIN.hint}>
          <NumberField value={value} onValueChange={(v, s) => { setValue(v); setInvalid(s.invalid) }} suffix="€" width="full" data-autofocus />
        </Field>
        <ErrorText error={save.error} />
      </form>
    </Dialog>
  )
}
