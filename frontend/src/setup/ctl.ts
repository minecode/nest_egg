/** What the setup's steps share with it (Setup.tsx): the answers, how to change them, the errors to show. */
import type { Answers } from './model'
import type { FieldKey } from './validate'

/** What every step gets from the setup (Setup.tsx). */
export type SetupCtl = {
  answers: Answers
  /** change the answers; `key`: the field being edited (its engine error goes, a fixed error disappears at once) */
  update: (fn: (a: Answers) => Answers, key?: FieldKey) => void
  /** the error to show next to a field now (null: none, or the field shows its own) */
  error: (key: FieldKey) => string | null
  /** the field has an error the field itself shows (NumberField) */
  invalid: (key: FieldKey) => boolean
  /** leaving a field: its error shows if the person wrote in it (§6) */
  touch: (key: FieldKey) => void
  announce: (text: string) => void
  /** move the focus to this element id after the next render */
  focusLater: (id: string, caret?: number | null) => void
}

/** The DOM id of a field of the setup. */
export const fieldId = (key: FieldKey) => `setup-${key.replace(':', '-')}`
