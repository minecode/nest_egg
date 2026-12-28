import { useRef, type InputHTMLAttributes, type ReactNode, type RefObject } from 'react'
import { flipSign } from './number'

/**
 * A field with a «±» button before it, for amounts that can be negative (#328): the iPhone's decimal keyboard has no minus
 * key, and neither have some Android ones. The button shows on touch screens only (styles/components.css, .ui-signed); with
 * a mouse the box is not even there (display: contents), so the layout is the field's own.
 */
export function Signed({ name, input, onFlip, children }: { name: string; input: RefObject<HTMLInputElement | null>; onFlip: () => void; children: ReactNode }) {
  return (
    <span className="ui-signed">
      <button type="button" className="ui-signed__button" aria-label={`Trocar o sinal: ${name}`}
        onMouseDown={(e) => e.preventDefault() /* the field keeps the focus, and the keyboard stays open */}
        onClick={() => { input.current?.focus(); onFlip() }}>±</button>
      {children}
    </span>
  )
}

/** A plain text field for an amount that can be negative; the page reads the text. Inside <Field>, that label names both
 *  the field and the button; outside, `aria-label` does. */
export function AmountInput({ value, onTextChange, signName, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string
  onTextChange: (text: string) => void
  /** What the button changes the sign of, when the field's own name does not tell it apart. */
  signName?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <Signed name={signName ?? rest['aria-label'] ?? 'Valor'} input={input} onFlip={() => onTextChange(flipSign(value))}>
      <input {...rest} ref={input} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onTextChange(e.target.value)} />
    </Signed>
  )
}
