/**
 * Known, reported accessibility defects (baseline). Each entry names a defect in e2e/TEST_PLAN.md §6.
 * - A matching violation is reported as a test annotation, not hidden.
 * - A NEW violation fails the test.
 * - A listed violation that no longer occurs on a page where it is expected also fails the test, so
 *   the list is pruned when the fix lands (never grows silently).
 */
export type KnownA11y = { id: string; rule: string; target: RegExp; pages: RegExp }

export const KNOWN_A11Y: KnownA11y[] = [
  // sidebar group titles ("Dinheiro", "Ferramentas"): #74807a on #fafbf9 = 3.95:1 at 11px (needs 4.5:1)
  { id: 'QA-D1', rule: 'color-contrast', target: /^\.nav-group:nth-child\(\d\) > \.nav-title$/, pages: /.*/ },
]
