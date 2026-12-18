import { MONTH_SHORT } from './api'
import { dayMonth } from './itemDates'
import { ymOf } from './period'

/** Texts of the page header (#193), kept apart from the component (fast refresh; unit tests). */
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

export const UNDO_NOTHING = 'Não há nada para desfazer.'

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

/** When the file was read, in voz.md's relative time: «às 14:05» (today), «ontem às 18:20», «a 12 dez». */
export function readWhen(at: Date, now: Date): { long: string; short: string } {
  if (sameDay(at, now)) return { long: `às ${hhmm(at)}`, short: hhmm(at) }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (sameDay(at, yesterday)) return { long: `ontem às ${hhmm(at)}`, short: `ontem às ${hhmm(at)}` }
  const day = `${at.getDate()} ${MONTH_SHORT[at.getMonth()]}`
  return { long: `a ${day}`, short: day }
}

/**
 * The header's freshness (painel.md §7.3, decisions 11 and 19): two ages, how far the records go and when
 * the app read the file. With dated expenses in the current month (#189), «Despesas até 12 dez» (the most
 * recent date up to today, `lastExpense`); without, the fallback «Despesas de {mês}». Limited mode: «Ficheiro aberto às …»
 * (long and short alike). The demo: «Dados de exemplo», neutral (owner, 2026-12-17).
 * Long form from 1700 px, short form below (CSS): «Dezembro · 14:05». «Despesas de fevereiro · 14:05» was
 * measured too: 7 px from the year at 1280 px on Receitas, under the 8 px wanted (#193 review). The long
 * text is always the accessible one.
 */
export function freshnessText({ today, readAt, openedAt, now, limited, demo = false, lastExpense = null }: {
  /** the engine's today (YYYY-MM-DD) */
  today: string; readAt: Date; openedAt: Date; now: Date; limited: boolean; demo?: boolean
  /** the most recent date of the current month's expenses (YYYY-MM-DD), null when none has a date */
  lastExpense?: string | null
}): { long: string; short: string } {
  if (demo) return { long: 'Dados de exemplo', short: 'Dados de exemplo' }
  if (limited) {
    const text = `Ficheiro aberto ${readWhen(openedAt, now).long}`
    return { long: text, short: text }
  }
  const { month } = ymOf(today)
  const w = readWhen(readAt, now)
  if (lastExpense) return { long: `Despesas até ${dayMonth(lastExpense)} · ficheiro lido ${w.long}`, short: `Até ${dayMonth(lastExpense)} · ${w.short}` }
  return { long: `Despesas de ${MONTHS[month - 1]} · ficheiro lido ${w.long}`, short: `${MONTHS[month - 1][0].toUpperCase()}${MONTHS[month - 1].slice(1)} · ${w.short}` }
}

