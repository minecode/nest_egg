// The emergency fund's texts (#182, fundo-emergencia.md §7), shared by its card, its dialog and their tests.

/** The texts of the fund (fundo-emergencia.md §7). */
export const FUND = {
  title: 'Fundo de emergência',
  empty: 'Ainda não tens um fundo de emergência.',
  emptyMore: 'Escolhe quanto queres ter de parte e onde está.',
  define: 'Definir fundo de emergência',
  edit: 'Editar fundo',
  reached: 'Meta atingida',
  /** after «Sem previsão» (NO_FORECAST, ADR-0006 decision 13) */
  noBasis: 'A meta em meses fica por calcular.',
  pickAnother: 'Escolhe outra para voltar a acompanhar a meta.',
  pickSource: 'Escolher onde está',
  dialogEdit: 'Editar fundo de emergência',
  dialogDesc: 'Uma reserva para imprevistos. O dinheiro fica onde está: a app só acompanha a meta.',
  dialogNoBasis: 'Ainda não há despesa prevista. A meta em meses fica por calcular.',
  saved: 'Fundo de emergência guardado.',
  removed: 'Fundo de emergência removido.',
} as const
export const MAX_MONTHS = 60
export const MONTHS_RANGE = `Escolhe um número de 1 a ${MAX_MONTHS}.`
/** The fund's account is gone, or is no longer a savings or investment account (its type changed bucket):
 *  either way it can no longer hold the fund (#182 review). */
export const missingText = (name: string) => `A conta «${name}» já não está disponível para o fundo.`
export const monthsTarget = (n: number) => `${n} ${n === 1 ? 'mês' : 'meses'} de despesa`

