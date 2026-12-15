import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type SalaryMode } from './api'
import { qk } from './queryKeys'
import { ErrorText } from './ui'

const OPTIONS: { mode: SalaryMode; title: string; text: string }[] = [
  {
    mode: 'bruto',
    title: 'Vencimento bruto (com tabelas de IRS)',
    text: 'Indicas o vencimento base bruto e a situação familiar; a app calcula o IRS, a Segurança Social e o líquido com as tabelas de retenção, e verifica a retenção de cada recibo.',
  },
  {
    mode: 'liquido',
    title: 'Vencimento líquido (sem cálculo do IRS)',
    text: 'Indicas só o valor que cai na conta. A app não faz contas de IRS e esconde tudo o que é sobre IRS.',
  },
]

/** Definições › Vencimento: gross pay with IRS tables, or net pay only. Kept in the workbook;
 *  switching never rewrites payslips already recorded, so switching back restores everything. */
export function SalaryModeSettings({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const meta = useQuery({ queryKey: qk.meta(ws), queryFn: () => api.meta(ws) })
  const save = useMutation({
    mutationFn: (mode: SalaryMode) => api.setSalaryMode(ws, mode),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(r.salary_mode === 'liquido'
        ? 'Passaste a usar o vencimento líquido: as contas de IRS ficam escondidas.'
        : 'Passaste a usar o vencimento bruto, com as tabelas de IRS.')
    },
  })
  const current = save.isPending ? save.variables : meta.data?.salary_mode

  return (
    <section className="card span-12">
      <h2>Vencimento</h2>
      <fieldset className="choice-list" disabled={!meta.data || save.isPending}>
        <legend className="hint">Como queres registar os vencimentos do agregado?</legend>
        {OPTIONS.map((o) => (
          <label key={o.mode} className={`choice${current === o.mode ? ' on' : ''}`}>
            <input type="radio" name="salary-mode" value={o.mode} checked={current === o.mode}
              onChange={() => save.mutate(o.mode)} />
            <span>
              <b>{o.title}</b>
              <span className="hint">{o.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="hint">
        Podes mudar quando quiseres. Mudar não apaga nada: os vencimentos que já registaste ficam como estão e, se voltares ao bruto,
        os valores de IRS voltam a aparecer.
      </p>
      <ErrorText error={meta.error ?? save.error} />
    </section>
  )
}
