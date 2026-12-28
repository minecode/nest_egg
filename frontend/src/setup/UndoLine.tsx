/** The setup's undo line (§5.5). Apart from parts.tsx: the entry screen shows it too, and is in the start bundle. */
import { Button } from '../primitives/Button'
import { Icon } from '../primitives/Icon'

/** The «Desfazer» of the undo line (one at a time on screen). Whoever removes something moves the focus here
 *  (§7), once: `ctl.focusLater(UNDO_ID)`. The line never takes the focus by itself: it changes place when the
 *  list grows, and would take it from the field the person is writing in (a space would then undo). */
export const UNDO_ID = 'setup-undo'

/** «Categoria «Supermercado» removida. [Desfazer]»: in the place of what was removed, with no time limit (not a
 *  toast, WCAG 2.2.1). `blocked`: why it cannot come back now (the list is full), said next to the button. */
export function UndoLine({ text, onUndo, blocked = null }: { text: string; onUndo: () => void; blocked?: string | null }) {
  return (
    <div className="setup-undo">
      <Icon name="undo" size={18} />
      <span className="setup-undo__text">{text}</span>
      <Button id={UNDO_ID} variant="ghost" size="sm" aria-disabled={blocked ? true : undefined}
        aria-describedby={blocked ? `${UNDO_ID}-why` : undefined} onClick={() => { if (!blocked) onUndo() }}>Desfazer</Button>
      {blocked && <span className="setup-muted" id={`${UNDO_ID}-why`}>{blocked}</span>}
    </div>
  )
}
