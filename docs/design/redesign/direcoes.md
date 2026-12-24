# Redesign visual — três direções (Pé-de-meia)

> Para: dono do produto e frontend. Estado: **decidido — Direção B (Aurora)**, 2026-12-15. A e C ficam como arquivo (protótipos e texto sem alterações).
> Ponto de partida: página em branco. Nenhuma decisão visual do MVP foi reaproveitada (cores, tipografia, layout, componentes, animações).
> O que **não** muda (conteúdo, não estética): glossário, voz "tu", frase de privacidade, "Extraordinária", "Vencimento", uma só forma de tirar dinheiro de uma conta, "união de facto", definição bruto/líquido, indicador de estado do armazenamento como principal superfície de confiança. Ver `../glossario.md`, `../voz.md`, `../privacidade.md`, `../mensagens.md`.
> Protótipos: [direcao-a.html](direcao-a.html) · **[direcao-b.html](direcao-b.html) (escolhida, atualizada)** · [direcao-c.html](direcao-c.html). Movimento: [movimento.md](movimento.md). Tokens de B: [tokens-proposta.md](tokens-proposta.md). Histórico: [ultimas-alteracoes.md](ultimas-alteracoes.md). Ilustrações: [ilustracoes/](ilustracoes/).

> **Decisões do dono do produto (2026-12-15)** — prevalecem sobre o resto deste documento:
> - **Direção B — Aurora**, com **Plus Jakarta Sans** também nos títulos e no logótipo; **sem serifa** em lado nenhum.
> - **Contagens a partir de 0** quando uma página ou período carrega; nada é guardado para isto (cai o "desde a última visita"). Em movimento reduzido, os valores aparecem logo.
> - **Desfazer** no toast **e** um histórico **"Últimas alterações"** com nome, hora e "repor para antes disto" (a reposição cria uma cópia antes e pode ser desfeita, DW-7).
> - **Animações: Sistema · Reduzidas · Completas** nas Definições, por dispositivo (no navegador, como o tema), por omissão Sistema.
> - Ilustrações dos estados vazios **feitas internamente**.
> - Em B, o gradiente atrás dos valores **não pode parecer app de investimento/cripto**: suavizado (ver §10).
> A secção §5 mantém a recomendação original (A) como registo; a decisão e o que mudou estão em **§10**.

> **Decisões do dono do produto (2026-12-16), barra de topo (#173)**: prevalecem sobre o protótipo B e sobre o resto deste documento. A navegação de `direcao-b.html` (Visão geral · Objetivos · Receitas · Despesas · Contas · Definições, todas na pílula) foi substituída por **Visão geral · Despesas · Receitas · Contas · Planear**, com as Definições num ícone no fim da barra. O tema não aparece na barra: muda-se só em Definições › Aparência. A barra tem sempre uma linha e só mostra ícones abaixo de 1100 px. O protótipo B continua a ser a referência visual (pílula, indicador, cartões). A estrutura e a barra estão em [barra-topo.md](barra-topo.md) e [barra-topo.html](barra-topo.html).

> **Decisão do dono do produto (2026-12-24), gravação que falha (#304)**: prevalece sobre os protótipos. Quando não é possível guardar, o diálogo **fecha** e a página mostra a alteração, que já está feita na app. O erro aparece no indicador e num toast que fica até a alteração estar guardada, com **Tentar outra vez** ([mensagens.md](../mensagens.md) §3, `write_failed`). Com o diálogo aberto, submeter outra vez fazia a mesma alteração duas vezes.

---

## 0. Como experimentar os protótipos

Abrir cada `.html` diretamente no Chrome ou Edge (ficheiro local, sem servidor, sem pedidos de rede). A barra preta no topo **não faz parte do produto**: serve para trocar tema, ligar o movimento reduzido, simular estados da pasta, forçar um erro na próxima gravação, repetir a animação de entrada e saltar entre direções.

Percurso sugerido (igual nas três):
1. **Visão geral**: os números contam a partir do valor da "última visita"; o gráfico desenha-se; passar o rato ou usar as setas no gráfico mostra cada mês; "Ver como tabela" mostra os mesmos dados em tabela.
2. **Adicionar despesa** → submeter vazio (erro no campo) → escrever `42,30` → Adicionar. O botão passa por "A guardar…" e "Adicionada"; o indicador da pasta passa a "A guardar…" e depois "Guardado agora mesmo"; o movimento entra no topo da lista; os números atualizam; aparece o toast com **Desfazer** (10 s, pára com o rato ou o foco; também `Ctrl`+`Z`).
3. **Despesas**: grelha categoria × mês. `Tab` entra, setas movem, `Enter` abre "Adicionar despesa" já com categoria e mês. A célula alterada e os totais acendem.
4. Marcar "A próxima gravação falha" e repetir: no protótipo, o diálogo fica aberto e mostra o erro; o indicador passa a "Erro ao guardar" (persistente, anunciado com `role="alert"`). **Na app o diálogo fecha** e o erro fica no indicador e num toast (decisão de 2026-12-24, no topo).
5. Ligar "Movimento reduzido" e repetir tudo: nada se desloca, nada conta, nada desenha; só há trocas de opacidade curtas e realces estáticos.

Agregado de demonstração: **Casa Ferreira — Ana e Bruno**, em **vencimento líquido** (a definição permanente das Definições › Vencimento). Por isso não há nenhuma tabela, campo ou coluna de IRS nos protótipos; as receitas aparecem como "vencimentos líquidos e subsídio de Natal". Todos os valores são inventados.

---

## 1. Quem estamos a desenhar para (hipóteses, não investigação)

Não há investigação com utilizadores neste repositório. O que segue é **hipótese de trabalho**, a validar nos testes DW-3/DW-4:

- Agregados familiares portugueses; muitas pessoas entre 35 e 60 anos; uso sobretudo em computador e, desde 2026-12-24, também no telemóvel ([../telemovel/telemovel.md](../telemovel/telemovel.md)), em sessões curtas e periódicas (fim do mês, depois de receber o vencimento, depois de uma compra grande).
- **Ansiedade com dinheiro**: abrir a app pode ser desconfortável. A interface deve baixar a tensão — números legíveis, sem alarmismo cromático, sem "gamificação", feedback que confirma que a ação ficou guardada.
- **Confiança**: os dados ficam numa pasta do próprio utilizador. O indicador de estado (pasta · guardado · cópia · problemas) é o que prova isso todos os dias; precisa de estar sempre visível e de ter um estado de erro inconfundível.
- Vista cansada e ecrãs portáteis medianos: corpo a 15–16 px, números tabulares, contraste muito acima do mínimo nos números principais.

Critérios usados para avaliar as direções: (1) calma e legibilidade, (2) confiança/seriedade, (3) "moderno e apelativo" (pedido explícito), (4) custo de implementação e de manutenção, (5) acessibilidade, (6) desempenho do movimento ao lado do Pyodide (~10 MB).

---

## 2. Direção A — **Sereno** (recomendada na proposta; arquivo)

**Ideia numa frase:** um caderno de contas da casa, calmo e quente — papel, tinta verde-garrafa, títulos com serifa suave, movimento lento e sem ressalto.

| | |
|---|---|
| **Palavras-chave** | calmo · caloroso · editorial · confiável · doméstico |
| **Referências (em palavras)** | caderno de capa de tecido; revista de domingo; extrato bancário bem impresso; apps de diário/meditação na calma, não na decoração |
| **Tipografia** | Títulos: **Fraunces** (SIL Open Font License 1.1; variável; usar só o eixo `opsz` e pesos 500–600). Corpo e números: **Atkinson Hyperlegible Next** (SIL OFL 1.1; desenhada pelo Braille Institute para distinguir bem 1/l/I, 0/O — útil para a faixa etária). Números com `font-variant-numeric: tabular-nums` (**confirmar** que a versão auto-alojada inclui `tnum`; se não incluir, alternativa: **Source Sans 3**, OFL 1.1). Ambas auto-alojadas em WOFF2, subconjunto latino, `font-display: swap`. O protótipo usa a pilha de sistema como substituto (Georgia/Charter e system-ui). |
| **Escala** | corpo 16 · pequeno 14 · legenda 13 (mínimo) · h2 22 · h1 36 · número de destaque 56 |
| **Cor (claro)** | fundo papel `#F6F2EA`, superfície `#FFFDF9`, texto `#1E2622`, texto secundário `#545E57`, primária verde-garrafa `#1F5E4A`, ocre `#9A5B13` só para realces e etiqueta "Extraordinária", negativo `#A8321F`, positivo `#2D6A35` |
| **Cor (escuro)** | fundo `#121815`, superfície `#1A221E`, texto `#EDE9E0`, secundário `#A7B0A9`, primária `#79C7A6`, ocre `#E2B266`, negativo `#FF9A8A`, positivo `#8ED6A0` — passos escolhidos para o escuro, não inversão automática |
| **Espaço / raios / elevação** | grelha de 4 px, cartões com 24 px de padding; raios 12 (controlos) / 20 (cartões) / 24 (diálogo); sombras quentes muito suaves no claro; no escuro a elevação passa a contorno de 1 px |
| **Iconografia** | traço 1,6 px, pontas redondas, 24 px de grelha; sem preenchimentos; ícone do estado normal = pasta com visto (nunca cadeado) |
| **Ilustração / estados vazios** | desenhos de linha a uma cor (verde-garrafa) com um apontamento ocre — objetos da casa (meia, mealheiro, caderno, chaves). Texto calmo e uma ação. Ex.: "Ainda não há despesas em dezembro. Quando adicionares a primeira, aparece aqui." |
| **Personalidade do movimento** | lento e suave: entradas 280 ms, mudanças de valor 380 ms, contagem 900 ms, desenho do gráfico 1,2 s; curvas de desaceleração sem ressalto (`cubic-bezier(.22,.61,.36,1)`) |

**Prós para este produto**
- A que mais baixa a tensão: papel quente + verde profundo leem-se como "casa" e "estável", não como "banco" nem "casino".
- A serifa nos títulos dá carácter e distingue o Pé-de-meia das apps de banco frias, sem custar legibilidade (os números ficam numa sans muito legível).
- Contraste muito folgado em tudo o que é número (≥ 12:1 no texto principal).
- O movimento lento combina com sessões de reflexão ("como correu o mês") e é o mais barato de afinar para movimento reduzido.

**Contras / riscos**
- Pode parecer "antiquado" se a serifa for mal usada (só títulos, nunca números nem tabelas).
- Verde como primária e verde como "positivo" podem confundir-se → resolvido com sinal `+`/`−` e ícone sempre, e com tons diferentes (primária azulada, positivo mais amarelado).
- Duas famílias tipográficas = ~60–90 KB de WOFF2 extra (aceitável ao lado do Pyodide; carregar depois do primeiro desenho).

---

## 3. Direção B — **Aurora** (escolhida — ver §10 para a versão final)

**Ideia numa frase:** fintech contemporânea e luminosa — gradiente violeta-azul no cartão de destaque, cantos muito redondos, navegação em pílula que desliza, micro-interações com mola curta.

| | |
|---|---|
| **Palavras-chave** | vivo · otimista · moderno · tátil · "app" |
| **Referências (em palavras)** | neobancos e carteiras digitais recentes; widgets de telemóvel; cartões com gradiente e vidro fosco |
| **Tipografia** | **Plus Jakarta Sans** (SIL OFL 1.1) para tudo, pesos 500/700/800; números tabulares. Uma só família (mais leve de carregar). |
| **Escala** | corpo 16 · pequeno 14 · legenda 13 · h2 19 (800) · h1 30 (800) · destaque 60 |
| **Cor (claro)** | fundo `#F4F5FB`, superfície `#FFFFFF`, texto `#15152B`, secundário `#55576F`, primária violeta `#5135D6`, destaque em gradiente `#4326C2 → #1A4CB8` com texto branco, positivo/menta `#0B7F60`, negativo `#C42A45` |
| **Cor (escuro)** | fundo `#0D0E19`, superfície `#171828`, texto `#EDEDF8`, secundário `#A9ABC6`, primária `#AB9CFF`, gradiente `#3A22A6 → #17429E`, menta `#4FE0B5`, negativo `#FF8DA0` |
| **Espaço / raios / elevação** | raios 14 / 28 / 32, pílulas em botões e navegação; sombras coloridas (violeta) no claro; vidro (branco 8–10%) dentro do destaque |
| **Iconografia** | traço 2 px, redondo, mais "cheio" visualmente; marca num quadrado com gradiente |
| **Ilustração / estados vazios** | formas 3D suaves / gradientes abstratos (bolhas, moedas estilizadas); mais "marketing" |
| **Personalidade do movimento** | rápido e com mola nos elementos pequenos (toast, visto, pílula): `cubic-bezier(.34,1.45,.64,1)`; entradas 260 ms; contagem 650 ms; a pílula da navegação desliza entre itens |

**Prós**
- A mais imediatamente "moderna e apelativa"; forte primeira impressão em demonstrações e na landing.
- O cartão de destaque concentra os três números do mês num só bloco — hierarquia muito clara.
- Uma só família tipográfica.

**Contras / riscos**
- O gradiente saturado com valores de dinheiro pode soar a "app de investimento/cripto" e aumentar a sensação de risco para quem já está ansioso. A validar.
- Texto sobre gradiente e vidro é o ponto frágil de contraste: tive de escurecer o gradiente e reduzir o vidro para passar (ver §6). Qualquer ajuste futuro do gradiente obriga a recontar.
- Molas e sombras coloridas envelhecem depressa (moda de 2023–2026); manutenção estética mais cara.
- A pílula deslizante anima `width` (exceção à regra transform/opacity; elemento isolado e absoluto, custo baixo, mas é exceção).

---

## 4. Direção C — **Azulejo** (arquivo)

**Ideia numa frase:** precisão portuguesa — azul-cobalto e branco, grelha suíça, números em monoespaçada, um friso de azulejo como assinatura, movimento rápido e horizontal.

| | |
|---|---|
| **Palavras-chave** | preciso · português · sóbrio · denso · "ferramenta" |
| **Referências (em palavras)** | azulejo de padrão; sinalética do Metro de Lisboa; folhas de cálculo bem desenhadas; relatórios financeiros suíços |
| **Tipografia** | **IBM Plex Sans** (SIL OFL 1.1) para texto, **IBM Plex Mono** (SIL OFL 1.1) para números e etiquetas de sistema. Rótulos de secção em maiúsculas espaçadas. |
| **Escala** | corpo 15 · pequeno 14 · legenda 12,5 · h2 13 maiúsculas · h1 28 · destaque 44 (mono) |
| **Cor (claro)** | fundo `#FFFFFF`, superfície rebaixada `#F3F6FA`, texto `#0B1A31`, secundário `#46566C`, primária cobalto `#1546A0` (também a barra lateral), amarelo `#E2AE22` **só decorativo** (padrão, marcador da página ativa), amarelo-escuro `#8C6500` quando o amarelo tem de ser lido, negativo `#B42318`, positivo `#13693F` |
| **Cor (escuro)** | fundo `#091322`, superfície `#0F1D33`, texto `#E7EEF8`, secundário `#9EB1CA`, primária `#86ADFF`, amarelo `#F0C24B`, negativo `#FF8F84`, positivo `#5DD39C` |
| **Espaço / raios / elevação** | raios 2–8 px; sem sombras (só contornos de 1 px e réguas de 2 px); densidade alta |
| **Iconografia** | traço 1,5 px, pontas e cantos retos |
| **Ilustração / estados vazios** | padrões de azulejo geométricos (SVG em linha, uma cor) e pictogramas retos; o friso de azulejo aparece na barra de estado |
| **Personalidade do movimento** | rápido e mecânico: entradas 180 ms, contagem 450 ms, desenho 600 ms; páginas deslizam 16 px na horizontal; sem mola |

**Prós**
- Identidade portuguesa clara e diferenciadora; o azulejo é memorável e barato (SVG de 1 KB).
- A melhor para a grelha de despesas e para quem vem da folha de cálculo (densidade, mono alinhada).
- Movimento curto = sente-se rápido mesmo com o Pyodide a carregar.

**Contras / riscos**
- A mais fria; pode reforçar a sensação de "contabilidade" que afasta quem tem ansiedade com dinheiro.
- Mono nos números é muito legível em colunas mas cansa em frases ("Gastaste 1 549,18 € dos…").
- Maiúsculas espaçadas nos rótulos são mais difíceis para leitores com dislexia; usar com parcimónia.
- O azulejo arrisca cliché se for usado em todo o lado (limitar a 1–2 sítios).

---

## 5. Comparação e recomendação

| Critério | A Sereno | B Aurora | C Azulejo |
|---|---|---|---|
| Calma / baixa ansiedade | **Muito boa** | Média (gradiente saturado) | Média (fria) |
| Confiança / seriedade | **Muito boa** | Média | Muito boa |
| "Moderno e apelativo" | Boa | **Muito boa** | Boa |
| Legibilidade 35–60 anos | **Muito boa** (Atkinson) | Boa | Boa nos números, média nos rótulos |
| Grelha de despesas | Boa | Boa | **Muito boa** |
| Margem de contraste | **Mais folgada** | Mais apertada (gradiente/vidro) | Folgada |
| Custo de manutenção estética | Baixo | Alto (moda) | Baixo |
| Peso de tipos de letra | 2 famílias | **1 família** | 2 famílias |

**Recomendação: Direção A — Sereno**, com dois empréstimos:
1. **Da C**, a densidade e o alinhamento da grelha de despesas (raios pequenos nas células, cabeçalho fixo, coluna do mês atual marcada com texto e cor) — já está assim no protótipo A.
2. **Da B**, a ideia de agrupar os três números do mês no topo com hierarquia forte (Património maior, Saldo e Disponível ao lado) — sem o gradiente.

Porquê: o problema principal do público não é falta de estímulo, é tensão e desconfiança. A é a única que responde ao pedido "moderno, apelativo, com animações" **e** baixa a tensão: o movimento é real e visível (contagens, desenho do gráfico, entradas na lista, transições de diálogo e de página) mas lento, sem ressaltos e sempre ligado a uma ação do utilizador. Tem também a margem de contraste mais confortável e a estética menos dependente de modas.

O que mudaria a recomendação: se nos testes os utilizadores mais novos acharem A "antiquada", B com gradiente menos saturado é a segunda opção; se o produto se posicionar para quem já usa folhas de cálculo, C.

---

## 6. Contraste verificado (WCAG 2.2 — 1.4.3 e 1.4.11)

Calculado com a fórmula de luminância relativa da WCAG sobre os **valores reais dos tokens dentro dos protótipos** (script local que lê os blocos `html[data-theme=…]` de cada HTML). 35 a 40 pares por tema e direção (221 no total); **0 falhas** depois dos ajustes. Mínimos: texto 4,5:1; não-texto (contornos de campos, anel de foco, linha do gráfico, barra de progresso, ícones de estado) 3:1.

| Par | A claro | A escuro | B claro | B escuro | C claro | C escuro |
|---|---|---|---|---|---|---|
| Texto / fundo | 13,87 | 14,85 | 16,44 | 16,52 | 17,41 | 15,94 |
| Texto secundário / superfície | 6,63 | 7,30 | 7,05 | 7,79 | 7,48 | 7,71 |
| Texto do botão primário | 7,61 | 8,59 | 7,42 | 7,69 | 8,69 | 7,67 |
| Negativo / superfície | 6,58 | 7,93 | 5,58 | 7,99 | 6,57 | 7,65 |
| Positivo / superfície | 6,41 | 9,51 | 4,98 | 10,57 | 6,73 | 9,06 |
| Texto sobre realce de alteração | 12,11 | 8,96 | 13,58 | 9,68 | 14,65 | 9,24 |
| Botão "Desfazer" no toast | 9,55 | 6,28 | 8,72 | 6,38 | 10,38 | 7,44 |
| Contorno de campos (1.4.11) | 3,73 | 3,98 | 3,91 | 3,66 | 3,83 | 3,54 |
| Anel de foco / fundo | 6,82 | 9,02 | 6,82 | 8,16 | 8,69 | 8,37 |
| Linha do gráfico / superfície | 7,49 | 8,16 | 7,42 | 7,46 | 8,69 | 7,59 |
| **Pior texto** (de todos os pares) | 5,52 | 5,56 | 4,76 | 6,01 | 5,75 | 5,78 |
| **Pior não-texto** | 3,40 | 3,98 | 3,60 | 3,66 | 3,83 | 3,54 |

Específicos de B: texto branco no gradiente 9,15 (início) / 7,58 (fim); texto secundário no cartão de vidro 5,41 (claro) / 6,36 (escuro); barra branca sobre o trilho 9,57 / 11,02. **Antes do ajuste** o vidro dava 3,60 e a barra 2,85 — falhavam; corrigido escurecendo o fim do gradiente e trocando o trilho branco por um escuro.
Específico de C: o amarelo `#E2AE22` dá 1,88:1 sobre branco → **proibido como texto ou como única pista**; só decorativo. Para texto usa-se `#8C6500` (ou a etiqueta `#6B4D00` sobre `#FBF1D3`). Navegação branca a 86% sobre a barra cobalto: 6,87.

Também verificado: **axe-core 4.14.1** (regras WCAG 2.0/2.1/2.2 A e AA) sem violações nas três direções, em claro (visão geral) e em escuro (visão geral e grelha); nenhum pedido de rede durante o percurso completo; nenhum erro de consola.

Não verificado (fica para a implementação): leitores de ecrã reais (VoiceOver/NVDA), zoom a 200/400%, modo de contraste forçado do Windows além da regra básica incluída, tipos de letra finais auto-alojados (o protótipo usa substitutos de sistema).

---

## 7. Regras comuns às três (não dependem da direção escolhida)

- **Nunca só cor:** valores negativos com `−` (U+2212), positivos com `+`; estados da pasta com ícone + texto; coluna do mês atual com a etiqueta "este mês"; erros de campo com ícone "!" e texto; "Extraordinária" é uma etiqueta com texto.
- **Indicador de estado sempre visível** (barra lateral em A, barra de topo em B e C; em B a barra fica fixa no topo e o popover passa a incluir a troca de pasta, ver [barra-topo.md](barra-topo.md) §3–4), com popover (API `popover` nativa: Esc e clique fora fecham) e a frase curta de privacidade. Erros (`Erro ao guardar`, `Sem acesso à pasta`) são persistentes, ganham contorno de 2 px e fundo de erro, e são anunciados com `role="alert"`; os restantes com `aria-live="polite"`. Nos estados que bloqueiam escrita, o botão "Adicionar despesa" fica `aria-disabled` e mostra o motivo por baixo.
- **Teclado:** grelha com *roving tabindex* (um só `Tab` para entrar, setas para mover, `Home`/`End`, `Enter` para adicionar); gráfico focável como `slider` com setas; diálogo modal nativo (`<dialog>` com foco preso, Esc fecha, foco volta ao elemento que o abriu); `Ctrl`+`Z` desfaz a última ação enquanto o toast está visível.
- **Gráfico:** uma série (não precisa de legenda), resumo em texto ("Subiu de … para …"), tooltip com rato e teclado, e **tabela equivalente** a um clique.
- **Números:** `Intl` pt-PT com agrupamento sempre, `tabular-nums`, sinal tipográfico; nunca animar números dentro de campos nem enquanto o elemento tem foco (ver [movimento.md](movimento.md)).
- **Telemóvel:** fora do âmbito destes protótipos. Desde 2026-12-24 a app funciona nos telemóveis: ver [../telemovel/telemovel.md](../telemovel/telemovel.md) e a [ADR-0011](../../adr/0011-telemoveis.md).

---

## 8. Perguntas para o dono do produto (respondidas — ver decisões no topo e §10)

1. **Direção:** confirmas A (Sereno) com os dois empréstimos? Ou queres que testemos A e B com 5–6 pessoas do público antes de decidir?
2. **Serifa nos títulos:** estás confortável com uma serifa (Fraunces) na marca, ou preferes a marca toda em sans?
3. **"Desde a última visita":** os números da visão geral contam a partir do valor da última visita e mostram a diferença ("+318,40 € desde 3 dez"). Isto exige guardar esse valor localmente (no ficheiro de dados ou no navegador). Queres esta funcionalidade? Se não, a contagem inicial desaparece (o valor aparece já final) — é a opção mais sóbria.
4. **Toast com Desfazer:** 10 s, com pausa ao passar o rato/foco e `Ctrl`+`Z`. Chega, ou queres também um histórico "Últimas alterações" (as cópias de segurança já existem) para desfazer mais tarde?
5. **Cópia de segurança no indicador:** mostrar "Cópia às 14:05" durante 3 s depois de cada gravação (como está em `privacidade.md`) ou só no popover? Proponho só no popover, para o indicador não "piscar" a cada alteração.
6. **Ilustrações dos estados vazios:** fazemos internamente (linha simples) ou encomendamos a um ilustrador? Afeta prazo, não a direção.

## 9. Próximos passos sugeridos

1. Decisão da direção (esta semana).
2. Aplicar `tokens-proposta.md` como variáveis CSS na base do frontend (FE), com os pares de contraste da §6 como teste automático (falha se algum par descer do mínimo).
3. Auto-alojar os tipos de letra (WOFF2, subconjunto latino) e confirmar `tnum`.
4. Implementar o catálogo de [movimento.md](movimento.md) com o interruptor de movimento reduzido nas Definições (além da preferência do sistema).
5. Teste rápido com utilizadores (DW-3/DW-4): primeira impressão, "sentes-te tranquilo?", encontrar e desfazer uma despesa, perceber o estado da pasta.

---

## 10. Decisão: Direção B — Aurora (2026-12-15)

### 10.1 Porquê B (registo da decisão)
- O dono do produto pediu **"moderno e apelativo, com animações"**; B é a direção que mais claramente cumpre isso e a que tem maior impacto na primeira impressão (landing, demonstração).
- **Uma só família tipográfica** (Plus Jakarta Sans, OFL 1.1): menos peso a carregar ao lado do Pyodide e uma marca mais coerente; a decisão de não usar serifa elimina o principal risco de A ("antiquada").
- O agrupamento dos três números do mês num bloco de destaque dá a hierarquia mais clara das três direções.
- O risco que eu tinha apontado — **gradiente saturado atrás de dinheiro a soar a investimento/cripto** e a aumentar a ansiedade — foi aceite como algo a **resolver no desenho**, não como razão para recusar B. Fica tratado em §10.2. Continua a ser uma **hipótese a validar** nos testes com utilizadores (DW-3/DW-4).

### 10.2 Como B foi suavizado (sem perder o carácter)

| Antes (proposta) | Agora (final) | Porquê |
|---|---|---|
| Destaque violeta `#4326C2` → azul `#1A4CB8`, texto branco | **Lavanda `#E9E4FF` → céu `#DCEAFF`, texto escuro** (claro); índigo `#24204D` → azul-noite `#18284D` (escuro) | Cores saturadas com números grandes brancos são o código visual de cartões de investimento e cripto; o pastel lê-se como "a tua casa" e mantém o gradiente de B |
| Brilho radial no destaque e no fundo da página | Retirados | Efeito "néon/premium" sem informação |
| Sombras violeta no botão principal e no destaque | Sombras neutras, ou nenhuma | Idem |
| Património a 60 px, peso 800 | **52 px, peso 700** | Menos "placar"; continua a ser o número dominante |
| Seta verde "+318,40 € desde a última visita" | "**Mais 7 249,77 € do que em janeiro**" em texto secundário, sem cor de ganho | Sem guardar nada (decisão 1) e sem linguagem de rendimento |
| Barra do mês branca sobre trilho translúcido | Barra violeta sobre trilho escuro translúcido | Contraste 5,15 (claro) / 3,80 (escuro) |
| Gradiente saturado | Só no **quadrado do logótipo** | Mantém a assinatura de marca num sítio pequeno |

Ficou de B: cantos muito redondos (28–32 px), navegação em pílula que desliza, botões em pílula, cartões de vidro dentro do destaque, mola curta nos elementos pequenos, violeta como cor primária.

### 10.3 O que foi acrescentado ao protótipo B
- **Contagens a partir de 0** sempre que a Visão geral ou as Despesas carregam (Repetir entrada na barra do protótipo para voltar a ver). Só os valores-resumo contam; as células da grelha não (ver [movimento.md](movimento.md) §3).
- **Definições** (navegação › Definições): **Aparência neste computador** com Tema (Sistema · Claro · Escuro) e **Animações (Sistema · Reduzidas · Completas)**, guardadas no navegador; cartão **Vencimento** no modo líquido; **Ficheiro e cópias · Últimas alterações** com lista, "Repor para antes disto", confirmação, "Refazer", e os estados vazio (com ilustração), a carregar e erro (barra do protótipo › Histórico).
- **Popover do indicador da pasta** com as 3 últimas alterações e "Ver todas e repor".
- Ilustrações de exemplo em [ilustracoes/](ilustracoes/); regras em [tokens-proposta.md](tokens-proposta.md) §6.2.

### 10.4 Verificado na versão final de B
- Contraste: 49 pares por tema calculados sobre os valores do protótipo, incluindo cores compostas (vidro sobre gradiente, trilho translúcido): **0 falhas**; pior texto 4,76 (claro) / 6,01 (escuro); pior não-texto 3,60 / 3,38. Tabela completa em [tokens-proposta.md](tokens-proposta.md) §1.8.
- axe-core 4.14.1 (WCAG 2.0/2.1/2.2 A e AA): **0 violações** na Visão geral (claro e escuro), Definições (claro e escuro), confirmação de reposição, estados vazio/a carregar/erro do histórico e grelha (escuro).
- Fluxos automatizados (Chrome sem interface): contagem a partir de 0; adicionar → popover com a alteração → repor para antes de uma alteração → desfazer a reposição → refazer, com os valores certos em cada passo; "Animações: Reduzidas" sobrevive a recarregar e os valores aparecem logo; nenhum pedido de rede; nenhum erro de consola.
- Não verificado: leitores de ecrã reais, zoom a 200/400%, a fonte final autoalojada (o protótipo usa a pilha de sistema), `tnum` na Plus Jakarta Sans.

