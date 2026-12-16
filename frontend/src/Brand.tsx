/** The mark: three rising coins inside a rounded square, in the accent colour. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="logo">
      <rect width="32" height="32" rx="9" fill="var(--accent)" />
      <g fill="var(--on-accent)">
        <rect x="7" y="19" width="5" height="6" rx="2.5" opacity=".55" />
        <rect x="13.5" y="14" width="5" height="11" rx="2.5" opacity=".8" />
        <rect x="20" y="9" width="5" height="16" rx="2.5" />
      </g>
      <circle cx="22.5" cy="6.2" r="1.6" fill="var(--on-accent)" />
    </svg>
  )
}

/** The navigation icons are the shared set of the UI primitives (primitives/icons.ts). */
export { Icon, type IconName } from './primitives/Icon'
