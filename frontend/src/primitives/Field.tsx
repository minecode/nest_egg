import { cloneElement, isValidElement, useId, type InputHTMLAttributes, type ReactElement, type ReactNode, type Ref, type SelectHTMLAttributes } from 'react'
import { AmountInput } from './AmountInput'
import { Choice } from './Choice'
import { Icon } from './Icon'
import { NumberField } from './NumberField'
import { Segmented } from './Segmented'

type Props = Record<string, unknown>

/**
 * A labelled control. The hint and the error are not part of the control's name: they are linked with
 * aria-describedby, and an error also sets aria-invalid on the control. Around a <Segmented> (a radio
 * group) or a <Choice> (a radio group, or a select on a phone) the label names it instead of wrapping it (QA-D3).
 * An amount (<NumberField>, <AmountInput>) can have a button for its sign (#328): the label is only the field's, so it
 * does not wrap them either.
 */
export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: ReactNode; children: ReactNode }) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined
  const only = isValidElement(children) ? (children as ReactElement<Props>) : null
  const notes = <>
    {error && <span className="ui-field__error" id={errorId}><Icon name="error" size={16} />{error}</span>}
    {hint && <span className="field-hint" id={hintId}>{hint}</span>}
  </>
  if (only?.type === Segmented || only?.type === Choice) {
    return (
      <div className="field ui-field">
        <span className="field-label" id={`${id}-label`}>{label}</span>
        {cloneElement(only, { labelledBy: `${id}-label`, describedBy })}
        {notes}
      </div>
    )
  }
  const control = only && (describedBy || error)
    ? cloneElement(only, {
      'aria-describedby': [only.props['aria-describedby'], describedBy].filter(Boolean).join(' ') || undefined,
      ...(error ? { 'aria-invalid': true } : {}),
    })
    : children
  if (only?.type === NumberField || only?.type === AmountInput) {
    const controlId = (only.props.id as string | undefined) ?? `${id}-control`
    return (
      <div className="field ui-field">
        <div className="field-main">
          <label className="field-label" htmlFor={controlId}>{label}</label>
          {cloneElement(control as ReactElement<Props>, { id: controlId, signName: only.props.signName ?? label })}
        </div>
        {notes}
      </div>
    )
  }
  return (
    <div className="field ui-field">
      <label className="field-main">
        <span className="field-label">{label}</span>
        {control}
      </label>
      {notes}
    </div>
  )
}

/** A text input in the Aurora look (border-strong, 44 px, focus ring). Put it inside <Field>. */
export function Input({ size = 'md', width = 'full', className, ref, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'width'> & {
  size?: 'sm' | 'md'; width?: 'full' | 'auto'; ref?: Ref<HTMLInputElement>
}) {
  return <input ref={ref} {...rest} className={['ui-input', size === 'sm' && 'ui-input--sm', width === 'auto' && 'ui-input--auto', className].filter(Boolean).join(' ')} />
}

/** A native select in the Aurora look. Put it inside <Field>. */
export function Select({ size = 'md', width = 'full', className, children, ref, ...rest }: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size' | 'width'> & {
  size?: 'sm' | 'md'; width?: 'full' | 'auto'; ref?: Ref<HTMLSelectElement>
}) {
  return (
    <select ref={ref} {...rest} className={['ui-select', size === 'sm' && 'ui-input--sm', width === 'auto' && 'ui-input--auto', className].filter(Boolean).join(' ')}>
      {children}
    </select>
  )
}

/** The error of a form or a mutation, with an icon (never colour alone). Shows the message as given:
 *  callers must not pass values or formulas (CLAUDE.md, «Privacidade»). */
export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null
  return (
    <div className="form-error ui-form-error">
      <Icon name="error" size={16} />
      <span>{error instanceof Error ? error.message : String(error)}</span>
    </div>
  )
}
