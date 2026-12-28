/** What a window that is gone left in this browser (#294, ADR-0011 §3): the screen that comes before any other, and
 *  what L1 says about the copies still here. Text: mensagens.md §5. */
import { useEffect, useState, type RefObject } from 'react'
import { ConfirmProvider } from '../primitives/Confirm'
import { useConfirm } from '../primitives/confirmContext'
import { Notice } from '../primitives/Feedback'
import type { FolderState, FolderStore } from './folderStore'
import { alteracoes, ONLY_HERE, whenLabel } from './indicator'
import type { CopyInfo } from './recovery'

type Recovering = Extract<FolderState, { status: 'recover' }>

const files = (n: number) => `${n} ${n === 1 ? 'ficheiro' : 'ficheiros'} por descarregar`
const deleteLabel = (c: CopyInfo) => (c.fresh ? 'Apagar este ficheiro' : c.changes === 1 ? 'Apagar esta alteração' : 'Apagar estas alterações')

function texts(c: CopyInfo, refused: string | null): { title: string; body: string } {
  if (c.downloadedAt != null) {
    return {
      title: 'Confirma que o ficheiro ficou guardado',
      body: `O navegador não confirma se a descarga terminou. Procura «${c.fileName}» nos teus ficheiros; se houver vários, é o mais recente. Se não o encontrares, descarrega outra vez. Quando confirmares, apagamos a cópia deste navegador.`,
    }
  }
  if (refused === 'file_newer_format') return { title: 'Este ficheiro precisa de uma versão mais recente da app', body: 'Recarrega a página para atualizar a app. Não apagámos nada.' }
  if (refused) {
    return {
      title: 'Não conseguimos abrir este ficheiro',
      body: 'A cópia neste navegador pode estar danificada ou num formato antigo. Não apagámos nada: podes descarregá-la ou abrir outro ficheiro.',
    }
  }
  return { title: c.fresh ? 'Tens um ficheiro novo por descarregar' : `Tens ${alteracoes(c.changes)} por descarregar`, body: ONLY_HERE }
}

const ASKED = 'Descarga pedida ao navegador.', ASKED_AGAIN = 'Descarga pedida outra vez.'
/** What only a screen reader is told. A new element each time: the same words twice are said twice. */
function Said({ text, n }: { text: string; n: number }) {
  return <span className="sr-only" aria-live="polite">{text && <span key={n}>{text}</span>}</span>
}

/** `engineFailed`: the app could not load (the screen says so below): the copy can still be downloaded. */
type RecoverProps = { state: Recovering; store: FolderStore; engineFailed: boolean; headingRef: RefObject<HTMLHeadingElement | null> }
export function Recover(props: RecoverProps) {
  return <ConfirmProvider><RecoverScreen {...props} /></ConfirmProvider>
}
function RecoverScreen({ state, store, engineFailed, headingRef }: RecoverProps) {
  const ask = useConfirm()
  const [now] = useState(() => Date.now())
  const { copies } = state
  // the one that could not be opened is the one to talk about
  const [at, setAt] = useState(() => Math.max(0, copies.findIndex((c) => c.id === state.shown)))
  const [downloads, setDownloads] = useState<{ id: string; n: number } | null>(null)
  const copy = copies[at % copies.length]
  // the others still to download, from the next one on: one just downloaded here is not counted, L1 has it
  const others = [...copies.slice(at % copies.length + 1), ...copies.slice(0, at % copies.length)].filter((c) => c.downloadedAt == null)
  const asked = downloads?.id === copy.id ? downloads.n : 0
  const refused = state.refused?.id === copy.id ? state.refused.code : null
  const downloaded = copy.downloadedAt != null
  const { title, body } = texts(copy, refused)
  const canGoOn = !refused && !engineFailed
  const reload = refused === 'file_newer_format' && !downloaded

  // each copy on screen announces itself (a download does not: the focus stays on its button)
  useEffect(() => { headingRef.current?.focus() }, [copy.id, headingRef])

  const remove = async () => {
    if (await ask({
      title: `${deleteLabel(copy)}?`, confirmLabel: deleteLabel(copy), tone: 'danger',
      body: copy.fresh ? 'Nunca o descarregaste. Se o apagares, perdes tudo o que tem e não podes voltar atrás.'
        : 'Perdes o que não descarregaste e não podes voltar atrás. Os ficheiros que já tens ficam como estão.',
    })) void store.discardCopy(copy.id)
  }

  return (
    <>
      <h1 ref={headingRef} tabIndex={-1}>{title}</h1>
      <p className="entry-file">«{copy.name}» · {copy.fresh && !copy.changes ? 'criado' : 'última alteração'} {whenLabel(copy.lastAt, now)}</p>
      <p>{body}</p>
      {state.error && <p className="entry-problem" role="alert">{state.error}</p>}
      <div className="entry-actions">
        {canGoOn && <button type="button" className="primary" onClick={() => void store.resume(copy.id)}>Continuar com este ficheiro</button>}
        {reload && <button type="button" className="primary" onClick={() => window.location.reload()}>Recarregar</button>}
        <button type="button" className={canGoOn || reload ? undefined : 'primary'}
          onClick={() => { store.downloadCopy(copy.id); setDownloads({ id: copy.id, n: asked + 1 }) }}>{downloaded ? 'Descarregar outra vez' : 'Descarregar ficheiro'}</button>
        <button type="button" className="link" onClick={() => void store.leaveRecover()}>Abrir outro ficheiro</button>
        {downloaded
          ? <button type="button" className="link" onClick={() => void store.discardCopy(copy.id)}>Já tenho o ficheiro</button>
          : <button type="button" className="link danger" onClick={() => void remove()}>{deleteLabel(copy)}</button>}
      </div>
      {canGoOn && copy.changes > 0 && <p className="entry-muted">Se continuares, já não podes desfazer o que fizeste antes.</p>}
      {others.length > 0 && (
        <p className="entry-muted entry-more">
          <span>Há mais {files(others.length)}.</span>
          <button type="button" className="link" onClick={() => setAt(copies.indexOf(others[0]))}>Ver o ficheiro seguinte</button>
        </p>
      )}
      <Said n={asked} text={asked === 0 ? '' : asked === 1 ? `${ASKED} ${title}.` : ASKED_AGAIN} />
    </>
  )
}

/** L1: changes still waiting (the person chose «Abrir outro ficheiro»), and the last file whose download nobody can
 *  confirm. Older downloaded ones show when this one goes. */
type KeptProps = { copies: CopyInfo[]; store: FolderStore; headingRef: RefObject<HTMLHeadingElement | null> }
export function KeptCopies(props: KeptProps) {
  return <ConfirmProvider><KeptList {...props} /></ConfirmProvider>
}
function KeptList({ copies, store, headingRef }: KeptProps) {
  const ask = useConfirm()
  const [now] = useState(() => Date.now())
  const [said, setSaid] = useState({ text: '', n: 0 })
  const say = (text: string) => setSaid(({ n }) => ({ text, n: n + 1 }))
  const waiting = copies.filter((c) => c.downloadedAt == null)
  const last = copies.filter((c) => c.downloadedAt != null).sort((a, b) => b.downloadedAt! - a.downloadedAt!)[0]
  const remove = async () => {
    if (await ask({
      title: `Apagar a cópia de «${last.name}»?`, body: 'Confirma primeiro que tens o ficheiro. Sem ele, perdes estes dados.',
      confirmLabel: 'Apagar a cópia', tone: 'danger',
    }) && await store.discardCopy(last.id)) {
      say('Cópia apagada.')
      headingRef.current?.focus()  // its button is gone
    }
  }
  return (
    <>
      {waiting.length > 0 && (
        <Notice tone="warning" action={<button type="button" onClick={() => store.showCopies()}>{waiting.length === 1 ? 'Voltar a este ficheiro' : 'Ver estes ficheiros'}</button>}>
          {waiting.length === 1 ? `Tens um ficheiro por descarregar: «${waiting[0].name}».` : `Tens ${files(waiting.length)}.`}
        </Notice>
      )}
      {last && (
        <Notice tone="info" role="status" action={<>
          <button type="button" onClick={() => { store.downloadCopy(last.id); say(ASKED) }}>Descarregar outra vez</button>
          <button type="button" className="link danger" onClick={() => void remove()}>Apagar a cópia</button>
        </>}>
          Descarregaste «{last.name}» {whenLabel(last.downloadedAt!, now)}. Não encontras o ficheiro?
        </Notice>
      )}
      <Said {...said} />
    </>
  )
}
