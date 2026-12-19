# Contas: acompanhar cada conta em separado (#212)

> **Arquivado (decisão do dono, 2026-12-19): substituído.** As contas passam a estar sempre ativas. Os livros sem a folha de contas são convertidos sozinhos na primeira abertura, com uma conta «Poupanças» e outra «Investimentos» que ficam com o histórico; depois a pessoa muda os nomes, acrescenta contas e faz passagens em Contas. Este fluxo de 3 passos fica só como registo do que se considerou (issue #212).

> Para: dono (decisões), frontend, backend, copywriter. Estado: **v3, aprovado pelo dono (2026-12-19)**, decisões no topo. Não mexe em `frontend/src` nem no backend.
> Maqueta: [ativar-contas.html](ativar-contas.html), autónoma (tokens e letra embutidos, sem rede).
> - Tem botões para claro/escuro e para as janelas 1280 × 650 e 1920 × 960; `?g=` mostra só um estado (`entrada`, `p1-uma`, `p1-quatro`, `p1-tipos`, `p1-validacao`, `p1-muitas`, `p2`, `p2-outra`, `p2-validacao`, `p2-soma`, `p3`, `a-preparar`, `toast`).
> - Cada moldura é a janela do browser no tamanho real.
> - Fonte: `src/ativar-contas.src.html`; gera-se com `python3 ../painel/src/build_cartao.py`.
>
> Base: issue #212; código lido: `Accounts.tsx` (`EnableAccounts`), `backend/app/accounts.py` (`enable_accounts`, `DEFAULT_TYPES`, `write_movements`, transferências), `savings_rule.py`, `autonomy.ts` (`reserveParts`, «Outras poupanças» da #209). Textos: `glossario.md` §4 e `mensagens.md`.
> **Valores e nomes sintéticos.**

> **Decisões do dono**, que prevalecem sobre o resto:
> 1. (2026-12-18) Não há nomes de contas de origem: a app pergunta as contas, começa com uma e oferece «Adicionar outra conta».
> 2. (2026-12-18) Tudo é **uma só ação**: um commit, um backup, um Desfazer.
> 3. (2026-12-19) A poupança automática passa a ser só um alerta; o passo «só no futuro» sai deste fluxo.
> 4. (2026-12-19) **Passos, não um só ecrã:** 1) contas (nome e tipo), 2) saldos de hoje, 3) confirmar.
> 5. (2026-12-19) **O tipo vem dos tipos de conta** (nome + «conta como»), não só Poupança/Investimento. As contas que contam como «Outra» não entram nos totais de poupanças nem de investimentos.
> 6. ~~(2026-12-19, opção a) Ninguém «fica com o resto»…~~ Substituída pela decisão 8.
> 7. (2026-12-19) Os saldos das outras contas entram como **passagens no mês atual**. As passagens antigas da poupança automática ficam gravadas como **reforços na conta que recebe o histórico**, sem passo extra.
>
> **Decisões finais do dono (2026-12-19)**: prevalecem sobre as anteriores e sobre o resto do documento.
> 8. **O passado e o resto, opção (i):** no passo 2, em Poupança e em Investimento, a pessoa escolhe a conta que recebe o histórico e **fica com o resto**; por omissão, a primeira conta desse tipo.
>    - Essa conta não tem campo de saldo: mostra «o resto», que é o total de hoje menos os saldos escritos nas outras.
>    - As outras recebem o saldo escrito, como passagem neste mês.
>    - **Não há** conta nem linha «Outras poupanças» / «Outros investimentos» neste fluxo.
>    - A conta escolhida recebe o saldo inicial das `Configurações`, os reforços e rendimentos antigos e as passagens antigas da poupança automática, como reforços.
>    - Os saldos escritos não podem passar do total do tipo.
> 9. **As contas cujo tipo conta como «Outra» começam a 0**, sem campo de saldo; o passo 3 di-lo.
> 10. **Não se criam tipos dentro do fluxo**; criam-se depois em Contas › Tipos.
> 11. **Tipo mais simples:** no passo 1 escolhe-se só o tipo; o «conta como» aparece como dica pequena ao lado, sem repetir nomes como «Conta poupança · Poupança».

## 1. Ponto de entrada
**Onde:** em Contas › Saldos, quando as contas ainda não estão ativas, a grelha mostra um só cartão com o estado vazio.
- O texto é o já aprovado em `mensagens.md`: «Acompanhar cada conta em separado?» e «Hoje vês um total para Poupança e outro para Investimento. Se quiseres, passas a ver o saldo de cada conta. Primeiro diz-nos que contas tens; os totais não mudam e podes desfazer.»
- Por baixo, os totais de hoje.
- Botão: «Escolher as minhas contas».
- A nota da Autonomia «Para ver cada conta à parte, ativa as contas em Contas.» liga para aqui.

## 2. O diálogo em três passos
**Moldura:** `Dialog` `lg` (45em) com **altura fixa**: 600 px a 1280 × 650 e 760 px a 1920 × 960 (o `Dialog` já limita a `100dvh − 40px`). O diálogo nunca desliza: só a zona da lista, quando não cabe.
- **Cabeçalho:** «Passo N de 3» com os três passos nomeados (Contas · Saldos de hoje · Confirmar). O passo atual tem `aria-current="step"` e os feitos têm um visto: nunca só cor.
- **Título fixo:** «Acompanhar cada conta em separado», com uma frase por passo.
- **Rodapé:** «Voltar» (a partir do passo 2) e uma nota à esquerda; «Cancelar» e «Continuar» à direita. No passo 3, «Acompanhar em separado».
- **Navegação:** «Voltar» guarda tudo o que foi escrito. Esc fecha; se já houver algo escrito, pergunta com `useConfirm`: «Fechar sem guardar as contas?», com o botão «Fechar sem guardar».
- **Primitivos:** `Dialog`, `Input`, `Select` (com `optgroup`), `NumberField`, `IconButton`, `Button`, e `role="alert"` para os resumos de erros. Não é preciso nenhum componente novo além do indicador de passos, que é simples: uma `ol` com estados.

### Passo 1: contas
- **Por cima:** os totais de hoje («Hoje: 18 300,00 € em poupanças · 24 900,00 € em investimentos»), da última linha real da `timeline`.
- **Cada conta:**
  - **Nome:** `Input`, obrigatório, até 40 caracteres.
  - **Tipo:** `Select`, com os tipos de conta. Ao lado, uma dica pequena (13 px, texto secundário): «conta como Poupança / Investimento / Outra».
  - Remover: `IconButton` com o nome «Remover da lista a conta {nome}». Não aparece com uma só conta.
  - Uma linha de mensagem sempre reservada: o erro do nome ou, nas contas que contam como «Outra», a dica «Não conta nas poupanças nem nos investimentos.».
- **Começa com uma conta**, com o nome em foco e o tipo «Conta poupança». «Adicionar outra conta» acrescenta uma no fim, com o tipo da anterior; a zona desliza até ela e o foco vai para o nome.
- **Quantas cabem:** 4 contas a 1280 × 650 e 6 a 1920 × 960. A partir daí, só a lista desliza. Não pagina: paginar campos em edição esconde erros.
- **Um tipo com dinheiro e sem contas** (por exemplo, investimentos sem nenhuma conta de investimento) é erro no passo 1: «Tens {X} em investimentos. Junta pelo menos uma conta de investimento.», porque alguém tem de receber o histórico e o resto (decisão 8). O mesmo vale para um tipo sem dinheiro hoje mas com meses anteriores ≠ 0.

### Passo 2: saldos de hoje (decisões 8 e 9)
- **Frase:** «Escolhe a conta que fica com o resto e escreve quanto tens hoje nas outras.»
- **Agrupado por «conta como»:** Poupanças («hoje 18 300,00 €»), Investimentos e Outras contas («começam a 0; não contam nas poupanças nem nos investimentos»).
- **Em Poupanças e em Investimentos, cada conta é uma linha de um `radiogroup`** «Que conta fica com o resto»:
  - **a escolhida** (por omissão a primeira) não tem campo. Mostra, só de leitura e com contorno tracejado, «4 200,00 € · o resto», que se atualiza ao escrever nas outras. A dica por baixo diz «Recebe o que já registaste em poupanças e a poupança automática.» (em investimentos, sem a poupança automática);
  - **as outras** têm um `NumberField` opcional (vazio = 0), que entra como passagem este mês;
  - **mudar a escolha** troca os papéis: a nova escolhida perde o campo (o valor escrito nela fica guardado, caso se volte atrás) e a anterior ganha um campo vazio.
- **Outras contas:** sem campo, com «começa a 0,00 €».
- **Erro do conjunto:** se os saldos escritos passarem do total, «o resto» fica negativo e a conta escolhida mostra o erro «Os saldos das outras contas passam do total de poupanças (18 300,00 €).»; por cima, «As contas de poupança somam mais do que tens hoje em poupanças (18 300,00 €).».

### Passo 3: confirmar
O resumo é a confirmação (a `voz.md` pede o impacto em números):
- **Tabela:** Conta · Tipo · Saldo hoje (a que fica com o resto, com o valor calculado; as «Outra» a 0,00 €).
- **Frases** (os nomes das contas entre «», para não depender do género):
  - «O que já registaste em poupanças fica em «Conta Poupança», com as 4 passagens da poupança automática (800,00 €) como reforços. O que já registaste em investimentos fica em «Corretora».»
  - «Este mês, 14 100,00 € passam de «Conta Poupança» para «Depósito a prazo».»
  - ««Conta conjunta» começa a 0,00 €: o saldo escreve-se depois, em Contas.»
  - «Os totais de cada mês não mudam. Podes desfazer logo a seguir.»

## 3. Validação, por passo
Os erros aparecem ao sair de cada campo e, todos, ao carregar em «Continuar».
- Nesse momento, o foco vai para o primeiro campo com erro e um resumo por cima diz «Corrige {N} campos para continuar.».
- Os campos com erro têm contorno de 2 px e ícone: nunca só cor.
- Não se avança com erros. «Voltar» funciona sempre.

| Passo | Regra | Mensagem |
|---|---|---|
| 1 | Nome vazio | «Escreve o nome da conta.» |
| 1 | Nome repetido (sem distinguir maiúsculas nem acentos, `normalize`) | «Já tens uma conta com este nome.» |
| 1 | Mais de 40 caracteres | «Usa no máximo 40 caracteres.» |
| 1 | Um tipo com dinheiro ou histórico sem nenhuma conta (no resumo) | «Tens {X} em investimentos. Junta pelo menos uma conta de investimento.» |
| 2 | Saldo negativo | «O saldo não pode ser negativo.» |
| 2 | Saldo inválido | «Escreve um valor, por exemplo 1 234,56.» |
| 2 | Saldos escritos acima do total do tipo | na conta que fica com o resto e no resumo (ver passo 2) |

## 4. Os tipos de conta
**Hoje** (Confirmado): o livro sem contas não tem a folha «Tipos de conta». É o `enable_accounts` que a cria, com `DEFAULT_TYPES`:
- «Investimento», que conta como Investimento;
- «Conta poupança», que conta como Poupança;
- «Conta à ordem», que conta como Outras contas.

**No fluxo:** o `Select` do passo 1 oferece **esses três tipos**, agrupados por «conta como» (Poupança, Investimento, Outra), e o motor cria-os como hoje. É o «Poupança e Investimento» de partida pedido, mais a «Conta à ordem» que já é criada.
- Depois de ativar, os tipos novos («Depósito a prazo», «PPR»…) criam-se em Contas › Tipos e aparecem no mesmo `Select` ao adicionar contas.
- Não se criam tipos dentro do fluxo (decisão 10).

«Outra» quer dizer a coluna «Outras contas» do Sumário: soma ao património e não entra nos totais de poupanças nem de investimentos (nem na Autonomia, que conta poupanças e investimentos).

## 5. Onde fica o passado (decisões 7 e 8)
O livro só sabe os **totais**: o saldo inicial (`Configurações` B2 para poupanças, C2 para investimentos), os reforços e rendimentos de cada mês no Sumário e, na poupança, as passagens automáticas, que estão no total mas em nenhuma coluna de reforço.
- **Tudo isto vai para a conta que fica com o resto**, uma por tipo. É o que `enable_accounts` já faz hoje com «Poupança» e «Trade Republic», agora com a conta escolhida.
- **As passagens automáticas antigas** (`savings_rule.transfers`) entram como reforços dessa conta de poupança, nos meses em que aconteceram. Assim, a conta vale o que o Sumário diz e a diferença da #209 deixa de existir para este livro.
- **As outras contas** começam com saldo inicial 0 e recebem, no mês atual, uma passagem da conta com o histórico, com o saldo escrito.
- **Risco conhecido:** o histórico por conta fica concentrado numa só. As outras contas «nascem» este mês, mesmo que existam há anos; corrige-se depois em Contas, se for preciso.
- **Coordenação:** a issue da poupança automática (que passa a alerta) não pode mudar a fórmula da regra antes de as passagens antigas estarem gravadas. Ou entra depois desta, ou grava-as ela.

## 6. Contas que contam como «Outra» (decisão 9)
Começam a 0: o Sumário não tinha a coluna «Outras contas» antes de ativar, e um saldo aqui seria dinheiro novo no património. O saldo escreve-se depois, em Contas. No passo 2 aparece «começa a 0,00 €» e no passo 3 diz-se o mesmo.

## 7. Uma ação, um Desfazer
**Pedido:** «Acompanhar em separado» faz um só pedido. O botão passa a «A preparar…» (aprovado em `mensagens.md`) e o diálogo não fecha até acabar.
- Erro: no topo do passo 3, «Não foi possível preparar as contas. O ficheiro ficou como estava.», sem perder nada.

**Sucesso:** o diálogo fecha, Contas › Saldos mostra as contas e aparece o toast «Já acompanhas {N} contas em separado.» com **Desfazer** (um backup, um Desfazer). Sai o «Contas ativadas · N fórmulas recalculadas».

**Para o backend** (contrato novo em `api.ts`, `apiCalls.ts` e no snapshot de paridade):
```
POST /api/w/{ws}/accounts/enable
{ "accounts": [
    { "name": "Conta Poupança",   "type": "Conta poupança", "keeps_rest": true,  "balance": null },
    { "name": "Depósito a prazo", "type": "Conta poupança", "keeps_rest": false, "balance": 14100.00 },
    { "name": "Corretora",        "type": "Investimento",   "keeps_rest": true,  "balance": null },
    { "name": "Conta conjunta",   "type": "Conta à ordem",  "keeps_rest": false, "balance": null } ] }
→ { "recalculated": n, "backup": "…", "accounts": 4, "movements": m }
```
- **Assinatura:** `enable_accounts(path, *, accounts)`. Saem os nomes de origem (`investment_accounts`, `savings_account`). `type` é um dos nomes de `DEFAULT_TYPES`.
- **Validação no motor** (`OpError` `validation`, com o índice e o campo, para a UI marcar a linha):
  - 1 a 50 contas, nomes aparados, com 1 a 40 caracteres e únicos por `normalize`;
  - por agregado Poupança e Investimento com contas: exatamente uma com `keeps_rest: true` e `balance: null`;
  - as outras têm `balance` `null` (= 0) ou um número finito ≥ 0 com duas casas;
  - contas «Outras contas»: `keeps_rest` falso e `balance` `null`;
  - a soma dos saldos de cada agregado ≤ o total do Sumário no mês de hoje;
  - um agregado com dinheiro ou histórico tem de ter pelo menos uma conta.
- **Num só `_commit_structural`** (não pode juntar-se a uma transação):
  1. criar as três folhas e os tipos, como hoje;
  2. criar as contas: a que fica com o resto, com o saldo inicial das `Configurações`; as outras com 0;
  3. migrar os movimentos antigos para a conta que fica com o resto (o que hoje vai para «Poupança» / «Trade Republic»);
  4. gravar as passagens automáticas antigas como reforços da conta de poupança que fica com o resto;
  5. no mês de hoje, uma passagem da conta com o resto para cada outra conta com saldo > 0 (o par saída `transferencia` + reforço, com `link`, e a nota «Ao acompanhar as contas em separado»).
- **Testes:**
  - o Sumário fica igual em todas as colunas e meses;
  - cada conta tem, no mês de hoje, o saldo pedido, e a do resto tem total − soma;
  - livro sem poupança automática e livro sem investimentos;
  - passagem na viragem de ano (31 dez e 1 jan);
  - Desfazer.
- **Fixture:** a `fixture_workbook.py` e os testes deixam de contar com «Trade Republic» e «Poupança».

## 8. Verificação feita
Script Playwright (`e2e/node_modules`) sobre a maqueta, nos dois temas e nos dois tamanhos:
- o diálogo cabe na janela com margens;
- o corpo nunca desliza e nada sai dele, nos três passos;
- só a lista desliza (passo 1 com mais de 4 contas a 1280 × 650 e de 6 a 1920 × 960; passo 2 quando os grupos não cabem);
- não há mensagens cortadas, pedidos de rede nem erros.

**Por validar:** o componente real com o teclado e o leitor de ecrã (passos, `aria-current`, grupos por tipo), e o `useConfirm` ao fechar com dados.

## 9. Decisões do dono
Todas tomadas (decisões 1–5 e 7–11). Não falta nenhuma para este fluxo.

## 10. Textos
| Onde | Texto | Estado |
|---|---|---|
| Entrada | «Acompanhar cada conta em separado?» · «Hoje vês um total para Poupança e outro para Investimento. Se quiseres, passas a ver o saldo de cada conta. Primeiro diz-nos que contas tens; os totais não mudam e podes desfazer.» · «Escolher as minhas contas» | aprovado |
| Entrada | «Poupanças hoje» · «Investimentos hoje» | novo |
| Cabeçalho | «Passo {N} de 3» · «Contas» · «Saldos de hoje» · «Confirmar» · «Acompanhar cada conta em separado» | novo |
| Passo 1 | «Escreve as contas que tens e escolhe o tipo de cada uma.» · «Hoje: {X} em poupanças · {Y} em investimentos» · «Nome» · «Nome da conta» · «Tipo» · «conta como {Poupança / Investimento / Outra}» · «Não conta nas poupanças nem nos investimentos.» · «Adicionar outra conta» · «Remover da lista a conta {nome}» · «{N} contas» · «Tens {X} em investimentos. Junta pelo menos uma conta de investimento.» | novo; «conta como» do glossário |
| Passo 2 | «Escolhe a conta que fica com o resto e escreve quanto tens hoje nas outras.» · «Poupanças» / «Investimentos» / «Outras contas» · «hoje {X}» · «começam a 0; não contam nas poupanças nem nos investimentos» · «fica com o resto» · «o resto» · «opcional» · «começa a 0,00 €» · «Recebe o que já registaste em poupanças e a poupança automática.» / «Recebe o que já registaste em investimentos.» · «os totais não mudam» | novo, **copywriter** |
| Passo 2, erro | «Os saldos das outras contas passam do total de poupanças ({X}).» · «As contas de poupança somam mais do que tens hoje em poupanças ({X}).» | novo, **copywriter** |
| Passo 3 | «Revê o que vai mudar no ficheiro.» · «Conta» · «Tipo» · «Saldo hoje» · «O que já registaste em poupanças fica em «{conta}», com as {N} passagens da poupança automática ({X}) como reforços.» · «O que já registaste em investimentos fica em «{conta}».» · «Este mês, {X} passam de «{conta}» para «{conta}».» · ««{conta}» começa a 0,00 €: o saldo escreve-se depois, em Contas.» · «Os totais de cada mês não mudam. Podes desfazer logo a seguir.» | novo, **copywriter** |
| Botões | «Voltar» · «Continuar» · «Cancelar» · «Acompanhar em separado» · «A preparar…» | «A preparar…» aprovado |
| Erros | «Corrige {N} campos para continuar.» · «Escreve o nome da conta.» · «Já tens uma conta com este nome.» · «Usa no máximo 40 caracteres.» · «O saldo não pode ser negativo.» · «Escreve um valor, por exemplo 1 234,56.» | novo |
| Fechar com dados | «Fechar sem guardar as contas?» · «Fechar sem guardar» | novo |
| Falha | «Não foi possível preparar as contas. O ficheiro ficou como estava.» | novo, **copywriter** |
| Sucesso | «Já acompanhas {N} contas em separado.» + «Desfazer» | novo, **copywriter** |
| No livro | nota das passagens «Ao acompanhar as contas em separado» | novo |
