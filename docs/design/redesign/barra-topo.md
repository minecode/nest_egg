# Barra de topo e organização das páginas (#173, fecha #175)

> Para: frontend (implementação antes do M4) e QA. Estado: **aprovado para implementação**, 2026-12-16 (com as decisões 7 e 8 do mesmo dia).
> Maqueta: [barra-topo.html](barra-topo.html). Abre-se sem servidor e sem rede. A barra escura não faz parte do produto: muda a largura, o tema, as animações, a língua, o estado da pasta e o assistente, e mostra a ordem do Tab. Também tem endereços antigos para testar.
> Base: [direcoes.md](direcoes.md) (B, Aurora), [tokens-proposta.md](tokens-proposta.md), [movimento.md](movimento.md) #3 e #16, [ultimas-alteracoes.md](ultimas-alteracoes.md) §3, [../ligar-pasta/ligar-pasta.md](../ligar-pasta/ligar-pasta.md) §5 e §7. Código de partida: `routing.ts` (`NAV`, `SUBS`, `ADD_KINDS`, `parseHash`), `Sidebar.tsx`, `App.tsx`, `primitives/Popover.tsx` (`Tooltip kind="label"`).

> **Decisões do dono (2026-12-17, revisão da implementação da #193)**: prevalecem sobre o resto deste documento.
> 37. O grupo do botão de dois lados chama-se **«Despesas e receitas»** (nome acessível), e não «Registar movimentos».
> 38. **Na demonstração, a frescura diz «Dados de exemplo»**, em tom neutro (sem ponto de aviso) e na mesma caixa da frescura.
> 39. **Janela «Adicionar» com tipos:** uma só altura para todos os tipos, que chega para Despesa, Outra receita e Acontecimento sem scroll (`--size-dialog-add`, 640 px, limitada pela janela do browser). O formulário de Vencimento, mais alto, faz scroll dentro do corpo da janela. O seletor de tipos fica em cima e o rodapé com o botão fica preso ao fundo, sempre no mesmo sítio.
> 40. **«Descarregar ficheiro»** (modo limitado) só mostra o texto a partir de **2400 px**; abaixo, só o ícone, com dica. Com as páginas centradas, não há espaço para o texto mais cedo.
> 41. A instrução de ano em falta mantém a palavra «separadores» (exceção registada); fica uma issue para uma ação «Preparar {ano}».

> **Decisão do dono (2026-12-16, painel lateral)**: prevalece sobre a §1.2 e sobre a decisão 26. O painel lateral **não é modal**: abre à direita sem véu, sem prender o foco, e a página por trás continua visível e utilizável. Esc fecha e devolve o foco a quem o abriu. Pormenor em `painel/painel.md` (decisão 36, §5.1).

> **Decisões do dono (2026-12-16)**: prevalecem sobre o resto deste documento e sobre a proposta que lhe deu origem.
> 1. Páginas, por esta ordem: **Visão geral · Despesas · Receitas · Contas · Planear** (Planear tem as secções Objetivos · Simular · Autonomia). As **Definições** são um ícone de roda dentada no fim da barra. A secção «Análise» das Despesas passa a chamar-se «Por categoria». Os endereços antigos redirecionam.
> 2. O **tema** só se muda em Definições › Aparência. Não há nenhum controlo de tema na barra.
> 3. **Nunca há duas linhas.** Abaixo de `--breakpoint-compact` (1100 px), a navegação mostra só ícones: cada um tem nome acessível e dica visível, e a página atual distingue-se pela forma e por `aria-current`. É a regra que já estava em `tokens-proposta.md`.
> 4. Ações principais com nome explícito: «Adicionar despesa», «Adicionar receita» e, na Visão geral, «Adicionar» com escolha do tipo.
> 5. «Planear» e «Autonomia» estão aceites. O copywriter ainda os revê antes de entrarem no glossário.
> 6. O Ano, o Desfazer e o Atualizar ficam no cabeçalho da página.
>
> **Decisões do dono (2026-12-16, mais tarde no mesmo dia)**: prevalecem sobre as anteriores.
> 7. Os extratos também trazem receitas, por isso **«Importar extrato» deixa de ser uma secção de Despesas**. Passa a ser uma **página de detalhe** própria, `#extrato`, fora da navegação de topo. Chega-se lá pelo «Adicionar» da Visão geral e por um botão secundário «Importar extrato» no cabeçalho das Despesas e das Receitas. Os endereços antigos redirecionam para `#extrato` (§1.1).
> 8. **Regra dos detalhes:** as páginas de topo mostram só o essencial, sem scroll num ecrã de computador (o conteúdo é redesenhado na #187). Quando é preciso ver mais, abre-se um **painel lateral** ou uma **página de detalhe** própria, e aí pode haver scroll (§1.2).
>
> **Decisões do dono (2026-12-16, aprovação do modelo de conteúdo da #187, `painel.md` §9, na pasta de trabalho da #187)**: prevalecem sobre as anteriores. O desenho de referência das páginas é a maqueta `painel.html` da #187.
> 9. **IA-1:** a Visão geral fica com **Geral · Ano**; a secção «Análise» sai e `#dashboard/analise` redireciona para `#dashboard/ano`. A comparação avançada passa a página de detalhe `#dashboard/ano/comparar`; a evolução do património passa a `#dashboard/patrimonio`.
> 10. **IA-2:** confirma a decisão 7 (`#extrato`, página de detalhe).
> 11. **IA-3:** Contas passa a ter as secções **Saldos · Movimentos · Saídas** (nome da decisão 17); `#contas` abre `#contas/saldos`. **Substituída em 2026-12-28 (#334, ADR-0012):** as saídas são movimentos; Contas = Saldos · Movimentos.
> 12. **IA-4:** «Ver a projeção atual» (Simular, §7) leva a `#dashboard/patrimonio`.
> 13. **IA-5:** o **cabeçalho da página tem uma só linha de 52 px** (`--size-pagebar`), **sem descrição**: `h1` com o seletor de ano colado, secções na mesma linha, ações à direita (§5).
> 14. **IA-6:** as páginas de topo não fazem scroll a partir de 1280 × 650 de área útil, por isso o **contorno inferior da barra e o `scroll-padding-top` só se aplicam às páginas de detalhe** (§2).
> 15. **IA-7:** a faixa «Por nomear» (`AlertsBanner`) sai das páginas e dá lugar a um botão **«Por arrumar · N»** no cabeçalho, que abre a lista num painel lateral.
> 16. **IA-8:** o **seletor de Ano** aparece também em **Contas** (as três secções) e em **Visão geral › Ano**.
>
> **Decisões do dono (2026-12-16, nomes propostos pelo copywriter para a #187)**: prevalecem sobre as anteriores.
> 17. A secção «Liquidações» de Contas passa a chamar-se **«Saídas»**. Contas fica com **Saldos · Movimentos · Saídas**; a rota é `#contas/saidas`, e `#contas/liquidacoes` redireciona para lá. Altera a decisão 11. **Substituída em 2026-12-28 (#334, ADR-0012):** as saídas são movimentos; Contas = Saldos · Movimentos.
> 18. «Movimentos» fica com os dois usos: a secção de Contas e as linhas de um extrato.
> 19. A frescura diz **«ficheiro lido às 14:05»**, e não «atualizado às» (§5).
> 20. «Poupança prevista» passa a **«Saldo previsto em 2026»** e «Poupança acumulada» passa a **«Saldo acumulado»**.
> 21. «habitual» fica reservado ao ritmo do mês (comparação com os meses anteriores); as categorias fixas chamam-se **«regulares»**.
>
> **Decisão do dono (2026-12-16, posições fixas)**: prevalece sobre as anteriores.
> 22. **Os botões nunca mudam de lugar quando se anda entre páginas ou secções**, porque isso confunde e parece que o mesmo botão passou para outro sítio. Cada controlo do cabeçalho tem um lugar fixo, igual em todas as páginas e secções a uma dada largura. Um controlo que não se aplica guarda o lugar dele, vazio ou desativado com o motivo, e nunca encolhe. A regra vale também para as secções, as ações dos cartões, os paginadores e os botões dos painéis e janelas (§5).
>
> **Decisões do dono (2026-12-16, respostas sobre as posições fixas)**: prevalecem sobre as anteriores.
> 23. **Afinação da 22:** os botões e títulos que só aparecem em algumas páginas **não deixam espaços em branco entre botões** onde faltam. Ficam num **grupo ao centro**. Os controlos que existem em todas as páginas ficam presos às margens e nunca mudam de lugar. Não há lugares vazios reservados (§5).
> 24. «Importar extrato» aparece **só em Despesas e Receitas**: em todas as secções delas, menos IRS.
> 25. Definições **mantém a lista de secções à esquerda**.
> 26. Painel lateral (§1.2) modal ou não modal: **decide-se depois** do teste com o agregado (tarefa D6 da #187).
>
> **Decisões do dono (2026-12-16, respostas sobre o cabeçalho H)**: prevalecem sobre as anteriores. **O cabeçalho H fica aprovado.** As opções A, B e C da #187 foram rejeitadas.
> 29. Entre 1100 e 1439 px, o indicador da pasta mostra o ícone e o nome da pasta, sem o texto do estado. O estado continua no ícone, na dica, no nome acessível e no popover.
> 30. O nome do contador é **«Por completar»** (definitivo). Substitui «Por arrumar» e «Por nomear».
> 31. O contador desaparece quando chega a 0. Nas páginas sem ano, conta o último ano escolhido ou, se não houver, o ano atual.
> 32. O clique no contador abre o painel lateral com a lista.
> 33. Na demonstração, «Importar extrato» usa um extrato de exemplo.
> 34. O Ano aparece em todas as secções de Receitas (incluindo IRS) e de Contas. Na Visão geral, só em Ano.

> **Decisão do dono (2026-12-16, barra de topo no cabeçalho H)**: prevalece sobre o que está abaixo dela.
> 28. **A navegação da barra fica centrada.** Os itens novos não a podem tirar do centro. Se faltar espaço, «Importar extrato» e o contador juntam-se **num só botão com dois lados**, ao lado do indicador da pasta: o contador de um lado, «Importar extrato» do outro. Abaixo de 1100 px os dois lados mostram só ícones e o número. O contador chama-se «Por completar» (decisão 30).

> **Decisão do dono (2026-12-16, cabeçalho híbrido «H»)**: prevalece sobre as anteriores, incluindo a 23 e a 24 onde houver conflito.
> 27. **«Importar extrato» e o contador de movimentos por classificar saem do cabeçalho da página e passam para a barra de topo, ao lado do indicador da pasta**, visíveis em todas as páginas. «Por classificar» é um nome provisório, à espera da proposta do copywriter.
>
>     **No cabeçalho da página, o Ano é o único elemento condicional:** fica ao centro, com mais destaque, e só nas páginas que têm ano. O cabeçalho fica assim:
>     - à esquerda, [‹ origem], `h1` e secções;
>     - ao centro, o Ano;
>     - à direita, a ação principal, a frescura, o Desfazer e «Ler o ficheiro outra vez».
>
>     As decisões 22 e 23 (posições fixas e nenhum espaço entre botões) e a IA-5 mantêm-se. Especificação: §2 e §5, e `painel.md` §3.7 da #187.

## 1. Arquitetura de informação

| # | Página | Chave | Secções (chave › rótulo) | Ação principal |
|---|---|---|---|---|
| 1 | Visão geral | `dashboard` | `geral` Geral · `ano` Ano (decisão 9) | «Adicionar» (escolhe o tipo) |
| 2 | Despesas | `despesas` | `tabela` Mês a mês · `analise` **Por categoria** | «Adicionar despesa»; secundária «Importar extrato» (decisão 24) |
| 3 | Receitas | `receitas` | `resumo` Resumo · `vencimentos` Vencimentos · `outras` Outras receitas · `irs` IRS (escondido no modo líquido) | «Adicionar receita»; secundária «Importar extrato» (nenhuma das duas aparece em `irs`) |
| 4 | Contas | `contas` | `saldos` Saldos · `movimentos` Movimentos (decisões 11 e 17, revistas em 2026-12-28 pela #334) | — (cada secção tem as suas ações; «+ Movimento» e «+ Rendimento» em Movimentos) |
| 5 | **Planear** | `planear` | `objetivos` Objetivos · `simular` Simular · `autonomia` Autonomia | — (os Objetivos mantêm os seus botões dentro da página) |
| — | Importar extrato (página de detalhe, fora da barra) | `extrato` | — | — (o fluxo tem os seus próprios passos) |
| ⚙ | Definições | `definicoes` | Categorias · Contas e poupança · Pessoas · Vencimento · Tabelas de IRS · Projeção · Aparência (Tema e Animações) · mais tarde, `ficheiro` Ficheiro e cópias (DW-7, [ultimas-alteracoes.md](ultimas-alteracoes.md)) | — |

- Os rótulos de topo não passam de 12 carateres e os das secções de 16.
- Os grupos «Dinheiro» e «Ferramentas» desaparecem.
- Saem da navegação: o seletor de workspace e os nomes das pessoas (passam para o popover do indicador, §4) e o seletor de tema (fica em Definições › Aparência).
- **Seletor de Ano:** aparece onde já aparece hoje (`isYearly`) e também em Contas e em Visão geral › Ano (decisão 16). Não aparece em Visão geral › Geral, em `#extrato` (o extrato tem o seu período, STMT-1), no Planear nem nas Definições.
- **«Adicionar» na Visão geral:** abre o diálogo Adicionar com um seletor de tipo, por esta ordem: Despesa (escolhido à partida) · Vencimento · Outra receita · Evento. No rodapé do diálogo aparece a ligação «Importar extrato», que leva a `#extrato` e fecha o diálogo. Nas Despesas, o diálogo abre só com Despesa. Nas Receitas, abre com Vencimento e Outra receita, como hoje.

### 1.1 Endereços antigos e novos

| Antigo | Novo (canónico) | Estado |
|---|---|---|
| `#dashboard`, `#dashboard/ano` | iguais | — |
| `#dashboard/analise` | `#dashboard/ano` | **novo** (decisão 9) |
| — | `#dashboard/patrimonio`, `#dashboard/ano/comparar`, `#despesas/analise/categorias` | **novo** (páginas de detalhe da #187) |
| `#patrimonio`, `#dashboard/resumo` | `#dashboard` | já existe |
| `#vencimentos` | `#receitas/vencimentos` | já existe |
| `#receitas/*`, `#definicoes/*` | iguais | — |
| `#contas` | `#contas/saldos` | **novo** (decisão 11) |
| `#contas/liquidacoes` | `#contas/saidas` | **novo** (decisão 17) |
| `#despesas`, `#despesas/analise` | iguais (a chave `analise` mantém-se e só muda o rótulo) | — |
| `#extrato`, `?add=extrato` | `#extrato` (página de detalhe; `?add=extrato` passa a `#extrato`) | mantém-se; deixou de ser item da barra |
| `#despesas/extrato` (só existiu durante a implementação da #173) | `#extrato` | **novo** |
| `#objetivos`, `#planear/objetivos` | `#planear` | **novo** |
| — | `#planear/simular`, `#planear/autonomia` | **novo** (marcadores de lugar, §7) |

O redirecionamento usa `history.replaceState`, como hoje, para não deixar entradas a mais no Voltar. O tipo `Page` perde `objetivos` e ganha `planear`. `extrato` continua a ser uma página, mas fora de `NAV`.

### 1.2 Painel lateral e página de detalhe (decisão 8)

As páginas de topo cabem num ecrã sem scroll. O que não cabe não se encolhe nem se esconde num acordeão: abre-se de uma de duas formas.

| | **Painel lateral** | **Página de detalhe** |
|---|---|---|
| Quando | Ver ou editar o detalhe de **um** elemento sem perder o contexto (os movimentos de uma categoria num mês, o detalhe de uma conta, um objetivo) | Uma **tarefa com vários passos** ou com muito conteúdo (importar um extrato; mais tarde, Ficheiro e cópias e a lista completa das últimas alterações) |
| Forma | `<dialog>` modal encostado à direita, largura `min(480px, 40vw)`, altura total abaixo da barra, com título, botão Fechar (`IconButton`) e scroll interno | Página com endereço próprio (`#extrato`), fora da navegação de topo; a barra continua fixa e a página pode ter scroll |
| Teclado e foco | Foco no título ao abrir, foco preso no painel, Esc e Fechar fecham, o foco volta ao elemento que o abriu | Foco no `h1` ao chegar (`focusHeading`); a ligação «Voltar» é o primeiro elemento do conteúdo |
| Endereço | Não muda (o painel é efémero). Se um dia for preciso partilhar um detalhe, passa a página de detalhe | Muda; o Voltar do navegador funciona |
| Movimento | Entra da direita com `transform: translateX` e `--motion-duration-enter`; com «Animações» Reduzidas, só opacidade | Igual às outras páginas (`movimento.md` #3) |
| Fundo | O resto da página fica atrás de um véu (`backdrop`), sem scroll | — |

**Página de detalhe na barra:** nenhum item da navegação fica com `aria-current`, e por isso a pílula não aparece. Antes do `h1`, na mesma linha do cabeçalho (decisão 13), há uma ligação «‹ Voltar a {página de origem}», que volta à página de onde a pessoa veio (Despesas, Receitas ou Visão geral). Se a pessoa chegou por um endereço direto, a ligação diz «‹ Voltar à Visão geral». O cabeçalho mostra o `h1` «Importar extrato», o Desfazer e «Ler o ficheiro outra vez»; não há Ano nem ação principal, e os controlos da direita ficam no mesmo sítio (decisões 22 e 23).

O painel lateral é um primitivo novo (`SidePanel`, sobre o `Dialog` do M2). Desenha-se e implementa-se na #187, quando a primeira página precisar dele.

## 2. A barra

Ordem no DOM, que é também a ordem visual e a do Tab: **saltar para o conteúdo → marca → navegação (5) → [Por completar · N │ Importar extrato] → indicador da pasta → [Descarregar ficheiro, só no modo limitado] → Definições** (decisões 27 e 28). É uma grelha de três colunas, `minmax(0,1fr) auto minmax(0,1fr)`, com a **navegação centrada na barra**. A marca fica encostada à esquerda, e o resto encostado à direita.
- **Botão de dois lados**, grupo «Despesas e receitas» (decisão 37):
  - o contador fica do lado esquerdo, e quando chega a 0 desaparece sem mexer em nada;
  - o divisor pertence ao lado do contador, para que o outro lado não mude de tamanho;
  - o contador abre o painel lateral «Por completar»;
  - «Importar extrato» (dica «Importar extrato do banco (PDF)», ícone de documento com seta a entrar) leva a `#extrato` e fica marcado como atual nessa página.
- **Verificado na maqueta da #187**, a 12 larguras de 768 a 2560: a navegação fica centrada, nada se mexe quando o contador desaparece e não há sobreposições, também nos estados «Alterado fora da app» e modo limitado.
- **A tabela abaixo muda para caber com a navegação centrada** (o ponto 3 é a decisão 29):
  1. A navegação só mostra ícone e rótulo a partir de 1700 px (antes, a partir de 1440).
  2. O botão de dois lados mostra ícones e número abaixo de 1920 px, o texto «Por completar» a partir de 1920 e os dois textos a partir de 2400.
  3. **O indicador mostra o nome e só o ícone do estado entre 1100 e 1439 px** (máx. 200 px), e só o ícone abaixo de 900. O estado fica sempre no nome acessível e no popover. Entre 1440 e 1919 o máximo é 220 px, e a partir de 1920 é 270 px; os estados longos terminam em «…». **Alinhado com a implementação (#193):** 200 / 220 / 272 px; além disso, o máximo nunca passa do espaço que a coluna da direita deixa depois de reservar o lado do contador, «Importar extrato», a engrenagem e (no modo limitado) «Descarregar ficheiro». Assim, nada se mexe quando o contador chega a 0, mas um nome de pasta longo é cortado mais cedo.

| Largura | Marca | Navegação | Indicador | Descarregar (modo limitado) | Margem lateral |
|---|---|---|---|---|---|
| < 768 | — | — | — | — | barra do telemóvel e navegação inferior: ver [../telemovel/telemovel.md](../telemovel/telemovel.md) §3 (2026-12-24, substitui o ecrã da #174) |
| **768–1099** | só o logótipo | **só ícones** (44 × 40 px), com dica | nome da pasta + estado, máx. 240 px | só ícone, com dica | `--space-4` |
| **1100–1279** | só o logótipo | rótulos | máx. 280 px | só ícone, com dica | `--space-6` |
| **1280–1439** | logótipo + nome do produto | rótulos | máx. 280 px | ícone + texto | `--pad-page-x` |
| **≥ 1440** | logótipo + nome do produto | ícone + rótulo | máx. 280 px | ícone + texto | `--pad-page-x` |

- **Altura:** `--size-topbar` (68 px, token novo) em todas as larguras: 12 + 44 + 12.
- **Sem transbordo nem «Mais»:** nenhum item se esconde. Medido na maqueta (Chromium sem interface) a 768, 1024, 1099, 1100, 1280 e 1440 px, em pt e em en, com a pasta guardada, em modo limitado e em erro: as 36 combinações cabem numa linha de 68 px, sem transbordo, e a pílula fica alinhada com o item atual. Se um dia houver um 6.º item, mede-se outra vez.
- **Regra dos ícones (abaixo de 1100 px):**
  - O rótulo continua no DOM como texto visualmente escondido (`.sr-only`) dentro da ligação, e não como `aria-label`. Assim, a tradução automática, o controlo por voz («carregar em Despesas») e os testes `getByRole('link', { name })` continuam a funcionar.
  - A dica é o `Tooltip kind="label"` que já existe: aparece com o rato (300 ms) e com o foco do teclado (logo), fecha com Esc, fica aberta enquanto o ponteiro estiver sobre ela e o leitor de ecrã não a lê (WCAG 1.4.13). Na barra, a dica abre **por baixo** do item.
  - Página atual: a pílula preenchida (forma) e `aria-current="page"`. Nunca só a cor do ícone.
  - Ícones: dashboard (grelha), despesas (seta para baixo), receitas (seta para cima), contas (banco) e **planear: ícone novo** (bandeira num caminho). Não pode reutilizar o alvo dos Objetivos, porque os ícones têm de ser todos diferentes.
- **Fixa no topo:** `position: sticky; top: 0; z-index: var(--z-sticky)` em todas as larguras. Isto fecha o #175.
  - Fundo: `--color-bg` a 82 % com `backdrop-filter: blur(14px)`. Com `prefers-reduced-transparency`, ou quando o navegador não suporta `backdrop-filter`, o fundo é `--color-bg` sólido.
  - O contorno inferior de 1 px `--color-border` só aparece depois de 4 px de scroll, o que só acontece nas páginas de detalhe (decisão 14).
  - A barra **nunca se esconde** ao fazer scroll.
- **Foco nunca tapado (WCAG 2.4.11):** nas páginas de detalhe (decisão 14), `html { scroll-padding-top: calc(var(--size-topbar) + var(--space-4)) }`, para que um elemento que recebe foco ou é alvo de uma âncora não fique por baixo da barra. A lista vertical das Definições fica colada a `top: calc(var(--size-topbar) + var(--space-4))`.
- **Faixas:** a faixa da demonstração fica *acima* da barra e sai com o scroll, porque o indicador continua a dizer «Dados de exemplo». Os lembretes do modo limitado e os avisos raros e críticos («Alterado fora da app», ano por preparar) ficam *por baixo* da barra, dentro de `<main>`, por cima da grelha; a grelha perde essa altura e continua sem scroll. O `AlertsBanner` de «Por nomear» sai (decisão 15).
- **Assistente de início (P0-1 #48):** a barra mostra só a marca e o indicador, sem navegação nem Definições, até o assistente terminar.

## 3. Indicador da pasta na barra

- É o mesmo componente e os mesmos estados de `ligar-pasta.md` §7: tons, anúncios e o estado mais grave primeiro. Muda só o sítio: sai da `.storage-bar` da `FolderGate` e passa para a barra, **sempre visível**.
- ~~Nunca fica só com o ícone, a nenhuma largura.~~ **Alinhado com a implementação (#193) e com a §2:** abaixo de 900 px mostra só o ícone do estado; o nome da pasta e o estado ficam no nome acessível e no popover. Entre 900 e 1439 px mostra o ícone e o nome (cortado com «…»), sem o texto do estado (decisão 29). A partir de 1440 px mostra o nome e o rótulo do estado (cortados com «…» se não couberem; o texto completo está no popover e no nome acessível).
- `aria-describedby` com a ajuda «Estado da pasta. Abre para ver detalhes e mudar de pasta.» O texto é novo e vai ao copywriter.
- **Implementação:** a `FolderGate` expõe o estado da pasta num contexto e a `TopBar` desenha o indicador. No harness de dev (sem pasta), o indicador mostra o nome do workspace e o estado `ready`.

## 4. Popover do indicador

Usa o `Popover` (`popover="auto"`, `role="dialog"`). Fecha com Esc e com um clique fora, e o foco volta ao indicador. Abre 8 px abaixo do indicador, alinhado à esquerda dele e sem sair do ecrã. Largura `min(360px, 100vw − 24px)`. Conteúdo, por ordem:

1. **Nome da pasta** (título) e, por baixo, os **nomes das pessoas** da casa («Ana e Bruno», com as regras de lista de `voz.md`). Sem pessoas definidas, a linha não aparece.
2. **Estado**: ícone, rótulo, detalhe, ação principal e outras ações, segundo `ligar-pasta.md` §7.
3. **Últimas alterações**: as 3 últimas, só de leitura, e «Ver todas e repor» (`ultimas-alteracoes.md` §3).
4. **Mudar de pasta**: um botão de divulgação (`aria-expanded`) que mostra as pastas recentes (a atual com contorno de 2 px, o texto «aberta» e `aria-current="true"`) e «Escolher outra pasta». No harness de dev, abre a lista de workspaces e «Gerir pastas», que leva ao `WorkspacesDialog`.
   - Na demonstração e no modo limitado esta secção não aparece. O lugar dela é ocupado pela ação do estado: «Começar com os meus dados» ou «Descarregar ficheiro».
   - Se houver alterações por guardar (erro ao guardar), mudar de pasta pede confirmação com o `Confirm`, nunca com `confirm()`. O texto vai ao copywriter.
5. **Frase de privacidade**, exatamente a de `CLAUDE.md`.

## 5. Cabeçalho da página

> Substituído pela decisão 13 (IA-5). O texto anterior (cabeçalho com descrição e ações que passavam à linha de baixo) deixa de valer.

- **Uma só linha de 52 px** (`--size-pagebar`), não fixa, nas páginas de topo e nas de detalhe. Sem descrição.
- **Três zonas (decisões 22, 23 e 27).** A ordem é a mesma no DOM, na vista e no Tab:
  ```
  | [‹ origem] h1 · secções |            ( ‹ 2026 › )            | [ação principal] frescura ↶ ⟳ |
    esquerda, presa à margem   centro: o Ano, só onde há ano         direita, presa à margem
  ```
  - **Esquerda:** «‹ {origem}» (só nas páginas de detalhe), o `h1` e as secções. Começa sempre no mesmo x. Dentro de uma página as secções não se mexem, porque a largura em negrito da secção atual está reservada.
  - **Centro:** o Ano, numa pílula de 40 px com contorno e «‹ 2026 ›» a 20 px e peso 800.
    - Fica centrado **no cabeçalho**, por isso tem o mesmo x em todas as páginas que têm ano.
    - Como está sozinho, quando falta não deixa nenhum espaço.
    - O `h1` mantém o ano para leitores de ecrã.
  - **Direita:**
    - a ação principal (Visão geral, Despesas e Receitas, menos IRS), com a mesma caixa onde existe;
    - a frescura («Despesas até 12 dez · ficheiro lido às 14:05», decisão 19);
    - o Desfazer, sempre visível e desativado com o motivo quando não pode desfazer;
    - «Ler o ficheiro outra vez».

    O Desfazer, «Ler o ficheiro outra vez» e a frescura têm a mesma caixa em todas as páginas.
  - **«Importar extrato» e o contador já não estão no cabeçalho:** estão na barra de topo (§2).
  - **Abaixo de 1280 px (fallback):**
    - o Ano passa para uma segunda linha, centrado;
    - abaixo de 1100 px, a ação principal fica só com o «+» e as secções deslizam para o lado se não couberem.
- **Quando falta largura** (abaixo de 1700 px), sempre igual em todas as páginas a essa largura:
  - a frescura passa à forma curta («Até 12 dez · 14:05», com o texto completo na dica e no nome acessível);
  - a ação principal e as secções ficam com menos padding.

  O `h1`, as secções e a ação principal nunca encolhem nem saem. Medido na maqueta da #187 a 1280, 1366, 1440, 1536, 1920 e 2560 px: cabe numa linha, sem sobreposições. Os controlos persistentes e o Ano têm a mesma caixa em todas as páginas, e o Ano fica centrado no cabeçalho.
- O Desfazer e «Ler o ficheiro outra vez» são `IconButton`. A ação principal tem sempre ícone e texto.
- A **barra de topo** tem a mesma altura nas páginas de detalhe. Os **avisos** entram abaixo do cabeçalho, nunca acima.
- **Cartões:** «Ver …» fica no canto superior direito. No paginador, «‹ ›» ficam presos à direita, com o texto do intervalo à esquerda, e um paginador que não é preciso desaparece todo.
- **Painel lateral:** «Fechar» fica em cima à direita.
- **Janelas:** a principal fica em último, à direita, com o «Cancelar» logo antes. Um botão condicional (por exemplo, «Remover acerto») vai para o lado esquerdo do rodapé, nunca entre os dois. Numa janela com tipos («Adicionar» da Visão geral), a janela fica ancorada em cima, com a altura do formulário mais alto e o rodapé preso ao fundo.
- O que hoje muda de lugar na app, e o teste e2e proposto para o M4: `painel.md` §3.5 (#187).
- **Definições:** a lista de secções fica à esquerda, dentro do conteúdo (não no cabeçalho), uma secção por ecrã.
- Pormenores (frescura, painel lateral, páginas de detalhe, grelha): `painel.md` da #187.

## 6. Acessibilidade

- **Landmarks:** `<header>` (banner) com `<nav aria-label="Páginas">`; `<main id="main-content">`; secções em `<nav aria-label="Secções de {página}">`. O primeiro elemento focável é «Saltar para o conteúdo» (texto novo).
- **Ligações reais:** todos os itens são `<a href>`, cada um é uma paragem do Tab e abre em separador novo. Não se usa roving tabindex. Depois de navegar, o foco vai para o `h1` (`focusHeading`, já existe).
- **Forma, não só cor:** a página atual é uma pílula preenchida, a secção atual tem sublinhado de 4 px (`--space-1`) e peso 800 e as Definições ativas são um círculo preenchido. Com `forced-colors`, a pílula esconde-se e o item atual leva `Highlight` e um contorno de 2 px.
- **Ordem do Tab a 1280 px:** saltar → marca → Visão geral → Despesas → Receitas → Contas → Planear → Por completar → Importar extrato → indicador → Definições → [‹ origem] → secções → Ano → ação principal → Desfazer → Ler o ficheiro outra vez (a ordem visual, §2 e §5).
- **Contraste** (tokens, WCAG 2.2, fundo da barra a 82 % no pior caso):

| Par | Claro | Escuro | Mín. |
|---|---|---|---|
| Item inativo (texto ou ícone) / trilho | 7,05 | 7,79 | 4,5 |
| Item atual / pílula | 7,42 | 7,69 | 4,5 |
| Pílula / trilho (forma) | 7,42 | 7,46 | 3 |
| Dica: texto / fundo (`toast-*`) | 17,89 | 15,39 | 4,5 |
| Anel de foco / barra | 6,67 | 7,92 | 3 |
| Secção atual · outras / fundo | 16,44 · 6,48 | 16,52 · 8,53 | 4,5 |
| Indicador: nome · estado / superfície | 17,89 · 7,05 | 15,09 · 7,79 | 4,5 |
| Indicador em erro: texto · contorno | 15,27 · 4,76 | 13,17 · 6,98 | 4,5 · 3 |
| Roda dentada / barra · ícone ativo / primária | 6,34 · 7,42 | 8,28 · 7,69 | 3 |

- **Não avaliado:** leitores de ecrã reais, zoom a 200 e 400 % (a 200 %, uma janela de 1280 px fica com 640 px CSS e cai no ecrã de #174) e axe na implementação. Só se afirma conformidade depois dos testes da §9.

## 7. Simular e Autonomia antes de existirem

As duas secções aparecem já na sub-navegação do Planear, para que a estrutura não mude quando chegarem. Até lá, mostram um **estado vazio honesto**: não têm formulários desativados, números inventados nem datas prometidas.

- **Etiqueta na sub-navegação:** «Em preparação», em texto (`--text-xs-size`, `--color-text-muted`, contorno de 1 px `--color-border-strong`, `--radius-pill`). Faz parte do nome da ligação («Simular, em preparação»). O texto vai ao copywriter. Não usar «em breve»: promete um prazo.
- **Conteúdo** (cartão com o padrão de estado vazio de `tokens-proposta.md` §6.2; a ilustração pode ficar para depois):

| Secção | Título | Texto | Ligação para o que já existe |
|---|---|---|---|
| Simular (#180) | Simular uma despesa | Aqui vais poder experimentar uma despesa, de uma vez ou todos os meses, e ver o efeito no património, na projeção e nos objetivos antes de decidir. Nada do que simulares fica guardado. | «Ver a projeção atual» → `#dashboard/patrimonio` (decisão 12) |
| Autonomia (#181) | Quanto tempo dura o teu dinheiro | Aqui vais ver quantos meses consegues pagar as despesas habituais sem rendimentos, com o dinheiro disponível, as poupanças e os investimentos. | «Ver as contas» → `#contas/saldos` |

- Os títulos e os textos são uma proposta para o copywriter. Não há Ano nem ação principal nestas secções.
- Quando a funcionalidade estiver pronta, a etiqueta sai e o estado vazio dá lugar ao ecrã da issue correspondente.

## 8. Movimento

| O quê | Completas | Reduzidas |
|---|---|---|
| Pílula da página atual (`movimento.md` #3) | Elemento absoluto que **desliza**: `transform: translateX` + `width`, `--motion-duration-move` (340 ms), `--motion-easing-pop`. Mede-se `offsetLeft/offsetWidth` só quando a rota muda | **Salta** (sem transição) |
| Pílula com o tamanho a mudar (`ResizeObserver`, fonte carregada, língua, passagem pelos 1100 px) | Reposiciona-se **sem** animação | Igual |
| Mudança de página | A barra tem `view-transition-name: topbar` e fica fora da `<ViewTransition>` da página, por isso não se cruza | Igual |
| Dica | Opacidade, `--motion-duration-fade` | Igual (só opacidade) |
| Popover do indicador (#16) | 6 px abaixo, escala de .98 para 1, `--motion-duration-enter` *pop* | Só opacidade |
| Contorno da barra ao fazer scroll | `border-color`, `--motion-duration-fade` | Igual |
| Indicador (#8) | Como em `ligar-pasta.md`; os erros nunca piscam | Troca imediata |

Sem JavaScript, ou antes da primeira medição, o item atual pinta o próprio fundo, por isso nunca há um momento sem forma.

## 9. Tokens

- **Usados:** `--color-bg`, `--color-surface`, `--color-text`, `--color-text-muted`, `--color-border`, `--color-border-strong`, `--color-primary`, `--color-on-primary`, `--color-primary-soft`, `--color-focus`, `--color-toast-bg`/`-text` (dica), `--color-brand-start`/`-end`, `--color-on-brand`, os tons do indicador (`positive`, `warning`, `negative` e os `-soft`), `--radius-pill`, `--radius-control`, `--radius-card`, `--shadow-1` (trilho, indicador), `--shadow-2` (dica), `--shadow-3` (popover), `--size-control`, `--size-nav-item`, `--space-2..7`, `--pad-page-x`, `--focus-*`, `--z-sticky`, `--motion-duration-move`/`-fade`/`-enter`, `--motion-easing-pop`, `--breakpoint-min`, `--breakpoint-compact`.
- **Novo:** `--size-topbar: 68px` (altura da barra, `scroll-padding-top` e o `top` das listas coladas). Está registado em `tokens-proposta.md`.
- **Breakpoints:** 1280 e 1440 aparecem só nesta barra (nome do produto, texto de Descarregar, ícones com rótulos). Se o frontend preferir tokens, `--breakpoint-wide: 1280px` e `--breakpoint-xwide: 1440px`; caso contrário, ficam como constantes locais da `TopBar`, com um comentário.

## 10. Impacto no código e nos testes e2e

**Código:** `NAV` deixa de ter grupos; `Page` passa a `dashboard | despesas | receitas | contas | planear | extrato | definicoes`; `SUBS` ganha `planear` e `contas` (`saldos`, `movimentos`, `saidas`), perde `dashboard.analise`, e `despesas.analise` passa a «Por categoria»; `extrato` sai de `NAV` mas continua em `PAGES`; `parseHash` ganha os redirecionamentos de `#objetivos`, `#despesas/extrato`, `#dashboard/analise`, `#contas` e `#contas/liquidacoes`; `isYearly` inclui Contas e Visão geral › Ano; o cabeçalho perde a descrição e passa a uma linha (decisão 13); o `AlertsBanner` dá lugar ao contador «Por completar · N» e a «Importar extrato», num botão de dois lados na barra de topo (decisões 27 e 30); o cabeçalho ganha o Ano ao centro (decisão 34); `ADD_KINDS.dashboard` passa a ter todos os tipos e `ADD_LABEL` dá lugar aos rótulos explícitos; `Sidebar.tsx` dá lugar a `TopBar.tsx`; a `.storage-bar` sai da `FolderGate`; ícones novos `planear` e `download`, se ainda não existirem. A barra e as rotas entram **antes** do M4, para que cada página do M4 já nasça no cabeçalho definitivo.

| Teste existente | Efeito |
|---|---|
| `shell.spec.ts` | Passa: os nomes das ligações continuam no DOM abaixo de 1100 px. Confirmar a largura do viewport |
| `smoke.spec.ts`, `a11y-pages.spec.ts` | `#objetivos` redireciona e o h1 passa a «Planear»; `#extrato` mantém o h1 «Importar extrato». As expectativas têm de ser atualizadas |
| `a11y-pages.spec.ts` (diálogo), `expense-undo.spec.ts` | O botão `'Despesa'` passa a «Adicionar despesa» |
| `visual-shots.spec.ts` | `objetivos` passa a `planear` (o `extrato` mantém-se); todas as imagens mudam e precisam da revisão do designer |

**Testes novos:**
- Sem transbordo horizontal da barra a 768, 1024, 1099, 1100 e 1280 px, nos dois temas, em pt e em en, e com o modo limitado.
- Abaixo de 1100 px: ícones sem texto visível, nome acessível certo e dica com o rato e com o foco, que fecha com Esc.
- Indicador visível no topo e depois de fazer scroll (#175).
- `aria-current` e posição da pílula depois de navegar; com «Animações» Reduzidas, a pílula não tem transição.
- Redirecionamentos dos endereços antigos e de `?add=extrato`.
- `#extrato`: nenhum item da barra com `aria-current`, a ligação «Voltar» aponta para a página de origem e o botão «Importar extrato» das Despesas e das Receitas leva lá.
- Ordem do Tab.
- Foco não tapado pela barra ao tabular para baixo numa página longa.
- Simular e Autonomia mostram o estado vazio, sem Ano nem ação.
- axe a 768 e a 1280 px nos dois temas.

## 11. Para validar depois (DW-3/DW-4, 5 pessoas; critério: pelo menos 4 em 5)

- Encontrar «Importar extrato» sem ajuda, a partir das Despesas, das Receitas e da Visão geral.
- Encontrar a troca de pasta no indicador.
- Perceber «Planear» e «Autonomia».
- **Novo, por causa da decisão 3:** a 1024 px, chegar às Contas e ao Planear só pelos ícones. Se falhar, a alternativa é baixar o limiar dos ícones (por exemplo, para 960 px), depois de medir.

**Textos para o copywriter:** «Saltar para o conteúdo», «Voltar a {página}», a ajuda do indicador, «Mudar de pasta», «Escolher outra pasta», «Gerir pastas», «aberta», a confirmação ao mudar de pasta com alterações por guardar, «Por categoria», «Adicionar receita», «Em preparação», os títulos e textos dos estados vazios da §7, o nome acessível da marca e as equivalências EN (#178).
