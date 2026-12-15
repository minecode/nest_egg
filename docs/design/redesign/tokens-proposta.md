# Tokens de design — proposta (Direção A — Sereno)

> Para: frontend. Estado: **proposta**, depende da escolha da direção ([direcoes.md](direcoes.md)).
> Cada linha corresponde 1:1 a uma propriedade CSS: o nome na tabela é o nome da variável (`--color-bg`, `--space-4`…). Os valores são os que estão em `direcao-a.html` e que passaram a verificação de contraste (§1.4).
> Convenção: `--{categoria}-{papel}[-{variante}]`. Os componentes usam **só papéis** (nunca hex). Tema em `html[data-theme="light|dark"]`; movimento em `html[data-motion="full|reduced"]`.

## 1. Cor

### 1.1 Superfícies e texto

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-bg` | `#F6F2EA` | `#121815` | fundo da página (papel) |
| `--color-surface` | `#FFFDF9` | `#1A221E` | cartões, tabelas, campos |
| `--color-surface-raised` | `#FFFFFF` | `#212A25` | diálogo, popover |
| `--color-surface-sunken` | `#EEE8DC` | `#263029` | hover de botões discretos, fundos de ícones |
| `--color-text` | `#1E2622` | `#EDE9E0` | texto principal e números |
| `--color-text-muted` | `#545E57` | `#A7B0A9` | texto secundário, rótulos, eixos |
| `--color-border` | `#E3DCCF` | `#2E3833` | divisórias decorativas (não precisam de 3:1) |
| `--color-border-strong` | `#7E857D` | `#76807A` | contorno de campos e botões secundários (**≥ 3:1**) |
| `--color-scrim` | `rgb(30 38 34 / .45)` | `rgb(0 0 0 / .6)` | fundo do diálogo modal |

### 1.2 Ação e marca

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-primary` | `#1F5E4A` | `#79C7A6` | botão principal, ligação, item ativo, linha do gráfico |
| `--color-primary-hover` | `#184C3C` | `#8FD4B6` | hover do botão principal |
| `--color-on-primary` | `#FFFFFF` | `#0D1F18` | texto/ícone sobre a primária |
| `--color-primary-soft` | `#E3EEE8` | `#1E3A2F` | fundo do item de navegação ativo, cartão de destaque |
| `--color-link` | `#1F5E4A` | `#79C7A6` | ligações em texto |
| `--color-focus` | `#1F5E4A` | `#79C7A6` | anel de foco (2 px, afastado 3 px) |
| `--color-focus-halo` | `rgb(31 94 74 / .22)` | `rgb(121 199 166 / .28)` | halo extra em campos (decorativo; o anel é que conta) |
| `--color-accent` | `#9A5B13` | `#E2B266` | ocre: só realces e marcas |
| `--color-accent-soft` | `#F5E6CC` | `#3A2E1A` | fundo da etiqueta "Extraordinária", iniciais da lista |
| `--color-accent-text` | `#6E400C` | `#F0CC8E` | texto sobre `accent-soft` |
| `--color-highlight` | `#F3E2BC` | `#4A3B1E` | realce temporário de "isto mudou" |

### 1.3 Semântica (sempre com ícone e/ou sinal, nunca só cor)

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-positive` | `#2D6A35` | `#8ED6A0` | valores positivos (+), ícone "guardado" |
| `--color-positive-strong` | `#2D6A35` | `#79C7A6` | fundo do botão "Adicionada" |
| `--color-on-positive` | `#FFFFFF` | `#0D1F18` | texto sobre `positive-strong` |
| `--color-positive-soft` | `#E2EFE1` | `#1F3326` | fundo do ícone "guardado" |
| `--color-negative` | `#A8321F` | `#FF9A8A` | erros, campo inválido, estado "Erro ao guardar" |
| `--color-negative-soft` | `#FBE9E5` | `#3A1F1B` | fundo de erro (banner, indicador em erro) |
| `--color-warning` | `#8A5A00` | `#F0C060` | ícone/contorno de aviso (pasta por autorizar, modo limitado, alterado fora) |
| `--color-warning-soft` | `#FBF0D9` | `#3A2F14` | fundo do ícone de aviso |

Regra: valores de despesa aparecem com `−` (U+2212) e na cor de texto normal — **não** a vermelho. O vermelho é para problemas, não para gastos (gastar não é um erro; reduz a ansiedade).

### 1.4 Componentes específicos

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-chart-line` | `#1F5E4A` | `#79C7A6` | série única do gráfico |
| `--color-chart-area-top` | `#1F5E4A` | `#79C7A6` | topo do gradiente da área (com `--chart-area-opacity`) |
| `--color-chart-grid` | `#E3DCCF` | `#2E3833` | linhas de grelha do gráfico (recessivas) |
| `--color-meter-track` | `#E7E0D2` | `#2E3833` | trilho da barra "gastaste X de Y" |
| `--color-grid-head` | `#F3EEE4` | `#1F2823` | cabeçalho e rodapé fixos da grelha |
| `--color-row-hover` | `#FAF6EE` | `#1F2823` | linha da grelha em hover |
| `--color-current-col` | `#FBF5E8` | `#1F231C` | coluna do mês atual (com a etiqueta "este mês") |
| `--color-current-col-head` | `#F1E5CB` | `#2E2919` | cabeçalho da coluna do mês atual |
| `--color-cell-hover` | `#EEE8DC` | `#29332D` | célula em hover |
| `--color-toast-bg` | `#1E2622` | `#EDE9E0` | toast e tooltip (invertidos) |
| `--color-toast-text` | `#F6F2EA` | `#1A221E` | |
| `--color-toast-muted` | `#B9C0B9` | `#545E57` | |
| `--color-toast-action` | `#9BD8BC` | `#1F5E4A` | botão "Desfazer", barra de tempo |
| `--color-toast-icon` | `#9BD8BC` | `#1F5E4A` | |
| `--color-toast-icon-error` | `#FF9A8A` | `#A8321F` | |
| `--color-toast-focus` | `#F6F2EA` | `#1A221E` | anel de foco dentro do toast |

### 1.5 Contraste verificado (WCAG 2.2)

Pares calculados com a fórmula da WCAG sobre estes valores (35 pares por tema; todos passam):

| Par | Claro | Escuro | Mínimo |
|---|---|---|---|
| `text` / `bg` | 13,87 | 14,85 | 4,5 |
| `text` / `surface` | 15,25 | 13,42 | 4,5 |
| `text-muted` / `surface` | 6,63 | 7,30 | 4,5 |
| `text-muted` / `surface-sunken` | 5,52 | 6,13 | 4,5 |
| `text-muted` / `grid-head` | 5,83 | 6,80 | 4,5 |
| `text` / `highlight` | 12,11 | 8,96 | 4,5 |
| `primary` / `surface` (como texto) | 7,49 | 8,16 | 4,5 |
| `primary` / `current-col-head` ("este mês") | 6,09 | 7,28 | 4,5 |
| `on-primary` / `primary` | 7,61 | 8,59 | 4,5 |
| `on-positive` / `positive-strong` | 6,51 | 8,59 | 4,5 |
| `negative` / `surface` | 6,58 | 7,93 | 4,5 |
| `negative` / `negative-soft` | 5,70 | 7,36 | 4,5 |
| `accent-text` / `accent-soft` | 7,11 | 8,66 | 4,5 |
| `toast-text` / `toast-bg` | 13,87 | 13,42 | 4,5 |
| `toast-action` / `toast-bg` | 9,55 | 6,28 | 4,5 |
| `border-strong` / `surface` | 3,73 | 3,98 | 3 |
| `border-strong` / `bg` | 3,40 | 4,40 | 3 |
| `focus` / `bg` | 6,82 | 9,02 | 3 |
| `chart-line` / `surface` | 7,49 | 8,16 | 3 |
| `primary` / `meter-track` | 5,80 | 6,09 | 3 |
| `warning` / `surface` (ícone) | 5,83 | 9,61 | 3 |

Sugestão: transformar esta tabela num teste automático no CI do frontend.

## 2. Tipografia

```css
@font-face { font-family: "Fraunces"; src: url("/fonts/fraunces-var-latin.woff2") format("woff2"); font-weight: 400 700; font-display: swap; }
@font-face { font-family: "Atkinson Hyperlegible Next"; src: url("/fonts/atkinson-hyperlegible-next-var-latin.woff2") format("woff2"); font-weight: 400 800; font-display: swap; }
```
Licenças: ambas **SIL Open Font License 1.1** (podem ser auto-alojadas e subconjuntadas; manter o ficheiro de licença junto). Servidas da mesma origem da app (compatível com CSP `font-src 'self'`). Confirmar que a versão escolhida da Atkinson tem `tnum`; alternativa com `tnum` garantido: Source Sans 3 (OFL 1.1).

| Token | Valor | Uso |
|---|---|---|
| `--font-display` | `"Fraunces", "Iowan Old Style", "Charter", Georgia, serif` | títulos h1/h2, marca — **nunca** números nem tabelas |
| `--font-body` | `"Atkinson Hyperlegible Next", system-ui, -apple-system, "Segoe UI", sans-serif` | texto |
| `--font-num` | `var(--font-body)` + `font-variant-numeric: tabular-nums` | todos os valores |
| `--text-xs-size` | 13px / 1.4 | legendas, metadados (mínimo absoluto) |
| `--text-sm-size` | 14px / 1.5 | rótulos, ajuda, toasts, tabelas |
| `--text-body-size` | 16px / 1.5 | corpo |
| `--text-h2-size` | 22px / 1.2, peso 600 (display) | títulos de cartão e diálogo |
| `--text-h1-size` | 36px / 1.1, peso 600 (display), `letter-spacing: -.015em` | título da página |
| `--text-kpi-size` | 30px / 1.15, peso 600 | números dos cartões |
| `--text-display-size` | 56px / 1.05, peso 600 | número de destaque (Património) |
| `--text-amount-input` | 30px | campo "Valor" do diálogo |

Regras: no máximo 2 pesos por ecrã além do normal; rótulos em frase (sem maiúsculas totais); números alinhados à direita em tabelas.

## 3. Espaço, tamanho e layout

| Token | Valor | | Token | Valor |
|---|---|---|---|---|
| `--space-1` | 4px | | `--space-6` | 24px |
| `--space-2` | 8px | | `--space-7` | 32px |
| `--space-3` | 12px | | `--space-8` | 40px |
| `--space-4` | 16px | | `--space-9` | 56px |
| `--space-5` | 20px | | `--space-10` | 80px |

| Token | Valor | Uso |
|---|---|---|
| `--size-control` | 44px | altura mínima de botões e campos (alvo de toque/clique ≥ 24 px exigido; usamos 44) |
| `--size-control-sm` | 36px | botões pequenos (toast, popover) |
| `--size-cell` | 40px | altura de célula da grelha |
| `--size-sidebar` | 272px | barra lateral |
| `--size-content-max` | 1180px | largura máxima do conteúdo |
| `--gap-cards` | 20px | entre cartões |
| `--pad-card` | 24px | interior dos cartões |
| `--pad-page` | 32px 40px | margens da página |

## 4. Raios

| Token | Valor | Uso |
|---|---|---|
| `--radius-cell` | 8px | células, realces |
| `--radius-control` | 12px | botões, campos, tooltips |
| `--radius-badge` | 12px | iniciais da lista |
| `--radius-storage` | 16px | indicador de estado |
| `--radius-toast` | 16px | toasts |
| `--radius-card` | 20px | cartões, popover |
| `--radius-dialog` | 24px | diálogo |
| `--radius-pill` | 999px | etiquetas, barra de progresso |

## 5. Elevação

| Token | Claro | Escuro |
|---|---|---|
| `--shadow-1` | `0 1px 2px rgb(60 45 20 / .06), 0 1px 1px rgb(60 45 20 / .04)` | `0 0 0 1px #2E3833` (contorno em vez de sombra) |
| `--shadow-2` | `0 8px 20px -8px rgb(60 45 20 / .18)` | `0 8px 20px -8px rgb(0 0 0 / .5)` |
| `--shadow-3` | `0 28px 56px -18px rgb(40 30 15 / .32)` | `0 28px 56px -18px rgb(0 0 0 / .7)` |

Uso: `1` cartões; `2` tooltip; `3` diálogo, popover, toast. As sombras **nunca** se animam.

## 6. Ícones e foco

| Token | Valor |
|---|---|
| `--icon-size` | 20px (24 px de grelha) |
| `--icon-stroke` | 1.6 |
| `--icon-cap` / `--icon-join` | round / round |
| `--focus-width` | 2px |
| `--focus-offset` | 3px |

## 7. Movimento

| Token | Valor | | Token | Valor |
|---|---|---|---|---|
| `--motion-duration-press` | 100ms | | `--motion-duration-draw-short` | 380ms |
| `--motion-duration-fade` | 150ms | | `--motion-duration-count` | 900ms |
| `--motion-duration-exit` | 180ms | | `--motion-duration-draw` | 1200ms |
| `--motion-duration-enter` | 280ms | | `--motion-duration-stagger` | 60ms |
| `--motion-duration-page` | 320ms | | `--motion-duration-theme` | 280ms |
| `--motion-duration-move` | 380ms | | `--motion-duration-toast` | 5000ms |
| | | | `--motion-duration-toast-undo` | 10000ms |

| Token | Valor |
|---|---|
| `--motion-easing-enter` | `cubic-bezier(.22,.61,.36,1)` |
| `--motion-easing-exit` | `cubic-bezier(.4,0,1,1)` |
| `--motion-easing-move` | `cubic-bezier(.45,0,.2,1)` |
| `--motion-easing-pop` | `cubic-bezier(.22,.61,.36,1)` |
| `--motion-easing-draw` | `cubic-bezier(.65,0,.35,1)` |
| `--motion-distance-enter` | 10px |
| `--motion-scale-dialog` | .97 |
| `--motion-scale-press` | .98 |

Em `html[data-motion="reduced"]` os tokens de duração **não** passam a 0 (isso partiria `transitionend` e esperas): os componentes trocam de variante (só opacidade, sem contagem, sem desenho), como descrito em [movimento.md](movimento.md) §5.

## 8. Esqueleto CSS

```css
:root { /* tokens independentes do tema: tipo, espaço, raios, movimento */ }
html[data-theme="light"] { color-scheme: light; /* cores claras (§1) */ }
html[data-theme="dark"]  { color-scheme: dark;  /* cores escuras (§1) */ }
/* O tema inicial vem de prefers-color-scheme; a escolha nas Definições grava data-theme. */
/* O movimento inicial vem de prefers-reduced-motion; a escolha nas Definições grava data-motion. */
@property --draw  { syntax: '<number>'; inherits: true; initial-value: 0; }
@property --ratio { syntax: '<number>'; inherits: true; initial-value: 0; }
```

Mapeamento para as outras direções: os **nomes** são os mesmos; só mudam os valores (ver os blocos `:root` e `html[data-theme]` de `direcao-b.html` e `direcao-c.html`). B acrescenta `--hero-a`, `--hero-b`, `--on-hero`, `--on-hero-muted`, `--hero-glass`, `--hero-track`; C acrescenta `--color-accent-decor` (amarelo só decorativo) e `--tile` (padrão de azulejo).
