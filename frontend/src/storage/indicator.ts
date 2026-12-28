/** What the storage indicator shows for a folder state (ligar-pasta.md §7). Pure: tested on its own. */
import { notDownloaded, type FolderState } from './folderStore'

export type Tone = 'ok' | 'neutral' | 'warning' | 'error'
export type IconName = 'folder' | 'folder-check' | 'folder-key' | 'folder-x' | 'sync' | 'alert' | 'file-edit' | 'windows' | 'download' | 'eye' | 'copy'
export type Announce = 'polite' | 'alert' | 'none'

export type IndicatorView = {
  label: string
  tone: Tone
  icon: IconName
  announce: Announce
  /** popover title and detail */
  title: string
  detail?: string
}

const two = (n: number) => String(n).padStart(2, '0')
const hhmm = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`

/** "agora mesmo" → "há 3 min" → "às 14:05" (after 1 h) → "ontem às 18:20" → "a 12/12 às 09:05". */
export function whenLabel(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000)
  if (min < 1) return 'agora mesmo'
  if (min < 60) return `há ${min} min`
  const d = new Date(at), today = new Date(now)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return `às ${hhmm(d)}`
  if (d.toDateString() === yesterday.toDateString()) return `ontem às ${hhmm(d)}`
  return `a ${two(d.getDate())}/${two(d.getMonth() + 1)} às ${hhmm(d)}`
}
export const savedLabel = (at: number, now: number) => `Guardado ${whenLabel(at, now)}`

export const alteracoes = (n: number) => `${n} ${n === 1 ? 'alteração' : 'alterações'}`

/** A write that failed: why, when known, and that the change is still here (mensagens.md §3, write_failed). */
const keptDetail = (reason: string) =>
  `${reason === 'disk_full' ? 'O disco está cheio. ' : reason === 'busy' ? 'Fecha o ficheiro no Excel e tenta outra vez. ' : ''}As tuas alterações continuam aqui.`

export function indicatorView(s: FolderState, now: number): IndicatorView | null {
  switch (s.status) {
    case 'ready':
      if (s.save.state === 'saving') return { label: 'A guardar…', tone: 'neutral', icon: 'sync', announce: 'none', title: 'A guardar na pasta' }
      if (s.save.state === 'failed') {
        return {
          label: 'Erro ao guardar', tone: 'error', icon: 'alert', announce: 'alert', title: 'Não foi possível guardar.',
          detail: keptDetail(s.save.reason),
        }
      }
      return {
        label: s.save.state === 'saved' ? savedLabel(s.save.at, now) : 'Guardado', tone: 'ok', icon: 'folder-check', announce: 'polite',
        title: `Os teus dados estão na pasta «${s.name}»`,
      }
    case 'lost':
      return { label: 'Sem acesso à pasta', tone: 'error', icon: 'folder-x', announce: 'alert', title: `Sem acesso à pasta «${s.name}».`, detail: 'As alterações que ainda não foram guardadas continuam aqui.' }
    case 'external-change':
      return { label: 'Alterado fora da app', tone: 'warning', icon: 'file-edit', announce: 'polite', title: 'O ficheiro foi alterado noutro programa.', detail: s.failed
        ? `Não foi possível guardar. ${keptDetail(s.failed)}` : s.unsaved
        ? 'Para não perderes nada, a tua versão vai para uma cópia de segurança. Depois de usares a versão do ficheiro, «Desfazer» volta à tua.'
        : 'Para não perderes nada, vamos usar a versão do ficheiro.' }
    case 'locked-elsewhere':
      return { label: 'Aberto noutra janela', tone: 'warning', icon: 'windows', announce: 'polite', title: 'Esta pasta está aberta noutra janela.', detail: s.unsaved ? LOCKED_UNSAVED : 'Só uma janela pode guardar de cada vez.' }
    case 'read-only':
      return { label: 'Só leitura', tone: 'warning', icon: 'eye', announce: 'polite', title: 'Só leitura', detail: 'Podes ver e descarregar tudo, mas não fazer alterações.' }
    case 'limited':
      if (s.demo) return { label: 'Nada é guardado', tone: 'neutral', icon: 'folder', announce: 'none', title: 'Estás a ver dados de exemplo.', detail: 'Nada é guardado.' }
      // the browser could not keep a copy either (#294): what is not downloaded goes with this window
      if (s.copy === 'failed' && notDownloaded(s)) {
        const view = indicatorView({ ...s, copy: undefined }, now)!
        return { ...view, icon: 'alert', detail: NO_COPY }
      }
      // a new file from the setup, never downloaded (assistente.md §16 P7): until its first change
      if (s.dirty === 0 && s.fresh) {
        return {
          label: 'Modo limitado · ficheiro por descarregar', tone: s.leaving ? 'error' : 'warning', icon: 'download',
          announce: s.leaving ? 'alert' : 'polite', title: 'Ficheiro por descarregar', detail: ONLY_HERE,
        }
      }
      if (s.dirty === 0) return { label: 'Modo limitado · tudo descarregado', tone: 'neutral', icon: 'download', announce: 'polite', title: 'Modo limitado', detail: 'As próximas alterações ficam só neste navegador até descarregares o ficheiro.' }
      return {
        label: `Modo limitado · ${alteracoes(s.dirty)} por descarregar`, tone: s.leaving ? 'error' : 'warning', icon: 'download',
        announce: s.leaving ? 'alert' : 'polite', title: `Tens ${alteracoes(s.dirty)} por descarregar.`,
        detail: ONLY_HERE,
      }
    case 'no-folder':
      return { label: 'Sem pasta', tone: 'neutral', icon: 'folder', announce: 'polite', title: 'Sem pasta' }
    case 'needs-permission':
      return { label: 'Pasta por autorizar', tone: 'warning', icon: 'folder-key', announce: 'polite', title: `Continuar com «${s.name}»?` }
    default:
      return null
  }
}

/** Another window took the folder while a change made here was not in it yet (QA-D12). */
export const LOCKED_UNSAVED = 'As alterações que ainda não foram guardadas continuam aqui. Para as guardares, carrega em «Usar aqui».'

/** Limited mode, not downloaded (#294): a copy stays in this browser between visits, and it may delete it. */
export const ONLY_HERE = 'O que fizeste está só neste navegador, que o pode apagar sem avisar. Descarrega o ficheiro para não o perderes.'
/** …and when that copy could not be made. */
export const NO_COPY = 'Não conseguimos deixar uma cópia neste navegador. Descarrega o ficheiro antes de fechares esta janela, para não perderes nada.'

/** The indicator while the setup runs, before the file exists (assistente.md §3.3, §16 P7): folder mode
 *  («Ficheiro por criar») and limited mode («Modo limitado · ficheiro por criar»), both neutral. */
export function pendingView(s: FolderState): IndicatorView | null {
  if (s.status === 'empty') {
    return {
      label: 'Ficheiro por criar', tone: 'neutral', icon: 'folder', announce: 'none', title: 'Ficheiro por criar',
      detail: `A pasta «${s.name}» ainda não tem um ficheiro de dados. Só o criamos no último passo, quando carregares em «Criar ficheiro de dados».`,
    }
  }
  if (s.status === 'limited-pick' || s.status === 'unsupported') {
    return {
      label: 'Modo limitado · ficheiro por criar', tone: 'neutral', icon: 'download', announce: 'none', title: 'Ficheiro por criar',
      detail: 'Criamos o ficheiro de dados nesta janela, no último passo. Depois, descarrega-o para o guardares.',
    }
  }
  return null
}

const LIST = new Intl.ListFormat('pt-PT', { type: 'conjunction' })
/** «Ana», «Ana e Bruno», «Ana, Bruno e Carla». */
export const peopleText = (people: string[]) => LIST.format(people)

export const STORAGE_HINT = 'Estado da pasta. Carrega para ver os detalhes ou mudar de pasta.'

/** Changes that would be lost by leaving this folder: the last save failed (also when the file was then changed
 *  outside the app, or the folder taken by another window), or access to the folder was lost (what was not saved yet stays only in this window). */
export const hasUnsaved = (s: FolderState) => (s.status === 'ready' && s.save.state === 'failed') || s.status === 'lost'
  || ((s.status === 'external-change' || s.status === 'locked-elsewhere') && !!s.unsaved)

/** A change that is only in this window now: closing the tab would lose it, so the browser asks (QA-D14). Narrower
 *  than hasUnsaved when access is lost (only with a change pending), and a save under way counts too. */
export const onlyInWindow = (s: FolderState) => (s.status === 'ready' && (s.save.state === 'failed' || s.save.state === 'saving'))
  || ((s.status === 'lost' || s.status === 'external-change' || s.status === 'locked-elsewhere') && !!s.unsaved)
