/**
 * Known, reported accessibility defects (baseline). Each entry names a defect in e2e/TEST_PLAN.md §6.
 * - A matching violation is reported as a test annotation, not hidden.
 * - A NEW violation fails the test.
 * - A listed violation that no longer occurs on a page where it is expected also fails the test, so
 *   the list is pruned when the fix lands (never grows silently).
 */
export type KnownA11y = { id: string; rule: string; target: RegExp; pages: RegExp }

// QA-D1 (sidebar group title contrast) was fixed in 7fb2451 and pruned from this list.
export const KNOWN_A11Y: KnownA11y[] = []
