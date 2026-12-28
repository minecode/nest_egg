# ADR-0012 — Movimentos entre contas: um por linha, com origem e destino

**Estado:** Aceite (2026-12-28). Decisão do dono, registada na issue #334. Conclui a parte da DW-10 (#124) «uma só maneira de tirar dinheiro de uma conta». A ligação ao extrato é a issue #335 (ver «Extrato», abaixo).

## Contexto
A folha «Movimentos contas» guardava duas coisas de forma diferente:
- **reforços e rendimentos**, escritos numa grelha de 12 meses: um valor por conta e mês. Gravar um mês juntava numa só linha todas as linhas dessa conta e desse mês;
- **liquidações**, uma a uma, com quatro destinos (colunas «Liquidação» e «Ligado a»).

Um reforço vinha sempre da conta principal, não tinha nota, e dois reforços no mesmo mês tinham de ser somados à mão. Juntar linhas também impedia de registar o que vem num extrato, movimento a movimento.

## Decisão
1. **Um movimento tem uma origem e um destino** (`source` e `target`), cada um a conta principal, uma conta ou, só no destino, «fora das contas». Um **rendimento** só tem conta e pode ser negativo.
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

## Consequências
- A grelha de 12 meses passa a mostrar só totais. Escrever muitos valores seguidos fica mais lento; «Repetir nos meses seguintes» compensa o caso mais comum.
- A folha cresce mais depressa. Os `SUMIFS` leem até à linha 5000 (`accounts.MAX_ROWS`), e a app recusa um movimento que ficasse depois dela, em vez de o gravar sem contar.
- O nome interno das colunas («Reforço», «Liquidação») já não é o da interface («De», «Para», «Rendimento»). A correspondência está no topo de `accounts.py` e no README.

## Alternativas consideradas
- **Folha nova com colunas «De» e «Para»:** mais legível no ficheiro, mas exigia uma `TEMPLATE_VERSION` nova, um passo de migração e fórmulas novas no Sumário, sem ganho para quem usa a app.
- **Manter a grelha editável ao lado da lista:** um valor escrito na grelha teria de ser repartido por vários movimentos do mês. Rejeitada pelo dono.
