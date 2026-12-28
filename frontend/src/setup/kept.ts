/** What the folder gate does with a session of the setup while it is not on screen (FolderGate.tsx). A module of its
 *  own, with no import that stays in the build: the gate is in the boot JS, and the rest of the setup is not (#351). */
import type { Answers } from './model'
import type { SetupSession } from './session'

/** The same answers, ignoring ids (for «did anything change?»). */
const answersKey = (a: Answers): string => JSON.stringify([
  a.household, a.people.map((p) => [p.name, p.net, p.netText]), a.year, a.month,
  a.groups.map((g) => [g.name, g.categories.map((c) => c.name)]), a.opening, a.openingText, a.accounts.map((x) => [x.name, x.type, x.balance, x.balanceText]),
])

/** Answers changed since the start, and not created yet: leaving the tab asks first (§2). */
export const hasAnswers = (s: SetupSession | null): boolean => !!s && !s.done && answersKey(s.answers) !== answersKey(s.initial)

/** Another (empty) folder: the household's name follows its name unless the person changed it (§2). It is the
 *  app's suggestion, not an answer: the start follows it too, so it never counts as something to lose. */
export function followFolder(s: SetupSession, folderName: string): SetupSession {
  if (s.done || s.answers.householdEdited || s.answers.household === folderName) return s
  return { ...s, answers: { ...s.answers, household: folderName }, initial: { ...s.initial, household: folderName } }
}
