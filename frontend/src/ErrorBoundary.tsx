import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = {
  children: ReactNode
  /** 'page': the rest of the app keeps working and "Recarregar" redraws the page;
   *  'root': the whole app failed and "Recarregar" reloads the browser tab. */
  scope?: 'page' | 'root'
}

/** Catches render errors. The fallback never shows the error message: it may contain values from
 *  the workbook (amounts, names), and toasts/screenshots get shared. The details go to the console. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Render error', error, info.componentStack)
  }

  private reload = () => {
    if (this.props.scope === 'root') window.location.reload()
    else this.setState({ failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    const root = this.props.scope === 'root'
    return (
      <div className={root ? 'error-fallback root' : 'error-fallback card span-12'} role="alert">
        <h2>{root ? 'A aplicação encontrou um erro.' : 'Não foi possível mostrar esta página.'}</h2>
        <p className="hint">Ocorreu um erro inesperado ao desenhar o ecrã. Tenta recarregar; se voltar a acontecer, usa “Atualizar” para voltar a ler o ficheiro.</p>
        <button className="primary" onClick={this.reload}>Recarregar</button>
      </div>
    )
  }
}
