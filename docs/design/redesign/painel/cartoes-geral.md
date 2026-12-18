# Visão geral › Geral: Património, Disponível, Receitas, Autonomia e Objetivos (#201)

> Para: dono (decisões), frontend, copywriter, backend (uma confirmação). Estado: **aprovado pelo dono, 2026-12-18** (decisões no topo; textos revistos na §8). Implementado na #201.
> Maqueta: [cartoes-geral.html](cartoes-geral.html), autónoma (tokens e letra embutidos, sem rede).
> - Tem botões para claro/escuro e para as janelas 1280 × 650 e 1920 × 960; `?g=pagina|patrimonio|disponivel|receitas|autonomia|objetivos` mostra só um grupo.
> - O primeiro grupo é a página inteira, com o cartão do mês na opção B aprovada (#200).
> - Fonte: `src/cartoes-geral.src.html`; `python3 src/build_cartao.py` gera esta maqueta e a `cartao-mes.html`.
>
> Base: o pedido do dono na #201, `painel.md` (§3.4, §4.1, §6.2), `cartao-mes.md` e o código lido: `api.ts` (`Timeline`, `Accounts`, `Analytics`), `autonomy.ts`, `chartKit.ts`, `ChartFrame.tsx`, `primitives/icons.ts`, `primitives/Feedback.tsx` (`EmptyState`) e `Overview.tsx`.
> **Só valores sintéticos.** As células, as contagens (continuam 5 de 6) e o resto da grelha não mudam.

> **Só a despesa prevista (2026-12-18, #211; [ADR-0006](../../../adr/0006-datas-nos-itens-e-fundo-de-emergencia.md), decisão 13), prevalece sobre o que está abaixo:** o mês habitual deixa de existir. A previsão do Disponível no fim do mês usa só a despesa prevista (o total do mês face a ela); a Autonomia conta os meses só com a despesa prevista, e o intervalo continua a vir da variação do histórico, centrado nela. Sem previsão: «Sem previsão para o final de {mês}» com «Ainda não há despesa prevista.», e na Autonomia «Sem previsão» com «Ainda não há despesa prevista para contar os meses.», sem meses nem intervalo. Prevalece sobre a decisão 5 e sobre o «mês habitual» das decisões 00 e da §2.
>
> **Decisões do dono (2026-12-18)**: prevalecem sobre o que está abaixo delas.
> 00. **Ajustes do dono (2026-12-18, mais recentes, prevalecem):**
>    - todos os cartões têm um título curto em maiúsculas, como «DISPONÍVEL AGORA» e «PATRIMÓNIO»: «DESPESAS MENSAIS», «RECEITAS MENSAIS», «OBJETIVOS», «AUTONOMIA» (o painel do mês continua «{Mês} até agora»);
>    - Disponível: sai «Na conta principal.»; a previsão diz «Previsão de {X} no final de {mês}» («… do mês» em compacto) ou «Sem previsão para o final de {mês}»; em compacto a linha fina decorativa cede o lugar;
>    - Despesas mensais, na caixa de comparação: «Mais acima: {categoria} +X €» e «Mais abaixo: {categoria} −X €», cada uma a partir do limiar máx.(10 €, 5 %), em qualquer estado; o aviso «O mês ainda não acabou…» sai do cartão (fica no painel do mês);
>    - Receitas mensais: uma barra do recebido face ao esperado;
>    - Autonomia: sai o rodapé «Sem receitas, …».
>    - Despesas mensais (mais tarde no mesmo dia): a caixa chama-se «Despesas regulares face ao previsto de {X}» e o estado diz «{X} abaixo/acima do previsto» / «Dentro do previsto» (o painel do mês continua a falar do mês habitual); a linha das extraordinárias diz «+ {X} de despesas extraordinárias»; por baixo da barra, as 3 categorias mais acima e as 3 mais abaixo, em duas colunas («Mais acima» / «Mais abaixo», «Nenhuma» quando não há), a partir do limiar da R4;
>    - Autonomia: «de onde vêm os meses» num **anel** (donut) com a legenda ao lado: o Disponível e cada **tipo de conta** de poupança e de investimento (Contas › tipos, saldo à data de hoje; sem a folha das contas, os totais «Poupanças» e «Investimentos» do Sumário), cada um com os seus meses (somam a autonomia; o Disponível primeiro, os outros por tamanho, a partir de 4 partes os mais pequenos em «Restantes»). **A autonomia passa a contar também os investimentos.** A evolução da autonomia em 12 meses (opção 1) fica para a página Planear › Autonomia.
>    - Despesas mensais: as categorias mais afastadas do previsto numa só lista, no estilo das linhas das Receitas: o nome (abre o painel da categoria), «↑ acima» / «↓ abaixo» e a diferença; primeiro as de cima, depois as de baixo, até 3 de cada (com menos altura ficam 2 ou 1 de cada, as mais afastadas).
>    - Património: o anel desenha-se em SVG simples (como o da Autonomia), sem esperar pelo Recharts, para aparecer com o resto do cartão; a tabela continua em «Ver como tabela».
> 0. **Alinhamento (2026-12-18):** em todos os cartões o conteúdo começa no topo do corpo e o que fecha o cartão (a previsão do Disponível, o rodapé da Autonomia, o botão «Adicionar objetivo») fica encostado à base, à mesma altura nos cartões da mesma linha. Na Autonomia, «Sem receitas, …» passa para o rodapé, para o número ficar à altura do número das Receitas.
> 1. ~~Disponível: leitura 1~~ (substituída pela decisão 5).
> 2. **Património: os 4 totais do Sumário** (Disponível, Poupanças, Investimentos, Outras contas).
> 3. **Autonomia: intervalo «entre X e Y meses»**, com o mínimo de 6 meses de despesas.
> 4. **Objetivos: ícone + botão para criar um objetivo.**
>
> **Decisão do dono (2026-12-18, mais tarde)**: prevalece sobre a decisão 1 e sobre o que a §2 dizia antes.
> 5. **O cartão Disponível agora deixa de mostrar a margem até ao habitual**, porque o cartão do mês já a mostra. Mostra a **previsão do fim do mês**: Disponível de hoje + receitas por receber este mês − o que falta das regulares para chegar ao mês habitual. As despesas extraordinárias não entram, e isso diz-se no painel.

## 1. Património: anel «onde está o dinheiro»
**Que dados (Confirmado no código):** cada linha da `timeline` já traz `available`, `savings`, `investments`, `other_accounts` e `total`, ou seja, os quatro totais do Sumário. Não é preciso outra chamada. A divisão por conta precisaria do `accounts` e só existe quando as contas estão ativas (`Accounts.enabled`).

**Decisão (dono, decisão 2):** o anel mostra os **quatro totais do Sumário**: Disponível, Poupanças, Investimentos e Outras contas.
- São no máximo 4 fatias, por isso a regra «5 + Outras» não chega a aplicar-se. Fica escrita para o caso de um dia se dividir por conta: as 5 maiores mais «Outras».
- Os nomes seguem o glossário: «Disponível» é o mesmo número do cartão ao lado, e Poupança, Investimento e Outra correspondem ao «conta como».
- A divisão por conta fica para o painel ou para Contas › Saldos.

**Composição (3 × 3):** o valor (`hero-sm`), «+X € em 12 meses» e, por baixo, o anel com a legenda à direita.
- A legenda leva nome e percentagem, e também o valor a partir da densidade normal (≥ 760 px de altura). Na densidade compacta, o valor cede (§3.3), mas continua na tabela.
- As fatias vão da maior para a menor, a partir do topo, com um traço de 2 px na cor da superfície entre elas.
- Cores: `--color-chart-series-*` (`CHART.series`), sempre na mesma fatia: Disponível 1, Poupanças 3, Investimentos 2, Outras contas 4, «Outras» 5.
- Contraste das fatias com a superfície (claro / escuro): 7,42 / 5,84 · 3,72 / 5,28 · 3,10 / 5,94 · 3,34 / 6,36, todos ≥ 3:1. Nunca só cor: a legenda tem os nomes e a tabela tem tudo.

**Tabela alternativa (FE-7):**
- O botão de tabela (ícone `table`, `aria-pressed`, nome «Ver como tabela») fica no cabeçalho do cartão, ao lado de «Ver evolução».
- Ao ligá-lo, a tabela (Onde · Valor · Parte) aparece **no lugar do anel**, e nada à volta se mexe.
- Em compacto, o `thead` fica só para leitores de ecrã, para caber.
- No código, é um `ChartFrame` com `table` e o botão passado ao cabeçalho do cartão, porque não há espaço para a barra do próprio `ChartFrame` (ver §7).

**Casos:**
- **Saldo negativo** (por exemplo, um cartão de crédito em Outras contas): não é uma fatia. Aparece na legenda sem cor e com o sinal, e na tabela com «—» na parte. Com valores longos, o nome pode cortar-se com «…» na legenda em compacto; a tabela mostra-o inteiro.
- **Total do Sumário diferente da soma das quatro partes** (Hipótese: o total é uma fórmula do livro). **Pergunta ao backend:** o `total` é sempre a soma de `available + savings + investments + other_accounts`? Se não for, o anel usa as partes e o número de cima continua a ser o `total`; a diferença acima de 1 € aparece na tabela como «Por explicar».
- **Uma só parte:** o anel fica inteiro, com uma linha de legenda.
- «Ver evolução» continua a levar à página de detalhe com o gráfico de linha (que sai do cartão).

## 2. Disponível agora: o fim do mês (decisão 5)
**Fórmula:**
`previsto = Disponível de hoje + receitas por receber este mês − máx.(0, mês habitual − despesas regulares até agora)`
- **Disponível de hoje:** `availableNow(timeline).value`, só quando `current` é verdadeiro (a linha do mês atual). Se o ficheiro não tiver o Disponível deste mês, não há previsão; o cartão já mostra «Valor de {mês} de {ano}.».
- **Receitas por receber:** `monthIncome(summary, mês).pending`, que é `max(0, Summary.months[m].pending)`, os mesmos dados do cartão Receitas (vencimentos esperados ainda não recebidos; as outras receitas contam como recebidas).
- **Mês habitual e regulares até agora:** `pace.habitual` e `pace.spent` do cartão do mês (`monthPace`).
- **Hipótese:** o Disponível do livro já desconta as despesas registadas (glossário: «já descontadas despesas»), por isso só se subtrai o que falta. Também se assume que as receitas por receber entram na conta principal. Uma transferência automática para poupanças no fim do mês (`SavingsRule`) não entra na previsão. **A confirmar com o backend.**
- As despesas extraordinárias não entram.

**No cartão** (por baixo do número e de «desde o início do mês», no lugar da antiga margem):
- **Linha 1:** «No fim de dezembro: cerca de **2 482,22 €**». Em compacto (< 760 px de altura) passa a «No fim do mês: cerca de …», porque o nome do mês não cabe com valores longos em 263 px. O nome acessível do bloco diz sempre o mês.
- **Linha 2, com altura reservada de duas linhas**, com uma de três formas:
  - a previsão é maior ou igual a hoje: uma linha fina de hoje até ao fim do mês, a subir, e depois ↑ «mais 341,72 € do que hoje»;
  - a previsão é menor do que hoje: a linha a descer, e depois ↓ «menos 108,28 € do que hoje». Descer não é um aviso, é o normal com despesas por pagar, por isso o ícone fica na cor secundária;
  - a previsão é negativa: ⚠ «As receitas que faltam não chegam para as despesas habituais do mês.» A linha 1 mostra o valor com o sinal menos.
- **Sem meses anteriores (sem mês habitual): não há previsão.** É o mais honesto: sem a parte das regulares, o número sairia otimista. A linha 1 diz «No fim de dezembro: sem previsão» e a linha 2 ⓘ «Ainda não há meses anteriores para prever as despesas.»
- **A linha fina** (56 × 18 px, `aria-hidden`) vai de um ponto cheio (hoje) a um ponto vazio (fim do mês). A inclinação é proporcional à variação, com limite. O que conta é o texto: ícone + palavras, nunca só cor nem só inclinação.

**Painel «Ver últimos meses»:** acrescenta um parágrafo com a conta, para o copywriter rever: «No fim do mês: o Disponível de hoje, mais as receitas por receber, menos o que falta das despesas regulares para chegar ao mês habitual. As despesas extraordinárias não entram na previsão.»

**Regras e verificação:**
- Não há contagem nova (a página continua com 5).
- Nada se mexe entre estados: a linha 1 e o lugar de duas linhas são fixos.
- Em compacto, «Na conta principal.» cede (§3.3).
- Cabe a 1280 × 650 e a 1920 × 960 nos estados da maqueta: receitas por receber, tudo recebido, previsão negativa, sem histórico e valores longos.
- Contraste no herói (claro / escuro): linha e pontos `--color-hero-meter` 6,01 / 6,43; ícone de aviso 4,64 / 9,85; ícone positivo 4,03 / 9,12; texto secundário 6,76 / 8,92.

**Termo:** foi pedido «Saldo previsto», mas no glossário (decisão 18 do `painel.md`) «Saldo» quer dizer receitas − despesas, e «Saldo previsto em 2026» já é outro número. Isto é o Disponível no fim do mês. No cartão uso «No fim de {mês}: cerca de {X}», sem nome. No painel e no nome acessível uso «Disponível previsto no fim de {mês}». **Decisão do dono ou do copywriter:** aceitar este termo ou reabrir o do glossário.

## 3. Receitas: só os estados de cada receita
Sai a etiqueta agregada («Por receber» / «Tudo recebido»). Ficam o número, «de X recebidos» e, em cada linha, o estado com ícone e texto («recebido», «por receber»). A maqueta mostra o antes, com o que sai riscado, e o depois nos dois estados.
- No código: sai o `Badge` da `dash-kpi-line` em `Overview.tsx`.
- Os testes que procuram «Tudo recebido» ou «Por receber» no cartão mudam com isto; não é enfraquecer um teste, é uma mudança pedida.

## 4. Autonomia: a variação
**Método (decisão 3): um intervalo, «entre X e Y meses».**
- R = Disponível + poupanças (como hoje); u = mês habitual (média das regulares, `usualMonth`).
- σ_total = desvio-padrão amostral das **despesas totais** (regulares + extraordinárias) por mês, nos mesmos meses de `usualMonth` (até 12 meses antes do mês atual).
- σ_reg = o mesmo, só das regulares.
- **Pior caso:** ⌊R / (u + σ_total)⌋. As extraordinárias entram aqui, porque só tornam as coisas piores.
- **Melhor caso:** ⌊R / máx.(u − σ_reg, u/2)⌋. As extraordinárias não podem tornar um mês mais barato, e o mínimo de u/2 evita um teto absurdo.
- O número grande continua ⌊R / u⌋. Exemplo sintético: «29 meses», «entre 21 e 31 meses».

**Porque não «± X»:** a autonomia é R / despesas, que não é linear. A mesma variação nas despesas dá menos meses a perder do que a ganhar, e o intervalo verdadeiro é assimétrico. «29 ± 8» sugeriria entre 21 e 37, quando o cálculo dá até 31. O «±» é mais curto, mas é menos honesto, e o dono escolheu o intervalo.

**Mínimo de meses:** 6 meses com despesas na janela; com menos, o desvio-padrão não é estável. Abaixo disso:
- a linha diz «Com menos de 6 meses de despesas, ainda não dá para mostrar a variação.»;
- o gráfico do intervalo fica vazio, no mesmo sítio;
- sem nenhum mês, mantém-se a mensagem atual do cartão.

**Composição (3 × 3):** «Sem receitas, dava para», o número (sem contagem nova), a linha do intervalo e um pequeno gráfico de intervalo decorativo (`aria-hidden`: um segmento de X a Y e um ponto no número). Por baixo, a base do cálculo.
- A explicação «, conforme as despesas variam» cede em compacto e fica no nome acessível.
- No painel ou em Planear › Autonomia, explicar o método numa frase (para o copywriter).

## 5. Objetivos: estado vazio com ícone e botão (decisão 4)
- **Ícone:** `planear` (a bandeira da navegação, já em `icons.ts`), a 28 px num círculo de 56 px; a 1920 × 960, 36 em 72. O círculo usa `--color-primary-soft` e o traço `--color-primary` (6,20 / 6,01). O ícone é decorativo (`aria-hidden`).
- **Texto:** «Ainda não há objetivos.» (o atual), centrado, ao estilo do `EmptyState`.
- **Botão:** «Novo objetivo», com o ícone `plus`, botão principal pequeno (`--size-control-sm` em compacto e `--size-control` a partir da densidade normal). Texto do botão sobre o primário: 7,42 / 7,69.
  - **Como se criam objetivos hoje (Confirmado em `Goals.tsx`):** em Planear › Objetivos, o botão «+ Novo objetivo» abre o `GoalForm` na própria página (estado local `adding`). Não há diálogo nem endereço próprio.
  - **Proposta:** o botão do cartão leva a `#planear/objetivos/novo`, que abre Planear › Objetivos com o `GoalForm` já aberto e o foco no primeiro campo. Isto pede ao frontend:
    - a rota `novo` em `routing.ts`, que redireciona para `#planear/objetivos` quando o formulário fecha, para o «Voltar» não o reabrir;
    - que o `Goals.tsx` leia esse estado inicial.

    O nome fica igual ao do destino, «Novo objetivo», para o utilizador reconhecer onde chegou. O copywriter pode querer «Criar objetivo» nos dois sítios; se mudar, muda nos dois.
  - A alternativa, um diálogo aberto sobre a Visão geral, foi rejeitada: duplicava o `GoalForm` num segundo contexto e criava um padrão novo de criação fora da página.
- A ilustração `vazio-objetivos.svg` (160 × 120) não cabe com o botão em compacto; fica o ícone em todas as densidades.

## 6. Verificação feita
Script Playwright (de `e2e/node_modules`) sobre `cartoes-geral.html`, nos dois temas e nos dois tamanhos (4 páginas, 19 cartões por página, com a tabela do Património ligada num deles):
- nada transborda do corpo dos cartões nem do cabeçalho;
- não há pedidos de rede nem erros na consola.

O cartão da Disponível só coube a 1280 × 650 depois de a chave da barra ceder em compacto. Os contrastes medidos estão em cada secção.

**Por validar:**
- teclado e leitor de ecrã nos componentes reais (o botão de tabela tem `aria-pressed`);
- a densidade grande;
- se os nomes da legenda se leem no anel pequeno de 1280 × 650 (cerca de 78 px).

## 7. Para a implementação
- **Património:** o `nw` passa a dar as partes da última linha real da `timeline`. A `ChartFrame` precisa de uma forma de pôr o botão de tabela fora da sua barra (por exemplo, uma prop `tableToggle` que devolve o botão), ou o cartão gere o estado e usa a mesma `ChartTable`. O `Sparkline` sai deste cartão.
- **Disponível:** uma função pura `monthEndForecast(disp, pending, pace)` em `overviewData.ts`, que devolve `{ value, delta } | null` (null sem mês habitual ou sem o Disponível do mês atual). Os testes cobrem: receitas por receber, tudo recebido, regulares já acima do habitual (a parte que falta é 0), previsão negativa, sem histórico, e «hoje» fixado a 31 dez e a 1 jan. A linha fina é CSS ou SVG simples.
- **Autonomia:** uma função pura em `autonomy.ts`, `runwayRange(months, today, R)`, que devolve `{ lo, hi } | null`, com testes: menos de 6 meses → null; σ = 0 → lo = hi = meio; «hoje» fixado a 31 dez e a 1 jan (CLAUDE.md, datas).
- **Receitas:** retirar o `Badge`.
- **Objetivos:** `EmptyState` com o ícone e a ação «Novo objetivo» (`go('planear', 'objetivos/novo')` ou equivalente); rota `novo` em `routing.ts` e `Goals.tsx` com o formulário aberto à chegada, com testes de rota.

## 8. Textos finais (revistos pelo copywriter, 2026-12-18; prevalecem sobre os textos das secções acima)
| Onde | Texto |
|---|---|
| Disponível, previsão | «No fim de {mês}: cerca de {X}» (compacto: «No fim do mês: cerca de {X}») — novo, por rever |
| Disponível, a subir / a descer | «mais {X} do que hoje» / «menos {X} do que hoje» — novo, por rever |
| Disponível, previsão negativa | «As receitas que faltam não chegam para as despesas habituais do mês.» (do dono) |
| Disponível, sem histórico | «No fim de {mês}: sem previsão» + «Ainda não há meses anteriores para prever as despesas.» — novo, por rever |
| Disponível, nome acessível | «Disponível previsto no fim de {mês}: cerca de {X}, mais/menos {Y} do que hoje» — termo por decidir (§2) |
| Painel do Disponível | «No fim do mês: o Disponível de hoje, mais as receitas por receber, menos o que falta das despesas regulares para chegar ao mês habitual. As despesas extraordinárias não entram na previsão.» — novo, por rever |
| Património, fatias e legenda | «Disponível», «Poupanças», «Investimentos», «Outras contas»; se um dia se agruparem fatias, o grupo é «Restantes» |
| Património, tabela | «Onde · Valor · Parte»; a linha da diferença é «Diferença para o total» |
| Património, botão de tabela | o padrão da `ChartFrame`: o nome muda, «Ver como tabela» / «Esconder tabela», com `aria-expanded` (sem `aria-pressed`). No cartão é só o ícone, com esse nome e a dica |
| Receitas | sai a etiqueta agregada; ficam «recebido» / «por receber» em cada receita |
| Autonomia, intervalo | «entre {X} e {Y} meses» (o plural segue Y) + «, conforme as despesas variam» (cede em compacto) |
| Autonomia, X = Y | o intervalo sai e fica «Não muda com a variação das despesas.» |
| Autonomia, menos de 6 meses | «Ainda não há 6 meses de despesas para mostrar a variação.» |
| Objetivos, vazio | «Ainda não há objetivos.» + botão «Adicionar objetivo» (ícone `plus`) |
| Planear › Objetivos | o botão passa a «Adicionar objetivo» com o ícone `plus` (era «+ Novo objetivo»); o texto vazio passa a «Ainda não há objetivos. Por exemplo, «Entrada da casa: 60 000 € de poupança em 2028».» |

O backend confirmou (§1): na `fixture_workbook.py`, no livro de demonstração e depois de ativar as contas (com um saldo negativo em Outras contas), o `total` da `timeline` é sempre a soma das quatro partes (37 meses, nenhuma diferença). O total continua a ser uma fórmula do livro, por isso a linha «Diferença para o total» fica para o caso de um livro com a sua própria fórmula.
