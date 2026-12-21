# ADR-0009 — Só vencimento líquido: saem o IRS e os vencimentos brutos

**Estado:** Aceite (2026-12-20). Decisão do dono, registada na issue #225. É a simplificação S1 da ADR-0008. Substitui a decisão 45 do `painel.md` (um cartão de IRS por declaração) e a opção «vencimento bruto ou líquido» das decisões de 2026-12-16 do `glossario.md` e do `mensagens.md`.

> **Decisões do dono (2026-12-20)**: prevalecem sobre o resto deste documento.
> 1. A app ignora o IRS e os vencimentos brutos: todos os vencimentos são **líquidos**.
> 2. Num livro com fórmulas de bruto, gravar um mês escreve só o líquido desse mês. Não há aviso na interface sobre a ligação do bruto ao líquido. O separador «Situação IRS» e as fórmulas de IRS podem ficar no ficheiro, sem uso; tirá-los é opcional.
> 3. «Por completar» continua a contar os outros valores do recibo sem descrição.

## Contexto
Até aqui, cada livro tinha um modo de vencimento (`salary_mode` em `_app`):
- **bruto**: a app calculava o IRS retido e a Segurança Social com as tabelas oficiais (`irs.py`, `irs_situation.py`, `data/irs_tables.json`) e escrevia o líquido como fórmula do bruto;
- **líquido**: só o valor que cai na conta.

Havia também uma secção Receitas › IRS (situação familiar mês a mês e verificação dos recibos), as Definições › Tabelas de IRS e › Vencimento, e as colunas de bruto, IRS e Segurança Social em Vencimentos e no Resumo.

O modo bruto tinha três problemas:
- **Manutenção:** as regras e as tabelas de retenção mudam todos os anos, e às vezes a meio do ano. Mantê-las certas é trabalho contínuo, com risco real de números errados.
- **Só Portugal:** as regras são portuguesas. Para quem vive noutro país, a opção é inválida.
- **Âmbito:** a estimativa anual («IRS a receber / a pagar», `painel.md` §4.5) precisaria de deduções que a app não tem, como as do e-Fatura.

A ADR-0008 tirou a obrigação de o livro funcionar sozinho no Excel. Já não é preciso manter as fórmulas de bruto a funcionar no ficheiro.

## Decisão
1. **Escrever um vencimento** escreve sempre o líquido na célula «Vencimento líquido», com os outros valores do recibo no fim da fórmula (`=núcleo+SUM(valor+N("nota"),…)`), como fazia o modo líquido. «Recebido» mantém-se.
   - Num só mês, o valor escrito é o total do mês, com os outros valores do recibo dentro.
   - Em «Deste mês em diante» (decisão do dono de 2026-12-21), o valor escrito é o total do primeiro mês. O que sobra dele sem os outros valores desse mês é o vencimento de cada mês seguinte, e os outros valores que cada mês já tenha (um subsídio de férias em junho) **somam-se** a ele. Antes, o subsídio ficava dentro do valor escrito e a receita desse mês ficava abaixo da real.
2. **Num livro com bruto**, gravar um mês substitui a fórmula de bruto desse mês pelo valor líquido. Ficam como estão, sem uso:
   - as células de bruto, IRS, Segurança Social e duodécimos desse mês;
   - as fórmulas dos outros meses e das outras pessoas;
   - a tabela de IRS do separador e o separador «Situação IRS».

   O Total do mês continua a ser uma fórmula e soma o valor novo. O avaliador (ADR-0008) continua a calcular as fórmulas de líquido que já existam, por isso os meses que ninguém editou mostram o mesmo valor.
3. **Ler** continua a aceitar livros com as linhas de bruto e de IRS (sem `file_old_format`). O leitor reconhece essas linhas para as saltar e só guarda o líquido, o estado e os outros valores do recibo.
4. **Uma pessoa nova** recebe uma coluna vazia, só com «Recebido». Não leva as fórmulas de bruto para líquido nem as de IRS e Segurança Social que `people.py` escrevia.
5. **Definições antigas em `_app`** (`salary_mode`, `irs_profiles`, `irs_periods`) ficam no ficheiro como qualquer chave desconhecida: a app não as lê, não as escreve e não as apaga (regra da ADR-0007).
6. **O que sai:**
   - no motor: `irs.py`, `irs_situation.py`, `data/irs_tables.json`, o ramo bruto de `set_salary`, `parsing.split_irs_adjust` e `irs_adjust_formula`;
   - na API: as rotas `/api/irs/tables`, `/api/irs/simulate`, `/api/w/{id}/irs/situation`, `/irs/check`, `/irs/recalc`, `/irs/periods`, `/salary-mode`; o campo `salary_mode` do `meta`; os totais `gross_by_person`, `irs_withheld_by_person` e `social_security_by_person` do resumo; os campos de bruto e de IRS de cada recibo e o `irs_table` do detalhe das receitas; o código de erro `irs_table_missing`;
   - na interface: Receitas › IRS, Definições › Vencimento e › Tabelas de IRS, as colunas e os campos de bruto, IRS e Segurança Social em Vencimentos, no painel do recibo, no Resumo («Por pessoa e do bruto ao líquido» passa a «Por pessoa») e no diálogo do vencimento.
7. **Links antigos:** `#receitas/irs` abre Receitas › Resumo; `#definicoes/irs` e `#definicoes/vencimento` abrem Definições › Categorias (secção desconhecida → primeira secção).

O formato não muda: `TEMPLATE_VERSION` fica 1 e o script de migração não ganha nenhum passo.

## Consequências
- Menos código para manter: saem cerca de 850 linhas no motor e cerca de 1 000 no frontend, sem contar os testes, mais as tabelas anuais (`irs_tables.json`).
- Quem usava o modo bruto perde o cálculo do IRS, a verificação dos recibos e a vista «do bruto ao líquido». Passa a escrever o líquido do recibo. Os valores brutos que já estão no ficheiro não se perdem, mas a app deixa de os mostrar.
- Num livro com bruto, um mês editado deixa de seguir o bruto: se alguém mudar o bruto à mão no Excel, esse mês já não acompanha. É aceitável pela ADR-0008 (a edição à mão não é suportada).
- A categoria de outras receitas «Reembolso IRS» mantém-se: é um rendimento como outro qualquer, não um cálculo de IRS.
- Testes: `test_ops.test_net_salary_over_a_gross_month_writes_only_that_net_cell` (o livro sintético tem bruto em todos os meses), `test_ops.test_range_adds_each_months_own_extras_to_the_salary` e `test_ops.test_new_person_gets_no_gross_or_irs_formulas` guardam os pontos 1, 2 e 4.

## Alternativas consideradas
- **Manter o modo bruto como opção avançada:** continuaria a obrigar a atualizar as tabelas todos os anos e a testar as regras, para uma funcionalidade só portuguesa. Rejeitada pelo dono.
- **Apagar do ficheiro as linhas de bruto, a tabela de IRS e o separador «Situação IRS»:** limparia o livro, mas é uma alteração estrutural que mexe em todas as fórmulas do separador e exigiria uma `TEMPLATE_VERSION` nova. Fica para quando houver outra razão para mudar o formato (por exemplo a S5 da ADR-0008).
