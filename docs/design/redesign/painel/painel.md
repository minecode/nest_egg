# Painel sem scroll: modelo de conteúdo por página (#187, DW-11)

> Para: dono (decisões e sessões com o agregado), frontend, QA e copywriter. Estado: **v2, modelo aprovado pelo dono** (2026-12-16). As sessões com o agregado (§11) não se vão fazer (decisão 35): o protocolo fica como referência e as hipóteses continuam por validar.
> Maqueta: [painel.html](painel.html). Abre-se sem servidor e sem rede. A barra escura não faz parte do produto: muda a janela do browser (matriz da §2), o tema e o estado da pasta, e mostra as **tarefas do teste** com a resposta certa. Para ver só a app: `painel.html?app#dashboard/geral`.
> Base: [investigacao.md](investigacao.md) (UX research, mesma data), `barra-topo.md`, `direcoes.md` (B, Aurora), `tokens-proposta.md`, `movimento.md`, `ligar-pasta.md`, `glossario.md`, `voz.md`, `mensagens.md`. Código lido: `Dashboard.tsx`, `Analysis.tsx`, `Expenses.tsx`, `Income.tsx`, `Accounts*.tsx`, `Goals.tsx`, `Statement.tsx`, `Settings.tsx`, `Payslips.tsx`, `styles/tokens.css`.
> **Sem dados reais.** Todos os números da maqueta são sintéticos, com a forma da `fixture_workbook.py` e do `make_demo` (pessoas «Ana» e «Bruno», pasta «Casa Silva»).

> **Decisões do dono (2026-12-20, só vencimento líquido, #225, [ADR-0009](../../../adr/0009-so-vencimento-liquido.md))**: prevalecem sobre o resto deste documento, incluindo as decisões 34, 45 e 46.
> 47. **Sai o IRS.** Receitas fica com Resumo · Vencimentos · Outras receitas; o `#receitas/irs` antigo abre o Resumo. Saem também Definições › Vencimento e › Tabelas de IRS. A decisão 45 fica sem efeito. Tudo o que abaixo fala de Receitas › IRS, do modo líquido ou do bruto fica só como histórico.
> 48. **Vencimentos mostra só o mês, o líquido e o estado** (substitui a lista de colunas da decisão 46). O painel do mês mostra o líquido, os outros valores do recibo e o estado. O painel do Resumo passa a chamar-se **«Por pessoa»**: os vencimentos líquidos de cada pessoa e as outras receitas.

> **Decisões do dono (2026-12-19, Receitas, #223)**: prevalecem sobre a §4.5 e a §3.4 onde houver conflito.
> 45. **IRS: um cartão por declaração.** Quem entrega a declaração em conjunto (casados ou em união de facto) tem um só cartão, com a página toda. Só quando cada pessoa entrega a sua declaração é que o ecrã se divide em duas metades.
> 46. **A tabela de Vencimentos mostra só o essencial:** mês, bruto, IRS descontado, Segurança Social, líquido e estado. O resto passa para o painel lateral do mês: a situação de IRS, as taxas, os outros valores do recibo e os duodécimos. O acerto do recibo («diferença para a tabela») também se faz nesse painel.

> **Decisões do dono (2026-12-19, Despesas, #221)**: prevalecem sobre a §4.3 e sobre a decisão 6 onde houver conflito.
> 43. **Despesas compara com a despesa prevista, não com «o habitual».** Em «Um mês» e em «Este mês», cada categoria compara-se com a sua despesa prevista no mês, pela regra do total do mês (ADR-0006, decisões 13 e 15; o mês habitual saiu na #211). Em «Ano até hoje», compara-se com o mesmo período do ano anterior.
> 44. **Sem botão «Importar extrato» no cabeçalho de Despesas.** O «Importar extrato» está na barra de topo (decisão 27), em todas as páginas.

> **Decisão do dono (2026-12-18, painel lateral, #206)**: substitui a decisão 36 e prevalece sobre o resto do documento.
> 42. **O painel lateral comporta-se sempre da mesma forma, em todas as páginas.** Ocupa toda a altura da zona de conteúdo, por baixo da barra do topo, à direita. A página por trás fica desfocada (`--color-scrim-panel` com `--blur-panel`) e inerte, e nunca se reajusta. A barra do topo continua utilizável. É uma janela modal (`role="dialog"`, `aria-modal`): o Tab fica dentro do painel, e fecha com «Fechar», Esc ou um clique no fundo desfocado, com o foco a voltar a quem o abriu. Um painel de cada vez. A largura acompanha o conteúdo, a partir de 440 px e até 60 % da janela, para nunca haver scroll lateral.

> ~~**Decisão do dono (2026-12-16, painel lateral)**~~ (substituída pela decisão 42): prevalece sobre o que está abaixo dela, incluindo a decisão 26 e o `barra-topo.md` §1.2.
> 36. **O painel lateral não é modal.** Abre à direita sem véu, o Disponível continua visível e a página por trás continua utilizável. Esc fecha e devolve o foco a quem o abriu. A forma de alternar o foco entre o painel e a página com o teclado define-se na implementação (M4). O painel tem `role="complementary"` com nome, não `aria-modal`.

> **Decisão do dono (2026-12-16, validação)**: prevalece sobre o que está abaixo dela.
> 35. **Não há sessões com o agregado.** O modelo segue sem esse teste; o protocolo da §11 e o `investigacao.md` ficam como referência, e o que for hipótese continua marcado como tal. A modalidade do painel lateral (decisão 26), que esperava pela tarefa D6, passa a ser decidida pelo dono sem o teste.

> **Decisões do dono (2026-12-16, respostas sobre o cabeçalho H)**: prevalecem sobre tudo o que está abaixo. **O cabeçalho H (§3.7) fica aprovado.** A, B e C ficam na §3.6 só como referência e estão rejeitados.
> 29. Entre 1100 e 1439 px, o indicador da pasta mostra o ícone e o nome da pasta, sem o texto do estado. O estado continua no ícone, na dica, no nome acessível e no popover.
> 30. O nome do contador é **«Por completar»** (definitivo). Substitui «Por arrumar» e «Por nomear».
> 31. O contador **desaparece quando chega a 0**. Nas páginas sem ano, conta o **último ano escolhido** ou, se não houver, o ano atual.
> 32. O clique no contador abre o **painel lateral** com a lista.
> 33. Na demonstração, «Importar extrato» usa um **extrato de exemplo**.
> 34. O Ano aparece em todas as secções de Receitas (incluindo IRS) e em todas as secções de Contas. Na Visão geral, só em Ano.

> **Decisão do dono (2026-12-16, barra de topo no cabeçalho H)**: prevalece sobre o que está abaixo dela.
> 28. **A navegação da barra de topo fica centrada.** Os itens novos não a podem tirar do centro. Se faltar espaço, «Importar extrato» e o contador juntam-se **num só botão com dois lados**, ao lado do indicador da pasta: de um lado o contador, do outro «Importar extrato». Abaixo de 1100 px os dois lados mostram só ícones e o número. O nome do contador é **«Por completar»** (decisão 30), numa só constante da maqueta.

> **Decisão do dono (2026-12-16, cabeçalho híbrido «H»)**: prevalece sobre o que está abaixo dela, incluindo as decisões 23 e 24 onde houver conflito.
> 27. O cabeçalho parte da opção B (§3.6), com três mudanças:
>     - **«Importar extrato» e o contador de movimentos por classificar saem do cabeçalho da página e passam para a barra de topo, ao lado do indicador da pasta.** Ficam visíveis em todas as páginas, o que substitui o «só em Despesas e Receitas» da decisão 24.
>     - **O Ano é o único elemento condicional do cabeçalho.** Fica **ao centro**, com mais destaque, e só nas páginas que têm ano.
>     - O cabeçalho fica assim: à esquerda, [‹ origem], `h1` e secções; ao centro, o Ano; à direita, a ação principal, a frescura, o Desfazer e «Ler o ficheiro outra vez».
>
>     As regras das decisões 22 e 23 mantêm-se: os controlos persistentes não se mexem e não há espaços em branco entre botões. A IA-5 (uma linha) também se mantém.
>     «Por classificar» é um **nome provisório**: o dono pediu um termo mais português do que «arrumar», e o copywriter está a propor um. Especificação: §3.7.

> **Decisões do dono (2026-12-16, respostas sobre as posições fixas)**: prevalecem sobre tudo o que está abaixo, incluindo a decisão 22.
> 23. **Afinação da 22:** os botões e títulos que só aparecem em algumas páginas **não deixam espaços em branco entre botões** onde faltam. Ficam num **grupo ao centro**, para que a ausência deles não crie espaçamentos estranhos. Os controlos que existem em todas as páginas ficam presos às margens e nunca mudam de lugar. Isto substitui os «lugares vazios» da primeira versão da §3.5.
> 24. «Importar extrato» aparece **só em Despesas e Receitas** (em todas as secções delas, menos IRS).
> 25. Definições **mantém a lista de secções à esquerda**.
> 26. Painel lateral modal ou não modal: **decide-se depois** (depois da tarefa D6 do teste com o agregado).

> **Decisão do dono (2026-12-16, posições fixas)**: prevalece sobre o que está abaixo dela.
> 22. **Os botões nunca mudam de lugar quando se anda entre páginas ou secções**, porque isso confunde e parece que o mesmo botão passou para outro sítio. Cada controlo do cabeçalho tem uma posição fixa (um *slot*), igual em todas as páginas e secções a uma dada largura. Quando um controlo não se aplica, o lugar dele fica vazio ou mostra-o desativado com o motivo, mas nunca encolhe. A regra vale também para as secções, as ações dos cartões, os paginadores e os botões dos painéis e janelas. O modelo está na §3.5.

> **Decisões do dono (2026-12-16, pontos em aberto do copywriter)**: prevalecem sobre tudo o que está abaixo, exceto a decisão 22.
> 16. A secção de Contas **«Liquidações» passa a «Saídas»** (o glossário evita «liquidação»). Contas = **Saldos · Movimentos · Saídas**; endereço `#contas/saidas`, e `#contas/liquidacoes` redireciona para lá. Atualiza IA-3. **Substituída em 2026-12-28 (#334, ADR-0012):** as saídas são movimentos; Contas = Saldos · Movimentos.
> 17. **«Movimentos»** serve para as duas coisas: os reforços e rendimentos das contas (secção de Contas) e as linhas do extrato. **Desde 2026-12-28 (#334):** os movimentos entre contas, com «De» e «Para», e os rendimentos.
> 18. **«Poupança prevista» passa a «Saldo previsto em 2026»** e **«Poupança acumulada» a «Saldo acumulado»** (Saldo = receitas − despesas, decisão do glossário).
> 19. Frescura: **«ficheiro lido às 14:05»**, não «atualizado às».
> 20. **«habitual»** fica reservado ao ritmo do mês («Dentro do habitual», «habitual até 12 dez»). As despesas fixas chamam-se **«regulares»** («Despesas regulares»).
> 21. Correção de facto (não é decisão): o texto de apoio do Disponível passa a **«Na conta principal.»**. O motor lê um só valor, a coluna «Disponível» da conta principal do livro, e não soma contas à ordem.
>
> **Decisões do dono (2026-12-16, respostas às perguntas da v1)**: prevalecem sobre o resto deste documento, incluindo o bloco seguinte.
> 8. A garantia sem scroll vale a partir de **1280 × 650 de área útil** do browser (§2).
> 9. **IA-1 a IA-8 aprovadas** (§9). Ficaram registadas como decisões 9 a 16 em `docs/design/redesign/barra-topo.md`, que foi atualizado (§1, §1.1, §2, §5, §7, §10) e cuja maqueta `barra-topo.html` tem as rotas novas.
> 10. **Não há opção «Manter o ecrã ligado».** O ecrã adormece pelas opções de energia do sistema; a app não usa a Screen Wake Lock API.
> 11. Antes de haver datas nas entradas (#189), «Despesas até …» usa **o dia da última despesa registada no mês**. Falta o backend confirmar que o motor consegue dar esse dia (§7.3).
> 12. **«Voltar à Visão geral»** depois de 10 minutos sem mexer: **ligado por omissão**, com a opção para o desligar em Definições › Aparência.
> 13. **Não se desloca o conteúdo** 1–2 px contra marcas no ecrã.
> 14. A tolerância de «Dentro do habitual» é **±5 %** do habitual até à data.
> 15. Os objetivos da Visão geral mostram-se **todos, paginados dentro do cartão**, com os atrasados primeiro.
>
> **Decisões do dono (2026-12-16)** que este documento aplica e que prevalecem sobre o resto:
> 1. **Só ecrãs de PC** (portátil ou monitor, num browser, possivelmente sempre aberto em casa). Tablets ficam fora; a nota `tablet-acesso.md` (#188) deixa de se aplicar.
> 2. **As páginas principais não fazem scroll**, em nenhuma página. O detalhe abre num **painel lateral** ou numa **página de detalhe**, e **aí o scroll é permitido**.
> 3. Só informação relevante. A Análise atual é confusa: repensar à volta de 2 a 3 perguntas claras.
> 4. A **Visão geral** dá logo uma ideia de como estamos: **Disponível e Património são P1**.
> 5. Despesas e receitas vão ter **data** (funcionalidade nova, também preenchida pelo extrato). O P1 não depende de datas.
> 6. O **extrato traz despesas e receitas**: «Importar extrato» passa a página de detalhe própria (`#extrato`), aberta pelo «Adicionar» da Visão geral e por um botão secundário em Despesas e em Receitas. Deixa de ser secção de Despesas.
> 7. Não há modo discreto.

---

## 1. Resumo do que decidi

| # | Decisão | Porquê (evidência) |
|---|---|---|
| D1 | A Visão geral passa a responder ao **mês corrente**: Disponível, Património, «Dezembro até agora» (gasto contra o habitual), receitas do mês (recebido / por receber), objetivos e autonomia | Investigação §1.1 e J1–J5: hoje não há nada sobre o mês (Confirmado). Decisão do dono n.º 4 |
| D2 | **A secção «Análise» sai.** A Visão geral fica com **Geral · Ano**. O «Ano» responde a 3 perguntas: *Como vai o ano?* (3 números contra 2025) · *O que mudou?* (frases, com as categorias clicáveis) · *Como vamos acabar?* (receitas e despesas por mês, ou poupança acumulada contra 2025). A comparação avançada vira a página de detalhe «Comparar períodos» | Investigação §1.3: 32 combinações de controlos antes de um número, repete 3 páginas, o «Em resumo» é o que interpreta e está escondido. Decisão do dono n.º 3 |
| D3 | **Um número, um sítio.** Saem os duplicados (anéis que repetem os números, taxa de poupança em Despesas, «Desde o início», «Por fonte», etc.) | Investigação §0.4 e §1 (Confirmado) |
| D4 | Garantia de não haver scroll a partir de **1280 × 650 de área útil do browser** (§2) | Cobre o portátil de 1366 × 768 com barra de tarefas (o mais baixo comum) e o de 1280 × 800. Resolve H12 a favor do caso mais apertado |
| D5 | Grelha fixa de **12 colunas × 6 linhas** que ocupa a altura disponível; listas **paginadas pela altura medida** (nunca um número fixo de linhas); o que cede primeiro é texto secundário, não P1 (§3) | É a única forma de garantir o «sem scroll» em todas as janelas sem cortar nada em silêncio. Verificado na maqueta (§12) |
| D6 | **Painel lateral** para consultar e fechar; **página de detalhe** para análise longa ou trabalho comprido, com endereço próprio e Voltar (§5.1) | Decisão do dono n.º 2. Critério da investigação §5, a validar com D1–D6 |
| D7 | **Duas idades sempre visíveis** no cabeçalho: «Despesas até 12 dez» (até quando há registos) e «ficheiro lido às 14:05» [copy] (quando a app leu o ficheiro). O ritmo do mês compara com o habitual **até ao último dia com registos**, e não até hoje | Investigação §3.5: um mês por registar parece um mês barato (H forte) |
| D8 | Contas ganha secções **Saldos · Movimentos · Saídas** (decisão 16); IBAN e titulares no painel da conta | Investigação §1.6: 4 blocos que não cabem num ecrã (Confirmado). #184, #185 |
| D9 | «Por completar» (antes «Por nomear», depois «Por arrumar») deixa de ser uma faixa em todas as páginas e passa a um contador na barra de topo, que abre a lista no painel (decisões 27, 30 e 32) | Investigação §1.1: a faixa ocupa cerca de 80 px em todas as páginas (Confirmado) |

---

## 2. Janelas suportadas e garantia

As medidas são da **área útil do browser** (viewport CSS, depois da barra de tarefas, das barras do browser e da escala do sistema). São estimativas para Chrome ou Edge com a barra de marcadores escondida; medir no PC real da casa (pergunta P1).

| Janela (CSS) | De onde vem | Densidade | Notas |
|---|---|---|---|
| **1280 × 650** | **Mínimo garantido.** Portátil 1366 × 768 com barra de tarefas do Windows e Chrome; ou 1280 × 800 (macOS) com barra de menus e Chrome | compacta | Navegação com rótulos (≥ 1100). Altura útil para conteúdo: cerca de 506 px |
| 1366 × 657 | Portátil 1366 × 768, Windows, Chrome | compacta | O mais comum entre portáteis baratos |
| 1536 × 730 | Portátil 1920 × 1080 a 125 % (Windows) | compacta | Muito comum em portáteis recentes |
| 1440 × 790 | Portátil 1440 × 900 (macOS) | normal | — |
| 1920 × 960 | Monitor Full HD a 100 % | normal | **O ecrã de casa típico.** Navegação com ícone e rótulo |
| 2560 × 1300 | Monitor QHD a 100 % | grande | Cresce a letra e o espaço, não os blocos |

- **Garantia:** a partir de **1280 × 650**, nenhuma página principal faz scroll (nem vertical nem horizontal) e nada fica cortado dentro dos cartões. Verificado na maqueta nas 6 janelas (§12).
- **1024–1279 de largura, ou altura entre 600 e 649:** «melhor esforço». O layout é o mesmo e normalmente cabe (a maqueta tem 1100 × 700 para ver). Se não couber, a página pode fazer **scroll vertical, nunca horizontal**, e os testes assinalam-no como defeito a corrigir, não como comportamento aceite.
- **Abaixo de 1024 de largura ou de 600 de altura:** os cartões empilham-se pela ordem P1 e a página faz scroll vertical (CSS da maqueta, regra «fallback»). Abaixo de 768 de largura o empilhamento continua até 320 px, com as regras de [../../telemovel/telemovel.md](../../telemovel/telemovel.md) §6 (decisão do dono de 2026-12-24, substitui o ecrã da #174).
- Janela a meio ecrã num monitor de 1920 (960 de largura): cai no empilhamento. É um caso que O7 testa; se a casa usar assim, revemos o limiar.
- **Não esticar sem fim:** em 2560 a letra cresce (tokens com `clamp()` e unidades do contentor, §6), mas não se acrescentam blocos. As páginas são as mesmas em todos os ecrãs.

---

## 3. Grelha do painel

### 3.1 Estrutura de qualquer página principal
```
┌ barra de topo 68 px (aprovada, barra-topo.md) ───────────────────────────────┐
├ cabeçalho 52 px (§3.7): [‹] h1 · secções │ centro: ( ‹ 2026 › ) │ [principal] frescura ↶ ⟳ ┤
├ conteúdo: grelha 12 × 6, gap 12–24, ocupa a altura que sobra ──────────────────┤
└────────────────────────────────────────────────────────────────────────────────┘
```
- **`body` com `height: 100dvh`** e linhas `68px 52px minmax(0,1fr)`. **Nunca `overflow: hidden` no `body`**: se algo não couber, tem de se ver (e o teste falha), não esconder-se.
- **Cabeçalho numa só linha** (substitui o de `barra-topo.md` §5 nas páginas principais, ver §9): sem descrição; as secções ficam a seguir ao `h1`; o ano (‹ 2026 ›) fica no grupo do centro. Os controlos persistentes ficam presos às margens, e os condicionais ficam centrados entre eles (§3.5). A ordem de cedência quando falta largura está em §3.3.
- **Grelha:** `grid-template-columns: repeat(12, minmax(0,1fr)); grid-template-rows: repeat(6, minmax(0,1fr))`. Cada cartão declara a coluna e a linha (`--c: 1 / span 4; --r: 1 / span 3`). As linhas são frações da altura: **o conteúdo adapta-se ao cartão, o cartão não cresce com o conteúdo**.
- **Cartão:** `min-height: 0; overflow: hidden; container-type: size`. Cabeçalho do cartão fixo (título, ação «Ver …»), corpo `flex: 1`. Os gráficos desenham-se com a medida do corpo (`ResizeObserver`); as listas paginam pela altura (§5.2).

### 3.2 Densidade por altura
| Altura útil | Densidade | Gap | Padding do cartão | Linha de lista | Paginador |
|---|---|---|---|---|---|
| < 760 | compacta | 12 | 16 | 36 | 32 |
| 760–1099 | normal | 16 | 20 | 40 | 36 |
| ≥ 1100 e largura ≥ 2000 | grande | 24 | 24 | 48 | 40 |

### 3.3 O que cede quando falta espaço (por esta ordem)
1. **Texto de apoio** dos cartões (legendas, notas, rodapés marcados como secundários) desaparece na densidade compacta. Nunca leva informação que não esteja noutro sítio (painel ou ajuda).
2. **Listas e tabelas** mostram menos linhas por página (paginação pela altura medida). O paginador diz «Linhas 1–10 de 23».
3. **Gráficos** encolhem até à altura do corpo; o mínimo útil é cerca de 120 px. Abaixo disso, o cartão mostra só o número e «Ver como tabela».
4. **Cabeçalho da página e barra de topo** (largura), sempre igual em todas as páginas a uma dada largura (§3.7):
   - abaixo de 1700 px, a frescura passa à forma curta «Até 12 dez · 14:05», com o texto completo no nome acessível e na dica;
   - na barra, o botão de dois lados e o indicador seguem a tabela da §3.7;
   - abaixo de 1280 px, o Ano passa para uma segunda linha.

   O `h1`, as secções e a ação principal **nunca** encolhem nem saem, e nenhum controlo persistente muda de lugar.
5. **Números P1 nunca saem e nunca descem abaixo do mínimo da escala** (§6.2). Se mesmo assim não couber, é defeito do layout e corrige-se o layout.

### 3.4 Disposição por página (12 × 6)
| Página | Disposição (colunas × linhas) |
|---|---|
| Visão geral › Geral | Disponível 3×3 · Património 3×3 · Dezembro até agora 6×3 / Receitas do mês 4×3 · Objetivos 5×3 · Autonomia 3×3 |
| Visão geral › Ano | 3 números 4×2 cada / O que mudou 4×4 · Receitas e despesas (ou acumulado) 8×4 |
| Despesas › Mês a mês | Tabela do mês 8×6 · Total do mês 4×2 · Maiores do mês 4×4. Vista «Ano inteiro»: grelha 12×6 |
| Despesas › Por categoria | Categorias que mais mudaram 8×6 · Despesas regulares do ano 4×2 · Extraordinárias 4×4 |
| Receitas › Resumo | 3 números 4×2 / Receitas de cada mês 12×4 |
| Receitas › Vencimentos · Outras receitas | tabela 12×6 · lista 8×6 + por categoria 4×6 (sem IRS: decisão 47) |
| Contas › Saldos · Movimentos · Saídas | Contas 8×6 + total por tipo 4×6 · grelha 12×6 · lista 8×6 + total 4×2 |
| Planear › Objetivos · Simular · Autonomia | cartões de objetivos 12×6 · formulário 4×6 + impacto 8×6 · autonomia 6×4 + fundo de emergência 6×4 + composição 12×2 |
| Definições | lista de secções 3×6 · secção 9×6 |

### 3.5 Posições no cabeçalho (decisões 22 e 23; o grupo ao centro foi substituído pelo H)

> **O grupo ao centro foi substituído pelo cabeçalho H (decisão 27, §3.7).** As alternativas ficam na §3.6. As regras desta secção continuam a valer: controlos persistentes, a lista do que muda de lugar na app, cartões, painéis e janelas. O teste e2e proposto mantém-se, com uma diferença: em vez de exigir que o grupo do centro esteja centrado, exige que cada ferramenta (`[data-tool]`) tenha uma só caixa dentro de cada página e que não haja mais de `--space-4` entre vizinhos.

**Modelo (decisões 22 e 23).** Três zonas numa linha de 52 px:

```
| ESQUERDA, presa à margem        |      CENTRO: grupo condicional, centrado      | DIREITA, presa à margem                   |
| [‹ Voltar] h1 · secções          |   [Ano] [Por arrumar · N] [Importar extrato]  | [ação principal] frescura  ↶  ⟳          |
```

Por tipo de página (1280 px; `·` = espaço livre, que nunca fica entre dois botões):
```
Visão geral › Geral   | Visão geral  Geral Ano ·········· [▭ 37] ·········· [+   Adicionar   ] Até 12 dez · 14:05  ↶  ⟳ |
Visão geral › Ano     | Visão geral  Geral Ano ······ [‹ 2026 ›] [▭ 37] ····· [+   Adicionar   ] Até 12 dez · 14:05  ↶  ⟳ |
Despesas (as duas)    | Despesas  Mês a mês  Por categoria ·· [‹ 2026 ›] [▭ 37] [⤓] ·· [+ Adicionar despesa] Até 12 dez · 14:05  ↶  ⟳ |
Receitas (menos IRS)  | Receitas  Resumo Vencimentos Outras receitas IRS · [‹ 2026 ›] [▭ 37] [⤓] · [+ Adicionar receita] Até … ↶ ⟳ |
Receitas › IRS        | Receitas  Resumo Vencimentos Outras receitas IRS ···· [‹ 2026 ›] [▭ 37] ························· Até 12 dez · 14:05  ↶  ⟳ |
Contas                | Contas  Saldos Movimentos Saídas ·········· [‹ 2026 ›] [▭ 37] ························ Até 12 dez · 14:05  ↶  ⟳ |
Planear               | Planear  Objetivos Simular Autonomia ···································· Até 12 dez · 14:05  ↶  ⟳ |
Definições            | Definições ··························································· Até 12 dez · 14:05  ↶  ⟳ |
Página de detalhe     | [‹ Visão geral] Importar extrato ············································ Até 12 dez · 14:05  ↶  ⟳ |
```
(a 1700 px ou mais: «Por arrumar · 37», «Importar extrato» com texto, e frescura longa.)

| Zona | O que tem | Regra |
|---|---|---|
| **Esquerda** | «‹ Voltar a …» (detalhe), `h1`, secções | Começa sempre no mesmo x. Dentro de uma página, o `h1` não muda, por isso as secções não se mexem. Entre páginas, as secções são outras, e o `h1` fica logo a seguir ao título sem espaço reservado. A secção atual tem a largura do negrito reservada (`::after`) |
| **Direita** | frescura, Desfazer, «Ler o ficheiro outra vez» | **Persistentes:** a mesma caixa em todas as páginas, secções e páginas de detalhe, a uma dada largura e estado. O Desfazer fica sempre visível, desativado com o motivo quando não há nada para desfazer ou no modo limitado. A frescura fica junto ao ⟳, porque falam do mesmo (o ficheiro) |
| **Direita, à esquerda da frescura** | ação principal | Ver abaixo |
| **Centro** | Ano, «Por arrumar · N», «Importar extrato» | **Condicionais:** grupo centrado no espaço entre a esquerda e a direita, sem espaços entre eles. Quando um falta, os outros juntam-se e o grupo volta a centrar-se. Não há lugares vazios |

**A ação principal fica presa à direita, não ao centro.** É condicional (Visão geral, Despesas e Receitas, menos IRS), mas é o botão que a pessoa procura mais vezes. É por ela que o dono reparou no problema.
- No centro, mudaria de x entre a Visão geral, as Despesas e as Receitas, e até entre secções (com e sem Ano).
- Presa à direita, logo antes da frescura, tem a **mesma caixa** em todas as páginas onde existe. A largura dela é a do rótulo mais largo, com o rótulo centrado.
- Onde falta, não deixa nenhum espaço entre botões: o que fica à esquerda dela é o espaço livre do centro, e à direita dela só está a frescura, que não se mexe.
- *O dono deve confirmar:* na Visão geral, «Adicionar» fica num botão com a largura de «Adicionar despesa».

**O custo, que é intencional:** os elementos do centro deslocam-se quando o conjunto muda, porque o grupo volta a centrar-se. Dentro de uma página, isto só acontece em dois sítios:
- na Visão geral, Geral ↔ Ano (o Ano aparece);
- em Receitas, Resumo, Vencimentos e Outras receitas ↔ IRS (sai o Importar).

Nada do que é persistente se mexe, nem as secções.

- **Responsivo:** as formas curtas dependem só da largura da janela, nunca da página. Abaixo de 1700 px:
  - a frescura passa à forma curta;
  - «Importar extrato» fica só com o ícone;
  - «Por arrumar» passa a ícone mais o número (o nome acessível mantém «Por arrumar · 37»);
  - a ação principal e as secções ficam com menos padding.
- **A barra de topo** tem a mesma altura nas páginas de detalhe. **Os avisos** entram abaixo do cabeçalho, nunca acima.
- **Cartões:**
  - «Ver …» fica sempre no canto superior direito do cartão, porque existe em todos os cartões que têm detalhe;
  - no paginador, «‹ ›» ficam presos à direita, com o texto do intervalo à esquerda;
  - um paginador que não é preciso desaparece todo, e não fica nenhum espaço entre botões.
- **Painel lateral:** «Fechar» fica sempre em cima à direita.
- **Janelas:** a principal fica em último, à direita, e o «Cancelar» fica logo antes. Um botão condicional (por exemplo, «Remover acerto» só quando se edita) vai para o lado esquerdo do rodapé, como já está na `IrsAdjust`, e nunca entre o «Cancelar» e a principal. Numa janela com tipos (o «Adicionar» da Visão geral), a janela fica ancorada em cima, com a altura do formulário mais alto e o rodapé preso ao fundo.

**Verificação na maqueta:** `verify.cjs` faz estas verificações em todas as páginas, secções e páginas de detalhe, a cada janela e estado:
- **Persistentes:** recolhe a caixa da frescura, do Desfazer, do «Ler», da ação principal, de cada separador de secção e de cada item da barra de topo, e falha se a mesma chave tiver mais de uma caixa. Do `h1` e do «‹ Voltar» compara só o início.
- **Grupo do centro:** falha se não estiver centrado (tolerância de 1 px) ou se houver mais de 16 px entre dois itens seguidos, no centro ou na direita.
- **Lugares vazios:** falha se houver no cabeçalho algum elemento escondido com largura, fora dos botões. Os rótulos alternativos da ação principal ficam dentro do próprio botão.
- **Transbordo:** falha se as secções ou o grupo transbordarem.

**O que hoje muda de lugar na app (`main`, depois da #173: `App.tsx` `.page-head`, `routing.ts`, `styles/shell.css`), confirmado no código:**
1. **`.controls` está encostado à direita (`justify-content: flex-end`) e os filhos são condicionais.** Por isso, tudo o que está à esquerda de um controlo que falta ou que muda de largura desloca-se:
   - a ação principal tem três larguras («Adicionar», «Adicionar despesa», «Adicionar receita»), e por isso o Desfazer, o Ler, o Importar e o Ano mudam de x entre a Visão geral, as Despesas e as Receitas;
   - não há ação principal em Contas, Planear, Definições, Receitas › IRS e Importar extrato, e aí o Desfazer e o Ler saltam para a ponta direita;
   - «Importar extrato» só existe em Despesas e Receitas (menos IRS), e por isso o Desfazer e o Ler deslocam-se a largura dele;
   - o Ano muda de x entre Despesas, Receitas, Contas e Visão geral › Ano, porque o que está à direita dele é diferente;
   - dentro de Receitas, passar de Resumo, Vencimentos ou Outras receitas para IRS tira o Ano, o Importar e a ação, e tudo se desloca.
2. **A altura do cabeçalho varia.** A descrição (`<p>`) tem um comprimento diferente em cada página, e em Receitas há outra no modo líquido. O «‹ Voltar a …» fica numa linha própria por cima do `h1` só em `#extrato`. Com `flex-wrap: wrap` no `.page-head` e no `.controls`, a linha quebra em pontos diferentes conforme a página. Por isso, os controlos (alinhados em baixo) e a `.subnav` (por baixo do cabeçalho) mudam de y entre páginas, e em janelas estreitas os controlos passam para outra linha nas páginas que têm mais controlos.
3. **Secções:** `.subnav-item[aria-current]` passa de 700 para 800, por isso a secção atual alarga e as seguintes deslocam-se ao mudar de secção, em todas as páginas com secções.
4. **Definições:** as secções são uma lista vertical à esquerda (`data-layout="side"`), enquanto nas outras páginas são separadores na horizontal. É coerente dentro de Definições, mas a navegação de secções está noutro sítio. Proposta: manter, porque Definições tem 7 a 8 secções, que não cabem no cabeçalho a 1280. Precisa do «ok» do dono.
5. **`AlertsBanner`** aparece e desaparece conforme os dados, em todas as páginas menos Definições e Extrato, e empurra o conteúdo e as ações dos cartões para baixo. A IA-7 já o tira das páginas.
6. **`StorageNotices`** fica **acima** do cabeçalho e, quando aparece, empurra o cabeçalho todo para baixo. Depende do estado da pasta e não da página, mas deve ir para baixo do cabeçalho.
7. **Janela «Adicionar» da Visão geral:** o `Segmented` troca entre quatro formulários de alturas diferentes. A janela recentra-se na vertical, por isso o seletor de tipos e o botão principal mudam de y a cada troca.
- **Estáveis (confirmado):**
  - a barra de topo: páginas sempre pela mesma ordem, engrenagem no fim, e «Descarregar ficheiro» só no modo limitado, igual em todas as páginas;
  - os rodapés das janelas: `Confirm`, `AccountsExtra`, `Goals`, `Projection`, `SalaryExtras`, `IrsTables`, `IrsAdjust`, todos à direita e com a principal em último;
  - a remoção do IRS no modo líquido: é a última secção, por isso não desloca nenhuma outra.

**Teste e2e proposto para o M4** (`e2e/tests/header-positions.spec.ts`, Playwright, harness com o livro sintético). Os `data-slot` e `data-group` são atributos estáveis para testes e não aparecem na UI.
- **Como percorre:** a 1280 × 650, 1536 × 730 e 1920 × 960, passa **por clique** (como a pessoa faz, e assim também apanha deslocamentos da transição) por todas as rotas de `PAGES` × `SUBS` e pelas páginas de detalhe.
- **Persistentes:** o `boundingBox()` de `[data-slot=fresh|undo|refresh|action]`, de cada separador de secção e de cada item da barra de topo tem de ser um só por chave (0,5 px). Do `h1` e do «‹ Voltar» só o `x`.
- **Grupo do centro** (`[data-group=conditional]`):
  - centrado entre a zona da esquerda e a da direita (1 px);
  - os filhos seguidos, a no máximo `--space-3` uns dos outros;
  - nenhum elemento com `visibility: hidden` ou `opacity: 0` e largura no cabeçalho, fora dos botões.
- **Teclado:** a ordem do Tab segue a ordem visual (esquerda → centro → direita).
- **Modos:** repete em modo líquido (sem IRS) e no modo limitado (o Desfazer fica desativado e no mesmo sítio).
- **Janela «Adicionar»** da Visão geral: muda entre os quatro tipos e exige a mesma caixa para o `Segmented` e para o botão principal.
### 3.6 Três opções de cabeçalho: A, B e C, rejeitadas (só como referência; aprovado: H, §3.7)

> O dono, sobre a §3.5: «Os elementos que ficam no meio por vezes parecem perdidos na página.» **Ficam como referência:** a decisão 27 escolheu o híbrido H, por isso a recomendação de A no fim desta secção já não vale. Na maqueta, o botão «Cabeçalho A / B / C» da barra escura (ou `?hdr=A|B|C`) troca o cabeçalho em todas as páginas. As regras mantêm-se nas três:
> - os controlos persistentes não se mexem;
> - nenhum espaço em branco entre botões;
> - sem lugares vazios;
> - sem scroll.
>
> Capturas a 1280 × 650 em `shots/opcoes/` (`{A,B,C}-{geral,ano,despesas,irs,contas,planear,detalhe}-1280.png`, e `A-despesas-menu-1280.png`).

**A · Cada controlo junto do seu contexto (recomendada).** O cabeçalho fica só com o que é persistente e a ação principal.
```
Visão geral › Geral | Visão geral  Geral Ano ······························ [+   Adicionar   |▾37] Até 12 dez · 14:05 ↶ ⟳ |
Visão geral › Ano   | Visão geral  Geral Ano  ‹ 2026 › ······················ [+   Adicionar   |▾37] Até 12 dez · 14:05 ↶ ⟳ |
Despesas            | Despesas ‹ 2026 ›  Mês a mês  Por categoria ··········· [+ Adicionar despesa|▾37] Até 12 dez · 14:05 ↶ ⟳ |
Receitas › IRS      | Receitas ‹ 2026 ›  Resumo Vencimentos Outras receitas IRS ······················· Até 12 dez · 14:05 ↶ ⟳ |
Contas              | Contas ‹ 2026 ›  Saldos Movimentos Saídas ······································· Até 12 dez · 14:05 ↶ ⟳ |
Planear             | Planear  Objetivos Simular Autonomia ············································ Até 12 dez · 14:05 ↶ ⟳ |
Detalhe             | [‹ Visão geral] Importar extrato ················································ Até 12 dez · 14:05 ↶ ⟳ |
```
- **O ano faz parte do título** nas páginas em que todas as secções são anuais (Despesas, Receitas, Contas). Na Visão geral › Ano, o ano fica logo a seguir às secções. Em ambos os casos é o último elemento da esquerda, por isso nada depois dele se mexe.
- **«Importar extrato» e «Por arrumar» passam para o menu da ação principal**, que passa a ser um botão dividido: «Adicionar despesa | ▾». A seta tem um contador com o número de movimentos por arrumar, e o menu tem «Importar extrato» e «Arrumar 37 movimentos». São três formas de pôr dados no ficheiro, por isso ficam juntas.
- **Prós:**
  - não fica nada solto no cabeçalho;
  - os espaços entre botões são impossíveis por construção;
  - mantém uma só linha (IA-5), sem custo em altura;
  - a ação principal mantém a mesma caixa onde existe.
- **Contras:**
  - «Importar extrato» passa a precisar de mais um clique. Isto **muda a decisão 24**, que o punha como botão secundário em Despesas e Receitas;
  - «Por arrumar» deixa de aparecer em Contas e em Visão geral › Ano, e fica no contador da seta;
  - o botão dividido é um padrão novo, que precisa de menu com teclado (setas, Esc e foco de volta à seta; na maqueta só há Esc e o clique);
  - a tarefa D3 do teste («encontra o Importar») passa a ser o teste crítico desta opção.
- **Custo:** 0 px.

**B · As ferramentas da página a seguir às secções.** Depois de um divisor, encostadas à esquerda.
```
Visão geral › Geral | Visão geral  Geral Ano │ [▭ 37] ············································ [+   Adicionar   ] Até … ↶ ⟳ |
Visão geral › Ano   | Visão geral  Geral Ano │ [▭ 37] [‹ 2026 ›] ································· [+   Adicionar   ] Até … ↶ ⟳ |
Despesas            | Despesas  Mês a mês  Por categoria │ [▭ 37] [‹ 2026 ›] [⤓] ···················· [+ Adicionar despesa] Até … ↶ ⟳ |
Receitas › IRS      | Receitas  Resumo Vencimentos Outras receitas IRS │ [▭ 37] [‹ 2026 ›] ······························ Até … ↶ ⟳ |
Contas              | Contas  Saldos Movimentos Saídas │ [▭ 37] [‹ 2026 ›] ········································ Até … ↶ ⟳ |
Planear / Detalhe   | Planear  Objetivos Simular Autonomia ········································································· Até … ↶ ⟳ |
```
- A ordem é Por arrumar, Ano, Importar, para que, dentro de uma página, só o último apareça ou desapareça (o Ano na Visão geral, o Importar em IRS). Assim nada se mexe dentro de uma página.
- **Prós:**
  - o mais próximo do que já está aprovado (decisão 24 intacta);
  - uma linha, 0 px;
  - as ferramentas ficam presas às secções, e não soltas.
- **Contras:**
  - entre páginas, as ferramentas ficam a x diferentes, porque seguem secções de larguras diferentes;
  - o Ano depois do «Por arrumar» lê-se pior;
  - a 1280, Receitas fica com cerca de 60 px de folga.
- **Custo:** 0 px.

**C · Duas linhas.**
- Linha 1: título, ação principal e persistentes.
- Linha 2: secções à esquerda e uma barra de ferramentas da página encostada à direita: [Importar] [Ano] [Por arrumar].
```
Despesas            | Despesas ······································· [+ Adicionar despesa] Até 12 dez · 14:05 ↶ ⟳ |
                    | Mês a mês  Por categoria ······························· [⤓] [‹ 2026 ›] [▭ 37]          |
Receitas › IRS      | Receitas ································································ Até 12 dez · 14:05 ↶ ⟳ |
                    | Resumo Vencimentos Outras receitas IRS ······························ [‹ 2026 ›] [▭ 37]          |
Planear             | Planear ································································· Até 12 dez · 14:05 ↶ ⟳ |
                    | Objetivos Simular Autonomia                                                                    |
Definições, detalhe | só a linha 1                                                                                   |
```
- O que aparece e desaparece fica à esquerda da barra de ferramentas. Por isso, o Ano e o «Por arrumar» têm o mesmo sítio em todas as páginas onde existem, e as secções começam sempre no mesmo x.
- **Prós:**
  - é a mais estável e a mais arrumada;
  - mantém a decisão 24.
- **Contras:**
  - custa **44 px de altura**, cerca de 8 % da área útil a 1280 × 650;
  - **falha a garantia:** com o aviso «Alterado fora da app», a 1280 × 650 e a 1366 × 657, a Visão geral corta conteúdo (Receitas de dezembro, Autonomia). Teria de haver uma densidade mais compacta;
  - quebra a IA-5 (uma linha);
  - em Definições e nas páginas de detalhe, o conteúdo começa mais acima.

**Verificação** (`node src/verify.cjs`, as três opções por omissão; `--hdr=A` para uma só): **558 verificações de página.**
- **A e B:** 0 falhas.
- **C:** 2 falhas, as descritas acima.
- **1668 comparações de posição:** os controlos persistentes têm a mesma caixa em todas as páginas, e dentro de uma página cada ferramenta (`tool:*`) mantém a caixa. Todas iguais.
- Em nenhuma opção há mais de 16 px entre vizinhos nem lugares vazios.

**Recomendação: A.**
- É a única em que não fica nada a «flutuar», e responde diretamente ao feedback.
- Mantém uma linha e não custa altura.
- Põe cada coisa onde a pessoa a procura: o ano no título que filtra, e importar e arrumar junto do «Adicionar».
- O preço é rever a decisão 24 («Importar extrato» passa para o menu) e validar a tarefa D3 no teste com o agregado.

Se o dono quiser «Importar extrato» visível sem menu, a segunda escolha é **B**, que não custa altura. **C** só se o dono aceitar perder 44 px, o que obriga a mexer na densidade a 1280 × 650.

### 3.7 Cabeçalho H: aprovado (decisões 27 a 34)

Na maqueta é a opção por omissão («Cabeçalho H» na barra escura, ou `?hdr=H`). A, B e C continuam lá como referência.

**Barra de topo** (decisão 28):
```
1280 | ▣ Pé-de-meia ········· (Visão geral  Despesas  Receitas  Contas  Planear) ········· [▭ 37 │ ⎘] (✓ Casa Silva) ⚙ |
1920 | ▣ Pé-de-meia ····· (▦ Visão geral  ↓ Despesas  ↑ Receitas  ⌂ Contas  ⚑ Planear) ····· [▭ Por completar 37 │ ⎘] (✓ Casa Silva  Guardado) ⚙ |
1024 | ▣ ··························· (▦ ↓ ↑ ⌂ ⚑) ··························· [▭ 37 │ ⎘] (✓ Casa Silva) ⚙ |
         marca                    páginas, centradas na barra                 botão de dois lados · indicador · Definições
```
(⎘ = documento com uma seta a entrar: «Importar extrato».)

**Cabeçalho da página, por tipo** (1280 px):
```
Visão geral › Geral | Visão geral  Geral Ano ························································ [+   Adicionar   ] Até 12 dez · 14:05 ↶ ⟳ |
Visão geral › Ano   | Visão geral  Geral Ano ··············· ( ‹  2026  › ) ··························· [+   Adicionar   ] Até 12 dez · 14:05 ↶ ⟳ |
Despesas            | Despesas  Mês a mês  Por categoria ··· ( ‹  2026  › ) ··························· [+ Adicionar despesa] Até 12 dez · 14:05 ↶ ⟳ |
Receitas › IRS      | Receitas  Resumo Vencimentos Outras receitas IRS ( ‹  2026  › ) ··································· Até 12 dez · 14:05 ↶ ⟳ |
Contas              | Contas  Saldos Movimentos Saídas ···· ( ‹  2026  › ) ············································ Até 12 dez · 14:05 ↶ ⟳ |
Planear             | Planear  Objetivos Simular Autonomia ············································································ Até 12 dez · 14:05 ↶ ⟳ |
Definições          | Definições ······································································································ Até 12 dez · 14:05 ↶ ⟳ |
Página de detalhe   | [‹ Visão geral] Importar extrato ················································································ Até 12 dez · 14:05 ↶ ⟳ |
```

**Ano ao centro:**
- É uma pílula com contorno e sombra leve, de 40 px de altura: «‹ 2026 ›» a 20 px e peso 800, com botões redondos de 34 px.
- Fica **centrado no cabeçalho**, e não no espaço que sobra, por isso tem o mesmo x em todas as páginas onde aparece.
- Como está sozinho, quando falta não deixa nenhum espaço entre botões.
- É um grupo «Ano». Quando não há ano seguinte, o botão «›» fica desativado e diz porquê.
- O `h1` mantém o ano para leitores de ecrã.
- A 1280, o caso mais apertado (Receitas, com as quatro secções) fica com cerca de 50 px de folga até à pílula.

**Barra de topo (aprovada, decisões 28 a 33):**
- **Ordem:** marca · páginas (centradas na barra) · **[Por completar · N │ Importar extrato]** · indicador da pasta · Definições.
- **O botão de dois lados** é um grupo «Despesas e receitas» (decisão do dono de 2026-12-17, `barra-topo.md` decisão 37; antes «Registar movimentos») com dois botões numa só pílula.
  - O contador fica do lado esquerdo. Quando chega a 0 e desaparece, o lado «Importar extrato», o indicador e a engrenagem ficam onde estavam, e as páginas não se mexem porque estão centradas na barra.
  - O divisor pertence ao lado do contador, por isso o outro lado não muda de tamanho.
  - Verificado a 768, 900, 1024, 1100, 1280, 1366, 1440, 1536, 1700, 1920, 2400 e 2560 px.
- **Porque é um só botão e não dois:** com as páginas centradas, a direita fica com metade do que as páginas deixam livre. A 1280 isso são cerca de 345 px para o botão, o indicador e a engrenagem. Dois botões separados com texto não cabem, e o botão de dois lados só com ícones ocupa cerca de 110 px.
- **Rótulos por largura:**

  | Largura | Lado do contador | Lado do Importar | Indicador | Páginas |
  |---|---|---|---|---|
  | ≥ 2400 | ícone + «Por completar» + número | ícone + «Importar extrato» | nome + estado (máx. 270 px) | ícone + rótulo |
  | 1920–2399 | ícone + «Por completar» + número | ícone | nome + estado (máx. 270 px) | ícone + rótulo |
  | 1700–1919 | ícone + número | ícone | nome + estado (máx. 220 px) | ícone + rótulo |
  | 1440–1699 | ícone + número | ícone | nome + estado (máx. 220 px) | **só rótulo** (antes, ícone + rótulo a partir de 1440) |
  | 1100–1439 | ícone + número | ícone | **nome + ícone do estado**, sem o texto do estado (máx. 200 px) | só rótulo |
  | 900–1099 | ícone + número | ícone | nome + ícone do estado | só ícones |
  | 768–899 | ícone + número | ícone | **só o ícone do estado** | só ícones |

  **Decisão 29:** para que as páginas fiquem centradas, o indicador perde o texto do estado («Guardado») abaixo de 1440 px. Passa a mostrar o estado só pelo ícone (✓, aviso, documento), sempre com forma e não só com cor. O estado completo fica no nome acessível e no popover. Os estados longos («Alterado fora da app», «Modo limitado · tudo descarregado») terminam em «…» quando não cabem. O dono aceitou.
- **Contador:**
  - **Texto:**
    - rótulo «Por completar» e número;
    - nome acessível «Por completar · 37: 30 despesas e 7 receitas por completar em 2026», que contém o texto visível (WCAG 2.5.3);
    - a dica é «30 despesas e 7 receitas por completar em 2026», montada com `Intl.ListFormat('pt-PT')`, plural sem «(s)» e sem o lado que for 0.
  - **Sem ícone de aviso:** o ícone é uma bandeja.
  - **O ano da contagem:** o ano escolhido. Nas páginas sem ano, é o último ano escolhido na app ou, se não houver, o atual (decisão 31).
  - **A 0 desaparece** (decisão 31). Quando desaparece, nada mais na barra se mexe.
  - **O clique abre o painel lateral** «Por completar», em qualquer página:
    - subtítulo «Despesas e receitas sem descrição ou sem categoria, até hoje.» (desde a #327 as despesas também podem estar sem categoria);
    - cada linha leva ao movimento;
    - quando a lista fica vazia com o painel aberto: «Está tudo completo.» e «Todas as despesas e receitas de 2026 têm descrição e categoria.»
- **Importar extrato:**
  - o ícone é um documento com uma seta a entrar, sem nuvem nem seta de upload;
  - o nome acessível é «Importar extrato», e a dica «Importar extrato do banco (PDF)»;
  - leva a `#extrato` e, nessa página, fica marcado como atual (`aria-current="page"`, preenchido).
- **Modo limitado:** os dois lados continuam disponíveis, e importar grava em memória. «Descarregar ficheiro» continua à direita do indicador (§2 de `barra-topo.md`). Isso muda o x da engrenagem, mas só quando o estado da pasta muda, não ao navegar.
- **Demonstração:** o contador mostra o número dos dados de exemplo, e «Importar extrato» usa um extrato de exemplo, sintético e com a forma da `fixture_workbook.py` (decisão 33).
- **Desfazer** (copy):
  - é `aria-disabled`, por isso continua focável, e o motivo vem por `aria-describedby` e pela dica;
  - sem histórico: «Não há nada para desfazer.»;
  - no modo limitado: «No modo limitado não dá para desfazer, porque não há cópias de segurança.»
  - **Correção de facto (#193, não é decisão):** no modo limitado e na demonstração o motor guarda as cópias de segurança em memória, e o Desfazer **funciona** (verificado no modo worker: «Última alteração desfeita.»). Por isso, a implementação não o desativa nesses modos e este texto não é usado.

**Abaixo da garantia (fallback):**
- Abaixo de 1280 px, o Ano passa para uma segunda linha, centrado.
- Abaixo de 1100 px, a ação principal fica só com o «+» (o nome fica no nome acessível e na dica), e as secções passam a deslizar para o lado se não couberem.
- Verificado a 1100, 1024 e 768: sem sobreposições e sem scroll horizontal da página.

**Verificação** (`node src/verify.cjs` verifica só o H, que está aprovado; `--hdr=H,A,B,C` inclui as opções rejeitadas): **H com 186 verificações de página e 0 falhas.** Com as quatro opções são 744 verificações, e as 2 falhas são de C (§3.6). A barra de topo do H foi verificada à parte, a 12 larguras de 768 a 2560:
- as páginas estão centradas na barra (1 px);
- com 37 e com 0 por completar, nenhum item se mexe;
- não há sobreposições, e há pelo menos 8 px entre as páginas e o botão de dois lados;
- nos estados «Alterado fora da app» e modo limitado, não há sobreposições nas 6 janelas da matriz.
- **Posições:** 2154 comparações, todas iguais. Os controlos persistentes do cabeçalho, os separadores, o Ano e os itens da barra de topo têm cada um uma só caixa.
- **Ano:** centrado no cabeçalho (1 px).
- **Espaços e lugares vazios:** nenhum espaço maior que 16 px entre vizinhos e nenhum lugar vazio.
- **Barra de topo:** páginas centradas, sem sobreposições, e nada se mexe quando o contador vai a 0 (768–2560).
- **Abaixo de 1280:** o cabeçalho sem sobreposições a 1100, 1024 e 768.

**Teste e2e para o M4.** É o da §3.5, com estas diferenças:
- o Ano (`[data-slot=year]`) tem de ter uma só caixa e ficar centrado no cabeçalho;
- na barra, a todas as larguras de 768 a 2560, as páginas ficam centradas (1 px); com o livro sintético com N > 0 e depois com tudo completo, os itens da barra (`[data-bar]`, o indicador e a engrenagem) não se mexem;
- o clique no contador abre o painel e, com Esc, o foco volta ao contador.

**Capturas** em `shots/opcoes/`:
- `H-{geral,ano,despesas,irs,contas,planear,detalhe}-1280.png`;
- `H-classificar-painel-1280.png`;
- `H-barra-{768,1024,1920}.png` e as versões `-zero` (contador a 0);
- o painel «Por completar» está em `H-classificar-painel-1280.png`.

**Respostas do dono:** as decisões 29 a 34, no topo, respondem às seis perguntas que aqui estavam. Não fica nenhuma pergunta aberta sobre o H.
---

## 4. Modelo de conteúdo por página

Legenda: **P1** sempre visível na página principal · **P2** ao pedir, no **painel lateral** · **P3** numa **página de detalhe** (com scroll), noutra página, ou **remover**. Entre parênteses, a referência da investigação.

### 4.1 Visão geral › Geral (o ecrã de casa)
Dois níveis de leitura (investigação §3.2): **de longe**, a linha de cima (Disponível, Património, gasto do mês com a palavra de estado); **de perto**, a linha de baixo.

| Bloco | Nível | Conteúdo P1 | P2 (painel) | P3 |
|---|---|---|---|---|
| **Disponível agora** (J1) | herói | Valor; variação desde o início do mês em palavras («+285 € desde o início do mês»); «Na conta principal.» (decisão 21; cede) | Contas que somam o Disponível e **últimos movimentos com data** | Contas › Saldos |
| **Património** (decisão n.º 4) | herói | Valor; variação a 12 meses; linha dos últimos 12 meses | — | **Página de detalhe «Evolução do património»** (`#dashboard/patrimonio`): gráfico com projeção, «Projetar até», Total/Por tipo, cada ano, tabela mês a mês |
| **Dezembro até agora** (J2, J4, J6) | herói | Gasto até ao último dia com registos; **palavra de estado com ícone** («Dentro do habitual», «Acima do habitual», «Abaixo do habitual», com tolerância de ±5%); barra do mês com a marca do habitual até essa data; «Mais do que o habitual: Restauração, +20 €» [copy: era «Mais do que o costume»] (1 frase do antigo «Em resumo», a categoria abre o painel); etiqueta «despesas até 12 dez» | **Categorias do mês** contra o habitual e **últimas despesas com data** (D1) | Despesas › Mês a mês |
| **Receitas de dezembro** (J3) | perto | Recebido de esperado («1 850 € de 3 400 € recebidos»); uma linha por fonte com estado (ícone + texto: «recebido a 1 dez», «esperado por volta de 23 dez»); etiqueta «Por receber» / «Tudo recebido» [copy: era «falta receber / tudo recebido»; glossário §5] | — | Receitas › Resumo |
| **Objetivos** (J5) | perto | **Todos os objetivos, paginados dentro do cartão** (decisão 15), os atrasados primeiro, com barra e estado em texto («atrasado», «a tempo», «quase atingido», «sem prazo») [copy: «quase» sozinho é ambíguo] | Detalhe do objetivo (falta, precisa por mês, ritmo, contas) | Planear › Objetivos |
| **Autonomia** (J8, #181, #182) | perto | «Sem receitas, dava para 8 meses» (Disponível + poupanças) [copy: era «sem rendimentos»; «rendimento» é só de contas]; barra do fundo de emergência | — | Planear › Autonomia |

**Sai da Geral:** «Últimos 12 meses» e «Desde o início» (o delta fica no Património; o resto na página de detalhe) · «Onde está» e «Por conta» (anéis → Contas › Saldos) · gráfico grande do património e os seus controlos (→ página de detalhe) · «Por ano» (→ página de detalhe do património) · faixa «Por nomear» (→ botão «Por arrumar · 37»).

**Regra «≤ 4 de longe» (H11):** a linha de cima tem 3 números grandes; a de baixo usa letra de leitura sentada. Se o teste O1–O3 falhar, a primeira coisa a mudar é o tamanho ou a palavra de estado, não acrescentar blocos.

### 4.2 Visão geral › Ano (substitui Ano + Análise)
Três perguntas, sem configurar nada antes de ver. Usa o seletor de ano. Compara sempre com o ano anterior; dezembro conta «ao ritmo atual» e aparece tracejado.

| Pergunta | P1 | P2 (painel) | P3 |
|---|---|---|---|
| **Como vai o ano?** (J7) | Receitas · Despesas regulares · **Saldo previsto em 2026** (com a taxa de poupança no rodapé) [decisão 18], cada um com a diferença para 2025 | — | — |
| **O que mudou?** (J6) | 4 frases: poupança contra 2025; as 2 categorias que mais subiram; as 2 que mais desceram; extraordinárias à parte. Os nomes das categorias são botões | Categoria: 12 meses contra o habitual, cada mês abre as despesas | Despesas › Por categoria |
| **Como vamos acabar?** (J7) | Gráfico «Receitas e despesas de cada mês» ou, no segmentado, «Saldo acumulado: 2026 face a 2025» [decisão 18]. «Ver como tabela» pagina dentro do cartão | **Um mês** (clicar numa barra): despesas por categoria | **«Comparar períodos»** (`#dashboard/ano/comparar`): predefinições Este mês · Ano até hoje · Últimos 12 meses, Comparar com, previsão, mês a mês. É o que hoje é a Análise, para quem a quer |

**Sai:** os 8 períodos, o mês de referência, «Comparar com» e «Incluir previsão» da página (→ página de detalhe) · 6 números com delta (→ 3) · «Receitas por fonte» (→ Receitas) · tabela de categorias (→ Despesas › Por categoria e página de detalhe) · «Margem de segurança» (→ Planear › Autonomia) · «Até ao fim do ano» e «Próximos 12 meses» (o primeiro vira o «Saldo previsto em 2026»; o segundo vai para a página do património).

### 4.3 Despesas
| Secção | P1 | P2 (painel) | P3 |
|---|---|---|---|
| **Mês a mês** | **Vista «Um mês»** (por omissão, mês corrente): categorias por grupo com o valor do mês, o habitual (até ao último dia com registos, no mês corrente) e a diferença; ‹ mês ›; paginação pela altura com o nome do grupo repetido («Saúde e bem-estar (cont.)»). Total do mês com o estado. Maiores do mês. **Vista «Ano inteiro»:** grelha categorias × meses; mostra os meses que cabem (12 a partir de cerca de 1440 px, menos abaixo, com ‹ › de meses) e pagina as linhas | **Célula** (categoria × mês): despesas com **data** e descrição, «Adicionar despesa», menu de cada despesa (editar, mover, copiar). É o painel que já existe, à direita | — |
| **Por categoria** | **«Categorias que mais mudaram»** (decisão 20): categorias regulares, «Este mês» face ao habitual até à data, «Ano até hoje» face ao mesmo período de 2025, ordenadas pela maior diferença, com barra divergente; segmentado «Este mês» / «Ano até hoje». Despesas regulares do ano. Extraordinárias com o total | Categoria (igual ao da §4.2) | **«Todas as categorias»** (`#despesas/analise/categorias`): procura, ordenação, peso, linha de 12 meses |

- **Botão secundário «Importar extrato»** no cabeçalho de Mês a mês (decisão n.º 6). Ação principal: «Adicionar despesa».
- **Sai:** a ajuda com `=SUM(…)` e «na folha» (→ ajuda, em linguagem corrente) · taxa de poupança e números duplicados de Por categoria · anel por grupo (a lista ordenada responde melhor).

### 4.4 Importar extrato (`#extrato`, página de detalhe, com scroll)
- Entradas: «Adicionar» da Visão geral (ligação no fim do painel de adicionar), botão secundário em Despesas e Receitas (todas as secções menos IRS, decisão 24), e «Importar extrato» na barra de topo, em todas as páginas (decisão 27). O «Voltar» regressa à página de onde se veio (fica guardado ao entrar; na falta dele, Visão geral).
- Passos: **1. Ficheiro e período** · **2. Rever** · **3. Concluído**. No passo 2, a página mostra os grupos um a seguir ao outro (**Por registar** · **Já registados** · **Fora do período** · e, se houver, **Parecem receitas** e **Registados, mas não estão no extrato**) [copy: era «Por adicionar» (glossário §6: «Por registar») e «Sem movimento no extrato»], cada um com a tabela Data · Descrição · Tipo (**despesa** ou **receita**, com etiqueta de texto) · Valor · Categoria. Uma barra de ações fixa em baixo: «Voltar» · resumo («18 despesas e 3 receitas por registar») · **«Adicionar 21 movimentos»**.
- O extrato traz as **datas** de cada movimento e preenche descrições em falta nos que já estavam registados.
- Em vez de uma categoria, um movimento pode ter uma **conta** (dinheiro que passou para ela ou veio dela) e um crédito pode ser o **vencimento** de uma pessoa (#335, decisões do dono de 2026-12-28). Um vencimento por receber que o extrato mostre vem já escolhido, e fica como recebido ao guardar.
- No passo 1 escolhe-se também a **conta do extrato** (#344, decisão do dono de 2026-12-28), «Conta principal» por omissão. No extrato de outra conta, cada movimento começa em «Fora das contas»; pode ser com outra conta, um rendimento (crédito) ou uma despesa com categoria (débito). Não há receitas nem vencimentos, e o saldo do fim do mês é o dessa conta.
- O passo 3 confirma («21 movimentos registados. Podes desfazer a importação toda de uma vez.» [copy]) e liga a Despesas e Receitas.
- Uma ação = uma gravação = um Desfazer (invariante do `CLAUDE.md`): «Adicionar 21 movimentos» é um único commit.

### 4.5 Receitas
| Secção | P1 | P2 (painel) | P3 |
|---|---|---|---|
| **Resumo** | Receitas do ano (recebido e previsto) · **Por receber** · Média por mês com a diferença para 2025 · Receitas de cada mês por fonte (Ana, Bruno, Outras receitas, «Por receber» tracejado) | **Por pessoa** (decisão 48) | — |
| **Vencimentos** | Uma pessoa de cada vez (segmentado); tabela por mês (líquido e estado com ícone e texto), paginada (decisão 48) | Mês: o líquido, os outros valores do recibo e o estado | — |
| **Outras receitas** | Lista com **data**, descrição, categoria e valor, paginada · total por categoria | Editar uma receita, ou dizer que era um movimento de outra conta ou um vencimento (#348) | — |

**Sai:** o anel «Por fonte» e os números por pessoa (cada pessoa aparecia 3 vezes) · «Receitas por ano» (→ página do património, «Cada ano») · «Outras receitas por categoria» do Resumo (→ Outras receitas).

### 4.6 Contas (passa a ter secções)
| Secção | P1 | P2 (painel) |
|---|---|---|
| **Saldos** | Contas agrupadas por tipo, com **titulares** (iniciais com nome acessível, #185), banco, variação no ano e saldo · total em contas com a divisão por tipo (barra + valores e percentagens) | **Conta:** saldo, titulares, **IBAN mascarado com «Copiar»** (#184), movimentos com data, «Reforçar» e «Tirar dinheiro» |
| **Movimentos** | Grelha contas × meses (janela de meses), reforços e rendimentos | Movimentos desse mês, registar |
| **Saídas** | Lista com data, conta, «Para onde foi» e valor · total do ano | «Tirar dinheiro de uma conta» (formulário, decisão DW-10 de juntar as duas formas) |

A gestão de tipos de conta e de contas passa para Definições › Contas e poupança (já lá existe a secção).

### 4.7 Planear
| Secção | P1 | P2 (painel) |
|---|---|---|
| **Objetivos** | Cartões (os que cabem; paginados), com estado em texto e ícone, barra, «Precisas de X por mês · estás a pôr Y» [copy] | Detalhe e edição; «Adicionar objetivo» |
| **Simular** (#180) | Até existir: estado vazio de `barra-topo.md` §7, com a ligação corrigida para a página do património. Proposta para quando existir: formulário à esquerda, efeito no património, na autonomia e nos objetivos à direita | — |
| **Autonomia** (#181, **#182 dentro desta secção**) | Meses sem receitas (com e sem investimentos) [copy] · «Fundo de emergência: 4 de 6 meses» [copy: era «contra a meta»] · de onde vem a autonomia | Cenários (por fazer) |

### 4.8 Definições
- Lista de secções à esquerda (como em `barra-topo.md` §5), uma secção por ecrã.
- Listas longas (categorias, contas) mostram um resumo por grupo, paginado; **editar um grupo abre o painel lateral** (com scroll).
- **Aparência** ganha «Voltar à Visão geral» (ligado por omissão, decisão 12; §7.5). É preferência do browser, como o tema.
- **Ficheiro e cópias** (DW-7) mostra «O ficheiro é lido outra vez quando voltas a esta janela e a cada 5 minutos.» [copy: glossário «Ler o ficheiro outra vez»]

### 4.9 Cabeçalho e transversais
- **P1:** frescura (§7.3), Desfazer, «Ler o ficheiro outra vez», ação principal. Os persistentes ficam presos às margens (§3.5). **P1 só onde existe:** o Ano, ao centro (decisão 34). «Por completar · N» e «Importar extrato» passaram para a barra de topo (decisão 27).
- **P1 (raro e crítico):** o aviso «Alterado fora da app» (§7.4) e o aviso de ano por preparar ficam por cima da grelha. Quando aparecem, a grelha perde a altura deles; a densidade e a paginação absorvem a diferença (verificado na maqueta com o aviso ligado).
- **P3:** as notas técnicas dos cartões passam para ajuda, sem jargão de folha.

---

## 5. Padrões para conteúdo grande sem scroll na página

### 5.1 Painel lateral ou página de detalhe
| | **Painel lateral** | **Página de detalhe** |
|---|---|---|
| Para quê | Consultar e fechar, sem perder o contexto: categorias do mês, uma categoria, uma célula, um mês, uma conta, um objetivo, «Por completar», adicionar, formulários curtos | Análise longa ou trabalho com várias partes: evolução do património, comparar períodos, todas as categorias, importar extrato |
| Abre com | Botão com nome e ícone de painel («Ver categorias e últimas despesas ◫»), linha ou célula da tabela, nome de categoria ou objetivo. Clique ou Enter/Espaço | Ligação com seta («Ver evolução ›»). Clique, Enter, ou abrir em separador novo (é um `<a href>`) |
| Pista visível | Sempre um texto «Ver …» com o ícone de painel; o cursor sozinho não chega (investigação §3.3) | Texto «Ver …» com a seta › |
| Posição | À direita, de baixo do cabeçalho até ao fundo, largura `min(440px, 38vw)`. Tapa a coluna da direita, **nunca o Disponível** (D6) | Substitui a grelha; a barra de topo fica fixa |
| Scroll | Sim, dentro do painel | Sim, a página inteira; `scroll-padding-top` para o foco não ficar tapado pela barra |
| Endereço | Não muda (é passageiro). Se o painel já aberto for de outro bloco, o conteúdo troca | `#dashboard/patrimonio`, `#dashboard/ano/comparar`, `#despesas/analise/categorias`, `#extrato` |
| Fechar e voltar | «Fechar» (×), **Esc**, ou abrir outro bloco. O foco volta ao elemento que abriu. O bloco de origem fica marcado (contorno de 2 px) enquanto o painel está aberto | **Voltar do browser** ou a ligação «‹ {página de origem}» no cabeçalho. O foco vai para o `h1` |
| Semântica | `role="dialog"` **não modal** (`aria-modal="false"`), com `aria-labelledby` no título; a página continua utilizável. **Diverge de `barra-topo.md` §1.2** (modal, com véu): por decidir, §13 | Página normal, `h1` próprio; a navegação marca a página-mãe |
| Movimento | Entra da direita com `--motion-duration-enter`; com animações reduzidas, só aparece | Transição de página normal |

- **Ações de escrita nunca no clique de um bloco de olhar.** Abrir um painel é só ler; escrever exige um botão com nome dentro do painel (investigação §3.6).
- Painel não modal: o Tab sai do painel para a página. Abrir move o foco para o «Fechar» do painel (primeiro elemento), o que anuncia o título.

### 5.2 Paginação pela altura (o padrão base)
- **Linhas de altura fixa** (`--size-row`). Linhas por página = `floor((altura do corpo − cabeçalho da tabela − paginador) / altura da linha)`. Recalcula-se ao mudar o tamanho da janela; a página atual mantém-se se ainda existir.
- O paginador só aparece quando há mais de uma página: pontos (forma), «Linhas 1–10 de 23» (`aria-live="polite"`), ‹ › com nome acessível («Página seguinte»). Teclado: Tab até ‹ ›.
- Em tabelas agrupadas, uma página nunca começa com uma linha órfã: repete o grupo com «(cont.)».
- **Preferida a scroll interno.** Regiões com scroll dentro de uma página principal: **nenhuma** na v1. Se um dia for precisa uma, é exceção justificada neste documento, com foco no próprio contentor (`tabindex="0"`, nome acessível) e sem roda do rato a «roubar» o scroll.

### 5.3 Casos concretos
| Conteúdo | Padrão |
|---|---|
| Grelha de despesas | Página principal: vista «Um mês» paginada por grupos; vista «Ano inteiro» com janela de meses e linhas paginadas; a célula abre o painel. **Sem** página de detalhe: é trabalho semanal e tem de estar à mão (T1, T5) |
| Importar extrato | **Página de detalhe** `#extrato` (decisão n.º 6), com scroll e barra de ações fixa. Os grupos ficam todos na página para se verem de uma vez (T3) |
| Definições | Página principal sem scroll; editar listas longas no painel lateral (com scroll) |
| Tabelas dos gráficos («Ver como tabela») | Dentro do mesmo cartão, paginadas; o botão alterna para «Ver gráfico» |
| Vencimentos, Outras receitas, Saídas, Movimentos | Página principal paginada; editar no painel |
| Histórico longo (património mês a mês, categorias com procura e ordenação, comparar períodos) | Página de detalhe |

---

## 6. Tipografia, leitura de longe e tokens novos

### 6.1 Leitura de longe (Hipótese a validar em O1–O7)
Regra prática da investigação §3.2: altura das maiúsculas ≈ 1/200 da distância. As maiúsculas da Plus Jakarta Sans têm cerca de 0,72 do corpo.

| Ecrã | px por mm (aprox.) | Herói (Disponível) | Lê-se a (aprox.) | Números secundários |
|---|---|---|---|---|
| Monitor 24" 1920 × 1080 a 100 % (janela 1920 × 960) | 3,6 | 70 px → maiúsculas de cerca de 14 mm | cerca de 2,8 m | Património 54 px (cerca de 2,2 m); KPI 42 px (cerca de 1,7 m) |
| Monitor 27" 2560 × 1440 a 100 % (janela 2560 × 1300) | 4,3 | 94 px → cerca de 16 mm | cerca de 3,1 m | KPI 56 px (cerca de 1,9 m) |
| Portátil 14" 1366 × 768 (janela 1366 × 657) | 4,3 | 48 px → cerca de 8 mm | cerca de 1,6 m | KPI 29 px (cerca de 1 m) |
| Portátil 15,6" 1920 × 1080 a 125 % (janela 1536 × 730) | 5,0 | 56 px → cerca de 8 mm | cerca de 1,6 m | KPI 32 px (cerca de 0,9 m) |

Tamanhos medidos na maqueta (Chromium). Leitura: «de passagem a 1,5 m» só funciona bem no monitor; num portátil, os heróis leem-se a cerca de 1,5 m e o resto sentado. Isto é para O1 e O7 confirmarem.

Os rótulos em maiúsculas de 13 px leem-se só sentado: por isso o estado nunca depende deles (tem palavra própria junto ao número).

### 6.2 Escala dos números (cresce com a janela e com o cartão)
- **Herói:** `clamp(34px, min(9vh, 27cqh, 17cqw), 104px)`. **Herói secundário** (Património, gasto do mês): `clamp(30px, min(7.4vh, 22cqh, 13cqw), 88px)`. **KPI:** `clamp(22px, min(4.4vh, 17cqh, 12cqw), 56px)`. As unidades `cq*` (do cartão, `container-type: size`) garantem que o número cabe no seu cartão; `vh` dá a escala ao ecrã.
- Máximo de 6 números a contar a partir de 0 por página (`movimento.md` §3), só ao carregar a página e ao mudar de período. **Nunca nas releituras automáticas** (ficheiro relido de 5 em 5 min ou ao voltar à janela): aí o valor troca sem contagem e com o realce estático de `movimento.md`. Com animações reduzidas, nunca contam.

### 6.3 Tokens novos (para `tokens.json`; todos com uso na maqueta)
| Token | Valor | Uso |
|---|---|---|
| `--size-pagebar` | 52px | cabeçalho de uma linha |
| `--dash-cols` / `--dash-rows` | 12 / 6 | grelha do painel |
| `--gap-dash` | 16 (12 compacta, 24 grande) | gap da grelha (substitui `--gap-cards` nas páginas principais) |
| `--pad-dash-x` / `--pad-dash-y` | 32 / 16 (12 compacta; 48 grande) | margens do conteúdo |
| `--pad-card-dash` | 20 (16 compacta, 24 grande) | padding dos cartões do painel (hoje `--pad-card` 26) |
| `--size-row` | 40 (36 compacta, 48 grande) | linha de lista e de tabela, base do paginador |
| `--size-pager` | 36 (32, 40) | paginador |
| `--text-hero-num`, `--text-kpi-dash`, `--text-card-title`, `--text-dash-body` | ver §6.2; título `clamp(15px,1.9vh,20px)`; corpo `clamp(14px,1.55vh,17px)` | escala do painel |
| `--breakpoint-h-compact` | 760px (altura) | densidade compacta |
| `--breakpoint-pagebar-full` | 1700px | frescura longa e rótulo de «Importar extrato» |
| `--breakpoint-guarantee-w` / `-h` | 1280px / 650px | garantia sem scroll (testes) |

**Nota de contraste encontrada na maqueta:** texto `--color-positive` sobre `--color-positive-soft` em claro dá **4,35:1** (falha 4,5:1 com 14 px). Nas pílulas e etiquetas positivas uso `--color-accent-text` (já existe): **6,99:1**. Vale a pena ver se o código atual usa o par que falha (pílula «good» dos KPI).

Pares novos medidos (WCAG 2.2, fórmula de luminância relativa): texto secundário sobre o gradiente do herói 5,71 (claro) e 6,43 (escuro); negativo sobre o seu fundo 4,76 / 6,98; aviso 5,13 / 8,84; positivo (com `accent-text`) 6,99 / 7,57; barra do mês: preenchimento sobre trilho 5,44, marca sobre trilho 12,75; pontos do paginador `border-strong` 3,91 (forma, mín. 3).

---

## 7. Ecrã sempre aberto

### 7.1 Tema à noite
O tema por omissão é **Sistema**, e com ele o escuro entra à noite se o computador o fizer (já é assim, `theme.tsx`). Não há horário próprio na app. No escuro, sem brancos puros em áreas grandes (os tokens já o garantem). O7 testa com luz baixa.

### 7.2 Ecrã a adormecer
O ecrã adormece segundo as opções de energia do sistema (decisão 10). A app não pede para o manter ligado nem tem opção para isso. Ao acordar, a releitura da §7.3 corre antes de mostrar números.

### 7.3 Frescura: duas idades

> **O cartão do mês da Visão geral › Geral (#200):** a disposição, os nomes («Despesas regulares», «Total»), o limiar da frase da categoria e o texto junto ao estado seguem [cartao-mes.md](cartao-mes.md) (opção B, decisões do dono de 2026-12-18), que prevalece sobre o que esta secção e a §4.1 dizem do cartão.

> **Só a despesa prevista (2026-12-18, #211; [ADR-0006](../../../adr/0006-datas-nos-itens-e-fundo-de-emergencia.md), decisão 13), prevalece sobre o que está abaixo:** o mês habitual deixa de existir. A referência do cartão do mês e das categorias é a despesa prevista (o mês inteiro, como na nota seguinte), e não a média das despesas regulares; «habitual» passa a «previsto» nos textos («Dentro do previsto», coluna «Previsto»). Os pormenores estão em [cartao-mes.md](cartao-mes.md).
>
> **Decisão do dono (2026-12-18): o habitual até hoje é o mês habitual inteiro; nenhuma categoria é proporcional aos dias.** Prevalece sobre o que esta secção e a §4.1 dizem do «habitual até a data» e da «marca do habitual até essa data». Consequências na implementação (#197):
> - O cartão do mês compara o gasto com o mês habitual inteiro (±5 %, decisão 14). A barra tem a marca do mês habitual e a legenda «mês habitual: 683 €»; deixa de haver «habitual até 12 dez».
> - Um mês a decorrer fica muitas vezes «Abaixo do habitual». Por isso, quando o estado é «Abaixo», o cartão diz «O mês ainda não acabou e o mês habitual é um mês completo.» O painel do mês diz sempre «Categorias face ao mês habitual. O mês ainda não acabou e pode haver despesas por registar.»
| O quê | Onde | Texto (proposta para o copywriter) |
|---|---|---|
| Até quando há registos | Cabeçalho, sempre; etiqueta no cartão do mês | «Despesas até 12 dez» (data da última despesa registada no mês corrente) |
| Quando a app leu o ficheiro | Cabeçalho, sempre; popover do indicador | «ficheiro lido às 14:05» (hoje) · «ficheiro lido ontem às 18:20» · «ficheiro lido a 12 dez» (`voz.md`, tempo relativo) [copy: era «atualizado às»; ver nota no fim] |
| Forma curta (< 1700 px) | Cabeçalho | «Até 12 dez · 14:05», com o texto completo na dica e no nome acessível |
| Modo limitado | Cabeçalho, com ponto de aviso | «Ficheiro aberto às 09:12» |

- **Até haver datas nas entradas (#189):** «Despesas até» é o dia da última despesa registada no mês (decisão 11). **A confirmar com o backend:** o livro guarda valores por categoria e mês, sem dia; o dia teria de vir da última gravação no mês (histórico de alterações ou cópias de segurança) ou de outro sinal do motor. Se não houver forma fiável, mostra-se só «Despesas de dezembro» até a #189 chegar, e o ritmo compara com o habitual até hoje, com um aviso de que o mês pode estar incompleto.
- **Com datas nas entradas** (#189), «Despesas até» passa a ser a data mais recente com movimento.
- Se «Despesas até» tiver mais de 7 dias, o ponto passa a aviso e o cartão do mês diz «Sem despesas registadas desde 12 dez» [copy: era «Faltam registos desde»]. O estado do ritmo continua a comparar só até essa data, para não dizer «abaixo do habitual» por falta de registos.
- **Releitura automática:** ao voltar à janela (`visibilitychange`, `focus`) e a cada 5 minutos com a janela visível, a app vê se o ficheiro mudou (data de modificação) e relê-o se sim. Em modo completo é barato; sem mudança, não faz nada além de atualizar «ficheiro lido às».
- **Mudança de dia e de mês com a app aberta:** a releitura recalcula «hoje». Pedido ao QA: teste com a app aberta à meia-noite de 31 dez → 1 jan (investigação §3.5).

### 7.4 Ficheiro alterado fora da app (#74)
- Num ecrã que só se olha, a app pode nunca gravar e nunca dar pela mudança. Com a releitura da §7.3, a mudança deteta-se sem gravar.
- **Sem alterações por guardar na app:** relê em silêncio, troca os valores sem contagem, «ficheiro lido às» muda. Não há aviso: o utilizador não perdeu nada.
- **Com alterações por guardar** (caso raro, por exemplo a meio de uma edição): indicador «Alterado fora da app» (aviso) e a faixa por cima da grelha com o texto de `mensagens.md` (`external_change`) e «Usar a versão do ficheiro». A grelha perde a altura da faixa e continua sem scroll (verificado).

### 7.5 Marcas no ecrã (burn-in)
Risco baixo (LCD na maioria; OLED em alguns portáteis e monitores). Medidas baratas, sem nada visível:
- Elementos fixos de alto contraste são poucos (barra de topo e números). No escuro, os números já não são branco puro.
- **«Voltar à Visão geral»** depois de 10 minutos sem mexer (decisão 12: ligado por omissão; desliga-se em Definições › Aparência). Evita que uma página de trabalho fique dias aberta. Não volta se houver um painel com um formulário por gravar ou uma edição a meio: nesse caso espera.
- O ecrã adormece pelo sistema (decisão 10), por isso não há deslocação de píxeis (decisão 13).

### 7.6 Separador em segundo plano
O browser pode congelar ou descartar o separador. Ao voltar, a releitura da §7.3 corre antes de mostrar números; se o separador foi descartado, a app arranca de novo e a frescura é a do arranque. Nunca mostrar números antigos sem a idade ao lado.

---

## 8. Acessibilidade (WCAG 2.2)

- **Nada só pela cor:** estados do mês, das receitas e dos objetivos têm ícone e palavra; diferenças têm sinal (+/−) e seta; «Por receber» é tracejado e com texto; despesa/receita no extrato tem etiqueta.
- **Teclado:** tudo o que abre painel é `button` ou célula com `role="button"` e `tabindex="0"` (Enter e Espaço). Painéis: foco no «Fechar» ao abrir, Esc fecha, o foco volta à origem (verificado na maqueta). Páginas de detalhe: ligações reais, Voltar do browser, foco no `h1`.
- **Foco visível e nunca tapado (2.4.11):** nas páginas principais não há scroll, por isso nada passa por baixo da barra; nas de detalhe, `scroll-padding-top` (como em `barra-topo.md` §2). O painel começa abaixo do cabeçalho.
- **Alvos:** mínimo 24 × 24 (2.5.8) para rato; a maioria dos controlos tem 36–44 px. Os botões do paginador têm 32 × 28.
- **Gráficos:** nome acessível com a leitura principal («Património de jan 2024 a dez 2026…; hoje 78 493 €»), dica com rato, tabela alternativa paginada. Paleta das séries validada (4 séries, claro e escuro, separação para daltonismo ≥ 14,5 ΔE).
- **Paginação anunciada** (`aria-live="polite"` no «Linhas 1–10 de 23»); mês e ano dos seletores também.
- **Movimento:** com animações reduzidas, o painel aparece sem deslizar e os números não contam. Releituras nunca animam.
- **Zoom:** a 200 % uma janela de 1920 × 960 fica com 960 × 480 CSS e cai no empilhamento com scroll (§2). É o comportamento certo (1.4.10 Reflow); não é falha da garantia.
- **Não avaliado:** leitores de ecrã reais, axe na implementação, `forced-colors`. Não se afirma conformidade antes disso.

---

## 9. Mudanças à IA e à barra de topo (aprovadas pelo dono, decisão 9)

Conflitos com `barra-topo.md` (aprovado), resolvidos assim, com a evidência:

| # | Hoje (`barra-topo.md`) | Proposta | Evidência |
|---|---|---|---|
| IA-1 | Visão geral: Geral · Ano · **Análise** | **Geral · Ano**. `#dashboard/analise` redireciona para `#dashboard/ano`. Nova página de detalhe `#dashboard/ano/comparar` | Investigação §1.3; decisão do dono n.º 3 |
| IA-2 | Despesas: Mês a mês · Por categoria · **Importar extrato** | Despesas: **Mês a mês · Por categoria**. **`#extrato`** é página de detalhe própria; `#despesas/extrato` e `?add=extrato` redirecionam para `#extrato` | Decisão do dono n.º 6 |
| IA-3 | Contas sem secções | **Saldos · Movimentos · Saídas**; `#contas` → `#contas/saldos`; `#contas/liquidacoes` → `#contas/saidas` (decisão 16) | Investigação §1.6 (Confirmado: 4 blocos que não cabem) |
| IA-4 | Simular liga a «Ver a projeção atual» → `#dashboard/analise` | Liga a `#dashboard/patrimonio` | Investigação §1.7 (C, H4) |
| IA-5 | Cabeçalho da página não fixo, com descrição, ações que passam à linha de baixo | **Uma linha de 52 px**, sem descrição, ano colado ao `h1`, ordem de cedência da §3.3; nas páginas de detalhe, «‹ origem» antes do `h1` | Investigação §3.1 (cerca de 60 px recuperados). Medido na maqueta: cabe em todas as janelas da matriz |
| IA-6 | Contorno da barra depois de 4 px de scroll e `scroll-padding-top` em todas as páginas | Só nas páginas de detalhe (as principais não fazem scroll) | Investigação, conflito (2) |
| IA-7 | «Por nomear» (`AlertsBanner`) em todas as páginas anuais | Contador **«Por completar · N»** na barra de topo, que abre o painel (decisões 27 e 30) | Investigação §1.1 |
| IA-8 | Ano em Contas? (não estava) | O seletor de ano passa a aparecer em Contas (saldos, movimentos e liquidações são por ano) e em Visão geral › Ano | Coerência H4: o ano muda o que se vê |
| IA-9 | `ligar-pasta.md` regra [T] e #188 | Fora do âmbito (só PC) | Decisão do dono n.º 1 |

A barra de topo em si (68 px, 5 páginas, roda dentada, indicador sempre visível) **não muda**. Cabe nas 6 janelas da matriz (verificado).

---

## 10. Datas nas despesas e receitas (decisão n.º 5)

- O P1 não depende de datas (funciona só com o mês, como hoje).
- Com datas, ganham: os painéis de **últimas despesas** e **últimos movimentos** (ordenados por data), o painel da **célula** (cada despesa com dia), **Outras receitas** e **Saídas** com a coluna Data, e a **frescura** «Despesas até …» passa a ser exata.
- O formulário «Adicionar» ganha **Data** (hoje por omissão). O extrato preenche-a.
- Sem data (entradas antigas): o painel mostra só o mês («dez»), sem inventar um dia.
- Impacto no livro e no motor: por definir com o backend e o arquiteto (onde guardar a data sem partir a compatibilidade). Fora deste documento.

---

## 11. Teste com o agregado (o dono conduz)

Protocolo, guião e modelo de notas: [investigacao.md](investigacao.md) §4. A maqueta tem o botão **«Tarefas do teste»** com as tarefas O1–O7, D1–D6, T1–T5 e a resposta certa calculada dos dados sintéticos.

O que este desenho precisa que o teste confirme:
1. **O1–O3 de pé a 1,5 m, em ≤ 5 s, por todas as pessoas** (Disponível, estado do mês, receitas do mês). Se falhar: maior, palavra de estado, posição; não mais blocos.
2. **O4: a pessoa lê «Despesas até 12 dez» como «os números vão até dia 12».** Se confundir com «ficheiro lido às», revemos o texto.
3. **«Dentro do habitual» comparado com quê** (H3): pedir para explicar. A referência é o habitual até ao último dia com registos.
4. **D1–D6:** percebem que «Ver …» abre detalhe; fecham com Esc, × ou clicando noutro bloco; distinguem painel e página (H7); com o painel aberto ainda veem o Disponível.
5. **Roda do rato:** registar quem roda numa página principal e o que procurava. Se ≥ 2 pessoas, a página esconde algo esperado.
6. **Ano (3 perguntas):** O6 e reação à vista Ano sem explicação: «diz em voz alta o que esta página te diz».
7. **T1 (Restauração de março) e T5 (mês passado):** chegam com ‹ › e com a célula, sem procurar scroll.
8. **Janela:** em que PC fica aberta, a que distância, a que horas, maximizada ou a meio ecrã (decide P1).

---

## 12. Verificação da maqueta (feita)

`node src/verify.cjs` sobre a maqueta v2 (Chromium do repositório em `e2e/node_modules`, só leitura), sobre `painel.html?app`:
- **19 páginas principais** (todas as secções, incluindo 5 de Definições) × **6 janelas** da matriz, com a pasta guardada (claro); Geral, Despesas, Receitas e Extrato também com «Alterado fora da app» (escuro, com a faixa) e com o modo limitado: **186 verificações, 0 falhas**.
- Cada verificação: sem scroll vertical nem horizontal do documento (páginas principais); nenhum cartão, corpo ou lista com conteúdo cortado; nenhuma região com scroll interno; o cabeçalho e a barra sem transbordo nem sobreposição de elementos; sem erros de JavaScript.
- Painel: abre, o foco entra, a página continua sem scroll; Esc fecha e o foco volta ao botão de origem. Página de detalhe: endereço próprio, faz scroll, o Voltar do browser regressa. Abaixo da garantia (1100 × 560): scroll vertical permitido, horizontal 0.
- **Posições (decisões 22 e 23):** 432 verificações de controlos persistentes (chave × janela × estado), 0 falhas. Em todas as páginas, o grupo do centro está centrado, sem espaços e sem lugares vazios.
- Capturas do cabeçalho H em `shots/` (as restantes geram-se com `node src/verify.cjs`).
- **Não verificado:** leitores de ecrã, axe, `forced-colors`, zoom real, browsers além do Chromium, a maqueta noutro idioma (#178: os textos em inglês são, em média, mais curtos, mas o cabeçalho deve ser medido outra vez).

---

## 13. Decisões tomadas e o que fica em aberto

As 8 perguntas da v1 estão respondidas (decisões 8 a 15 no topo). Fica em aberto:
1. **Backend:** o motor consegue dar o dia da última despesa registada no mês antes da #189 (§7.3)?
2. **Painel lateral modal ou não modal** (decide-se depois de D6, decisão 26). `barra-topo.md` §1.2 descreve um `<dialog>` **modal**, com véu e foco preso. Este documento (§5.1) propõe-no **não modal**, sem véu, para que o Disponível continue legível com o painel aberto (tarefa D6 da investigação). Não foi uma das IA aprovadas: precisa de decisão do dono, de preferência depois de D6 no teste com o agregado.
3. **Medir a janela real** do PC de casa (para confirmar a densidade e a leitura de longe da §6.1).
4. Tudo o que o teste com o agregado (§11) decidir.
5. **Posições fixas (§3.5):**
   - confirmar na maqueta a ação principal presa à direita, e «Adicionar» com a largura de «Adicionar despesa» na Visão geral;
   - confirmar as duas deslocações do grupo do centro dentro de uma página (Geral ↔ Ano; IRS);
   - o texto do Desfazer desativado no modo limitado vai ao copywriter.
6. `barra-topo.md` passou a chamar «Ler o ficheiro outra vez» ao botão, como a app e a maqueta. Só a decisão 6, que é histórica, ainda diz «Atualizar».

## Entradas a acrescentar ao glossário (quando os documentos da #187 entrarem no repositório)

| Termo | Usar para | Evitar | Nota |
|---|---|---|---|
| **o habitual** | o ritmo do mês: a média dos últimos 12 meses de despesas regulares, proporcional aos dias com registos («Dentro do habitual», «habitual até 12 dez») | «o costume», «a média» no texto por omissão | Decisão 20. Só para o ritmo do mês |
| **regulares** (despesas regulares) | as despesas que não são extraordinárias | «fixas», «habituais», «recorrentes» | Decisão 20. Oposto de «Extraordinária» |
| **Por completar** | despesas e receitas sem descrição ou sem categoria | «Por arrumar», «Por nomear», «Por classificar», «pendentes» | Decisão 30. Contador «Por completar · 37» na barra de topo; dica «30 despesas e 7 receitas por completar em 2026»; painel «Por completar»; vazio: «Está tudo completo.» |
| **ficheiro lido às …** | quando a app leu o ficheiro de dados pela última vez | «atualizado às», «sincronizado» | Decisão 19. Tempo relativo de `voz.md` («ontem às», «a 12 dez») |
| **IRS a receber / IRS a pagar** | a estimativa do resultado da declaração de IRS de cada pessoa | «acerto previsto», «reembolso» no título | «acerto» fica para o recibo de vencimento |
| **Saídas** | secção de Contas com o dinheiro tirado das contas | «Liquidações», «resgates» | Decisão 16. A ação é «Tirar dinheiro de uma conta» |
| **Movimentos** | reforços e rendimentos de uma conta; e as linhas de um extrato | «transações», «lançamentos» | Decisão 17 |
| **Saldo previsto / Saldo acumulado** | receitas − despesas do ano, previsto ou acumulado mês a mês | «Poupança prevista», «Balanço» | Decisão 18 e decisão do glossário de 2026-12-16 |
| **conta principal** | a conta cuja coluna «Disponível» dá o Disponível | «contas à ordem» (no apoio do Disponível) | Decisão 21. «contas à ordem» já não aparece no painel |

## Textos para o copywriter

> **Revisto pelo copywriter (2026-12-16).** As alterações no corpo do documento estão marcadas com «[copy]». Lista original: «Disponível agora», «Dezembro até agora», «Dentro/Acima/Abaixo do habitual», «habitual até 12 dez», «Mais do que o costume:», «falta receber / tudo recebido», «esperado por volta de …», «Sem rendimentos, dava para», «Despesas até 12 dez · atualizado às 14:05», «Faltam registos desde …», «Por arrumar», «Ver …», «O que mudou face a 2025» e as 4 frases, «Comparar períodos», «Todas as categorias», «Tirar dinheiro de uma conta», «Voltar à Visão geral», textos do extrato, «Linhas 1–10 de 23».

Dinheiro sempre com U+00A0 (`1 234,50 €`, `+20 €`), sinal menos U+2212 (`−20 €`), `5%` sem espaço.

| Onde | Texto final | Nota |
|---|---|---|
| Visão geral, cartão 1 | **Disponível agora** · «+285 € desde o início do mês» · «Na conta principal.» | Decisão 21 |
| Cartão do mês | **{Mês} até agora** («Dezembro até agora») | Mês com maiúscula só por abrir o título |
| Estado do mês | **Dentro do habitual** · **Acima do habitual** · **Abaixo do habitual** | Sempre com ícone |
| Marca da barra | «habitual até 12 dez» | |
| Frase do mês | «Mais do que o habitual: Restauração, +20 €» | Era «costume»: um só termo |
| Etiqueta do cartão | «despesas até 12 dez» | |
| Receitas do mês | título **Receitas de dezembro** · «1 850 € de 3 400 € recebidos» · «recebido a 1 dez» · «esperado por volta de 23 dez» · etiqueta **Por receber** / **Tudo recebido** | Glossário §5 |
| Autonomia | «Sem receitas, dava para 8 meses» · «Fundo de emergência: 4 de 6 meses» | «rendimento» é só de contas |
| Objetivos | «atrasado» · «a tempo» · «quase atingido» · «sem prazo» · «Precisas de 150 € por mês · estás a pôr 120 €» | |
| Cabeçalho, longo | «Despesas até 12 dez · ficheiro lido às 14:05» · «… ficheiro lido ontem às 18:20» · «… ficheiro lido a 12 dez» | Evita «atualizado» (o glossário reserva «Ler o ficheiro outra vez» e afasta «Atualizar») e separa melhor as duas idades (O4) |
| Cabeçalho, curto | «Até 12 dez · 14:05»; nome acessível = texto longo | |
| Modo limitado | «Ficheiro aberto às 09:12» | |
| Registos antigos (> 7 dias) | «Sem despesas registadas desde 12 dez» | Diz o facto sem culpar |
| Fallback sem dia (§7.3) | «Despesas de dezembro» · aviso «O mês pode ainda não estar todo registado.» | |
| Botão ⟳ | dica e nome acessível **Ler o ficheiro outra vez** | Não «Atualizar» (glossário §2; mensagens.md App.tsx:263) |
| Por arrumar | **Por completar · 37** (decisão 30); dica «30 despesas e 7 receitas por completar em 2026» | Termo novo: ver glossário |
| Pistas | «Ver …» + ícone de painel ou seta › (ex.: «Ver categorias e últimas despesas», «Ver evolução») | voz §5 |
| Ano, cartão 1 | **Como vai o ano?** · Receitas · Despesas regulares · Saldo previsto em 2026 | Decisão 18 |
| Ano, cartão 2 | **O que mudou face a 2025** · frases: «Poupaste mais 1 200 € do que em 2025, ao ritmo atual.» · «Subiram mais: Restauração (+340 €) e Casa (+210 €).» · «Desceram mais: Transportes (−180 €) e Lazer (−90 €).» · «Extraordinárias à parte: 2 400 € (obras).» | Categorias como botões; sem setas só de cor |
| Ano, cartão 3 | **Como vamos acabar?** · «Receitas e despesas de cada mês» / «Saldo acumulado: 2026 face a 2025» · «Ver como tabela» / «Ver gráfico» | |
| Páginas de detalhe | **Comparar períodos** · **Todas as categorias** · **Evolução do património** · voltar: «‹ Visão geral» | Na página do património, «projeção» é permitida (glossário §3) |
| Contas | «Tirar dinheiro de uma conta» (Saídas) · «Tirar dinheiro da conta» (painel de uma conta) | Glossário §4 |
| Aparência | **Voltar à Visão geral** · apoio: «Ao fim de 10 minutos sem mexer, a app volta à Visão geral. Não volta se tiveres alterações a meio.» | |
| Extrato, passos | **1. Ficheiro e período** · **2. Rever** · **3. Concluído** | |
| Extrato, grupos | **Por registar** · **Já registados** · **Fora do período** · **Parecem receitas** · **Registados, mas não estão no extrato** | Glossário §6 |
| Extrato, barra | «18 despesas e 3 receitas por registar» · **Adicionar 21 movimentos** · Concluído: «21 movimentos registados. Podes desfazer a importação toda de uma vez.» | Plural com `plural()`; 1 → «Adicionar 1 movimento» |
| Paginador | «Linhas 1–10 de 23» · botões «Página anterior» / «Página seguinte» · grupo continuado: «Saúde e bem-estar (cont.)», nome acessível «(continuação)» | |
