# A app no telemóvel e no tablet (MOB-2, #281)

> Para: frontend (#282 a #285), QA (#286), copywriter e dono do produto. Estado: **aprovado pelo dono a 2026-12-24** (D1–D12 da §14, todas como recomendado).
> Base: decisão do dono de **2026-12-24**: a app funciona por completo nos telemóveis a partir de 320 px. Esta decisão **substitui o alvo da #174** (exigir 768 px e mostrar uma mensagem com a demonstração abaixo disso).
> Referências: [barra-topo.md](../redesign/barra-topo.md), [painel.md](../redesign/painel/painel.md), [tokens-proposta.md](../redesign/tokens-proposta.md), [movimento.md](../redesign/movimento.md), [ligar-pasta.md](../ligar-pasta/ligar-pasta.md), [voz.md](../voz.md), [glossario.md](../glossario.md).
> Código de partida: `styles/shell.css`, `styles/components.css`, `styles/dashboard.css`, `index.css` (CSS do MVP), `TopBar.tsx`, `PageHead.tsx`, `AppShell.tsx`, `routing.ts`, `primitives/` (`Dialog`, `SidePanel`, `Segmented`, `Popover`), `storage/FolderGate.tsx`.
> A viabilidade do motor e do modo limitado nos telemóveis está a ser verificada em paralelo pelo arquiteto (#280). Esta especificação não muda o armazenamento: dá lugar no telemóvel ao indicador da pasta e às superfícies do modo limitado que já existem.

## 0. Conflitos com documentos aprovados (o dono decide)

Esta proposta toca em regras escritas antes da decisão de 2026-12-24. Não as resolvo em silêncio; ficam listadas aqui e entram nas decisões da §14.

| Documento | O que diz hoje | O que esta proposta muda |
|---|---|---|
| `CLAUDE.md` (raiz), «Design e UX» | «O alvo é exigir pelo menos 768 px de largura, com uma mensagem e a demo nos telemóveis (#174).» | Passa a «A app funciona a partir de 320 px» (D11). |
| `ligar-pasta.md` §6, ecrã [T] | Mensagem «O Pé-de-meia ainda não funciona no telemóvel…» abaixo de 768 px | O ecrã [T] deixa de existir. No telemóvel entra-se pelo ecrã do modo limitado [L0], com texto revisto (§13). |
| `barra-topo.md` §2, linha «< 768» | «ecrã de #174, fora do âmbito» | Fica a barra do telemóvel (§3). |
| `barra-topo.md`, decisão 3 | «Nunca há duas linhas» na barra de topo | A barra de topo continua numa só linha. **Novo:** abaixo de 768 px, as cinco páginas passam para uma **barra de navegação inferior** (D1). |
| `barra-topo.md`, decisões 27 e 28 | «Importar extrato» está na barra de topo, em todas as páginas | Abaixo de 768 px sai da barra e fica no diálogo «Adicionar» (D2). |
| `painel.md` §2 | «Abaixo de 768 de largura continua o ecrã de #174.» | O empilhamento abaixo de 1024 px passa a valer até 320 px, com as regras da §7. |

A garantia «sem scroll a partir de 1280 × 650» (`painel.md` §2) não muda.

## 1. Problema e objetivo

**Problema (confirmado na auditoria de 2026-12-24, demonstração, Chromium):**
- A 390 px a barra de topo sobrepõe-se a si própria.
- O «+» tapa o título da página, e as secções desaparecem.
- 9 das 20 rotas fazem scroll para o lado.
- Os diálogos e os painéis laterais saem do ecrã.
- Contas › Movimentos é uma grelha de campos com 14 colunas.

Entre 768 e 1024 px:
- há rótulos cortados e texto de 10 px;
- há alvos com menos de 24 px.

**Objetivo:** cada rota de `routing.ts`, cada diálogo e cada painel funcionam a partir de 320 px, com toque e com teclado, nos dois temas, sem scroll para o lado na página. Mantém-se a mesma app, com os mesmos componentes e os mesmos textos. Não se cria uma app móvel à parte.

**Tarefa principal no telemóvel (Hipótese, por validar com o agregado):** registar uma despesa logo depois de a pagar, e consultar o Disponível e o mês. Por isso, o «Adicionar» e o indicador da pasta são as duas superfícies com mais destaque no telemóvel.

**Critérios de sucesso:**
- 0 rotas com scroll horizontal a 320, 360, 390, 768 e 1024 px (verificado pelo CI da #286).
- Adicionar uma despesa e desfazê-la num telemóvel só com o polegar, sem zoom.
- Texto nunca abaixo de 12 px e alvos de toque com pelo menos 44 × 44 px.
- Benefício lateral: a 1280 px com zoom a 400 % a janela tem 320 px CSS. A app passa a cumprir a refluxão (WCAG 1.4.10), que hoje falha. Só se afirma depois do teste.

## 2. Breakpoints e regras de layout

Larguras em px CSS do viewport. As media queries repetem os valores, porque não leem propriedades personalizadas (como já se faz em `shell.css`).

| Faixa | Nome | Barra de topo | Navegação das páginas | Conteúdo | Diálogos e painéis |
|---|---|---|---|---|---|
| **320–359** | telemóvel estreito | 56 px; indicador só com ícone | **barra inferior, só com ícones** (nome no DOM e dica) | uma coluna; margem `--space-3` | ecrã inteiro (ou folha inferior, §5) |
| **360–767** | telemóvel | 56 px; indicador com ícone e contador de alterações | **barra inferior com ícone e rótulo** | uma coluna; margem `--space-4`; grelhas de números a 2 colunas a partir de 360 | ecrã inteiro (ou folha inferior, §5) |
| **768–1023** | tablet | 68 px, como hoje (ícones, `barra-topo.md` §2) | na barra de topo, só ícones | cartões empilhados pela ordem P1 (regra que já existe em `dashboard.css`), a página faz scroll | centrados, como hoje; o painel lateral com `min(440px, 100vw − 2 × --space-4)` |
| **1024–1279** | melhor esforço | como hoje | como hoje | grelha 12 × 6 | como hoje |
| **≥ 1280** | garantia | sem mudanças | sem mudanças | sem mudanças | sem mudanças |

**Regras transversais:**
- **Telemóvel na horizontal** (por exemplo 844 × 390): manda a largura, por isso aplica-se o layout de tablet (D10). Há dois acrescentos quando a altura é baixa (`max-height: 559px`):
  - os diálogos e o painel lateral ocupam o ecrã inteiro;
  - a barra de topo fica com 56 px.
- **Toque e rato não dependem da largura.** As medidas de alvo (§9) seguem `@media (pointer: coarse)`. Um iPad a 1024 px com toque tem alvos de 44 px, e um portátil estreito com rato não.
- **Nunca scroll horizontal na página.** Só a lista de secções (§3.4) pode deslizar para o lado, dentro de si própria. Esta proposta não usa nenhuma tabela com scroll horizontal (§7).
- **Áreas seguras:** o `<meta name="viewport">` ganha `viewport-fit=cover` e `interactive-widget=resizes-content` (§5.3). A barra de topo, a barra inferior, as folhas e os diálogos em ecrã inteiro respeitam `env(safe-area-inset-*)`.
- **Margens laterais:** `--space-3` abaixo de 360, `--space-4` entre 360 e 1099 (como hoje), e `--pad-page-x` a partir de 1280.
- **Os controlos não mudam de lugar** (decisão 22): a regra continua a valer «a uma dada largura». No telemóvel, cada controlo tem um lugar fixo, igual em todas as páginas.

## 3. Navegação, barra de topo e cabeçalho da página no telemóvel (#282)

### 3.1 Esquema (390 px, Despesas, modo limitado com 3 alterações por descarregar)

```
┌───────────────────────────────────────────────┐
│ Estás a ver dados de exemplo… (só na demo)    │  faixa da demonstração: sai com o scroll
├───────────────────────────────────────────────┤
│ [logo] [◐ 3]              [▤ 225] [⇩] [⚙]    │  barra de topo, 56 px, fixa
├───────────────────────────────────────────────┤
│ Despesas                    [+ Adicionar] [↶] │  cabeçalho, linha 1 (52 px)
│ Mês a mês   Por categoria                     │  linha 2: secções (44 px), deslizam se não couberem
│              ( ‹  2026  › )                   │  linha 3: Ano (44 px), centrado
├───────────────────────────────────────────────┤
│ … conteúdo numa coluna, com scroll vertical … │
├───────────────────────────────────────────────┤
│  ▦        ↓         ↑        🏦        ⚑      │  barra inferior, 64 px + área segura
│ Visão   Despesas  Receitas  Contas  Planear  │
│ geral                                         │
└───────────────────────────────────────────────┘
```
Os símbolos do esquema são só indicativos: os ícones são os da app (`icons.ts`).

### 3.2 Barra de topo (< 768 px)

- **Altura:** `--size-topbar-compact` (56 px, token novo), com `position: sticky`. Nunca se esconde com o scroll; o contorno inferior aparece depois de 4 px de scroll, em todas as páginas, porque no telemóvel todas fazem scroll. O fundo e a desfocagem são os da barra atual.
- **Ordem no DOM, na vista e no Tab:** saltar para o conteúdo → marca → indicador da pasta → «Por completar · N» → «Descarregar ficheiro» (só no modo limitado e fora da demonstração) → Definições.
  - À esquerda ficam a marca e o indicador; à direita, o resto.
  - A navegação das páginas sai desta barra e passa para a barra inferior (§3.3).
- **Marca:** só o logótipo, num alvo de 44 × 44 px; leva à Visão geral.
- **Indicador da pasta: a principal superfície de confiança, sempre visível**:
  - Abaixo de 360 px, mostra só o ícone do estado.
  - A partir de 360 px, mostra o ícone e, quando há alterações por descarregar, um **número** ao lado do ícone, na pílula. A forma muda, não só a cor: o tom de aviso do indicador mantém-se.
  - O nome da pasta e o estado completo ficam sempre no nome acessível e no popover (`ligar-pasta.md` §7).
  - Alvo mínimo de 44 × 44 px.
  - Na demonstração, mostra o ícone de «Dados de exemplo». A faixa da demonstração por cima da barra mantém-se e sai com o scroll, como hoje.
- **Popover do indicador:**
  - Largura `calc(100vw − 2 × --space-3)`, alinhado às margens.
  - Altura máxima `calc(100dvh − --size-topbar-compact − --space-6)`, com scroll interno.
  - Fecha com Esc, com um toque fora e com o gesto «voltar» do Android (§5.4).
  - No telemóvel ganha a **frescura** («Dados de exemplo» ou «ficheiro lido às 14:05») e «**Ler o ficheiro outra vez**», que saem do cabeçalho da página (D3). Entram logo a seguir ao estado e antes de «Últimas alterações».
  - A frase de privacidade fica como está, exatamente igual.
- **«Por completar · N»:** só o lado do contador do botão de dois lados, com ícone e número, 44 px de altura. Abre o painel «Por completar» (§4.2). A 0 desaparece. Como é o último elemento antes de «Descarregar» e das Definições, que estão presos à direita, nada se mexe quando desaparece.
- **«Importar extrato»:** sai da barra abaixo de 768 px (D2). Chega-se lá pela ligação «Importar extrato» no rodapé do diálogo «Adicionar», que passa a existir também nas Despesas e nas Receitas. Na Visão geral já existe.
- **«Descarregar ficheiro»** (modo limitado): ícone de 44 px com dica e nome acessível, como hoje abaixo de 2400 px. Está sempre visível, porque no telemóvel a app corre sempre em modo limitado.
- **Definições:** a roda dentada de 44 px, presa à direita.
- **Medida a 320 px** (margens de 12 px, sem «Importar extrato»):
  - elementos: logótipo 32 + indicador 44 + contador 64 + Descarregar 44 + Definições 44;
  - 4 espaços de 8 px;
  - total: 260 px, que cabe nos 296 px úteis.
  
  Com «Importar extrato» seriam 312 px e não cabia (por isso a D2).
- **Assistente de início (P0-1):** só a marca e o indicador, como no computador.

### 3.3 Barra de navegação inferior (< 768 px) — nova

- `<nav aria-label="Páginas">`. É **o mesmo `<nav>`** da barra de topo, desenhado noutro sítio. Não se duplicam ligações no DOM. A ordem do Tab passa a ser: barra de topo → conteúdo → barra inferior. Proposta de implementação: o `<nav>` fica no fim do `.shell` e, no computador, o CSS põe-no na grelha da barra. O frontend confirma.
  - Hipótese a confirmar pelo frontend: se isto complicar a pílula que desliza, renderiza-se o `<nav>` uma só vez, no sítio que a largura pedir (`matchMedia`).
- **Cinco ligações** `<a href>`, cada uma com 1/5 da largura, 64 px de altura mais `env(safe-area-inset-bottom)`, fixas no fundo (`position: fixed; inset-block-end: 0`).
  - Fundo `--color-bg` a 82 % com desfocagem (como a barra de topo).
  - Contorno superior de 1 px `--color-border`.
- **Item:** ícone de 24 px por cima do rótulo a `--text-xs-size` (13 px), peso 700. A partir de 360 px os rótulos cabem: «Visão geral», o mais largo, mede 64 px a 12 px e cerca de 69 px a 13 px, para 72 px de item a 360 px.
  - Abaixo de 360 px, só ícones; o rótulo fica no DOM como texto escondido, e há dica ao focar.
  - Alternativa à D1: rótulos a 12 px, que a 320 px ficavam colados (64 px para 64 px). Rejeitada.
- **Página atual:** uma pílula preenchida `--color-primary` por trás do ícone (forma), mais o rótulo a 800 e `aria-current="page"`. A pílula não desliza (§10).
- **Páginas de detalhe:** nenhum item atual, como na barra de topo.
- **Teclado aberto:** a barra esconde-se enquanto um campo da página tem o foco, com `.shell:has(main :is(input, select, textarea):focus)`. Assim não come metade do ecrã por cima do teclado. Os diálogos tapam-na de qualquer forma.
- **O conteúdo nunca fica por baixo:**
  - `main` ganha `padding-block-end` igual à barra mais `--space-6`;
  - o `scroll-padding-block-end` também, para que um elemento com foco nunca fique tapado (WCAG 2.4.11);
  - os toasts sobem para cima da barra (`inset-block-end: calc(--size-bottomnav + env(safe-area-inset-bottom) + --space-3)`).

### 3.4 Cabeçalho da página (< 768 px)

Três linhas, sempre pela mesma ordem; uma linha que não se aplica não deixa espaço.

1. **Linha 1 (52 px): título e ações.**
   - **À esquerda,** o `h1`.
     - Pode partir em duas linhas («Evolução do património»).
     - Nunca é cortado nem tapado: o `h1` tem `min-inline-size: 0` e as ações têm `flex: none`.
     - O ano fica no `h1` para os leitores de ecrã, como hoje.
   - **À direita,** presos à margem:
     - **a ação principal**, onde existe:
       - um botão primário com «+» e o texto visível «**Adicionar**» a partir de 360 px, e só o «+» abaixo disso;
       - o nome acessível continua «Adicionar despesa» ou «Adicionar receita», que contém o texto visível (WCAG 2.5.3);
       - tem 44 px de altura e a mesma caixa em todas as páginas (D9);
     - **o Desfazer** (`IconButton` de 44 px), sempre visível e desativado com o motivo, como hoje.
   - A frescura e «Ler o ficheiro outra vez» passam para o popover do indicador (D3).
2. **Páginas de detalhe:** a ligação «‹ {origem}» fica **numa linha própria por cima do `h1`**, com 44 px de altura, porque a 320 px não cabe ao lado de «Todas as categorias». Os textos e os nomes acessíveis são os de hoje (`BACK_LABEL`, `BACK_NAME`).
3. **Linha 2 (44 px): secções**, onde existem.
   - Ocupam a largura toda e deslizam para o lado dentro de si próprias (`overflow-x: auto`, sem barra de scroll visível).
   - **Pista visível:** 24 px de esbatimento na borda do lado que tem mais secções, com `mask-image`, e o item seguinte meio à vista.
   - A secção atual é trazida para a vista ao chegar à página (§10).
   - Cada secção tem 44 px de altura no toque. O sublinhado de 4 px e o peso 800 mantêm-se.
   - A etiqueta «Em preparação» de Simular continua no nome.
4. **Linha 3 (44 px): Ano**, só nas páginas com ano (`isYearly`).
   - Fica centrado, na mesma pílula, com `--size-year` a 44 px no toque e passos de 44 × 44 px (§9).
5. **Definições:** a lista de secções vai para a linha 2, deslizante, como hoje abaixo de 1100 px. Não há uma página-lista à parte: assim fica um componente só.
6. O cabeçalho não é fixo (como no computador). Numa página longa, o Ano e as secções saem com o scroll. **Hipótese:** chega, porque a página volta ao topo ao mudar de secção. Valida-se no teste da §15.

### 3.5 Superfícies do modo limitado e avisos

- **Entrada [L0]** e ecrãs da `FolderGate` (abrir ficheiro, dados de exemplo, problemas):
  - uma coluna;
  - botões com a largura toda, por esta ordem: primário em cima, depois os secundários;
  - o texto é revisto para o telemóvel (§13).
- **Lembretes aos 3 e aos 10 minutos** («Tens 3 alterações por descarregar»): a faixa fica no topo de `main`, como hoje.
  - Como no telemóvel a página faz scroll, o mesmo estado também está **sempre visível no indicador**, com o número (§3.2), e no botão «Descarregar ficheiro».
  - A faixa não é fixa, para não roubar altura.
- **Avisos raros e críticos** («Alterado fora da app», dados que começam depois de hoje): no topo de `main`, numa coluna, com o botão de ação a ocupar a largura toda abaixo de 360 px.
- **Risco a levar ao arquiteto (#280), sem desenho de armazenamento aqui:**
  - Nos telemóveis, o `beforeunload` não é fiável.
  - O sistema pode descartar um separador em segundo plano sem aviso.
  - Por isso, as alterações por descarregar podem perder-se sem nenhum aviso.
  
  Ver a D12.

## 4. Diálogos e painéis laterais (#283)

### 4.1 Diálogos (`Dialog`, `Modal`, `Confirm`)

| Tipo | < 768 px ou altura < 560 px | Porquê |
|---|---|---|
| **Confirmações** (`Confirm`, `useConfirm`) e `ui-dialog--sm` com uma pergunta curta | **folha inferior**: largura total, encostada ao fundo, cantos superiores `--radius-dialog`, altura até `85dvh`, com scroll interno | São curtas e as ações ficam ao alcance do polegar. O contexto por cima continua à vista |
| **Formulários e conteúdo** (`--md`, `--lg`, `--xl`, «Adicionar», objetivo, Definições, `WorkspacesDialog`) | **ecrã inteiro** (`inset: 0`, sem cantos, `block-size: 100dvh`), por cima de tudo, também da barra de topo (camada de topo do `<dialog>`) | O teclado ocupa até metade do ecrã. Uma folha a 85 % mais o teclado deixava o campo e o botão sem lugar |

**Estrutura** (igual nos dois tipos):
- **Cabeçalho fixo** no topo do cartão: título e «Fechar», `IconButton` de 44 px à direita, como no computador.
- **Corpo** com scroll próprio (`overflow-y: auto; overscroll-behavior: contain`).
- **Rodapé fixo** no fundo, com `padding-block-end: env(safe-area-inset-bottom)`.
- **Rodapé no telemóvel:**
  - o rodapé é uma linha com os dois botões em partes iguais, «Cancelar» à esquerda e o principal à direita: é a ordem do DOM, e a regra «principal em último, à direita» mantém-se;
  - se um rótulo não couber, os botões passam a coluna, com a largura toda e pela ordem do DOM (Cancelar em cima, principal em baixo);
  - um botão condicional («Remover acerto») fica numa linha própria por cima, alinhado à esquerda;
  - cada botão tem 44 px de altura no toque.
- O véu (`::backdrop`) é do tamanho do ecrã. O véu mais largo do que o ecrã, visto na auditoria, vem do cartão que transborda e desaparece com estas regras. O frontend confirma.
- **«Adicionar» com tipos** (Visão geral):
  - o seletor de tipos (Despesa · Vencimento · Outra receita · Acontecimento) é uma grelha 2 × 2 de 44 px, sem scroll, e fica no topo do corpo;
  - a regra «uma só altura para todos os tipos» (decisão 39) deixa de ser precisa: em ecrã inteiro a altura já é sempre a mesma;
  - a ligação «Importar extrato» fica no rodapé, à esquerda, por cima dos botões (D2).

### 4.2 Painéis laterais (`SidePanel`)

Os painéis são «Disponível agora», categoria de um mês, vencimento de um mês, «Por completar», etc.

- **< 768 px:** **ecrã inteiro por baixo da barra de topo**.
  - Posição: `inset: var(--size-topbar-compact) 0 0 0`, sem cantos e sem margem.
  - Tapa a barra inferior.
  - A barra de topo continua visível e usável, como no computador: o indicador da pasta fica à vista (D4).
- **768–1023 px:** à direita, como hoje, com largura `min(var(--size-side-panel), 100vw − 2 × --space-4)`, sem passar o ecrã. Corrige o transbordo com `--pad-page-x` de 32 px.
- **O mesmo nos dois casos:**
  - modal;
  - foco em «Fechar» ao abrir;
  - Tab preso;
  - Esc, «Fechar» e o gesto «voltar» fecham (§5.4);
  - o foco volta a quem abriu;
  - o endereço não muda (decisão de `barra-topo.md` §1.2).
- **Conteúdo:** as tabelas dos painéis têm no máximo 3 colunas e cabem a 320 px.
  - Por exemplo, «Mês · Disponível · Variação».
  - Os movimentos de uma categoria passam a linhas de duas linhas: descrição e data à esquerda, valor à direita.
  - As ações «Editar · Copiar · Apagar» ficam numa linha de botões de texto com 44 px de altura, por baixo de cada movimento. Não se esconde nada num menu.
  - O rodapé com «Adicionar despesa» fica fixo no fundo do painel.

### 4.3 Teclado aberto

- **Android (Chrome, Firefox):** `interactive-widget=resizes-content` faz o viewport encolher quando o teclado abre. O diálogo em ecrã inteiro (`100dvh`) encolhe com ele, e o rodapé fica por cima do teclado.
- **iOS (Safari):** ignora o `interactive-widget`, e o `dvh` não encolhe com o teclado.
  - Proposta: um pequeno hook escreve `--viewport-block` a partir de `visualViewport.height`, e o diálogo e o painel usam `block-size: var(--viewport-block, 100dvh)`.
  - **Hipótese:** isto mantém o rodapé visível no iPhone. Tem de ser verificado num iPhone real, porque o CI não simula o teclado (§12).
- Ao focar um campo, o corpo leva-o para a vista com `scrollIntoView({ block: 'nearest' })`, só se ficar tapado.
- **Foco ao abrir no toque (D7):** com `pointer: coarse`, o diálogo **não abre o teclado sozinho**.
  - O foco vai para o título do diálogo (`tabindex="-1"`), que o leitor de ecrã anuncia.
  - Exceção: os diálogos com um só campo de texto, como o nome de uma pasta, onde abrir o teclado é o objetivo. Aí mantém-se o `data-autofocus`.
  - Com rato e teclado, tudo fica como hoje.
- **Valores negativos (#328):** o teclado decimal do iPhone não tem a tecla «−». Cada campo que aceita um valor negativo tem um botão «±» à esquerda, com 44 × 44 px e o nome «Trocar o sinal: {campo}».
  - O foco fica no campo e o teclado não fecha. Num campo vazio, escreve primeiro o sinal.
  - Só aparece com `pointer: coarse`. Um campo que só aceita valores positivos não o tem.
  - No código: `NumberField` (com `allowNegative`) e `AmountInput`, em `src/primitives/`.

### 4.4 Fechar

- «Fechar» no canto superior direito, sempre.
- Esc com teclado físico.
- **«Voltar» do Android:**
  - O `<dialog>` modal já fecha com o gesto no Chrome recente (CloseWatcher). **Hipótese:** o frontend confirma a versão.
  - O `SidePanel` não é um `<dialog>`, por isso usa `CloseWatcher` onde existir.
  - Não se acrescentam entradas ao histórico, porque o painel e o diálogo não mudam o endereço.
- **Sem gestos de arrastar para fechar** nesta versão. Se um dia existirem, têm sempre o botão como alternativa (WCAG 2.5.7).

## 5. Formulários (#283)

- **Uma coluna abaixo de 480 px.** A exceção são pares curtos que se leem juntos, como Ano e Mês no «Adicionar», que ficam lado a lado. As classes `.row-2` e `.row-3` do MVP passam a 1 coluna abaixo de 480 px (hoje é abaixo de 640).
- **Rótulo por cima do campo**, nunca só um texto de exemplo. A ajuda e o erro ficam por baixo, ligados ao campo por `aria-describedby`, como hoje.
- **Letra dos campos a 16 px** (`--text-body-size`) abaixo de 768 px ou no toque. Com menos de 16 px, o Safari do iPhone faz zoom ao focar; hoje os campos do MVP têm 14 px.
- **Altura dos campos:** `--size-control` (44 px).
- **Teclado certo:**
  - valores em dinheiro: `inputmode="decimal"`;
  - ano: `inputmode="numeric"`;
  - `enterkeyhint="done"` no último campo;
  - `autocomplete="off"` nos valores.
- **Escolhas:**
  - `Segmented` com até 3 opções curtas fica como está;
  - com mais opções, ou se não couber a 320 px, passa a um `<select>` nativo com o mesmo rótulo (lista na §7.9);
  - o seletor do sistema operativo é o que o telemóvel faz melhor.
- **Ação principal** no rodapé fixo do diálogo (§4.1), ou no fim do formulário quando este está numa página.
- **Contas › Movimentos** tem um formulário próprio (§7.5).
- **Validação:** a mesma de hoje. A mensagem de erro aparece por baixo do campo, e o foco vai para o primeiro campo com erro ao submeter.

## 6. Páginas, cartões e gráficos (#284)

### 6.1 Cartões dos painéis (Visão geral, Ano, Despesas, Receitas, Autonomia)

- Abaixo de 1024 px já se empilham pela ordem P1 (`dashboard.css`). No telemóvel há quatro regras novas:
  1. **A altura do cartão vem do conteúdo.** Sai o `min-block-size` de 240 px abaixo de 768. A auditoria mostra o cartão Património com mais de 200 px vazios.
  2. **Conteúdo lado a lado passa a coluna.**
     - «Despesas mensais» (`.dash-month`, 38fr/62fr): a soma em cima e a comparação por baixo, com a largura toda.
     - Anel e legenda: a legenda por baixo do anel quando o cartão tem menos de 400 px (`@container`).
  3. **Cabeçalho do cartão:** o título e «Ver …» ficam numa linha quando cabem.
     - Se não couberem, «Ver …» passa para baixo do título (`flex-wrap`).
     - «Ver …» nunca é cortado nem escondido.
     - O título pode partir em duas linhas.
  4. **Listas paginadas** (`PagedList`): no empilhamento não há altura para medir, por isso mostram **5 linhas** com o paginador («Linhas 1–5 de 23»), e «Ver …» abre o resto no painel.
- **Números de destaque:** já usam unidades do contentor (`cqw`); confirmar que «50 025,85 €» cabe a 320 px. Os `<small>` de 10 px a 11 px passam a 13 px (§8).

### 6.2 Gráficos (`ChartFrame`)

- **Ações do cartão** («Ver como tabela» e os `Segmented` das métricas): numa linha **por baixo do título**, com a largura toda. Os `Segmented` que não couberem passam a `<select>` (§7.9). São a causa do scroll lateral em Ano, Evolução do património e Comparar períodos.
- **Medidas:**
  - altura mínima de 220 px no telemóvel;
  - largura igual à do cartão.
- **Eixos:**
  - no eixo dos x, um mês em cada três abaixo de 480 px (jan, abr, jul, out);
  - no eixo dos y, valores curtos («12 mil €»), como já existe;
  - a letra dos eixos fica a 12 px no mínimo (hoje há texto a 10 px).
- **Legenda:** por baixo do gráfico, em várias linhas se for preciso. Cada série tem a amostra de cor e o nome, como hoje.
- **Valor de um ponto:** com um toque aparece a dica, que fecha com um toque fora.
  - O valor nunca depende só da dica: «Ver como tabela» continua a existir em todos os gráficos (FE-7).
  - Não há gestos de arrastar nem de beliscar.
- **Tabela alternativa:** segue as regras da §7 (no máximo 3 colunas a 320 px; se houver mais, linhas de duas linhas).

## 7. Tabelas, uma a uma (#284)

**Critério:**
- **Lista de linhas** (cada linha com duas linhas de texto, sem colunas) quando a tarefa é ler um elemento de cada vez: quanto gastei em X, e como compara.
- **Tabela de poucas colunas** quando a tarefa é comparar valores de cima a baixo e há no máximo 3 colunas a 320 px.
- **Paginação de colunas** quando a tabela é uma matriz em que comparar meses é o objetivo.
- **Não se usa scroll horizontal em nenhuma tabela.** É difícil de descobrir no toque e esconde colunas sem aviso. Fica como último recurso para uma tabela futura, numa moldura com esbatimento e com o texto «Desliza para ver mais colunas» (copywriter).

| # | Tabela | Rota | No telemóvel | Porquê |
|---|---|---|---|---|
| 7.1 | Despesas › Mês a mês, «Um mês» (Categoria · Valor · Previsto · Diferença) | `#despesas` | **Lista de linhas.** Linha 1: categoria e valor (peso 700, à direita). Linha 2: «Previsto 180,97 €» e a diferença com sinal e seta, sem depender da cor. Os cabeçalhos de grupo (CASA, LAZER…) mantêm-se. Cada linha é um botão de 48 px no mínimo e abre o painel da categoria | 4 colunas de números e o nome não cabem a 320 px. Lê-se uma categoria de cada vez. **Bug na auditoria:** a 390 px o nome da categoria não aparece; tem de ter um teste |
| 7.2 | Despesas › Mês a mês, «Ano inteiro» (Categoria · meses · Ano) | `#despesas` | **Matriz com paginação de colunas**, com o paginador ‹ › que já existe (`shown`): 2 meses e Ano abaixo de 480 px, 3 meses e Ano até 767. A coluna da categoria fica sempre visível | Comparar meses é o objetivo. O paginador já existe e evita o scroll lateral |
| 7.3 | Despesas › Por categoria (resumo e maiores) | `#despesas/analise` | Cartões empilhados. «Um mês / Ano inteiro» com a largura toda. As listas são de 2 colunas (nome, valor) | O scroll lateral vinha do `Segmented` e dos cartões espremidos |
| 7.4 | Todas as categorias (Categoria · Grupo · 2026 · Peso · 2025 · Diferença · Mês a mês), 714 px | `#despesas/analise/categorias` | **Lista de linhas.** Linha 1: categoria e valor de 2026. Linha 2: «Grupo · 26,9 %» e a diferença para 2025 com sinal («−115,90 € face a 2025»). Linha 3, a partir de 360 px: a linha mês a mês com 100 % da largura e 24 px de altura. «Procurar» e «Ordenar por» ficam por cima, com a largura toda | 7 colunas não cabem. A ordenação continua a dar a comparação, e o valor de 2025 fica no painel da categoria |
| 7.5 | Contas › Movimentos e › Mês a mês (**revisto pela decisão do dono de 2026-12-28, #334**: a grelha deixa de ser editável) | `#contas` | **Movimentos** primeiro: uma lista por mês, que abre no mês atual, com «+ Movimento», «+ Rendimento» e os filtros «Mês» e «Conta» lado a lado. Cada linha tem as contas e o valor em cima, a nota por baixo e «Editar» e «Apagar» (44 px). O formulário é um diálogo. **Mês a mês** a seguir, só para ler: **um mês de cada vez** (D6), com o seletor «‹ dezembro ›», o Disponível no topo e, por conta, as entradas, as saídas, o rendimento e o saldo. «Ver movimentos de {mês}» mostra-os na lista | Adicionar um movimento é a tarefa no telemóvel; os totais são para consultar. Cada ação grava logo, num só commit, por isso já não há barra «Descartar / Guardar» |
| 7.6 | Receitas › Vencimentos (Mês · Líquido · Estado) | `#receitas/vencimentos` | **Tabela de 3 colunas**, que cabe. O cabeçalho do cartão passa a duas linhas: «Líquido de Ana: 21 768,00 €» e, por baixo, o `Segmented` das pessoas com a largura toda. O Estado tem ícone e texto curto | O scroll vinha do cabeçalho do cartão, não da tabela. Ler os 12 meses de cima a baixo é a tarefa |
| 7.7 | Comparar períodos: «Receitas por fonte» (Fonte · Período · Diferença) e «Despesas regulares por categoria» (Categoria · Período · Comparação) | `#dashboard/ano/comparar` | **Tabela de 2 colunas de números.** O nome e o subtítulo (grupo ou tipo) ficam empilhados na célula do nome. A diferença vai para baixo do valor do período, com sinal. Os cabeçalhos ordenáveis continuam a ser botões, com 44 px no toque | Comparar duas colunas de cima a baixo é a tarefa; 2 colunas de números e o nome cabem a 320 px |
| 7.8 | Comparar períodos: controlos (Período com 8 opções, mês de referência, Comparar com) e números (KPI) | idem | «Período» passa a `<select>`. O mês de referência é «‹ dez 2026 ›» com «hoje». «Comparar com» é um `Segmented` de 2 opções, com a largura toda. Os números ficam em 2 colunas a partir de 360 px e numa abaixo disso | Os 8 botões em 3 linhas da auditoria são lentos de ler |
| 7.9 | `Segmented` a mudar para `<select>` no telemóvel | várias | Comparar › Período (8); Comparar › Evolução (Despesa regular, Despesa total, Receita, Poupança); Ano/Evolução › métrica, se tiver mais de 3 opções; o tipo do «Adicionar» **não** (é uma grelha 2 × 2, §4.1) | A regra da §5 |
| 7.10 | Importar extrato: linhas do extrato (data, descrição, valor, categoria, incluir) | `#extrato` | **Um bloco por movimento**, em «Débitos» e «Créditos» (#327): descrição inteira em cima, valor à direita, data, a categoria, a conta ou o vencimento (um só `<select>` com a largura toda, e por baixo o que muda; #335 e, no extrato de outra conta, #344) e «Incluir» (caixa de seleção com alvo de 44 px). «Selecionar todos» no topo e em cada grupo. Os já registados ficam bloqueados, com «Editar». O botão para adicionar fica preso ao fundo | É um fluxo de vários passos numa página de detalhe. As colunas não cabem |
| 7.11 | Painéis: «Disponível agora» (Mês · Disponível · Variação), vencimento de um mês (pares rótulo/valor) | painéis | **Tabela tal como está**, porque cabe | — |
| 7.12 | Definições (categorias, contas e poupança, pessoas, projeção, cores) | `#definicoes/*` | Listas de uma coluna. Cada linha tem o nome e as ações de texto por baixo (44 px). Os formulários seguem a §5 | — |

## 8. Correções entre 768 e 1024 px (#285)

Valem a todas as larguras; foram medidas a 1024 px.

| Problema (medido) | Onde | Correção |
|---|---|---|
| Rótulos cortados: «Ver últimos mese», «Ver autonomia» | `.dash-more` nos cabeçalhos dos cartões | O cabeçalho do cartão parte em duas linhas quando não cabe (§6.1); «Ver …» nunca é cortado |
| Nomes cortados: «Super…», «Investimen…» | `.dash-ring__name`, `.dash-movers__name` | Até duas linhas (`line-clamp: 2`). Abaixo de 400 px de cartão, a legenda passa para baixo do anel. **Regra:** cortar com «…» nunca é a única forma de ver um nome. O nome completo está no nome acessível e no painel que a linha abre. Um `title` não chega, porque não aparece no toque |
| «+ 0,00 € de despesas extraord…» a sair do cartão | `.dash-month__extra` (`white-space: nowrap`) | Pode partir em duas linhas. Proposta de texto mais curto ao copywriter (§13) |
| Texto de 10,4 a 11,5 px | Contas (`<small>` das percentagens, «em contas»), Comparar períodos (`<small>` das variações, `.ctl-label` 11 px, `th` 11,5 px), Definições › Aparência («· 3») e, no CSS do MVP, `.badge`, `.goal-stats dt`, `.field-hint`, `.item-list .expr`, `.donut-center span` | **Mínimo 12 px em qualquer texto, e 13 px (`--text-xs-size`) como valor por omissão do texto pequeno.** O `small` do MVP passa a `font-size: var(--text-xs-size)`. Os `th` passam a `--text-xs-size` |
| Alvos com menos de 24 px | `button.link`, `button.dash-link` (`padding: 0`), `button.icon` (MVP) | `min-block-size: --size-target-min` (24 px) com o rato e `--size-target-touch` (44 px) no toque, com padding ou com uma área de toque invisível (`::after`, `inset: -10px`). As ligações dentro de uma frase ficam isentas (exceção «em linha» da 2.5.8), mas os botões soltos não |

## 9. Alvos de toque

- **Regra:**
  - no toque (`pointer: coarse`), todo o alvo interativo mede **pelo menos 44 × 44 px**;
  - com o rato, mede pelo menos 24 × 24 px (WCAG 2.5.8).
  - Entre alvos adjacentes há pelo menos `--space-2` (8 px).
- **Como:** no toque redefinem-se tokens de tamanho, sem mudar as regras dos componentes:

| Token | Hoje | No toque |
|---|---|---|
| `--size-control-sm` | 36 px | 44 px |
| `--size-nav-item` | 40 px | 44 px |
| `--size-year` / `--size-year-step` | 40 / 34 px | 44 / 44 px |
| `--size-pager` | 36 px | 44 px |
| `--size-row` (linhas clicáveis) | 40 px | 48 px |

  - **Questão para o frontend:** o gerador (`tokens.json` → `tokens.css`) aceita valores por condição? Se não aceitar, as redefinições ficam num bloco `@media (pointer: coarse)` na layer `tokens`, gerado ou escrito num ficheiro próprio, sem editar `tokens.css` à mão.
  - No iPad, a 1024–1279 px e com toque, as linhas de 48 px podem fazer a grelha sem scroll ceder mais cedo. É «melhor esforço» (`painel.md` §2), por isso aceita-se e mede-se no CI.
- **Caixas de seleção e rádios:** a etiqueta inteira é o alvo (`<label>` à volta), com 44 px de altura.
- **Dicas (`Tooltip kind="label"`):** no toque não há hover. A dica aparece ao focar e com um toque longo, mas **nenhuma informação vive só na dica**: o nome está sempre no nome acessível ou à vista.

## 10. Movimento (respeita «Animações»: Sistema, Reduzidas, Completas)

| O quê | Completas | Reduzidas |
|---|---|---|
| Diálogo em ecrã inteiro (entra) | `translateY(24px × --motion-scale)` → 0, opacidade, `--motion-duration-enter`, `--motion-easing-enter`. **Sem mola**: é uma superfície grande (`movimento.md` §1.2) | Só opacidade, `--motion-duration-fade` |
| Folha inferior (entra e sai) | `translateY(100%)` → 0, `--motion-duration-enter`, `--motion-easing-enter`; sai com `--motion-duration-exit`, `--motion-easing-exit` | Só opacidade |
| Painel em ecrã inteiro | Como hoje: `translateX(24px)` e opacidade | Aparece (como hoje) |
| Barra inferior, item atual | A pílula troca de fundo com `--motion-duration-fade`; **não desliza** (5 posições fixas, sem ganho em continuidade) | Troca imediata |
| Secções: trazer a atual para a vista | `scrollIntoView({ behavior: 'smooth', inline: 'nearest' })` | `behavior: 'auto'` |
| Contorno da barra de topo ao fazer scroll | `border-color`, `--motion-duration-fade` | Igual |
| Contagem dos números de destaque | De 0 só nos números **visíveis no primeiro ecrã** (máx. 6 por página, regra que se mantém); os que estão abaixo mostram logo o valor final (D8) | Valor final de imediato |
| Toast | Como hoje, por cima da barra inferior | Como hoje |

Não há gestos de deslizar entre páginas ou secções, nem gestos sem alternativa por botão.

## 11. Temas e contraste

- **Sem cores novas.** As superfícies novas usam pares que já estão na lista de contraste de `tokens.json` e no `tokens.test.ts`:

| Superfície nova | Par | Mín. |
|---|---|---|
| Barra inferior: rótulo e ícone inativos | `color-text-muted` / `color-bg` (a 82 % sobre o conteúdo, como a barra de topo: no pior caso, `barra-topo.md` §6, 7,05 claro e 7,79 escuro) | 4,5 |
| Barra inferior: item atual | `color-on-primary` / `color-primary`; a pílula contra a barra ≥ 3 | 4,5 · 3 |
| Número no indicador | `color-text` / `color-warning-soft` | 4,5 |
| Folha e diálogo em ecrã inteiro | `color-text` e `color-text-muted` / `color-surface-raised` | 4,5 |
| Foco dentro da folha | `color-focus` / `color-surface-raised` | 3 |
| Esbatimento das secções | É só uma pista: o item meio à vista também conta, por isso não depende do contraste | — |

- **Acrescentar à lista de contraste** de `tokens.json` (e verificar nos dois temas):
  - `color-text` / `color-warning-soft`, se ainda não existir;
  - `color-focus` / `color-surface-raised`;
  - a pílula `color-primary` contra o fundo da barra composto a 82 % sobre `color-surface`, porque no telemóvel a barra inferior fica por cima de cartões.
- **`forced-colors`:** o item atual da barra inferior leva `Highlight` e um contorno de 2 px, como a barra de topo. A folha tem um contorno de 1 px `CanvasText`.
- **Estados nunca só pela cor:** o indicador tem ícone e número; as diferenças têm sinal e seta; o item atual tem pílula e peso.
- **Não avaliado:** leitores de ecrã reais (VoiceOver no iOS, TalkBack no Android), zoom a 200 % e a 400 % com a implementação, e axe nos ecrãs novos. Só se afirma conformidade depois da §12.

## 12. Verificações (#286) e validação manual

**CI (Playwright), como a #286 descreve, com estes pormenores:**
- **Larguras:** 320, 360, 390 e 768 px com `hasTouch` e `isMobile`, e 1024 px sem toque; mais **844 × 390** com toque (telemóvel na horizontal). Nos dois temas, com «Animações» Reduzidas.
- **Rotas:** todas as de `routing.ts`, incluindo as páginas de detalhe e as secções das Definições. **Diálogos e painéis:** «Adicionar» (os 4 tipos), «Por completar», «Disponível agora», categoria de um mês, vencimento de um mês, popover do indicador, `Confirm`, formulário de objetivo, «Importar extrato» com o extrato de exemplo.
- **Falha quando:**
  - há scroll lateral no documento;
  - um elemento visível sai do viewport e não está dentro de um contentor com scroll que o permita (só a lista de secções);
  - um diálogo ou painel é maior do que o ecrã;
  - um alvo tem menos de 44 px no toque ou de 24 px com o rato (as ligações dentro de frases ficam de fora);
  - há texto com menos de 12 px;
  - um elemento com foco fica tapado pela barra de topo ou pela inferior (Tab em todas as rotas a 390 px);
  - um campo de formulário tem letra abaixo de 16 px no toque.
- **Fluxo completo a 390 px:** na demonstração, Adicionar → despesa → Guardar → toast → Desfazer, só com `tap`.
- **Regressões:** `no-scroll.spec.ts` continua só a partir de 1024 × 600; `shell.spec.ts` confirma os nomes das 5 ligações na barra inferior a 390 px e o `aria-current`.

**Manual (não automatizável):**
- teclado do iPhone (Safari) e do Android (Chrome), com o rodapé do diálogo à vista (§4.3);
- gesto «voltar» do Android a fechar diálogos e painéis;
- áreas seguras num iPhone com entalhe;
- VoiceOver e TalkBack num fluxo «Adicionar».

Proponho acrescentar estes pontos ao `scripts/` da verificação manual que já existe para o modo limitado (#141).

## 13. Texto para o copywriter

| Onde | Texto atual ou proposta | Pedido |
|---|---|---|
| Entrada [L0] no telemóvel (substitui o [T] de `ligar-pasta.md` §6) | «Neste navegador, o Pé-de-meia funciona em modo limitado… Para guardar diretamente na tua pasta, usa o Chrome ou o Edge num computador.» | Versão para o telemóvel: explicar que no telemóvel se trabalha sobre um ficheiro aberto e que no fim é preciso **descarregá-lo**, sem prometer nada sobre a pasta. **Feito (2026-12-28, #294):** textos em `mensagens.md` §5, com a frase de privacidade do modo limitado |
| Contas › Movimentos | «Gravar» (botão de hoje; desvio ao glossário) | Passa a «Guardar» (`glossario.md`); contador «3 alterações por guardar»; título do seletor de mês. **Sem efeito desde a #334** (2026-12-28): a grelha já não se edita |
| «Despesas mensais» | «+ 0,00 € de despesas extraordinárias» | Forma curta para cartões estreitos (proposta: «+ 0,00 € extraordinárias») |
| Todas as categorias, linha 2 | «−115,90 € face a 2025» | Confirmar a forma («face a», «em relação a», «que em 2025») |
| Indicador com número | Nome acessível: «Modo limitado · 3 alterações por descarregar» (já existe) | Confirmar que o número sozinho na pílula chega com esse nome |
| Moldura com scroll (só se um dia for precisa) | «Desliza para ver mais colunas» | Rever |
| Popover do indicador | Frescura e «Ler o ficheiro outra vez» dentro do popover | Confirmar o título da linha (por exemplo, «Ficheiro lido às 14:05») |

Os rótulos da barra inferior são os nomes das páginas (`NAV`) e não mudam.

## 14. Decisões do dono (com a minha recomendação)

> **Decisão do dono (2026-12-24):** aprovadas todas, como recomendado. A atualização dos documentos da D11 entra no PR do ADR-0011 (#280), e não no da #282. A proposta da D12 é a cópia de recuperação local do [ADR-0011](../../adr/0011-telemoveis.md).

| # | Decisão | Recomendação |
|---|---|---|
| **D1** | Abaixo de 768 px, as cinco páginas passam para uma **barra de navegação inferior**. As Definições ficam como roda dentada na barra de topo | **Sim.** É o padrão que as pessoas conhecem dos telemóveis e fica ao alcance do polegar. A barra de topo não tem lugar a 320 px. As alternativas (menu escondido atrás de um botão, ou ícones na barra de topo) escondem páginas ou não cabem |
| **D2** | Abaixo de 768 px, «Importar extrato» sai da barra de topo; chega-se lá pela ligação no rodapé do «Adicionar» (Visão geral, Despesas e Receitas) | **Sim.** Não cabe a 320 px sem tirar o indicador ou o «Descarregar». Importar um PDF no telemóvel é raro e cabe bem no «Adicionar» |
| **D3** | No telemóvel, a frescura e «Ler o ficheiro outra vez» passam do cabeçalho da página para o popover do indicador | **Sim.** Libertam a linha do título para o «Adicionar» e o Desfazer. Ficam junto do estado do ficheiro, que é onde fazem sentido |
| **D4** | Painéis laterais no telemóvel: **ecrã inteiro por baixo da barra de topo** (em vez de folha inferior) | **Sim.** Os painéis têm listas e formulários longos. A barra de topo fica à vista, com o indicador, como no computador |
| **D5** | Confirmações e diálogos pequenos: **folha inferior**. Formulários e conteúdo: **ecrã inteiro** | **Sim.** O teclado não deixa espaço a uma folha com formulário |
| **D6** | Contas › Movimentos no telemóvel: **um mês de cada vez**, com o mesmo «Guardar» em lote | **Sim.** É a única forma de editar com o polegar sem scroll lateral. Não muda o contrato nem a regra de um commit por ação **2026-12-28 (#334):** continua um mês de cada vez, mas só para ler; os valores mudam-se na lista de movimentos |
| **D7** | No toque, os diálogos **não abrem o teclado sozinhos** (o foco vai para o título), menos os de um só campo | **Sim.** O teclado tapa metade do formulário antes de a pessoa o ver |
| **D8** | No telemóvel, só contam de 0 os números de destaque visíveis no primeiro ecrã | **Sim.** Uma contagem fora da vista não se vê e gasta bateria |
| **D9** | O botão principal do cabeçalho mostra «Adicionar» a partir de 360 px (nome acessível completo) | **Sim.** É a ação mais importante no telemóvel; só com «+» é menos claro |
| **D10** | Telemóvel na horizontal: layout de tablet (pela largura), com diálogos em ecrã inteiro quando a altura é baixa | **Sim.** Evita uma barra inferior a ocupar 1/6 de 390 px de altura |
| **D11** | Fechar a #174 como substituída e atualizar `CLAUDE.md`, `ligar-pasta.md` §6, `barra-topo.md` §2 e `painel.md` §2 | **Sim**, no PR da #282 |
| **D12** | **Risco de perda de dados no modo limitado no telemóvel:** o separador pode ser descartado sem `beforeunload`. Pedir ao arquiteto (#280) uma proposta de proteção. Exemplo: guardar as alterações por descarregar no armazenamento do browser como recuperação, o que mexe no armazenamento e na privacidade | **Sim, antes de anunciar o telemóvel como suportado.** O desenho aqui só dá visibilidade ao estado (número no indicador e «Descarregar» sempre à vista) |

## 15. Validação com pessoas (DW-3/DW-4; critério: pelo menos 4 em 5)

Nada disto foi testado com utilizadores. As tarefas propostas, num telemóvel real e com a demonstração:
1. Registar uma despesa de 12,50 € em Supermercados e desfazê-la.
2. Dizer quanto há disponível agora e como compara com o mês passado.
3. Encontrar «Importar extrato» sem ajuda (valida a D2).
4. Dizer onde estão os dados e o que tem de fazer antes de fechar o browser (valida o indicador no modo limitado).
5. Mudar para Receitas › Vencimentos de 2025 (valida as secções deslizantes e o Ano na linha 3).

## 16. Mapa para as issues

| Issue | Âmbito | Secções |
|---|---|---|
| **#282** MOB-3 · barra de topo, navegação e cabeçalho | barra de topo de 56 px, barra inferior, indicador com número, popover com frescura e Ler outra vez, cabeçalho de 3 linhas, secções deslizantes, Ano, ação principal, faixa da demonstração, entrada [L0] e ecrãs da `FolderGate`, assistente, toasts por cima da barra inferior, `viewport-fit` e `interactive-widget`, tokens novos, atualização dos documentos (D11) | §2, §3, §9 (tokens de tamanho), §10, §11 |
| **#283** MOB-4 · diálogos, painéis e formulários | folha inferior e ecrã inteiro, painel por baixo da barra, rodapé fixo, teclado (hook do `visualViewport`), foco no toque, «voltar» do Android, formulários (16 px, `inputmode`, `Segmented` → `<select>`), «Adicionar» com «Importar extrato» | §4, §5, §10 |
| **#284** MOB-5 · páginas, tabelas e gráficos | cartões empilhados pelo conteúdo, `ChartFrame`, as tabelas da §7 (incluindo o bug do nome em falta e Contas › Movimentos por mês), extrato, Definições | §6, §7 |
| **#285** MOB-6 · correções 768–1024 | rótulos cortados, texto abaixo de 12 px, alvos abaixo de 24 px, painel lateral a 768–1023 | §8, §4.2 |
| **#286** MOB-7 · CI | verificações e fluxo da §12; lista de verificação manual | §12 |

**Prioridade:**
- **P0:** #282 e #283, porque sem elas não se completa nenhuma tarefa no telemóvel; mais a D12 antes de anunciar o telemóvel.
- **P1:** #284 e #286.
- **P2:** #285.

## 17. Tokens novos (proposta para `tokens.json`)

| Token | Valor | Uso |
|---|---|---|
| `--size-topbar-compact` | 56px | Barra de topo abaixo de 768 px e com altura abaixo de 560 px; `scroll-padding-block-start` e o `inset` do painel |
| `--size-bottomnav` | 64px | Barra inferior (mais `env(safe-area-inset-bottom)`); `padding` e `scroll-padding` do fundo de `main`; posição dos toasts |
| `--size-target-min` | 24px | Alvo mínimo com rato (WCAG 2.5.8) |
| `--size-target-touch` | 44px | Alvo mínimo no toque |
| `--breakpoint-nav-labels` | 360px | Rótulos visíveis na barra inferior; «Adicionar» com texto; indicador com número. Repetido nas media queries |
| `--size-sheet-max` | 85dvh | Altura máxima da folha inferior |

- **Mudam de descrição:** `--breakpoint-min` (768px) deixa de ser «mínimo suportado» e passa a ser o limite entre o layout de telemóvel e o de tablet.
- **Redefinidos no toque** (§9): `--size-control-sm`, `--size-nav-item`, `--size-year`, `--size-year-step`, `--size-pager` e `--size-row`.
- **Sem cores, raios nem sombras novos:** a folha usa `--radius-dialog`, a barra inferior usa `--color-border` e os mesmos fundos da barra de topo.
