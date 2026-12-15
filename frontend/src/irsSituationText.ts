import type { IrsSituation, Situacao } from './api'

const SHORT: Record<Situacao, string> = { nao_casado: 'Não casado', casado_dois_titulares: 'Casado 2 tit.', casado_unico_titular: 'Casado 1 tit.' }

/** Short label of a situation: "Casado 2 tit. · 1 dep. · T. I". */
export function situationShort(s: Pick<IrsSituation, 'situacao' | 'dependentes' | 'deficiencia'> & { table?: string }) {
  return `${SHORT[s.situacao]}${s.dependentes ? ` · ${s.dependentes} dep.` : ''}${s.deficiencia ? ' · def.' : ''}${s.table ? ` · T. ${s.table}` : ''}`
}

/** The situation of `person` in force in (year, month). */
export function situationAt(entries: IrsSituation[], person: string, year: number, month: number) {
  return entries.filter((e) => e.person === person && e.year * 12 + e.month <= year * 12 + month)
    .sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month)).at(-1) ?? null
}
