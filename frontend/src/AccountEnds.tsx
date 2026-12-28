import type { MoveEnd } from './api'
import { endName } from './entriesData'

/** «Conta principal → Poupança», read out as «Conta principal para Poupança». */
export const Ends = ({ source, target }: { source: MoveEnd; target: MoveEnd }) => (
  <>{endName(source)} <span aria-hidden>→</span><span className="sr-only">para</span> {endName(target)}</>
)
