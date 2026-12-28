# ADR-0012 — Movimentos entre contas: um por linha, com origem e destino

**Estado:** Aceite (2026-12-28). Decisão do dono, registada na issue #334. Conclui a parte da DW-10 (#124) «uma só maneira de tirar dinheiro de uma conta». A ligação ao extrato é a issue #335 (ver «Extrato», abaixo).

## Contexto
A folha «Movimentos contas» guardava duas coisas de forma diferente:
- **reforços e rendimentos**, escritos numa grelha de 12 meses: um valor por conta e mês. Gravar um mês juntava numa só linha todas as linhas dessa conta e desse mês;
- **liquidações**, uma a uma, com quatro destinos (colunas «Liquidação» e «Ligado a»).

Um reforço vinha sempre da conta principal, não tinha nota, e dois reforços no mesmo mês tinham de ser somados à mão. Juntar linhas também impedia de registar o que vem num extrato, movimento a movimento.

## Decisão
1. **Um movimento tem uma origem e um destino** (`source` e `target`), cada um a conta principal, uma conta ou «fora das contas» (só no destino até à #344; ver abaixo). Um **rendimento** só tem conta e pode ser negativo.
2. **Cada movimento e cada rendimento é uma linha própria** (duas numa passagem entre duas contas, como antes). A app nunca junta nem soma linhas. O Sumário (`SUMIFS`) e os saldos já somavam todas as linhas, por isso nenhum total muda.
3. **O formato não muda:** as colunas, os rótulos de «Liquidação» e o texto de «Ligado a» são os mesmos. `TEMPLATE_VERSION` fica igual e a migração não ganha passos. `accounts.entries()` lê as linhas que já existem como movimentos:
   - uma linha com reforço e rendimento (da grelha antiga) aparece como dois registos; editar ou apagar um deixa o outro como estava;
   - um reforço negativo é dinheiro que voltou para a conta principal. Quando é editado, passa a ter o destino escrito, com o mesmo efeito nos totais;
   - metade de uma passagem cuja outra conta foi apagada continua a aparecer. Pode ser apagada; para a editar é preciso escolher uma conta que exista;
   - uma linha escrita à mão de uma forma que a app nunca usa (outro texto em «Liquidação», o valor na outra coluna ou com o outro sinal) só pode ser apagada: gravá-la outra vez mudava um total (`cell_not_editable`). Um mês fora de 1 a 12 não aparece, como até aqui;
   - a nota das passagens automáticas antigas (`savings_rule.NOTE`) não se muda, porque é por ela que a projeção as reconhece.
4. **Editar e apagar confirmam o conteúdo da linha:** o pedido leva tudo o que o ecrã mostrava (`expected`), incluindo a nota e a receita ligada. Se a linha já não o tiver, a resposta é `conflict` e nada é escrito. Resolve a parte das contas da #106.
5. **Repetir** (`until_month`) escreve uma linha em cada mês, dentro do mesmo ano, num só commit: um save, uma cópia de segurança e um Desfazer.
6. **Um ano ainda por vir** é criado pelo primeiro movimento (ADR-0010). Um ano que o ficheiro não pode ter, ou um mês sem linha no Sumário, é recusado: antes, o valor saía da conta e não chegava a nenhum total.
7. **Saem da API** `movements/batch` e `liquidations`. O motor e a interface são publicados juntos, por isso não é preciso manter as rotas antigas.

## Extrato (#335, 2026-12-28)
- O extrato é sempre da conta principal. Um débito pode ir para uma conta e um crédito pode vir de uma: cada um é uma linha de «Movimentos contas», com a nota «dd/mm descrição», no mesmo commit das despesas e das receitas (`accounts.add_main_moves`).
- **O dia na nota é o que identifica o movimento** na leitura seguinte (`statement._move_score`). Sem dia, a correspondência é só uma sugestão (confiança baixa); guardá-la em «Editar» acrescenta o dia.
- Um movimento ligado a uma receita («Já o registei como receita») fica de fora: o crédito é essa receita.
- Um crédito também pode ser o vencimento de uma pessoa (`set_salary`: o total do mês passa a ser o do crédito, e fica como recebido). Um vencimento por receber que seja detetado vem escolhido, mas só é gravado com o resto: **ler um extrato nunca escreve**. O ficheiro não guarda o dia em que um vencimento foi recebido; por isso, um crédito dos primeiros 7 dias do mês que também sirva para o mês anterior vem preenchido mas não selecionado, para nunca marcar dois vencimentos com o mesmo dinheiro.

## Extrato de qualquer conta (#344, 2026-12-28)
Decisão do dono: ao importar, a pessoa diz de que conta é o extrato. A leitura e a gravação recebem `account` (nulo = conta principal).
- **«Fora das contas» também é origem.** O dinheiro que entra numa conta e não vem de outra é o inverso de um levantamento: Rendimento +x com «Levantamento» e «← Fora das contas» em «Ligado a» (`accounts.FROM_OUTSIDE`). O Sumário não muda de fórmulas, o Disponível não mexe e não há `TEMPLATE_VERSION` nova. Um «Levantamento» positivo sem esse texto continua a ser uma linha escrita à mão, que a app só apaga. De fora para a conta principal é uma receita, por isso é recusado.
- **Por omissão, um movimento do extrato de outra conta é com fora das contas.** Pode ser com a conta principal, com outra conta ou, num crédito, um rendimento. Um vencimento só existe no extrato da conta principal.
- **Uma compra paga por outra conta** pode ter categoria. As despesas contam no saldo da conta principal, por isso grava-se a despesa e o mesmo valor dessa conta para a principal, com o mesmo dia e texto, num só commit. É assim que a leitura as volta a juntar (`statement._paid_from_accounts`). Não há ligação escrita entre as duas linhas: apagar a despesa em Despesas não apaga o movimento em Contas.
- **A mesma transferência está em dois extratos,** às vezes com dias diferentes. Até 3 dias (`BANK_DAYS`), a correspondência é provável e pode ser recusada com «Não é este movimento». Se o texto também for igual, só é a mesma quando esse dia está neste extrato sem movimento próprio; de outra forma pode ser uma transferência igual do extrato anterior, e a linha só avisa. «Editar» mantém o dia da linha, porque é por ele que o outro extrato a encontra.
- **O mesmo dinheiro pode já estar registado de outra forma:** como «fora das contas» na outra conta (a escolha por omissão do extrato dela), ou como despesa ou receita sem categoria na conta principal. A linha avisa (`already`) e nunca é escolhida por «Selecionar todos», porque juntá-la contava o dinheiro duas vezes. No primeiro caso, «É o mesmo movimento» põe esta conta no lugar de «fora das contas», sem criar outra linha.
- **Uma despesa que outra conta pagou** não explica débitos da conta principal (soma ou valor próximo) e só existe num dia. Uma compra com o mesmo dia e valor de uma transferência não fica com a linha dela, quando há outro movimento que fala de uma transferência.

## Consequências
- A grelha de 12 meses passa a mostrar só totais. Escrever muitos valores seguidos fica mais lento; «Repetir nos meses seguintes» compensa o caso mais comum.
- A folha cresce mais depressa. Os `SUMIFS` leem até à linha 5000 (`accounts.MAX_ROWS`), e a app recusa um movimento que ficasse depois dela, em vez de o gravar sem contar.
- O nome interno das colunas («Reforço», «Liquidação») já não é o da interface («De», «Para», «Rendimento»). A correspondência está no topo de `accounts.py` e no README.

## Receita que era outra coisa (#348, 2026-12-28)
Decisão do dono: uma receita já registada pode passar a ser um movimento entre contas ou o vencimento de uma pessoa (`engine.Workbook.convert_other_income`).
- **Num só commit,** a receita sai de «Outras receitas» e entra o que a #335 já grava a partir do extrato: a linha em `Movimentos contas`, com o mesmo dia e texto, ou o vencimento do mês, recebido. Não há formato novo. O saldo da conta principal não muda no primeiro caso, e o mesmo extrato volta a reconhecer o movimento.
- **Uma receita negativa** é dinheiro que saiu: o movimento vai da conta principal para a conta. Nunca é um vencimento.
- **O vencimento fica como recebido** se o dia do dinheiro já chegou (o vencimento de dezembro pode ser pago a 30 de novembro). Sem dia, conta o mês da receita: se ainda não chegou, o vencimento fica por receber.
- **Uma receita a que um movimento já se refere** («Já o registei como receita») é recusada, porque a conta desceria duas vezes. A ligação é um texto, que não muda quando a receita é editada, por isso compara-se o mês e o valor (`accounts.has_income_link`): com duas receitas iguais no mês, ambas são recusadas. Se já nenhuma tem esse mês e valor, é a que mantém o texto e um dos dois. Uma receita a que mudaram tudo já não se reconhece.

## Alternativas consideradas
- **Folha nova com colunas «De» e «Para»:** mais legível no ficheiro, mas exigia uma `TEMPLATE_VERSION` nova, um passo de migração e fórmulas novas no Sumário, sem ganho para quem usa a app.
- **Manter a grelha editável ao lado da lista:** um valor escrito na grelha teria de ser repartido por vários movimentos do mês. Rejeitada pelo dono.
