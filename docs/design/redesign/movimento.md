# Sistema de movimento — Pé-de-meia

> Para: frontend e dono do produto. Estado: **proposta** (valores da Direção A — Sereno; B e C só mudam os tokens, ver §3).
> Implementação de referência: `direcao-a.html` (o JavaScript e o CSS partilhados pelos três protótipos seguem estas regras).
> Ver também: [direcoes.md](direcoes.md) · [tokens-proposta.md](tokens-proposta.md).

## 1. Princípios

1. **Movimento com significado.** Cada animação responde a uma de três perguntas: *o que mudou?* (feedback), *de onde veio / para onde foi?* (continuidade), *para onde devo olhar primeiro?* (hierarquia). Se não responde a nenhuma, não anima.
2. **O utilizador causa, a app responde.** Animações de mudança de valor só acontecem depois de uma ação do próprio utilizador (adicionar, desfazer, repor) ou na primeira chegada à visão geral na sessão. Nada se mexe sozinho em segundo plano.
3. **Nunca mexer no que se está a ler ou a escrever.** Um número com foco, um campo, uma célula em edição, um tooltip aberto: o valor troca sem animação.
4. **Calmo, não lento.** Entradas ≤ 320 ms; nada bloqueia a interação (o utilizador pode clicar durante uma animação; a animação não atrasa a gravação).
5. **Barato.** Só `transform` e `opacity` (compostas na GPU). Exceções conscientes e isoladas: `stroke-dashoffset` e a propriedade `d` de **um** caminho SVG no gráfico, e (só na Direção B) a largura da pílula da navegação, que é absoluta e não afeta o layout de mais nada. Nunca animar `width/height/top/left/margin` de elementos em fluxo, nem `box-shadow`, nem `filter: blur` em áreas grandes.
6. **Movimento reduzido é uma variante desenhada, não "desligado".** Mantém a informação (o que mudou, onde, quanto tempo falta) com trocas de opacidade curtas e realces estáticos (§5).

## 2. Tokens (Direção A)

| Token | Valor | Uso |
|---|---|---|
| `--motion-duration-press` | 100 ms | botão premido (escala 0,98) |
| `--motion-duration-fade` | 150 ms | trocas de opacidade, hover, mudança de cor de borda; base do modo reduzido |
| `--motion-duration-exit` | 180 ms | saídas (diálogo, toast, página que sai) — sempre mais curtas que as entradas |
| `--motion-duration-enter` | 280 ms | entradas (diálogo, toast, item novo na lista, popover) |
| `--motion-duration-page` | 320 ms | página que entra |
| `--motion-duration-move` | 380 ms | algo que muda de sítio ou de forma (FLIP da lista, último ponto do gráfico, barra de progresso) |
| `--motion-duration-draw-short` | 380 ms | desenho do visto (botão "Adicionada", indicador "Guardado") |
| `--motion-duration-count` | 900 ms | contagem de números (visão geral, células, totais) |
| `--motion-duration-draw` | 1200 ms | desenho da linha do gráfico na primeira chegada |
| `--motion-duration-stagger` | 60 ms | atraso entre cartões na entrada da visão geral (máx. 5 elementos → 240 ms) |
| `--motion-duration-theme` | 280 ms | cruzamento claro/escuro (View Transitions) |
| `--motion-duration-toast` | 5000 ms | toast informativo |
| `--motion-duration-toast-undo` | 10000 ms | toast com "Desfazer" (pausa com rato/foco) |
| `--motion-easing-enter` | `cubic-bezier(.22,.61,.36,1)` | desaceleração suave, sem ressalto |
| `--motion-easing-exit` | `cubic-bezier(.4,0,1,1)` | aceleração para sair |
| `--motion-easing-move` | `cubic-bezier(.45,0,.2,1)` | entra e sai suave (deslocações) |
| `--motion-easing-pop` | `cubic-bezier(.22,.61,.36,1)` | diálogo, toast, popover (em A igual a *enter*; em B tem mola) |
| `--motion-easing-draw` | `cubic-bezier(.65,0,.35,1)` | desenho de traços |
| contagem | `easeOutCubic` em JS (`1-(1-t)^3`) | números |

Distâncias: entradas deslocam **8–14 px** (nunca mais de 16 px); escalas entre **0,96 e 1** (nunca abaixo de 0,92).

## 3. Diferenças por direção (só tokens)

| | A Sereno | B Aurora | C Azulejo |
|---|---|---|---|
| enter / exit / page | 280 / 180 / 320 | 260 / 160 / 300 | 180 / 120 / 200 |
| move / count / draw | 380 / 900 / 1200 | 340 / 650 / 900 | 220 / 450 / 600 |
| pop | sem ressalto | mola `cubic-bezier(.34,1.45,.64,1)` | sem ressalto, `cubic-bezier(.2,0,0,1)` |
| página | sobe 10 px | sobe 14 px | desliza 16 px na horizontal |
| diálogo | escala .97 + sobe 14 px | escala .92 + sobe 24 px | só sobe 8 px |
| extra | — | pílula da navegação desliza | — |

## 4. Catálogo — o que anima em cada interação

| # | Interação | O que anima | Porquê (significado) | Propriedades | Duração / curva | Movimento reduzido |
|---|---|---|---|---|---|---|
| 1 | **Primeira chegada à visão geral** (1× por sessão) | Cartões entram em cascata (5 máx.); números contam desde o valor da última visita; o gráfico desenha-se da esquerda para a direita; a área e o ponto final aparecem no fim | Hierarquia (Património primeiro) e continuidade ("o que mudou desde a última vez") | `opacity`, `transform: translateY(10px→0)`; texto do número; `stroke-dashoffset` | enter 280 + stagger 60; count 900; draw 1200 | Tudo aparece já no estado final, sem cascata, sem contagem, sem desenho; a pista "+318,40 € desde 3 dez" continua em texto |
| 2 | **Mudar de página** (navegação) | Página atual sai (opacidade + 5 px para cima); a nova entra (opacidade + 10 px de baixo); o foco vai para o `h1` | Continuidade: a área de conteúdo é a mesma, só o conteúdo muda | `opacity`, `transform` | exit 180 → page 320 | Cruzamento de opacidade 75 + 150 ms, sem deslocação |
| 3 | **Abrir "Adicionar despesa"** | Fundo escurece; o cartão sobe 14 px e cresce de 0,97 para 1 | Hierarquia: a tarefa passa à frente de tudo | `opacity` (backdrop e cartão), `transform` | enter 280, *pop* | Só opacidade 150 ms |
| 4 | **Fechar o diálogo** (Cancelar, Esc, clique fora) | Cartão desce 6 px e desvanece | Continuidade: volta ao sítio de onde veio; foco regressa ao botão/célula que o abriu | `opacity`, `transform` | exit 180 | Só opacidade 150 ms |
| 5 | **Erro de validação** (valor vazio ou inválido) | Campo ganha borda de 2 px negativa + mensagem com ícone; um "abanão" de 3 px, 1×, 180 ms | Feedback: "é aqui" | `transform: translateX(±3px)` | 180 ms | Sem abanão; borda, ícone e mensagem iguais; foco no campo |
| 6 | **Submeter** | O texto do botão troca para "A guardar…" (com indicador giratório) e depois para "Adicionada" com um visto que se desenha | Feedback do estado da gravação, no sítio onde o utilizador está a olhar | `opacity` + `translateY(6px)` entre estados; `rotate` do indicador; `--draw` (dashoffset) do visto | fade 150 / enter 280; visto 380 | Troca de texto por opacidade; indicador estático (pontilhado, sem rodar); visto já desenhado |
| 7 | **Indicador de estado da pasta** muda | Ícone e rótulo saem 4 px para cima e entram 4 px de baixo; em "Guardado" o visto da pasta desenha-se; em "A guardar…" o ícone roda | Feedback de confiança: "ficou guardado" | `opacity`, `transform`, `--draw` | exit ~110 / enter ~220; visto 380 | Troca imediata de ícone e texto; sem rotação; sem desenho. **Erros nunca piscam nem abanam** em nenhum modo — ganham contorno de 2 px, fundo de erro e `role="alert"` |
| 8 | **Despesa adicionada — visão geral** | Os três números contam do valor antigo para o novo; o cartão acende (realce ocre que aparece e desvanece em 1,8 s); a barra "gastaste X de Y" cresce; o último ponto do gráfico desliza para o novo valor; o movimento entra no topo da lista e os outros descem (FLIP) | Feedback ("o meu registo mudou isto") e continuidade (os itens não saltam) | texto; `opacity` do realce; `transform: scaleX` da barra; `d` do caminho SVG; `transform` FLIP | count 900; realce 1,8 s; move 380; enter 280 | Valores trocam imediatamente; realce aparece e fica 1,6 s, depois desaparece (sem fade longo); lista atualiza sem deslocação (item novo com opacidade 150 ms) |
| 9 | **Despesa adicionada — grelha** | A célula conta e acende; o total da categoria e o total do mês contam e acendem | Feedback localizado: mostra exatamente onde caiu | texto; `opacity` do realce | count 900; realce 1,8 s | Troca imediata + realce estático 1,6 s |
| 10 | **Toast com "Desfazer"** | Entra de baixo (16 px) com ligeira escala; barra de tempo encolhe da direita para a esquerda; pausa com rato ou foco; sai a descer 8 px | Feedback + tempo restante visível (permite decidir) | `opacity`, `transform`, `transform: scaleX` da barra | enter 280; barra 10 s linear; exit 180 | Entra/sai só com opacidade; **a barra é substituída por "8 s" em texto** (não lido pelo leitor de ecrã, que só ouve a mensagem uma vez) |
| 11 | **Desfazer** (botão ou `Ctrl`+`Z`) | Toast atual sai rápido (90 ms); números e célula voltam a contar para o valor antigo; o item da lista sai para a direita (16 px) e os outros sobem (FLIP); novo toast "Despesa removida. Ficou tudo como estava." | Continuidade inversa: o mesmo caminho, ao contrário | como 8–10 | como 8–10 | como 8–10 |
| 12 | **Popover do estado** | Aparece 6 px abaixo com escala .98→1 | Continuidade: nasce do indicador | `opacity`, `transform` (`@starting-style`) | enter 280 | Só opacidade |
| 13 | **Gráfico — rato/teclado** | Cursor tracejado e tooltip aparecem; o tooltip segue o mês | Feedback de leitura | `opacity`; `transform: translate` do tooltip | fade 150 | Igual (é resposta direta ao ponteiro; não há deslocação autónoma) |
| 14 | **"Ver como tabela"** | Tabela aparece a descer 4 px | Continuidade | `opacity`, `transform` | enter 280 | Aparece sem animação |
| 15 | **Hover/foco/premir** | Cor de fundo em hover; anel de foco instantâneo; botão premido escala 0,98 | Affordance | `background-color` (só em elementos pequenos), `transform` | fade 150; press 100 | Sem escala ao premir; anel de foco igual (nunca animado) |
| 16 | **Tema claro/escuro** | Cruzamento de opacidade da página (View Transitions API) | Continuidade: é a mesma página | captura composta (`::view-transition-*`) | theme 280 | Troca imediata |
| 17 | **Navegação na grelha com setas** | Rolagem suave até à célula, se estiver fora de vista | Continuidade espacial | `scroll-behavior` | nativo | Rolagem instantânea |
| 18 | **Carregar o motor (Pyodide)** — não prototipado | Barra de progresso determinada (`scaleX`) com texto "A preparar a app… 60 %"; esqueleto dos cartões com brilho lento | Feedback de espera longa | `transform: scaleX`, `opacity` | progresso contínuo; brilho 1,6 s em ciclo | Barra mantém-se (é informação), **sem brilho**; esqueleto estático |

## 5. Movimento reduzido — regra geral

Ativado por `prefers-reduced-motion: reduce` **ou** pelo interruptor nas Definições (proposta: "Reduzir animações", com três opções — *Seguir o sistema* (por omissão) · *Sempre* · *Nunca*). Implementado com `html[data-motion="reduced"]`; o JavaScript lê o mesmo atributo.

| Em vez de… | …faz |
|---|---|
| deslocar, escalar, rodar | cruzamento de opacidade ≤ 150 ms (ou troca imediata) |
| contar números | trocar o valor e mostrar o realce estático 1,6 s |
| desenhar traços (gráfico, vistos) | mostrar já desenhado |
| indicador giratório | ícone estático (pontos / pontilhado) + texto "A guardar…" |
| barra de tempo do toast | contador em texto ("8 s") |
| cascata de entrada | tudo de uma vez |
| rolagem suave | rolagem instantânea |
| FLIP na lista | posições finais imediatas; item novo com opacidade |

O que **não muda** em movimento reduzido: o que é anunciado ao leitor de ecrã, os realces (cor + texto), o anel de foco, as durações dos toasts (10 s / 5 s, com pausa), a ordem do foco.

## 6. O que nunca anima

- **Valores enquanto o utilizador os lê ou escreve:** campos de formulário, a célula com foco, o número que tem foco, o valor dentro de um tooltip aberto. (No protótipo: `setNumber` verifica `el.contains(document.activeElement)`.)
- **Atualizações que o utilizador não causou** (por exemplo, o ficheiro alterado no Excel e relido): os valores trocam sem contagem; mostra-se o estado "Alterado fora da app" e um realce estático nos sítios alterados, se se souber quais.
- **Mensagens de erro e o estado de erro do armazenamento:** nada de piscar, pulsar ou abanar (exceção única: o abanão de 3 px no campo inválido, 1×, e nunca em modo reduzido). Erros são persistentes.
- **O anel de foco** (aparece e desaparece instantaneamente).
- **Navegação por teclado na grelha** (a célula ativa muda imediatamente; só a rolagem pode ser suave).
- **Ordenação ou filtros de tabelas com muitos itens** (> 30 linhas): troca imediata; o FLIP só se aplica a listas curtas (≤ 10 itens visíveis).
- **Nada em ciclo infinito** fora de "a carregar"/"a guardar", e esses param quando a operação acaba ou falha.
- **Nada que mexa no layout de outros elementos** (sem animar alturas para abrir/fechar secções; usar opacidade + transform dentro de um espaço já reservado).

## 7. Desempenho e implementação

- **Web Animations API** (`el.animate`) para animações disparadas por eventos (entram, saem, FLIP) — cancela-se e espera-se (`finished`) sem `setTimeout` frágeis. **Transições CSS** para estados (`.is-in`, `[data-state]`, `:popover-open`).
- **`@property`** para animar variáveis numéricas (`--draw` dos vistos dentro de `<use>`, `--ratio` da barra) sem JavaScript por frame.
- **Contagem de números**: um `requestAnimationFrame` por número, só durante `count` ms, cancelado se chegar outro valor; a largura não salta porque os números são `tabular-nums`. Enquanto conta, `aria-busy="true"`, para os leitores de ecrã lerem só o valor final.
- **Pyodide**: durante o carregamento do motor (thread principal ocupada em momentos), as animações em curso são só `transform`/`opacity` compostas e continuam fluidas. Não disparar a entrada da visão geral antes de os dados estarem prontos (mostra-se o esqueleto).
- **Orçamento**: no máximo 6 elementos a animar ao mesmo tempo; nenhuma animação com mais de 1,2 s exceto o desenho inicial do gráfico; medir com o painel *Performance* do Chrome num portátil modesto (alvo: 0 *long tasks* causadas por animação, 60 fps no FLIP e no diálogo).
- **Testes**: cada componente animado tem um teste com `data-motion="reduced"` que confirma o estado final sem esperar; testes E2E correm em reduzido por omissão (mais rápidos e estáveis).
