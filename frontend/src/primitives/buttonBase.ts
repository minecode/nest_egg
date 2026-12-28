/** What Button and IconButton share. */
import type { ButtonHTMLAttributes, MouseEvent, Ref } from 'react'

export type ButtonBase = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & {
  type?: 'button' | 'submit' | 'reset'
  ref?: Ref<HTMLButtonElement>
}

export const cls = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')

/** Blocks the click of a button that is busy or aria-disabled (it stays focusable, so a tooltip or a
 *  reason next to it can still be reached; FE-6 `useCanWrite`). */
export function guard(blocked: boolean, onClick?: (e: MouseEvent<HTMLButtonElement>) => void) {
  return (e: MouseEvent<HTMLButtonElement>) => {
    if (blocked) { e.preventDefault(); return }
    onClick?.(e)
  }
}
