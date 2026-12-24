# Tokens de design — Direção B (Aurora), escolhida

> Para: frontend. Estado: **final para implementação (M1)**. Decisão do dono do produto em 2026-12-15: **Direção B — Aurora**, com **Plus Jakarta Sans** em tudo (títulos e logótipo incluídos, sem serifa). O cartão de destaque foi suavizado para não parecer uma app de investimento ou de cripto (§1.4 e [direcoes.md](direcoes.md) §10).
> Cada nome corresponde 1:1 a uma propriedade CSS (`--color-surface-raised`) e a um caminho em `tokens.json` (`color.surface-raised`; ver §9). Os valores são os de `direcao-b.html`: as tabelas de cor foram **geradas a partir do próprio protótipo** por script, para não haver diferenças.
> Convenção: `--{categoria}-{papel}[-{variante}]`. Os componentes usam só papéis (nunca hex). Tema em `html[data-theme="light|dark"]`; movimento em `html[data-motion="full|reduced"]`; ambos são preferências **deste dispositivo** (Definições › Aparência neste computador), guardadas no navegador e não no ficheiro de dados. Por omissão: **Sistema**.
> **Alterações de 2026-12-16 (revisão de design do M3):** novo `--color-on-brand` (`#FFFFFF` nos dois temas: moedas do logótipo sobre o gradiente `brand-*`); `--motion-duration-page` passa de 300ms para **250ms**; novo `--motion-duration-chart` (**400ms**: entrada dos gráficos do Recharts). Prevalecem sobre o resto do texto.
> **Alterações de 2026-12-16 (barra de topo, #173, [barra-topo.md](barra-topo.md)):** novo `--size-topbar` (**68px**: altura da barra fixa, `scroll-padding-top` e `top` das listas coladas). Mantém-se a regra de `--breakpoint-compact` (navegação só com ícones abaixo de 1100 px), agora detalhada: o rótulo fica no DOM como texto visualmente escondido (não `aria-label`), cada ícone tem uma dica visível com o rato e o foco, e a página atual distingue-se pela pílula preenchida e por `aria-current`. A barra tem sempre uma linha. Prevalecem sobre o resto do texto.
> **Alteração de 2026-12-16 (decisão do dono, #173):** novos `--breakpoint-wide` (**1280px**) e `--breakpoint-xwide` (**1440px**), que substituem as constantes locais da `TopBar` de [barra-topo.md](barra-topo.md) §9. As media queries não leem propriedades CSS, por isso o CSS repete o valor ao lado do nome do token.

## 1. Cor

Regras que valem para todos os tokens de cor:
- Valores de despesa aparecem com `−` (U+2212) e na **cor de texto normal**, não a vermelho. O vermelho (`negative`) é para problemas; gastar não é um erro.
- Nunca só cor: sinal `+`/`−`, ícone e texto acompanham sempre `positive`, `negative` e `warning`.
- O gradiente saturado existe **só** no quadrado do logótipo (`brand-*`). Atrás de valores de dinheiro, o destaque é pastel (claro) ou escuro de baixa saturação (escuro).

### 1.1 Superfícies e texto

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-bg` | `#F4F5FB` | `#0D0E19` | fundo da página |
| `--color-surface` | `#FFFFFF` | `#171828` | cartões, tabelas, campos |
| `--color-surface-raised` | `#FFFFFF` | `#1E1F33` | diálogo, popover |
| `--color-surface-sunken` | `#ECEDF7` | `#21223A` | fundos discretos, seletor segmentado, hover de botões secundários |
| `--color-text` | `#15152B` | `#EDEDF8` | texto principal e números |
| `--color-text-muted` | `#55576F` | `#A9ABC6` | texto secundário, rótulos, eixos |
| `--color-border` | `#E4E5F0` | `#2A2B45` | divisórias decorativas (não precisam de 3:1) |
| `--color-border-strong` | `#7D7F99` | `#6E7091` | contorno de campos e botões secundários (≥ 3:1) |
| `--color-scrim` | `rgb(21 21 43 / .5)` | `rgb(0 0 0 / .62)` | fundo do diálogo modal |
| `--color-scrim-panel` | `rgb(21 21 43 / .16)` | `rgb(0 0 0 / .4)` | fundo do painel lateral sobre a página, com `--blur-panel` (#206) |

### 1.2 Ação e marca

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-primary` | `#5135D6` | `#AB9CFF` | botão principal, ligação, pílula da navegação, linha do gráfico |
| `--color-primary-hover` | `#4329BF` | `#BFB3FF` | hover do botão principal |
| `--color-on-primary` | `#FFFFFF` | `#150E3D` | texto/ícone sobre a primária |
| `--color-primary-soft` | `#ECE8FF` | `#2A2456` | fundos suaves (ícones, item ativo, botões "link") |
| `--color-link` | `#5135D6` | `#AB9CFF` | ligações em texto |
| `--color-focus` | `#5135D6` | `#AB9CFF` | anel de foco (3 px, afastado 2 px) |
| `--color-focus-halo` | `rgb(81 53 214 / .22)` | `rgb(171 156 255 / .3)` | halo extra em campos (decorativo) |
| `--color-accent` | `#0B7F60` | `#4FE0B5` | menta: marca secundária (pouco uso) |
| `--color-accent-soft` | `#DDF5EC` | `#123A30` | fundo da etiqueta "Extraordinária" |
| `--color-accent-text` | `#075C45` | `#7DEBCB` | texto sobre accent-soft |
| `--color-highlight` | `#E3DCFF` | `#3A2F7A` | realce temporário "isto mudou" |
| `--color-brand-start` | `#5135D6` | `#6A50F0` | marca (quadrado do logótipo): início |
| `--color-brand-end` | `#1E5BCC` | `#2C6BDB` | marca: fim — **só** no logótipo |
| `--color-on-brand` | `#FFFFFF` | `#FFFFFF` | moedas do logótipo sobre o gradiente `brand-*` |

### 1.3 Semântica (sempre com ícone e/ou sinal, nunca só cor)

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-positive` | `#0B7F60` | `#4FE0B5` | valores positivos (+), ícone "guardado" |
| `--color-positive-strong` | `#0B7F60` | `#4FE0B5` | fundo do botão "Adicionada" |
| `--color-on-positive` | `#FFFFFF` | `#062A20` | texto sobre positive-strong |
| `--color-positive-soft` | `#DDF5EC` | `#123A30` | fundo do ícone "guardado" |
| `--color-positive-on-sunken` | `#075C45` | `#4FE0B5` | texto positivo sobre `--color-surface-sunken` (caixa de comparação do cartão do mês, #201): `--color-positive` fica abaixo de 4,5:1 no tema claro |
| `--color-negative` | `#C42A45` | `#FF8DA0` | erros, campo inválido, "Erro ao guardar" |
| `--color-negative-soft` | `#FDE8EC` | `#3D1A24` | fundo de erro |
| `--color-warning` | `#8F5B00` | `#FFC861` | ícone/contorno de aviso |
| `--color-warning-soft` | `#FFF1D6` | `#3A2C10` | fundo do ícone de aviso |

### 1.4 Cartão de destaque (tom suavizado)

Antes (proposta): violeta `#4326C2` → azul `#1A4CB8` saturados, texto branco, brilho radial e sombra violeta. Agora: lavanda → céu muito claros com texto escuro (claro) e índigo → azul-noite pouco saturados (escuro); sem brilho, sem sombra colorida. Mantém o carácter de B (gradiente, cantos de 32 px, cartões de vidro), sem o ar de "cartão de investimento".


| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-hero-start` | `#E9E4FF` | `#24204D` | cartão de destaque: início do gradiente (pastel) |
| `--color-hero-end` | `#DCEAFF` | `#18284D` | cartão de destaque: fim do gradiente |
| `--color-on-hero` | `#15152B` | `#EDEDF8` | texto no destaque |
| `--color-on-hero-muted` | `#4A4C66` | `#C3C5E0` | texto secundário no destaque |
| `--color-hero-glass` | `rgb(255 255 255 / .62)` | `rgb(255 255 255 / .06)` | cartões internos do destaque |
| `--color-hero-track` | `rgb(21 21 43 / .14)` | `rgb(255 255 255 / .10)` | trilho da barra "gastaste X de Y" |
| `--color-hero-meter` | `#5135D6` | `#AB9CFF` | barra "gastaste X de Y" |

### 1.5 Gráficos

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-chart-line` | `#5135D6` | `#AB9CFF` | série única (património) |
| `--color-chart-area-top` | `#5135D6` | `#AB9CFF` | topo do gradiente da área (com chart-area-opacity) |
| `--color-chart-grid` | `#E4E5F0` | `#2A2B45` | grelha do gráfico (recessiva) |
| `--color-chart-series-1` | `#5135D6` | `#9784FA` | série 1 (violeta) |
| `--color-chart-series-2` | `#D9601F` | `#E76624` | série 2 (laranja) |
| `--color-chart-series-3` | `#00A3A3` | `#00A8A0` | série 3 (azul-petróleo) |
| `--color-chart-series-4` | `#B88300` | `#D28E05` | série 4 (ocre) |
| `--color-chart-series-5` | `#E0559A` | `#E24D8B` | série 5 (magenta) |
| `--color-chart-series-6` | `#2C7BE5` | `#4A9BF0` | série 6 (azul) |

### 1.6 Componentes

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-grid-head` | `#F7F7FD` | `#1B1C2E` | cabeçalho/rodapé fixos da grelha |
| `--color-row-hover` | `#F7F6FF` | `#1D1E33` | linha em hover |
| `--color-current-col` | `#F5F3FF` | `#1C1A33` | coluna do mês atual (com "este mês") |
| `--color-current-col-head` | `#E8E3FF` | `#2A2456` | cabeçalho da coluna do mês atual |
| `--color-cell-hover` | `#ECE8FF` | `#2A2456` | célula em hover |
| `--color-toast-bg` | `#15152B` | `#EDEDF8` | toast e tooltip (invertidos) |
| `--color-toast-text` | `#FFFFFF` | `#15152B` |  |
| `--color-toast-muted` | `#B9BAD3` | `#55576F` |  |
| `--color-toast-action` | `#B8AAFF` | `#5135D6` | botão "Desfazer", barra de tempo |
| `--color-toast-icon` | `#4FE0B5` | `#0B7F60` |  |
| `--color-toast-icon-error` | `#FF8DA0` | `#C42A45` |  |
| `--color-toast-focus` | `#FFFFFF` | `#15152B` | anel de foco dentro do toast |
| `--color-skeleton` | `#ECEDF7` | `#21223A` | esqueleto de carregamento |
| `--color-skeleton-shine` | `#F7F7FD` | `#2A2B45` | brilho do esqueleto (não em reduzido) |

### 1.7 Ilustrações

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--color-illu-line` | `#55576F` | `#A9ABC6` | traço das ilustrações |
| `--color-illu-blob` | `#ECE8FF` | `#21223A` | mancha de fundo das ilustrações |
| `--color-illu-paper` | `#FFFFFF` | `#171828` | objetos "em papel" (fundo) |
| `--color-illu-primary` | `#5135D6` | `#AB9CFF` | detalhe principal |
| `--color-illu-accent` | `#12A27C` | `#4FE0B5` | apontamento (1 por ilustração) |

### 1.8 Contraste verificado (WCAG 2.2 — 1.4.3 e 1.4.11)

Calculado com a fórmula de luminância relativa da WCAG sobre os valores do protótipo, incluindo **cores compostas** (cartões de vidro sobre o gradiente, trilho translúcido sobre o vidro), 49 pares por tema, **0 falhas**. Pior texto: 4,76 (claro) e 6,01 (escuro). Pior não-texto: 3,60 (claro) e 3,38 (escuro).

| Par | Claro | Escuro | Mínimo |
|---|---|---|---|
| texto / fundo | 16,44 | 16,52 | 4,5 |
| texto / superfície | 17,89 | 15,09 | 4,5 |
| texto / diálogo | 17,89 | 13,91 | 4,5 |
| texto secundário / superfície | 7,05 | 7,79 | 4,5 |
| texto secundário / fundo | 6,48 | 8,53 | 4,5 |
| texto secundário / rebaixada (opções do seletor) | 6,05 | 6,89 | 4,5 |
| cabeçalho da grelha | 6,61 | 7,45 | 4,5 |
| texto / realce de alteração | 13,58 | 9,68 | 4,5 |
| texto / coluna do mês atual | 16,31 | 14,51 | 4,5 |
| texto / linha em hover | 16,68 | 14,05 | 4,5 |
| texto / fundo suave primário | 14,95 | 12,17 | 4,5 |
| texto / célula em hover | 14,95 | 12,17 | 4,5 |
| primária como texto/ligação | 7,42 | 7,46 | 4,5 |
| ícone/texto primário sobre suave | 6,20 | 6,01 | 4,5 |
| "este mês" / cabeçalho | 5,96 | 6,01 | 4,5 |
| texto do botão primário | 7,42 | 7,69 | 4,5 |
| botão primário em hover | 9,10 | 9,56 | 4,5 |
| botão "Adicionada" | 4,98 | 9,31 | 4,5 |
| positivo / superfície | 4,98 | 10,57 | 4,5 |
| negativo / superfície | 5,58 | 7,99 | 4,5 |
| erro / fundo de erro | 4,76 | 6,98 | 4,5 |
| texto / fundo de erro | 15,27 | 13,17 | 4,5 |
| ícone de aviso | 5,73 | 11,43 | 3 |
| ícone aviso / fundo | 5,13 | 8,84 | 3 |
| ícone guardado / fundo | 4,35 | 7,57 | 3 |
| etiqueta Extraordinária | 6,99 | 8,73 | 4,5 |
| texto secundário / popover | 7,05 | 7,18 | 4,5 |
| contorno de campos (1.4.11) | 3,91 | 3,66 | 3 |
| contorno / fundo | 3,60 | 4,01 | 3 |
| contorno / diálogo | 3,91 | 3,38 | 3 |
| anel de foco / fundo | 6,82 | 8,16 | 3 |
| anel de foco / superfície | 7,42 | 7,46 | 3 |
| anel de foco / diálogo | 7,42 | 6,88 | 3 |
| anel da opção escolhida / seletor | 6,37 | 6,59 | 3 |
| linha do gráfico | 7,42 | 7,46 | 3 |
| texto do toast/tooltip | 17,89 | 15,39 | 4,5 |
| texto secundário do toast | 9,39 | 6,07 | 4,5 |
| botão Desfazer | 8,72 | 6,38 | 4,5 |
| ícone do toast | 10,78 | 4,28 | 3 |
| ícone de erro do toast | 8,15 | 4,80 | 3 |
| texto no destaque (início) | 14,49 | 13,01 | 4,5 |
| texto no destaque (fim) | 14,70 | 12,47 | 4,5 |
| texto secundário no destaque (início) | 6,76 | 8,92 | 4,5 |
| texto secundário no destaque (fim) | 6,86 | 8,54 | 4,5 |
| traço das ilustrações (recomendado) | 7,05 | 7,79 | 3 |
| texto no cartão de vidro (sobre fim do destaque) | 16,63 | 10,43 | 4,5 |
| texto secundário no cartão de vidro | 7,76 | 7,15 | 4,5 |
| barra de progresso / trilho no cartão de vidro | 5,15 | 3,80 | 3 |
| realce de alteração no destaque: texto | 13,58 | 9,68 | 4,5 |

Paleta de séries (`chart-series-1…6`), validada com o validador de paletas da skill de visualização de dados (OKLab, simulação de daltonismo):
- **claro** (sobre `#FFFFFF`): banda de luminosidade, croma, separação para daltonismo (pior par adjacente ΔE 11,9), visão normal (pior ΔE 20,6) e contraste ≥ 3:1 — tudo **PASS**;
- **escuro** (sobre `#171828`): tudo **PASS** (daltonismo ΔE 14,5; visão normal ΔE 22,0; contraste ≥ 3:1).
Regras: cores por ordem fixa, nunca recicladas; uma série que desaparece num filtro não repinta as outras; mais de 6 séries → "Outras" ou pequenos múltiplos; legenda sempre que houver ≥ 2 séries; tabela equivalente a um clique. `chart-series-3` (azul-petróleo) é diferente de `positive` (verde-menta) e nunca representa "bom".

Sugestão: este quadro é a base do teste automático de contraste do frontend (falha se algum par descer do mínimo).

## 2. Tipografia

```css
@font-face { font-family: "Plus Jakarta Sans"; src: url("/fonts/plus-jakarta-sans-var-latin.woff2") format("woff2"); font-weight: 400 800; font-style: normal; font-display: swap; }
```
- Licença: **SIL Open Font License 1.1** (autoalojar, subconjunto latino com `ç ã õ á é í ó ú â ê ô à €` e `−` U+2212; manter o `OFL.txt` junto). Servida da mesma origem (CSP `font-src 'self'`). Peso estimado ~45–60 KB WOFF2 (a medir).
- **Números tabulares:** `font-variant-numeric: tabular-nums` em todos os valores. **Confirmar** na fonte autoalojada que o recurso `tnum` está presente (verificação a fazer no M1 com o ficheiro real; se faltar, os números alinham mal nas colunas).
- **Sem serifa em lado nenhum**, logótipo incluído (decisão do dono do produto).

| Token | Valor | Uso |
|---|---|---|
| `--font-display` | `"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif` | títulos, logótipo |
| `--font-body` | igual | texto |
| `--font-num` | `var(--font-body)` + `tabular-nums` | valores |
| `--text-xs-size` | 13px / 1.4 | legendas, horas, metadados (mínimo absoluto) |
| `--text-sm-size` | 14px / 1.5 | rótulos, ajuda, toasts, tabelas |
| `--text-body-size` | 16px / 1.5 | corpo |
| `--text-h2-size` | 19px / 1.2 | títulos de cartão e diálogo |
| `--text-h2-weight` | 800 | |
| `--text-h1-size` | 30px / 1.15, peso 800, `letter-spacing: -.025em` | título da página |
| `--text-kpi-size` | 30px / 1.1, peso 700 | números dos cartões do destaque |
| `--text-display-size` | 52px / 1.05, peso 700, `letter-spacing: -.025em` | Património (era 60/800 na proposta; reduzido para soar menos "app de investimento") |
| `--text-amount-input` | 32px | campo "Valor" do diálogo |

Pesos: 500 (texto), 600 (rótulos de linha), 700 (botões, números), 800 (títulos). Nunca 800 em números.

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
| `--size-control` | 44px | altura mínima de botões e campos |
| `--size-control-sm` | 36px | botões pequenos (toast, popover, linhas do histórico) |
| `--size-nav-item` | 40px | itens da navegação em pílula |
| `--size-cell` | 40px | célula da grelha |
| `--size-icon` | 20px (grelha de 24) | ícones de interface |
| `--size-illustration` | 160 × 120 px | estados vazios (§6.2) |
| `--size-content-max` | 1240px | largura máxima do conteúdo |
| `--gap-cards` | 20px | entre cartões |
| `--pad-card` | 26px | interior dos cartões |
| `--pad-hero` | 30px | interior do cartão de destaque |
| `--pad-page-x` | 32px | margem lateral da página |
| `--breakpoint-nav-labels` | 360px | telemóvel: rótulos na barra inferior, «Adicionar» escrito e número no indicador ([../telemovel/telemovel.md](../telemovel/telemovel.md) §3) |
| `--breakpoint-min` | 768px | abaixo: layout de telemóvel, com a barra inferior e a barra de topo compacta (ADR-0011, 2026-12-24; antes, mensagem + demonstração) |
| `--breakpoint-compact` | 1100px | destaque em 2 colunas; navegação só com ícones (nome em texto visualmente escondido + dica visível; ver [barra-topo.md](barra-topo.md) §2); Definições numa coluna |
| `--breakpoint-wide` | 1280px | barra de topo: nome do produto junto do logótipo (o texto de «Descarregar ficheiro» passou para 2400 px, #193) ([barra-topo.md](barra-topo.md) §2). Decisão do dono, 2026-12-16 |
| `--breakpoint-xwide` | 1440px | barra de topo: o indicador da pasta mostra o texto do estado (decisão 29; antes, ícones ao lado dos rótulos das páginas, que passaram para `--breakpoint-pagebar-full`). Decisão do dono, 2026-12-16 |
| `--breakpoint-pagebar-full` | 1700px | frescura longa no cabeçalho, ícones ao lado dos rótulos das páginas ([painel/painel.md](painel/painel.md) §3.7, #193) |
| `--breakpoint-topbar-count` | 1920px | barra de topo: «Por completar» escrito ao lado do número (#193) |
| `--breakpoint-topbar-full` | 2400px | barra de topo: «Importar extrato» escrito ao lado do ícone e «Descarregar ficheiro» (modo limitado) com texto (#193) |
| `--size-topbar` | 68px | altura da barra de topo fixa; `scroll-padding-top` (com `--space-4`) e `top` das listas coladas |
| `--size-topbar-compact` | 56px | barra de topo abaixo de 768 px de largura e de 560 px de altura ([../telemovel/telemovel.md](../telemovel/telemovel.md) §3.2) |
| `--size-bottomnav` | 64px | barra de navegação inferior no telemóvel, mais `env(safe-area-inset-bottom)`; espaço no fundo de `main` e posição dos toasts |
| `--size-target-min` | 24px | alvo mínimo com o rato (WCAG 2.5.8) |
| `--size-target-touch` | 44px | alvo mínimo no toque (`pointer: coarse`); `touch.css` sobe os tamanhos dos controlos para ele |
| `--size-sheet-max` | 85dvh | altura máxima da folha inferior no telemóvel |
| `--size-pagebar` | 52px | cabeçalho da página numa só linha ([painel/painel.md](painel/painel.md) §3.7, #193) |
| `--size-year` / `--size-year-step` | 40px / 34px | pílula do Ano no centro do cabeçalho e os seus botões redondos ‹ › |
| `--size-side-panel` | 440px | largura mínima do painel lateral; cresce com o conteúdo até 60vw, sem scroll lateral (#206, §5.1 do painel) |
| `--blur-panel` | 8px | desfoque da página por trás do painel lateral (#206) |
| `--size-dialog-add` | 640px | altura única (decisão do dono, 2026-12-17: Despesa, Outra receita e Acontecimento cabem sem scroll; Vencimento faz scroll dentro do corpo) da janela «Adicionar» com tipos (limitada pela janela do browser), com o botão preso ao fundo |
| `--size-dialog-fund` | 528px | altura única do diálogo «Definir / Editar fundo de emergência» (#182, `fundo-emergencia.md` §3): nada salta ao trocar entre meses e valor, e cabe a 650 px de altura (limitada pela janela do browser) |
| `--text-pagebar-title` | clamp(20px, 2.6vh, 28px) | `h1` do cabeçalho de uma linha |
| `--text-year-size` | 20px | o ano na pílula do cabeçalho, peso 800 |
| `--size-row` | 40px | linha de lista e de tabela do painel sem scroll; base da paginação pela altura medida (36 na densidade compacta, 48 na grande; [painel/painel.md](painel/painel.md) §3.2 e §5.2, #197) |
| `--size-pager` | 36px | paginador das listas do painel (32 compacta, 40 grande) |
| `--gap-dash` | 16px | espaço da grelha 12 × 6 do painel (12 compacta, 24 grande) |
| `--pad-card-dash` | 20px | interior dos cartões do painel (16 compacta, 24 grande) |
| `--breakpoint-h-compact` | 760px | altura da janela abaixo da qual o painel fica compacto e o texto de apoio cede (§3.3 do painel) |
| `--text-hero-num` | clamp(34px, min(9vh, 27cqh, 16cqw), 104px) | número herói do painel (Disponível); as unidades `cq*` do cartão garantem que cabe (16cqw desde a #200: com cêntimos, «123 456,78 €» cabe a 1280 × 650) |
| `--text-hero-sm-num` | clamp(30px, min(7.4vh, 22cqh, 13cqw), 88px) | heróis secundários (Património, gasto do mês) |
| `--text-month-num` | clamp(28px, min(7.4vh, 13.5cqh, 6.2cqw), 88px) | os dois números do cartão do mês, «Despesas regulares» e «Total», do mesmo tamanho ([painel/cartao-mes.md](painel/cartao-mes.md), opção B, #200) |
| `--text-kpi-dash` | clamp(22px, min(4.4vh, 17cqh, 12cqw), 56px) | números da linha de baixo do painel |
| `--text-card-title` | clamp(15px, 1.9vh, 20px) | título dos cartões do painel |
| `--text-dash-body` | clamp(14px, 1.55vh, 17px) | texto dos cartões do painel |

## 4. Raios

| Token | Valor | Uso |
|---|---|---|
| `--radius-cell` | 10px | células, realces |
| `--radius-control` | 14px | campos, tooltips, botões quadrados |
| `--radius-badge` | 14px | iniciais da lista, ícones do histórico (12 px no compacto) |
| `--radius-toast` | 20px | toasts |
| `--radius-card` | 28px | cartões, popover |
| `--radius-hero` | 32px | cartão de destaque |
| `--radius-dialog` | 32px | diálogos |
| `--radius-pill` | 999px | botões principais, navegação, seletor segmentado, indicador da pasta |
| `--radius-storage` | 999px | indicador da pasta |
| `--radius-storage-icon` | 999px | ícone do indicador |

## 5. Elevação

| Token | Claro | Escuro |
|---|---|---|
| `--shadow-1` | `0 1px 2px rgb(30 20 90 / .06), 0 4px 12px -4px rgb(30 20 90 / .08)` | `0 0 0 1px #2A2B45` (contorno em vez de sombra) |
| `--shadow-2` | `0 12px 28px -12px rgb(21 21 43 / .16)` | `0 12px 28px -12px rgb(0 0 0 / .6)` |
| `--shadow-3` | `0 32px 64px -20px rgb(30 20 90 / .38)` | `0 32px 64px -20px rgb(0 0 0 / .75)` |

Uso: `1` cartões, navegação, indicador; `2` tooltip, chips; `3` diálogo, popover, toast. **Sem sombras coloridas** (a sombra violeta do botão principal e do destaque foi retirada: era parte do ar "fintech/cripto"). As sombras nunca se animam.

## 6. Ícones, foco e ilustrações

### 6.1 Ícones e foco

| Token | Valor |
|---|---|
| `--icon-stroke` | 2 |
| `--icon-cap` / `--icon-join` | round / round |
| `--focus-width` | 3px |
| `--focus-offset` | 2px |
| `--z-sticky` | 20 (barra de topo) |
| `--z-panel` | 30 (painel lateral e o seu fundo desfocado, #206) |
| `--z-toast` | 40 |
| `--z-popover` / `--z-dialog` | camada superior nativa (`popover`, `<dialog>`): sem z-index |

### 6.2 Ilustrações de estados vazios (feitas internamente)

| Regra | Valor |
|---|---|
| Tela | `viewBox="0 0 160 120"`, mostrada a 160 × 120 px (nunca abaixo de 120 × 90) |
| Traço | **2 px** a 1×, pontas e cantos redondos; sem preenchimentos nos objetos exceto `illu-paper` |
| Paleta | só os 5 tokens `--color-illu-*`: traço (`line`), mancha de fundo (`blob`, uma forma orgânica), papel (`paper`), **um** detalhe principal (`primary`), **um** apontamento (`accent`: um `+` e/ou um ponto). Sem gradientes (reservados ao logótipo) |
| O que mostrar | objetos da casa e do ficheiro: pasta, talão, caderno, calendário, chávena, chave, planta, a meia (o pé-de-meia) |
| O que **nunca** mostrar | moedas a cair, pilhas de notas, setas a subir, foguetões, diamantes, gráficos de bolsa, cadeados, pessoas/rostos (evita estereótipos e o ar de investimento/"ficar rico") |
| Composição | objeto principal centrado sobre a mancha; 1 apontamento em cima à direita, 1 ponto à esquerda; nada de texto dentro do desenho |
| Tema escuro | os mesmos ficheiros: as cores vêm dos tokens (`var(--color-illu-*, fallback)`); os ficheiros soltos trazem também `@media (prefers-color-scheme: dark)` como recurso |
| Acessibilidade | decorativas: `aria-hidden="true"`, `focusable="false"`; a mensagem está no texto ao lado |
| Movimento | entra com o estado vazio (opacidade + 8 px); no máximo um detalhe mexe uma vez (ex.: ponteiro do relógio ¼ de volta, 900 ms); nada em ciclo; nada em reduzido |
| Exemplos | [`ilustracoes/vazio-historico.svg`](ilustracoes/vazio-historico.svg) · [`vazio-despesas.svg`](ilustracoes/vazio-despesas.svg) · [`vazio-objetivos.svg`](ilustracoes/vazio-objetivos.svg) |

## 7. Movimento

Personalidade B: rápido, com **mola curta só em elementos pequenos** (toast, visto, pílula da navegação, diálogo). Detalhe e catálogo em [movimento.md](movimento.md).

| Token | Valor | | Token | Valor |
|---|---|---|---|---|
| `--motion-duration-press` | 90ms | | `--motion-duration-draw-short` | 300ms |
| `--motion-duration-fade` | 140ms | | `--motion-duration-count` | 650ms |
| `--motion-duration-exit` | 160ms | | `--motion-duration-draw` | 900ms |
| `--motion-duration-enter` | 260ms | | `--motion-duration-stagger` | 50ms |
| `--motion-duration-page` | 250ms | | `--motion-duration-theme` | 240ms |
| `--motion-duration-move` | 340ms | | `--motion-duration-toast` | 5000ms |
| `--motion-duration-chart` | 400ms | | `--motion-duration-toast-undo` | 10000ms |

| Token | Valor |
|---|---|
| `--motion-easing-enter` | `cubic-bezier(.2,.8,.2,1)` |
| `--motion-easing-exit` | `cubic-bezier(.4,0,1,1)` |
| `--motion-easing-move` | `cubic-bezier(.5,0,.15,1)` |
| `--motion-easing-pop` | `cubic-bezier(.34,1.45,.64,1)` (mola curta, ~6% de ressalto) |
| `--motion-easing-draw` | `cubic-bezier(.6,0,.2,1)` |
| `--motion-distance-enter` | 14px |
| `--motion-scale-dialog` | .92 |
| `--motion-scale-press` | .95 |
| `--chart-stroke` | 3 |
| `--chart-area-opacity` | .18 |

Movimento reduzido (`html[data-motion="reduced"]`): os componentes trocam de variante (só opacidade ≤ 140 ms, sem contagem, sem desenho, sem mola). Se o frontend preferir pôr a 0 os tokens de deslocação, usar `0.01ms` em vez de `0`, para os eventos `transitionend`/`finished` continuarem a disparar; `fade` mantém-se.

## 8. Esqueleto CSS

```css
:root { /* tipo, espaço, raios, movimento, z-index (independentes do tema) */ }
html[data-theme="light"] { color-scheme: light; /* §1, coluna Claro */ }
html[data-theme="dark"]  { color-scheme: dark;  /* §1, coluna Escuro */ }
/* Preferências por dispositivo (localStorage): pdm.theme = system|light|dark ; pdm.motion = system|reduced|full.
   "system" resolve com prefers-color-scheme / prefers-reduced-motion e acompanha mudanças do sistema em direto. */
@property --draw  { syntax: '<number>'; inherits: true; initial-value: 0; }
@property --ratio { syntax: '<number>'; inherits: true; initial-value: 0; }
```

## 9. Mapa para `tokens.json` (W3C DTCG)

Conversão: `--color-surface-raised` ↔ `color.surface-raised`; `--motion-duration-enter` ↔ `motion.duration-enter` (o primeiro segmento é o grupo; o resto fica num só nome, para a conversão ser reversível sem ambiguidade). O tema escuro vai em `$extensions["pdm.theme"].dark`. Bloco gerado a partir do protótipo (cores e sombras); os restantes grupos seguem as tabelas acima.

```json
{
  "color": {
    "bg": {"$type":"color","$value":"#F4F5FB","$extensions":{"pdm.theme":{"dark":"#0D0E19"}}},
    "surface": {"$type":"color","$value":"#FFFFFF","$extensions":{"pdm.theme":{"dark":"#171828"}}},
    "surface-raised": {"$type":"color","$value":"#FFFFFF","$extensions":{"pdm.theme":{"dark":"#1E1F33"}}},
    "surface-sunken": {"$type":"color","$value":"#ECEDF7","$extensions":{"pdm.theme":{"dark":"#21223A"}}},
    "text": {"$type":"color","$value":"#15152B","$extensions":{"pdm.theme":{"dark":"#EDEDF8"}}},
    "text-muted": {"$type":"color","$value":"#55576F","$extensions":{"pdm.theme":{"dark":"#A9ABC6"}}},
    "border": {"$type":"color","$value":"#E4E5F0","$extensions":{"pdm.theme":{"dark":"#2A2B45"}}},
    "border-strong": {"$type":"color","$value":"#7D7F99","$extensions":{"pdm.theme":{"dark":"#6E7091"}}},
    "primary": {"$type":"color","$value":"#5135D6","$extensions":{"pdm.theme":{"dark":"#AB9CFF"}}},
    "primary-hover": {"$type":"color","$value":"#4329BF","$extensions":{"pdm.theme":{"dark":"#BFB3FF"}}},
    "on-primary": {"$type":"color","$value":"#FFFFFF","$extensions":{"pdm.theme":{"dark":"#150E3D"}}},
    "primary-soft": {"$type":"color","$value":"#ECE8FF","$extensions":{"pdm.theme":{"dark":"#2A2456"}}},
    "accent": {"$type":"color","$value":"#0B7F60","$extensions":{"pdm.theme":{"dark":"#4FE0B5"}}},
    "accent-soft": {"$type":"color","$value":"#DDF5EC","$extensions":{"pdm.theme":{"dark":"#123A30"}}},
    "accent-text": {"$type":"color","$value":"#075C45","$extensions":{"pdm.theme":{"dark":"#7DEBCB"}}},
    "positive": {"$type":"color","$value":"#0B7F60","$extensions":{"pdm.theme":{"dark":"#4FE0B5"}}},
    "positive-strong": {"$type":"color","$value":"#0B7F60","$extensions":{"pdm.theme":{"dark":"#4FE0B5"}}},
    "on-positive": {"$type":"color","$value":"#FFFFFF","$extensions":{"pdm.theme":{"dark":"#062A20"}}},
    "positive-soft": {"$type":"color","$value":"#DDF5EC","$extensions":{"pdm.theme":{"dark":"#123A30"}}},
    "negative": {"$type":"color","$value":"#C42A45","$extensions":{"pdm.theme":{"dark":"#FF8DA0"}}},
    "negative-soft": {"$type":"color","$value":"#FDE8EC","$extensions":{"pdm.theme":{"dark":"#3D1A24"}}},
    "warning": {"$type":"color","$value":"#8F5B00","$extensions":{"pdm.theme":{"dark":"#FFC861"}}},
    "warning-soft": {"$type":"color","$value":"#FFF1D6","$extensions":{"pdm.theme":{"dark":"#3A2C10"}}},
    "focus": {"$type":"color","$value":"#5135D6","$extensions":{"pdm.theme":{"dark":"#AB9CFF"}}},
    "focus-halo": {"$type":"color","$value":"rgb(81 53 214 / .22)","$extensions":{"pdm.theme":{"dark":"rgb(171 156 255 / .3)"}}},
    "highlight": {"$type":"color","$value":"#E3DCFF","$extensions":{"pdm.theme":{"dark":"#3A2F7A"}}},
    "link": {"$type":"color","$value":"#5135D6","$extensions":{"pdm.theme":{"dark":"#AB9CFF"}}},
    "chart-line": {"$type":"color","$value":"#5135D6","$extensions":{"pdm.theme":{"dark":"#AB9CFF"}}},
    "chart-area-top": {"$type":"color","$value":"#5135D6","$extensions":{"pdm.theme":{"dark":"#AB9CFF"}}},
    "chart-grid": {"$type":"color","$value":"#E4E5F0","$extensions":{"pdm.theme":{"dark":"#2A2B45"}}},
    "toast-bg": {"$type":"color","$value":"#15152B","$extensions":{"pdm.theme":{"dark":"#EDEDF8"}}},
    "toast-text": {"$type":"color","$value":"#FFFFFF","$extensions":{"pdm.theme":{"dark":"#15152B"}}},
    "toast-muted": {"$type":"color","$value":"#B9BAD3","$extensions":{"pdm.theme":{"dark":"#55576F"}}},
    "toast-action": {"$type":"color","$value":"#B8AAFF","$extensions":{"pdm.theme":{"dark":"#5135D6"}}},
    "toast-icon": {"$type":"color","$value":"#4FE0B5","$extensions":{"pdm.theme":{"dark":"#0B7F60"}}},
    "toast-icon-error": {"$type":"color","$value":"#FF8DA0","$extensions":{"pdm.theme":{"dark":"#C42A45"}}},
    "toast-focus": {"$type":"color","$value":"#FFFFFF","$extensions":{"pdm.theme":{"dark":"#15152B"}}},
    "scrim": {"$type":"color","$value":"rgb(21 21 43 / .5)","$extensions":{"pdm.theme":{"dark":"rgb(0 0 0 / .62)"}}},
    "grid-head": {"$type":"color","$value":"#F7F7FD","$extensions":{"pdm.theme":{"dark":"#1B1C2E"}}},
    "row-hover": {"$type":"color","$value":"#F7F6FF","$extensions":{"pdm.theme":{"dark":"#1D1E33"}}},
    "current-col": {"$type":"color","$value":"#F5F3FF","$extensions":{"pdm.theme":{"dark":"#1C1A33"}}},
    "current-col-head": {"$type":"color","$value":"#E8E3FF","$extensions":{"pdm.theme":{"dark":"#2A2456"}}},
    "cell-hover": {"$type":"color","$value":"#ECE8FF","$extensions":{"pdm.theme":{"dark":"#2A2456"}}},
    "hero-start": {"$type":"color","$value":"#E9E4FF","$extensions":{"pdm.theme":{"dark":"#24204D"}}},
    "hero-end": {"$type":"color","$value":"#DCEAFF","$extensions":{"pdm.theme":{"dark":"#18284D"}}},
    "on-hero": {"$type":"color","$value":"#15152B","$extensions":{"pdm.theme":{"dark":"#EDEDF8"}}},
    "on-hero-muted": {"$type":"color","$value":"#4A4C66","$extensions":{"pdm.theme":{"dark":"#C3C5E0"}}},
    "hero-glass": {"$type":"color","$value":"rgb(255 255 255 / .62)","$extensions":{"pdm.theme":{"dark":"rgb(255 255 255 / .06)"}}},
    "hero-track": {"$type":"color","$value":"rgb(21 21 43 / .14)","$extensions":{"pdm.theme":{"dark":"rgb(255 255 255 / .10)"}}},
    "hero-meter": {"$type":"color","$value":"#5135D6","$extensions":{"pdm.theme":{"dark":"#AB9CFF"}}},
    "brand-start": {"$type":"color","$value":"#5135D6","$extensions":{"pdm.theme":{"dark":"#6A50F0"}}},
    "brand-end": {"$type":"color","$value":"#1E5BCC","$extensions":{"pdm.theme":{"dark":"#2C6BDB"}}},
    "on-brand": {"$type":"color","$value":"#FFFFFF","$extensions":{"pdm.theme":{"dark":"#FFFFFF"}}},
    "illu-line": {"$type":"color","$value":"#55576F","$extensions":{"pdm.theme":{"dark":"#A9ABC6"}}},
    "illu-blob": {"$type":"color","$value":"#ECE8FF","$extensions":{"pdm.theme":{"dark":"#21223A"}}},
    "illu-paper": {"$type":"color","$value":"#FFFFFF","$extensions":{"pdm.theme":{"dark":"#171828"}}},
    "illu-primary": {"$type":"color","$value":"#5135D6","$extensions":{"pdm.theme":{"dark":"#AB9CFF"}}},
    "illu-accent": {"$type":"color","$value":"#12A27C","$extensions":{"pdm.theme":{"dark":"#4FE0B5"}}},
    "skeleton": {"$type":"color","$value":"#ECEDF7","$extensions":{"pdm.theme":{"dark":"#21223A"}}},
    "skeleton-shine": {"$type":"color","$value":"#F7F7FD","$extensions":{"pdm.theme":{"dark":"#2A2B45"}}},
    "chart-series-1": {"$type":"color","$value":"#5135D6","$extensions":{"pdm.theme":{"dark":"#9784FA"}}},
    "chart-series-2": {"$type":"color","$value":"#D9601F","$extensions":{"pdm.theme":{"dark":"#E76624"}}},
    "chart-series-3": {"$type":"color","$value":"#00A3A3","$extensions":{"pdm.theme":{"dark":"#00A8A0"}}},
    "chart-series-4": {"$type":"color","$value":"#B88300","$extensions":{"pdm.theme":{"dark":"#D28E05"}}},
    "chart-series-5": {"$type":"color","$value":"#E0559A","$extensions":{"pdm.theme":{"dark":"#E24D8B"}}},
    "chart-series-6": {"$type":"color","$value":"#2C7BE5","$extensions":{"pdm.theme":{"dark":"#4A9BF0"}}}
  },
  "shadow": {
    "1": {"$type":"shadow","$value":"0 1px 2px rgb(30 20 90 / .06), 0 4px 12px -4px rgb(30 20 90 / .08)","$extensions":{"pdm.theme":{"dark":"0 0 0 1px #2A2B45"}}},
    "2": {"$type":"shadow","$value":"0 12px 28px -12px rgb(21 21 43 / .16)","$extensions":{"pdm.theme":{"dark":"0 12px 28px -12px rgb(0 0 0 / .6)"}}},
    "3": {"$type":"shadow","$value":"0 32px 64px -20px rgb(30 20 90 / .38)","$extensions":{"pdm.theme":{"dark":"0 32px 64px -20px rgb(0 0 0 / .75)"}}}
  }
}
```
