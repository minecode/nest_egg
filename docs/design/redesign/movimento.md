# Sistema de movimento — Pé-de-meia (Direção B, Aurora)

> Para: frontend e dono do produto. Estado: **final para implementação**. Direção escolhida: **B — Aurora** (2026-12-15).
> Implementação de referência: [direcao-b.html](direcao-b.html). Tokens: [tokens-proposta.md](tokens-proposta.md) §7. Histórico: [ultimas-alteracoes.md](ultimas-alteracoes.md). A e C ficam como arquivo ([direcoes.md](direcoes.md)).

## 1. Princípios

1. **Movimento com significado.** Cada animação responde a uma de três perguntas: *o que mudou?* (feedback), *de onde veio / para onde foi?* (continuidade), *para onde olho primeiro?* (hierarquia). Se não responde a nenhuma, não anima.
2. **Vivo, mas só nos pormenores.** A personalidade de B (mola curta) aplica-se a elementos pequenos: toast, visto, pílula da navegação, diálogo. Superfícies grandes e valores de dinheiro nunca ressaltam.
3. **Contar a partir de 0 quando a página carrega; do valor antigo para o novo quando o utilizador muda algo** (§3). Nada é guardado entre sessões para isto.
4. **Nunca mexer no que se está a ler ou a escrever.** Um número com foco, um campo, uma célula em edição, um tooltip aberto: o valor troca sem animação.
5. **Curto e sem bloquear.** Entradas ≤ 300 ms; pode-se clicar durante uma animação; a animação nunca atrasa a gravação.
6. **Barato.** Só `transform` e `opacity`. Exceções conscientes e isoladas: `stroke-dashoffset` e `d` de **um** caminho SVG no gráfico; a **largura da pílula** da navegação (elemento absoluto que não empurra mais nada). Nunca animar `width/height/top/left/margin` de elementos em fluxo, nem `box-shadow`, nem `filter`.
7. **Movimento reduzido é uma variante desenhada** (§6), e a pessoa escolhe: **Definições › Aparência neste computador › Animações: Sistema · Reduzidas · Completas** (§5).

## 2. Tokens

| Token | Valor | Uso |
|---|---|---|
| `--motion-duration-press` | 90 ms | botão premido (escala .95) |
| `--motion-duration-fade` | 140 ms | trocas de opacidade, hover, cor de borda; base do modo reduzido |
| `--motion-duration-exit` | 160 ms | saídas (diálogo, toast, página que sai) — sempre mais curtas que as entradas |
| `--motion-duration-enter` | 260 ms | entradas (diálogo, toast, linha nova, popover, estado vazio) |
| `--motion-duration-page` | 250 ms | página que entra (2026-12-16: era 300 ms; teto de 250 ms da fundação) |
| `--motion-duration-move` | 340 ms | algo que muda de sítio/forma (FLIP, último ponto do gráfico, barra de progresso, pílula) |
| `--motion-duration-draw-short` | 300 ms | vistos ("Adicionada", "Reposto", "Guardado") |
| `--motion-duration-count` | 650 ms | contagem de números (de 0 ou de antigo → novo) |
| `--motion-duration-draw` | 900 ms | desenho da linha do gráfico ao carregar a página |
| `--motion-duration-chart` | 400 ms | entrada dos gráficos do Recharts, só na primeira montagem (2026-12-16) |
| `--motion-duration-stagger` | 50 ms | atraso entre blocos na entrada da visão geral (máx. 3 blocos → 100 ms) |
| `--motion-duration-theme` | 240 ms | cruzamento claro/escuro (View Transitions) |
| `--motion-duration-toast` | 5000 ms | toast informativo |
| `--motion-duration-toast-undo` | 10000 ms | toast com "Desfazer" (pausa com rato/foco) |
| `--motion-easing-enter` | `cubic-bezier(.2,.8,.2,1)` | desaceleração rápida |
| `--motion-easing-exit` | `cubic-bezier(.4,0,1,1)` | aceleração para sair |
| `--motion-easing-move` | `cubic-bezier(.5,0,.15,1)` | deslocações |
| `--motion-easing-pop` | `cubic-bezier(.34,1.45,.64,1)` | **mola curta** (~6% de ressalto): diálogo, toast, popover, pílula, vistos |
| `--motion-easing-draw` | `cubic-bezier(.6,0,.2,1)` | traços |
| contagem | `easeOutCubic` em JS (`1-(1-t)^3`) | números — **sem** mola |

Distâncias: entradas deslocam **10–14 px** (`--motion-distance-enter: 14px`), nunca mais de 24 px (diálogo). Escalas entre **.92 e 1**.

## 3. Regra das contagens (decisão do dono do produto)

| Situação | O que acontece | Duração |
|---|---|---|
| **A página carrega** (entrar na Visão geral, abrir Despesas) **ou o período muda** (outro mês/ano, quando existir seletor) | Os **valores-resumo** contam **de 0** até ao valor final | `count` 650 ms, `easeOutCubic` |
| O utilizador muda algo (adicionar, apagar, desfazer, repor) | O valor conta **do antigo para o novo** e o bloco acende (realce 1,8 s) | `count` 650 ms |
| Atualização que o utilizador não causou (ficheiro alterado no Excel e relido) | Troca sem contagem; realce estático onde se souber que mudou | — |
| Movimento reduzido | **Valor final de imediato**, sem contagem; nas mudanças, realce estático 1,6 s | — |

- **Valores-resumo** = os números grandes de cada página: Património, Saldo do mês, Disponível, "Gastaste X de Y", total do mês nas Despesas. **Máximo 6 por página.** As **células das tabelas não contam de 0** (seriam ~140 contagens em simultâneo e ilegíveis): a tabela entra com um cruzamento de opacidade; as células só contam quando são elas que mudam.
- **Confirmado pelo dono do produto (2026-12-15):** contagem de 0 só nos valores-resumo.
- **Nada é guardado** para as contagens (não há "valor da última visita").
- Voltar a uma página volta a contar de 0 (é um novo carregamento).
- **Leitores de ecrã:** o número animado é `aria-hidden`; ao lado fica o valor final num `<span class="sr-only">` (padrão do `useCountUp` em `fundacao-frontend.md` §3.3). O protótipo usa `aria-busy` no elemento durante a contagem, que é a solução mínima; em produção segue-se o padrão do `useCountUp`.

## 4. Catálogo — o que anima em cada interação

| # | Interação | O que anima | Porquê | Propriedades | Duração / curva | Reduzido |
|---|---|---|---|---|---|---|
| 1 | **Visão geral carrega** | Destaque e cartões entram em cascata (3 blocos); Património, Saldo, Disponível e "Gastaste" contam de 0; a barra do mês cresce; a linha do gráfico desenha-se; área e ponto final aparecem no fim | Hierarquia (Património primeiro) e orientação | `opacity`, `translateY(10px→0)`; texto; `scaleX` da barra; `stroke-dashoffset` | enter 260 + stagger 50; count 650; draw 900 (nos gráficos do Recharts, a entrada dura `chart` 400) | Tudo já no estado final |
| 2 | **Despesas carrega** | Grelha entra por opacidade; "Dezembro até hoje" conta de 0 | Orientação | `opacity`; texto | enter 260; count 650 | Aparece; valor final |
| 3 | **Mudar de página** | Atual sai (opacidade + 7 px para cima); nova entra (opacidade + 14 px de baixo); a **pílula da navegação desliza** para o novo item; foco no `h1` | Continuidade espacial | `opacity`, `transform`; `transform`+`width` da pílula | exit 160 → page 250; pílula move 340 *pop* | Cruzamento de opacidade 70 + 140 ms; pílula salta |
| 4 | **Abrir diálogo** (adicionar, repor) | Fundo escurece; cartão sobe 24 px e cresce de .92 para 1 com mola curta | Hierarquia | `opacity`, `transform` | enter 260 *pop* | Só opacidade 140 ms |
| 5 | **Fechar diálogo** | Cartão desce 6 px e desvanece; foco volta ao elemento que o abriu | Continuidade | `opacity`, `transform` | exit 160 | Só opacidade |
| 6 | **Erro de validação** | Borda 2 px + mensagem com ícone; abanão de 3 px, 1×, 180 ms | Feedback "é aqui" | `translateX(±3px)` | 180 ms | Sem abanão |
| 7 | **Submeter / Repor** | Botão: "A guardar…"/"A repor…" (indicador giratório) → visto desenhado "Adicionada"/"Reposto" | Feedback no sítio do olhar | `opacity`+`translateY(6px)`; `rotate`; `--draw` | fade 140 / enter 260; visto 300 | Troca de texto; indicador estático; visto já desenhado |
| 8 | **Indicador da pasta** muda | Ícone e rótulo trocam (4 px); "Guardado" desenha o visto; "A guardar…" roda | Confiança | `opacity`, `transform`, `--draw` | ~100 / ~210; visto 300 | Troca imediata. **Erros nunca piscam nem abanam** |
| 9 | **Despesa adicionada — Visão geral** | Valores contam antigo → novo e acendem; barra do mês cresce; último ponto do gráfico desliza; movimento entra no topo da lista e os outros descem (FLIP) | Feedback e continuidade | texto; `opacity` do realce; `scaleX`; `d`; FLIP | count 650; realce 1,8 s; move 340; enter 260 | Troca imediata + realce estático; lista sem deslocação |
| 10 | **Despesa adicionada — grelha** | Célula, total da categoria e total do mês contam e acendem | Feedback localizado | texto; `opacity` | count 650; realce 1,8 s | Troca + realce estático |
| 11 | **Toast com Desfazer** | Entra de baixo (16 px, escala .98, mola curta); barra de tempo encolhe; pausa com rato/foco; sai a descer 8 px | Feedback + tempo visível | `opacity`, `transform`, `scaleX` | enter 260 *pop*; barra 10 s linear; exit 160 | Só opacidade; barra trocada por "8 s" em texto |
| 12 | **Desfazer / Refazer** (toast, `Ctrl`+`Z`, botão "Refazer") | O mesmo caminho ao contrário: valores contam de volta; item sai da lista para a direita (16 px) e os outros sobem | Continuidade inversa | como 9–11 | como 9–11 | como 9–11 |
| 13 | **Últimas alterações — linha nova** (após gravar, repor, refazer) | Entra de cima (10 px) + realce; as outras descem (FLIP); etiquetas "anulada"/"desfeita" trocam por opacidade | Mostra onde ficou registada a ação | `opacity`, `transform`, FLIP | enter 260; move 340; realce 1,8 s | Aparece; realce estático |
| 14 | **Últimas alterações — a carregar** | Esqueleto (3 linhas) com brilho lento; só se a leitura passar de 300 ms | Feedback de espera | `transform` do brilho | 1,6 s em ciclo, pára ao terminar | Esqueleto estático |
| 15 | **Estado vazio** | Bloco entra (8 px); o ponteiro do relógio da ilustração dá ¼ de volta, uma vez | Dar vida sem distrair | `opacity`, `transform`, `rotate` | enter 260; ponteiro 900 *move* | Aparece; ponteiro parado |
| 16 | **Popover do estado** | Aparece 6 px abaixo, escala .98 → 1 | Nasce do indicador | `opacity`, `transform` (`@starting-style`) | enter 260 *pop* | Só opacidade |
| 17 | **Seletor segmentado** (Tema, Animações) | Fundo e contorno da opção escolhida trocam por opacidade/cor | Feedback | `background-color` (elemento pequeno) | fade 140 | Igual |
| 18 | **Tema claro/escuro** | Cruzamento da página (View Transitions) | Mesma página | `::view-transition-*` | theme 240 | Troca imediata |
| 19 | **Gráfico — rato/teclado** | Cursor e tooltip aparecem; tooltip segue o mês | Leitura | `opacity`, `translate` | fade 140 | Igual |
| 20 | **Hover/foco/premir** | Cor de fundo em hover; anel de foco instantâneo; botão premido .95 | Affordance | `background-color`, `transform` | fade 140; press 90 | Sem escala; anel igual |
| 21 | **Carregar o motor** (não prototipado) | Barra de progresso determinada + texto "A preparar a app… 60%"; esqueleto dos cartões. É o único ecrã de carregamento do arranque, até a pasta estar aberta (#351) | Espera longa | `scaleX`, `opacity` | contínuo; brilho 1,6 s | Barra mantém-se; sem brilho |

## 5. Definição "Animações" (decisão do dono do produto)

- **Onde:** Definições › **Aparência neste computador**, junto do **Tema** (Sistema · Claro · Escuro). Seletor segmentado com três rádios: **Sistema** (por omissão) · **Reduzidas** · **Completas**.
- **O que guarda:** preferência **deste navegador/dispositivo** (`localStorage`, chave `pdm.motion`; tema em `pdm.theme`), **não** no ficheiro de dados. O texto da secção diz: "Ficam guardadas neste navegador, não no ficheiro de dados. Noutro computador podes escolher outras." Se o armazenamento local não estiver disponível (navegação privada), vale para a sessão.
- **Sistema** segue `prefers-reduced-motion` e acompanha mudanças em direto; a ajuda mostra o efeito atual ("Segue o teu computador (agora: completas).").
- **Ajuda por opção:** Reduzidas — "Sem deslocações, contagens nem desenhos. Os valores aparecem logo; só há trocas suaves de opacidade." · Completas — "Números que contam, gráficos que se desenham e transições entre páginas."
- **Arranque:** o atributo `data-motion` tem de estar no `<html>` antes do primeiro desenho (script de arranque externo, como o do tema), para não haver um "flash" de animação quando a pessoa escolheu Reduzidas.
- **Mudança em direto:** aplica-se de imediato, sem recarregar; animações em curso terminam no estado final.

## 6. Movimento reduzido — regra geral

| Em vez de… | …faz |
|---|---|
| deslocar, escalar, rodar, ressaltar | cruzamento de opacidade ≤ 140 ms (ou troca imediata) |
| contar números (de 0 ou de antigo para novo) | valor final de imediato; nas mudanças, realce estático 1,6 s |
| desenhar traços (gráfico, vistos) | já desenhados |
| indicador giratório, brilho do esqueleto | ícone/esqueleto estático + texto ("A guardar…", "A ler as cópias de segurança…") |
| barra de tempo do toast | contador em texto ("8 s") |
| cascata de entrada | tudo de uma vez |
| deslizar a pílula da navegação | salta para o item |
| rolagem suave | rolagem instantânea |
| FLIP em listas | posições finais imediatas; item novo com opacidade |

**Não muda:** o que é anunciado ao leitor de ecrã, os realces (cor + texto), o anel de foco, a duração e a pausa dos toasts, a ordem do foco.

## 7. O que nunca anima

- **Valores enquanto são lidos ou escritos:** campos, a célula com foco, o número com foco, o valor de um tooltip aberto.
- **Atualizações não causadas pelo utilizador** (ficheiro relido): troca sem contagem.
- **Células de tabelas ao carregar** (só os valores-resumo contam de 0).
- **Erros e o estado de erro do armazenamento:** nada pisca, pulsa ou abana (exceção única: o abanão de 3 px do campo inválido, 1×, nunca em reduzido). Erros são persistentes.
- **Valores de dinheiro com mola** (nunca ressaltam: um número que "passa" do valor e volta parece instável).
- **O anel de foco**; a célula ativa ao navegar com setas (só a rolagem pode ser suave).
- **Listas longas** (> 30 linhas) ao ordenar/filtrar: troca imediata; FLIP só em listas curtas (≤ 20 itens visíveis — o histórico tem no máximo 20).
- **Nada em ciclo infinito** fora de "a carregar"/"a guardar"; param quando a operação acaba ou falha.
- **Nada que empurre o layout** (sem animar alturas para abrir secções).

## 8. Desempenho e implementação

- **WAAPI** (`el.animate`) para animações disparadas por eventos (entrar/sair, FLIP); **transições CSS** para estados (`.is-in`, `[data-state]`, `:popover-open`, `@starting-style`).
- **`@property`** para `--draw` (vistos dentro de `<use>`) e `--ratio` (barra do mês).
- **Contagens:** um `requestAnimationFrame` por número durante 650 ms, cancelado se chegar outro valor; `tabular-nums` evita saltos de largura; escrever no DOM por `ref`, não por estado React.
- **Pílula da navegação:** `transform: translateX` + `width` num elemento absoluto; medir com `offsetLeft/offsetWidth` só na mudança de página (não por frame).
- **Pyodide:** as animações são compostas e continuam fluidas enquanto o motor carrega; a entrada da Visão geral (contagens de 0) só dispara quando os dados estão prontos — até lá, esqueleto.
- **Orçamento:** ≤ 6 elementos a animar ao mesmo tempo; nada acima de 900 ms exceto toasts; medir no painel *Performance* do Chrome num portátil modesto (0 *long tasks* causadas por animação; 60 fps no FLIP e no diálogo).
- **Testes:** cada componente animado tem teste em `data-motion="reduced"` que confirma o estado final sem esperar; E2E em reduzido por omissão; um teste confirma que `pdm.motion` = `reduced` sobrevive a recarregar e que os valores aparecem logo.
