import { useId, useRef, useState, type InputHTMLAttributes } from 'react'
import { Icon } from './Icon'
import { formatDecimal, parseDecimal } from './number'

// mensagens.md (format); copy review of M2 (decimals, negative)
const MESSAGES = {
  format: 'Escreve um número, por exemplo 12,50.',
  decimals: (d: number) => (d === 0 ? 'Escreve um número sem casas decimais.' : d === 1 ? 'Usa no máximo 1 casa decimal.' : `Usa no máximo ${d} casas decimais.`),
  negative: 'O valor não pode ser negativo.',
} as const

/** `text`: what was typed, only when it is invalid. */
export type NumberFieldState = { invalid: boolean; text?: string }

/**
 * A number typed the pt-PT way (fundacao-frontend.md §4.1): comma decimal, thousands with a space.
 * While focused it keeps exactly what was typed; on blur a valid number is shown formatted
 * (`1 234,50`). `onValueChange` gets the number (or null when empty) on every valid edit. Invalid text
 * sets aria-invalid, shows a message and calls `onValueChange(null, { invalid: true, text })`, so the parent
 * never keeps a stale number (a valid prefix of what is on screen); the next valid edit calls it with
 * `{ invalid: false }`. A parent that takes the field off the screen and brings it back can keep that text and
 * give it as `invalidText`: the field starts with it and its message, never empty and silently invalid. No steppers.
 * Put it inside <Field> (the label wraps it and adds the hint to aria-describedby).
 */
export function NumberField({ value, onValueChange, invalidText, decimals = 2, allowNegative = true, suffix, width = 'auto', className, onBlur, onFocus, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'width' | 'size'> & {
  value: number | null
  onValueChange: (value: number | null, state: NumberFieldState) => void
  /** Invalid text typed before this field was mounted (read once, on mount). */
  invalidText?: string
  decimals?: number
  allowNegative?: boolean
  /** Unit after the number, e.g. "€" (visual only: say it in the label too). */
  suffix?: string
  width?: 'auto' | 'full'
}) {
  const shown = value == null ? '' : formatDecimal(value, decimals)
  const [draft, setDraft] = useState<string | null>(invalidText ?? null)  // the text while editing
  const text = draft ?? shown
  const result = parseDecimal(text, { decimals, allowNegative })
  const wasInvalid = useRef(invalidText != null)
  const id = useId()
  const errorId = `${id}-error`
  const error = result.ok ? null : result.reason === 'decimals' ? MESSAGES.decimals(decimals) : MESSAGES[result.reason]
  const describedBy = [rest['aria-describedby'], error && errorId].filter(Boolean).join(' ') || undefined

  return (
    <span className={['ui-number', width === 'full' && 'ui-number--full', className].filter(Boolean).join(' ')}>
      <span className="ui-number__box">
        <input {...rest} type="text" inputMode="decimal" autoComplete="off" spellCheck={false}
          className={`ui-input ui-number__input${suffix ? ` ui-number__input--suffix${suffix.length > 1 ? ' ui-number__input--suffix-long' : ''}` : ''}`}
          value={text}
          aria-invalid={error ? true : rest['aria-invalid']}
          aria-describedby={describedBy}
          onFocus={(e) => { setDraft(text); onFocus?.(e) }}
          onChange={(e) => {
            setDraft(e.target.value)
            const r = parseDecimal(e.target.value, { decimals, allowNegative })
            if (!r.ok) onValueChange(null, { invalid: true, text: e.target.value })
            else if (r.value !== value || wasInvalid.current) onValueChange(r.value, { invalid: false })
            wasInvalid.current = !r.ok
          }}
          onBlur={(e) => {
            // keep invalid text on screen (with its message); tidy up a valid one
            if (result.ok) setDraft(null)
            onBlur?.(e)
          }} />
        {suffix && <span className="ui-number__suffix" aria-hidden>{suffix}</span>}
      </span>
      {/* aria-hidden: inside <Field>'s <label> it would otherwise become part of the input's name; it is
          still read as the input's description (aria-describedby may point at hidden content) */}
      {error && <span className="ui-field__error" id={errorId} aria-hidden>{<Icon name="error" size={16} />}{error}</span>}
    </span>
  )
}
