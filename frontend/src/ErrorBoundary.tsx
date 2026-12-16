import { Component, type ErrorInfo, type ReactNode } from 'react'
import { ChunkLoadError } from './chunkError'

type Props = {
  children: ReactNode
  /** 'page': the rest of the app keeps working and "Recarregar" redraws the page;
   *  'root': the whole app failed and "Recarregar" reloads the browser tab. */
  scope?: 'page' | 'root'
  /** heading of the page-scope fallback (default: the page's) */
  title?: string
}

type State = { failed: boolean; chunk: ChunkLoadError | null }

/** Catches render errors. The fallback never shows the error message: it may contain values from
 *  the workbook (amounts, names), and toasts/screenshots get shared. The details go to the console. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, chunk: null }

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, chunk: error instanceof ChunkLoadError ? error : null }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Render error', error, info.componentStack)
  }

  // A chunk that failed to load is downloaded again («Recarregar» asks lazyNamed for a new import). If
  // it fails again right after that retry, the files may belong to a version that was replaced: reload
  // the tab to get the current one.
  private reload = () => {
    const { chunk } = this.state
    if (this.props.scope === 'root' || (chunk && chunk.failures > 1)) {
      window.location.reload()
      return
    }
    chunk?.retry()
    this.setState({ failed: false, chunk: null })
  }

  render() {
    if (!this.state.failed) return this.props.children
    const root = this.props.scope === 'root'
    return (
      <div className={root ? 'error-fallback root' : 'error-fallback card span-12'} role="alert">
        <h2>{root ? 'A aplicação encontrou um erro.' : this.props.title ?? 'Não foi possível mostrar esta página.'}</h2>
        <p className="hint">Ocorreu um erro inesperado ao desenhar o ecrã. Tenta recarregar; se voltar a acontecer, usa “Atualizar” para voltar a ler o ficheiro.</p>
        <button className="primary" onClick={this.reload}>Recarregar</button>
      </div>
    )
  }
}
