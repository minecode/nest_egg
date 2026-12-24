/** One run of the setup (assistente.md §2): the answers, where the person is, and what is left of it after the
 *  file is created. Held by the folder gate (FolderGate.tsx), in memory only: going back to the entry screen or
 *  choosing another folder keeps it; reloading the page starts again. */
import { answersKey, initialAnswers, type Answers, type Step } from './model'
import type { FieldKey } from './validate'

export type SetupSession = {
  answers: Answers
  /** the answers it started with (for «did anything change?», beforeunload) */
  initial: Answers
  step: Step
  /** the furthest step reached: the step indicator links to these */
  reached: Step
  /** opened from «Alterar» in the review: the step offers «Voltar à revisão» */
  fromReview: boolean
  /** the wizard is on screen (false: back at the entry, answers kept) */
  active: boolean
  /** errors the engine found, by field, until that field changes (§4.7) */
  engineErrors: Record<FieldKey, { step: Step; message: string }>
  /** «Criar ficheiro de dados» is running: the wizard stays on screen until it answers */
  creating: boolean
  /** the file was created: the «Pronto» screen (§4.9) */
  done: { previousBackups: number } | null
}

export function newSession(folderName: string | null, today = new Date()): SetupSession {
  const answers = initialAnswers(folderName, today)
  return { answers, initial: answers, step: 1, reached: 1, fromReview: false, active: true, engineErrors: {}, creating: false, done: null }
}

/** Answers changed since the start, and not created yet: leaving the tab asks first (§2). */
export const hasAnswers = (s: SetupSession | null): boolean => !!s && !s.done && answersKey(s.answers) !== answersKey(s.initial)

/** Another (empty) folder: the household's name follows its name unless the person changed it (§2). It is the
 *  app's suggestion, not an answer: the start follows it too, so it never counts as something to lose. */
export function followFolder(s: SetupSession, folderName: string): SetupSession {
  if (s.done || s.answers.householdEdited || s.answers.household === folderName) return s
  return { ...s, answers: { ...s.answers, household: folderName }, initial: { ...s.initial, household: folderName } }
}

const itemIds = (items: { id: string }[]) => items.map((x) => x.id).sort().join()
const groupIds = (a: Answers) => itemIds(a.groups.flatMap((g) => [g, ...g.categories]))

/** New answers. An engine error goes when its field changes (`key`), and with every other one of its step when
 *  something is added to or removed from that step's list: it may be about the list itself («até 6 pessoas») or
 *  about an item that is no longer there, and nothing else would ever clear it. */
export function withAnswers(s: SetupSession, answers: Answers, key?: FieldKey): SetupSession {
  const stale = new Set<Step>()
  if (itemIds(s.answers.people) !== itemIds(answers.people)) stale.add(1).add(4)
  if (groupIds(s.answers) !== groupIds(answers)) stale.add(3)
  if (itemIds(s.answers.accounts) !== itemIds(answers.accounts)) stale.add(5)
  const kept = Object.entries(s.engineErrors).filter(([k, e]) => k !== key && !stale.has(e.step))
  return { ...s, answers, engineErrors: Object.fromEntries(kept) }
}
