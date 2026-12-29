/** What is said about the copy that can take the place of a data file that cannot be read (#322; mensagens.md §3,
 *  ligar-pasta.md §3, 3d). Pure: tested on its own. */
import { MONTH_SHORT } from '../api'
import type { CopyOffer } from '../engine/protocol'
import type { CopyProblem } from './folderStore'
import { hhmm } from './indicator'

/** «hoje às 09:12», «ontem às 18:20», «12 dez às 09:05», with the year when it is another one (voz.md). `at`: local time. */
export function copyWhen(at: string, now: number): string {
  const d = new Date(at), today = new Date(now)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  const day = d.toDateString() === today.toDateString() ? 'hoje' : d.toDateString() === yesterday.toDateString() ? 'ontem'
    : `${d.getDate()} ${MONTH_SHORT[d.getMonth()]}${d.getFullYear() === today.getFullYear() ? '' : ` ${d.getFullYear()}`}`
  return `${day} às ${hhmm(d)}`
}

/** The paragraphs of the screen: how many copies there are, which one opens and what may be missing, and where the
 *  damaged file goes. */
export function offerText({ copies, copy }: CopyOffer, now: number): string[] {
  const one = copies === 1
  if (!copy) {
    return [one ? 'Encontrámos 1 cópia de segurança nesta pasta, mas não a conseguimos abrir.'
      : `Encontrámos ${copies} cópias de segurança nesta pasta, mas não conseguimos abrir nenhuma.`]
  }
  const which = one ? 'É' : copy.skipped ? 'A mais recente que conseguimos abrir é' : 'A mais recente é'
  return [
    `Encontrámos ${one ? '1 cópia' : `${copies} cópias`} de segurança nesta pasta. ${which} de ${copyWhen(copy.at, now)} e pode não ter ${copy.skipped ? 'as tuas últimas alterações' : 'a tua última alteração'}.`,
    'Se a abrires, o ficheiro que não conseguimos ler fica guardado numa pasta chamada «danificados», dentro da pasta das cópias de segurança.',
  ]
}

export function problemText(problem: CopyProblem, stillOffered: boolean): string {
  switch (problem) {
    case 'changed': return `O ficheiro ou as cópias mudaram entretanto.${stillOffered ? ' Confirma a data da cópia e tenta outra vez.' : ''}`
    case 'locked': return 'Esta pasta está aberta noutra janela. Só uma janela pode guardar de cada vez.'
    case 'busy': return 'Não foi possível abrir a cópia. Fecha o ficheiro no Excel e tenta outra vez.'
    case 'disk_full': return 'Não foi possível abrir a cópia. O disco está cheio.'
    default: return 'Não foi possível abrir a cópia. Tenta outra vez.'
  }
}

export const openedText = (at: string, now: number) =>
  `Abrimos a cópia de segurança de ${copyWhen(at, now)}. Confirma se falta a tua última alteração.`
