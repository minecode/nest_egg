// The texts of the main account's opening balance (#311; mensagens.md, owner decision of 2026-12-28), shared by
// Contas, Definições › Contas, the dialog and their tests.
import type { MainOpening } from './api'
import { monthYear } from './setup/text'

export const MAIN = {
  name: 'Conta principal',
  what: 'O saldo dela é o Disponível.',
  /** «Saldo no início de dezembro de 2026» */
  field: (o: MainOpening) => `Saldo no início de ${monthYear(o.month, o.year)}`,
  change: 'Alterar saldo inicial',
  title: 'Saldo inicial da conta principal',
  effect: 'O Disponível e os totais de todos os meses sobem ou descem o mesmo. As outras contas, os vencimentos e as despesas ficam como estão.',
  hint: 'O que tinhas na conta antes do vencimento e das despesas desse mês. Se deixares vazio, fica 0,00 €.',
  saved: 'Saldo inicial da conta principal alterado',
  locked: 'Não dá para mudar este saldo na app, porque o ficheiro calcula-o de uma forma que a app não reconhece.',
} as const
