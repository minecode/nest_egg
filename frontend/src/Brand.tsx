import { useId } from 'react'

/** The mark: three rising coins inside a rounded square. The square carries the brand gradient
 *  (tokens-proposta.md: the saturated gradient lives only here, `--color-brand-start` → `--color-brand-end`);
 *  the coins use `--color-on-brand`. Decorative: the brand name is always written next to it. */
export function Logo({ size = 32 }: { size?: number }) {
  const id = useId()
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden focusable="false" className="logo">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--color-brand-start)" />
          <stop offset="1" stopColor="var(--color-brand-end)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="10" fill={`url(#${id})`} />
      <g fill="var(--color-on-brand)">
        <rect x="7" y="19" width="5" height="6" rx="2.5" opacity=".55" />
        <rect x="13.5" y="14" width="5" height="11" rx="2.5" opacity=".8" />
        <rect x="20" y="9" width="5" height="16" rx="2.5" />
      </g>
      <circle cx="22.5" cy="6.2" r="1.6" fill="var(--color-on-brand)" />
    </svg>
  )
}

/** The navigation icons are the shared set of the UI primitives (primitives/icons.ts). */
export { Icon, type IconName } from './primitives/Icon'
