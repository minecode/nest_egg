# ADR-0006 — Datas nas despesas e receitas, fundo de emergência e vista de crise

**Estado:** Aceite (2026-12-18). Issues #189 (IDEA-7), #182 (IDEA-3), #181 (IDEA-2).

> Nota (ADR-0008, 2026-12-20): o livro deixa de ter de funcionar sozinho no Excel. A opção A mantém-se, porque a app lê a data da nota; a linha «Excel/Sheets sozinho» da tabela de opções deixa de pesar na escolha.

> **Decisões do dono (2026-12-18)**: prevalecem sobre o resto deste documento.
> 1. O prefixo «dd/mm » fica visível nas notas no Excel. Sim.
> 2. As notas antigas que já começam por «dd/mm» passam a ser lidas como data, sem migração. Sim.
> 3. Ao mover um item para um mês fora da janela da data, a data é limpa e a app avisa. Sim.
> 4. Ao adicionar, a data fica **sempre vazia** por omissão (também no mês atual).
> 5. **A base das contas de meses é a despesa prevista do Sumário** (`despesa_total_prevista_mensal` / a previsão do mês), e o mês habitual (média dos 12 meses anteriores) só quando falta a previsão. Vale para a Autonomia, a vista de crise, o fundo de emergência, a comparação do cartão Despesas mensais («previsto» passa a querer dizer sempre a despesa prevista) e a previsão do Disponível no fim do mês. O mês habitual fica nas categorias (acima/abaixo, coluna «Habitual» do painel do mês, painel da categoria), como plano B e na variação do intervalo da Autonomia. Isto substitui a recomendação «mês habitual» das decisões 2 e 3 abaixo. Antes de implementar, confirmar se a previsão do Sumário inclui as extraordinárias, e ajustar a comparação do cartão (regulares ou total) em conformidade.
> 6. Um só fundo de emergência, em `_app`, invisível no Excel. Sim.
> 7. Na vista de crise, cada origem conta sozinha. Sim.
>
> **Decisões do dono (2026-12-18, na implementação da #181)**:
> 8. **Que despesa prevista.** A previsão do Sumário inclui as extraordinárias, mas num mês com despesas registadas a coluna repete o total registado. Usa-se a previsão do mês atual enquanto ainda for previsão; depois, a do primeiro mês seguinte que o Sumário ainda prevê (até 12 meses); sem nenhuma, o mês habitual (`autonomy.ts` `forecastExpense` / `expenseBasis`).
> 9. **O cartão Despesas mensais compara o TOTAL do mês** com a despesa prevista («Total face ao previsto de X»), porque esta inclui as extraordinárias; sem previsão, as regulares com o mês habitual («… face ao mês habitual de X», «… do habitual»). A previsão do Disponível no fim do mês usa o mesmo par.
> 10. **Na vista de crise os meses têm uma casa decimal** (abaixo de 1: «menos de 1 mês»; a data sai dos meses exatos), para as linhas somarem ao total; o cartão da Visão geral fica em meses inteiros. Substitui os `⌊…⌋` da decisão 3.
> 11. **A evolução dos 12 meses** divide o dinheiro de cada mês pela base de hoje (o Sumário já não guarda a previsão dos meses passados).
> 12. **Na página Autonomia, o fundo de emergência (#182) fica no lugar do gráfico**; o designer mostra a disposição antes de implementar.
> 13. **Só a despesa prevista; o mês habitual deixa de existir** (2026-12-18, #211). Sem previsão, a Autonomia, a vista de crise, o cartão Despesas mensais, a previsão do Disponível e o fundo de emergência mostram «Sem previsão» (sem outra estimativa). As categorias têm a sua previsão com a regra do Sumário (média dos 12 meses anteriores, zeros e extraordinárias incluídos). O intervalo da Autonomia continua a vir da variação do histórico. Substitui o «mês habitual como plano B» das decisões 5 e 8. Na #182, a meta em meses sem previsão fica «por calcular»; a forma guardada é a do bloco acima (`value` nos dois tipos; origens `available` / `savings` / `investments` / `account`), meses de 1 a 60.
>
> **Decisão do dono (2026-12-29, #366)**:
> 14. **A despesa prevista não acaba com o ficheiro.** O ano novo só é escrito no primeiro registo e a app nunca diz que falta (ADR-0010). Por isso, quando já não há no ficheiro um mês por prever, usa-se a previsão do mês a seguir ao último do ficheiro, com a regra do Sumário: a média dos 12 meses anteriores, zeros e extraordinárias incluídos. Os meses antes da primeira despesa do ficheiro não contam, porque um livro começado em dezembro tem os outros meses do ano a 0. Continua «Sem previsão» quando não há despesas ou o ficheiro acabou antes do ano passado. Altera o «sem outra estimativa» da decisão 13 (`autonomy.ts` `afterTheFile`).
>
> **Decisão do dono (2026-12-29, #371; fecha também a #367 e a #368)**:
> 15. **Uma só regra para a despesa prevista, calculada no motor** (`backend/app/forecast.py`). A previsão de um mês continua a ser a média dos 12 meses anteriores, com as extraordinárias, mas um mês que ainda não aconteceu deixa de contar como um mês sem despesas. Antes, num livro com 1 000 € certos por mês, o ano novo era previsto a cerca de 60 % no início de janeiro.
>     - Um mês fechado conta com o que foi registado, ou com a sua própria previsão se não tiver nada registado.
>     - O mês atual e os que faltam contam pelo menos com a sua previsão, também depois das primeiras despesas.
>     - Os meses antes da primeira despesa do ficheiro não contam. Sem despesas não há previsão.
>     - **Quem usa:** o Sumário que a app mostra e grava (`workbook_calc.AppCalc`), só do mês atual para a frente, e `/analytics`, campo `forecast` (total e categorias de cada mês, até 12 meses depois do fim do ficheiro). As páginas leem o `forecast`; a Visão geral › Ano lê a coluna do Sumário, com a mesma regra. «Comparar períodos» só a usa no mês atual: nos meses que faltam continua a contar o que está registado.
>     - **Saldos dos meses que faltam:** contam pelo menos com a previsão, também num mês futuro que já tem uma despesa registada (a fórmula contava só essa despesa). O Disponível, o Património e os objetivos seguem estes saldos.
>     - **O que não mexe:** os meses fechados e o Disponível de hoje são os das fórmulas, para não alterar um saldo já conferido com o banco. Uma previsão escrita à mão no Sumário fica como está: conta no saldo desse mês e na Visão geral › Ano, mas não na média nem nas outras páginas.
>     - **Limite conhecido (já era assim):** o Disponível de um mês sem despesas desconta a sua previsão, e a partir da primeira despesa desconta só o que está registado. Por isso, depois dela, o que falta gastar no mês atual não é descontado nos saldos dos meses seguintes, tal como as receitas do mês por receber não são somadas.
>     - **Os ficheiros não são convertidos.** As fórmulas da despesa prevista e do balanço ficam nas células, e a app grava ao lado os valores da sua regra; o Excel, se recalcular, pode mostrar outros números (ADR-0008).
>     - **Fórmulas dos livros e anos novos:** um ano novo faz a média dos 12 meses anteriores, e não dos 11 que dezembro do primeiro ano tinha (#367); num livro começado a meio do ano, a média começa no mês do início (#368).
>     - Altera a decisão 8 (a base é sempre a previsão do mês atual, com ou sem despesas registadas; só no primeiro mês de uso é a do mês seguinte), a regra das categorias da decisão 13 («zeros incluídos») e a forma da 14 (`afterTheFile` saiu: o motor já prevê os meses a seguir ao ficheiro).

## Contexto
- Uma despesa é um termo da fórmula da célula do mês: `=SUM(12,30+N("nota"))` (`workbook_ops._item`, `_write_items`, `parsing.formula_items`). Não tem identificador estável: é identificada por (folha, categoria, mês, índice) e protegida pelo `expected` (valor atual).
- A importação de extratos **já escreve** a data como prefixo «dd/mm» da nota, nas despesas e nas receitas (`statement.note_for` → `"05/12 descrição"`; nas receitas `"[Categoria] 05/12 descrição"` via `join_income_note`). A reconciliação já lê esse prefixo (`statement.py`, `ddmm`). Ou seja, há uma convenção de facto, mas não estruturada: a API devolve-a dentro de `note`.
- Os objetivos vivem na folha visível `Objetivos` (Nome, Valor, Data, Métrica, Nota, Criado em), com data alvo obrigatória e métricas só por agregado (`GOAL_METRICS`). As definições que pertencem aos dados vivem na folha oculta `_app` (JSON por chave, chaves desconhecidas preservadas).
- O cartão Autonomia (Visão geral › Geral) calcula no frontend (`frontend/src/autonomy.ts`): `usualMonth` = média das despesas regulares dos meses [hoje − 12, hoje − 1]; `reserveParts` = Disponível + contas de Poupança e Investimento por tipo, saldo à data de hoje, a partir de `/timeline` e `/accounts`; `/analytics` dá as despesas por mês. Não usa `despesa_total_prevista_mensal` do Sumário.

## Decisão 1 — #189: a data vive na nota, como prefixo «dd/mm» estruturado

### Opções
| | A. Prefixo «dd/mm» na nota (formalizar o que a importação já faz) | B. Segundo `N("…")` no termo (`30+N("nota")+N("@05/12")`) | C. Folha lateral oculta (`_datas`: folha, linha, coluna, índice → data) | D. Livro-razão (folha de movimentos, células do mês = `SUMIFS`) |
|---|---|---|---|---|
| Excel/Sheets sozinho | Igual a hoje; a data aparece na barra de fórmulas, como já acontece nos importados | Igual; mais ruído na fórmula | Invisível; datas perdem-se em qualquer edição manual | Muda o modelo do livro; perde a convenção «escrevo `=SUM(…)` à mão» |
| Livros antigos | Sem data = sem prefixo. Notas importadas antes passam a ter data sem migração | Sem data = sem marcador; as importadas antigas ficam sem data (ou migração) | Sem entradas | Migração obrigatória |
| Escrita cirúrgica, recálculo, `_check_xml` | Nada muda: `N("texto")` = 0, só muda o texto | Idem; `formula_items` passa a separar marcadores | Escreve duas folhas por ação; mesma transação | Reescrita estrutural grande |
| Desfazer, mover, editar nota, apagar | Viaja com o termo: um commit, um Desfazer; apagar leva a data | Idem | Chave posicional: inserir/apagar um termo, mover linhas (`_commit_structural`) ou editar no Excel desalinha índices em silêncio | Robusto, mas é outro produto |
| Leitor e Pyodide | Uma função pura em `parsing.py` (regex); stdlib | Idem | Leitura extra e reconciliação de chaves | Leitor novo |
| Importação | Já produz o formato | Muda o formato | Muda | Muda |
| Viragem de ano | Ano inferido da folha, com ajuste ±1 (ver abaixo) | Idem, ou ISO completo | Pode guardar ISO completo | ISO completo |

C é rejeitada: sem identificador estável por termo, a correspondência posição → data parte-se com edições no Excel, e o livro deixa de ser a fonte de verdade legível. D é a evolução certa se um dia houver movimentos com mais atributos; está fora do âmbito. B só ganha ao A por eliminar a ambiguidade de notas manuais que começam por números, e paga com uma segunda convenção e com as notas importadas antigas sem data.

### Decisão
**Opção A.** Formato canónico do texto de `N("…")`:
- despesa: `dd/mm descrição` (ou só `dd/mm`);
- receita: `[Categoria] dd/mm descrição`.

Regras:
- **Parsing único** em `parsing.py`: `split_item_note(note, sheet_year, column_month) -> (category, date | None, description)` e o inverso `join_item_note(...)`. `split_income_note`/`join_income_note` passam a usá-la. O `statement.py` deixa de ter regex próprio para «dd/mm».
- Aceita `d/m` e `dd/mm` seguidos de espaço ou fim. **O ano** é o da folha; se o mês da data estiver a ±1 mês da coluna através da viragem (data 12 numa coluna de janeiro → ano − 1; data 1 numa coluna de dezembro → ano + 1). Se a data for impossível ou estiver a mais de 1 mês da coluna, **não é data**: fica na descrição, sem erro.
- **Escrita**: as rotas de despesa e de «Outras receitas» (`/expenses`, `/expenses/item`, `/expenses/batch`, `/income/other`, `/income/other/item`, notas em lote) aceitam `date: "YYYY-MM-DD" | null` separado de `note`; o motor valida a janela (mês da coluna ± 1, `OpError` `validation`) e junta. Editar só a nota mantém a data; `date: ""` limpa-a.
- **Mover** entre meses: mantém a data se cair na janela do destino; senão limpa-a e a resposta diz `date_cleared: true`, para a UI avisar (decisão 3 do dono).
- **API de leitura**: cada item em `/expenses/{year}` e em `/income/{year}` (`_other_items`) ganha `date` (ISO ou `null`), e `note`/`description` passam a vir **sem** o prefixo. Mudança de contrato na paridade (`api.ts`, `apiCalls.ts`). `/analytics` não muda (agregados mensais). «Últimas despesas» e «despesas até dia X» calculam-se no frontend a partir de `/expenses/{year}` do ano corrente (e do anterior em janeiro); os itens sem data contam-se à parte («sem data»), nunca como dia 1. Um endpoint `/movements` só se o custo de carregar o ano se notar.
- **Importação**: continua a produzir o mesmo texto, agora via `join_item_note`; passa a data também a `set_*_notes`.
- **Privacidade**: logs só com chaves e tipos; nunca nota nem data.

### Comportamento visível para o dono
- Despesas e receitas adicionadas à mão com data passam a mostrar «05/12 » no início da nota na barra de fórmulas do Excel (os importados já o fazem).
- Notas antigas que comecem por «dd/mm» passam a ser lidas como data e a UI deixa de mostrar o prefixo na descrição (retroativo, sem migração nem escrita).
- Uma nota manual como «3/4 do jantar» numa coluna de março ou abril seria lida como data. Risco aceite: raro, e visível na UI, onde se corrige.

## Decisão 2 — #182: o fundo de emergência vive em `_app`

### Opções
- **Folha `Objetivos`:** visível no Excel, mas o modelo não encaixa: exige data alvo (o fundo não tem), `Valor` estático (a meta em meses muda com a despesa) e métricas só por agregado. Seriam precisas colunas novas e um tipo de linha especial que `read_goals` hoje ignora ou interpreta mal.
- **`_app`, chave `emergency_fund`:** é uma definição, não um dado contabilístico; viaja com o ficheiro, os backups e o Desfazer; preservação de chaves desconhecidas já existe. Fica invisível no Excel, o que é aceitável porque o valor alvo em meses só existe calculado.

### Decisão
**`_app`**, um só fundo:
```json
{"target": {"kind": "amount", "value": 9000} | {"kind": "months", "value": 6},
 "source": {"kind": "available"} | {"kind": "savings"} | {"kind": "investments"} | {"kind": "account", "name": "…"}}
```
- `app_settings.KEYS` ganha `emergency_fund`, com `_clean` a validar a forma (valores finitos e positivos, meses inteiros entre 1 e 60, `kind` conhecidos); inválido → `null`, sem erro.
- Rotas `GET`/`PUT`/`DELETE /api/w/{ws_id}/emergency-fund`, cada uma um commit. Mudar o nome a uma conta (`engine.update_account`) atualiza `source.name` na mesma transação, como já faz com as cores; apagar a conta deixa o fundo com a origem em falta («escolhe outra origem»).
- **A despesa mensal de referência é o «mês habitual» do Autonomia** (`autonomy.usualMonth`), não `despesa_total_prevista_mensal` do Sumário. Assim, «6 meses» no fundo, na vista de crise e no cartão Autonomia são o mesmo número. O texto das issues #181/#182 deve ser corrigido.
- **Progresso** (frontend, em `autonomy.ts`): `saldo` = Disponível de hoje (`availableNow`), saldo da conta à data de hoje, ou soma das contas do agregado (como em `reserveParts`, positivos); `alvo` = valor, ou meses × mês habitual; progresso = `min(1, saldo / alvo)`, em falta = `max(0, alvo − saldo)`, meses cobertos = `⌊saldo / mês habitual⌋`. Sem mês habitual e meta em meses: «ainda sem despesas suficientes», sem número.
- O fundo é uma lente sobre dinheiro que já existe: não se desconta do Autonomia nem do património.

## Decisão 3 — #181: vista de crise só no frontend

Não precisa de endpoint: `/timeline` (Disponível, Poupanças, Investimentos), `/accounts` (saldos por conta e agregado) e `/analytics` (despesas por mês) chegam. **Uma só fonte**: `autonomy.ts` ganha `runwayBySource(...)` sobre as mesmas `usualMonth` e entradas de `reserveParts`, e o cartão Autonomia, a página Planear › Autonomia e o fundo usam-na. Na vista, cada origem conta **sozinha** (`⌊valor / mês habitual⌋`, data em que acaba = hoje + meses), mais os totais por agregado e o total geral; o cartão mantém a repartição por maior resto (`runwayParts`) do total. Casos limite: saldo ≤ 0 → 0 meses, «sem reserva»; sem mês habitual → sem números, com a razão.

Quando o motor precisar destes números (simulação IDEA-1 em Python), `usualMonth` passa para o motor com um endpoint e o frontend passa a consumi-lo, nunca as duas cópias.

## Ordem e divisão
Três PRs, uma por issue (regra 1 issue → 1 PR):
1. **#189** (backend + frontend): `parsing.py`, `legacy_reader.py`, secções de despesas e receitas de `workbook_ops.py`, `statement.py`, `api.py`, `api.ts`, ecrãs de despesas e painéis. Testes: livro antigo sem datas, nota manual ambígua, viragem 31 dez/1 jan, mover com e sem data na janela, Desfazer.
2. **#181** (só frontend): `autonomy.ts` + página Planear › Autonomia. Paralelo a #189 sem conflitos.
3. **#182** (backend `_app` + frontend): depois de #181, porque mostra o fundo na vista de crise e reutiliza `runwayBySource`. Não toca em `workbook_ops` (só `app_settings.py`, `engine.update_account`, `api.py`), por isso o backend pode começar em paralelo com #189; os conflitos esperados são só em `api.py`, `api.ts` e no snapshot de paridade, resolvidos pela ordem de merge.

## Consequências
- A convenção «dd/mm» deixa de ser um pormenor da importação e passa a contrato do livro; mudar-lhe o formato exige migração com backup.
- Os itens continuam sem identificador estável; o `expected` continua a ser a guarda contra edições concorrentes.
- A referência «despesa mensal» do Sumário deixa de ser usada para autonomia, fundo e crise; se o dono a quiser, é uma decisão nova.
- O fundo não aparece no Excel. Se o dono o quiser visível, o caminho é uma linha informativa em `Objetivos` escrita pela app, não a fonte de verdade.

## Decisões do dono (pendentes)
1. Aceitar o prefixo visível «dd/mm » nas notas escritas pela app. Recomendado: sim.
2. Ler como data, sem migração, as notas antigas que já começam por «dd/mm». Recomendado: sim.
3. Ao mover para um mês fora da janela da data: limpar a data e avisar. Recomendado: sim.
4. A data por omissão ao adicionar é hoje só se o mês escolhido for o atual; nos outros meses fica vazia. Recomendado: sim.
5. A despesa de referência é o mês habitual do Autonomia, não o valor previsto do Sumário. Recomendado: sim.
6. Um só fundo de emergência, guardado em `_app` (invisível no Excel). Recomendado: sim.
7. Na vista de crise, cada origem conta sozinha; o cartão continua a repartir o total. Recomendado: sim.
