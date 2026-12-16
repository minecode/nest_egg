# Investigação: modelo de conteúdo por página para um painel sem scroll (#187, DW-11)

> Autor: UX research. Para: product designer (`painel.md`, `painel.html`), dono e agregado. Data: 2026-12-16.
> Base: código em `frontend/src/` (ramo `173-top-bar-ia`), capturas sintéticas (fora do repositório) (livro de demonstração, shell antigo com barra lateral, 1280 px), `barra-topo.md`, `ligar-pasta.md`, `glossario.md`.
> **Decisões do dono (2026-12-16), que prevalecem sobre o resto:** (1) só ecrãs de PC (computador de secretária ou portátil, num browser, possivelmente sempre aberto num ecrã em casa); tablets e iPads ficam fora do âmbito, e a nota `tablet-acesso.md` (#188) deixa de se aplicar. (2) As páginas principais não fazem scroll. Quando é preciso mais informação, abre-se um **painel lateral** ou uma **página de detalhe** própria, e **aí o scroll é permitido**.
> **Não houve sessões com pessoas.** Tudo o que é sobre utilizadores é **Hipótese** até às sessões do agregado (§4). **Confirmado** = visto no código ou nas capturas. Nenhum valor real foi lido nem é citado.

## 0. Resumo para decidir

1. **Há dois modos de uso no mesmo PC.** **Olhar:** o ecrã fica aberto em casa e alguém passa e vê, de pé ou a 1–2 m, em segundos. **Trabalhar:** sentado, com rato e teclado, a registar ou a rever. As páginas principais servem o olhar e o arranque do trabalho, sem scroll. O detalhe e o trabalho comprido vão para o painel lateral ou para uma página de detalhe, onde o scroll é permitido.
2. **A Visão geral hoje responde a «como está o património a longo prazo»**, mas não ao que uma casa pergunta durante o mês: «quanto ainda temos», «já gastámos muito este mês?», «já entrou tudo?», «vamos a tempo dos objetivos?». Confirmado: não há nada sobre o **mês corrente** na Visão geral › Geral.
3. **A Análise é uma ferramenta de analista dentro de um painel.** Antes de qualquer número, mostra 8 períodos × mês de referência × 2 comparações × «Incluir previsão», depois 6 números, 4 gráficos ou tabelas e 3 cartões de futuro. Repete o que já está em Ano, Por categoria e Receitas. O que tem de mais valioso é o bloco «Em resumo», em linguagem corrente, e fica escondido a meio da página.
4. **O mesmo número aparece em 3 a 5 sítios.** Exemplos: a receita do ano (Ano, Receitas › Resumo, Análise), a taxa de poupança (Ano, Por categoria, Análise) e as despesas do ano (Ano, Por categoria, Análise). Em Receitas › Resumo, cada pessoa aparece 3 vezes no mesmo ecrã: no número de topo, na legenda do anel e na tabela.
5. **A frescura é o principal risco de confiança num ecrã sempre aberto.** Um mês com o extrato por importar parece um mês barato. Hoje não há nenhum sinal de que os dados estão completos até certa data (Confirmado). É preciso «Dados até …» e «Atualizado há …» sempre visíveis, e tratar o mês corrente como incompleto.
6. **Sem scroll obriga a tirar conteúdo, e não só a encolher.** Altura útil estimada para conteúdo: cerca de 490 px num portátil de 1280 × 800 e cerca de 790 px num ecrã de 1920 × 1080 (§3.1). Hoje, a 1280 px, a Visão geral tem cerca de 1 880 px, Receitas › Resumo cerca de 1 860 px e Despesas › Mês a mês cerca de 1 140 px (Confirmado, capturas `*-full`).

---

## 1. Auditoria heurística por página

Legenda. **Uso:** O = olhar (segundos, à distância); T = trabalho (sentado, com tempo). **Freq.:** frequência provável (Hipótese). **Destino:** Manter à vista · Ao pedir (painel lateral ou página de detalhe, onde pode haver scroll) · Noutro sítio · Remover. Os problemas citam as heurísticas de Nielsen: H1 estado visível, H2 linguagem do mundo real, H4 consistência, H6 reconhecer em vez de lembrar, H8 estético e minimalista.

### 1.1 Visão geral › Geral (`DashboardGeneral`)
| Bloco | Que pergunta responde | Uso / Freq. | Destino | Problemas |
|---|---|---|---|---|
| Património hoje | «Quanto temos no total?» | O / semanal | Manter à vista, mais pequeno | Muda pouco de um dia para o outro, por isso como herói vale pouco no dia a dia (H) |
| Disponível (+ variação face ao mês anterior + «+ poupança») | «Quanto temos para gastar?» | O / diária | **Manter à vista, como herói** | O rodapé junta 3 factos numa linha de 12 px (C), ilegível à distância |
| Últimos 12 meses | «Estamos a enriquecer?» | O / mensal | Ao pedir | Muito parecido com «Desde o início»: dois deltas do património lado a lado (C), o que é ruído (H8) |
| Desde o início | idem | rara | Noutro sítio (Contas) ou Remover | Duplica o anterior (C) |
| Evolução do património (linha, seletor da projeção, Componentes/Empilhado, tabela) | «Para onde vamos?» | O+T / mensal | Ao pedir (versão pequena à vista, sem controlos) | Tem 3 controlos e uma nota com «separador Sumário» e «folha» (C, H2, contra o CLAUDE.md). É a maior área da página (C) |
| Onde está (anel por coluna) | «Em que tipo de sítio está o dinheiro?» | T / rara | Noutro sítio (Contas) | Um anel com 3 a 4 fatias e legenda ocupa meio ecrã (C) |
| Por conta (anel) | «Quanto há em cada conta?» | T / mensal | Noutro sítio (Contas) | Com as contas por ativar, ocupa meio ecrã com «Contas por ativar.» (C, H8). Responde à mesma pergunta que o anel ao lado |
| Faixa de objetivos | «Vamos a tempo?» | O / semanal | **Manter à vista** (1 a 3 objetivos, só o estado) | Boa: já tem o estado em texto (C) |
| Por ano (barras) | «Que tal correu cada ano?» | T / anual | Noutro sítio (Receitas ou Planear) ou Remover | Pergunta anual numa página diária (H) |
| Faixa «Por nomear» (`AlertsBanner`, todas as páginas anuais) | «Há algo por arrumar?» | T / semanal | Ao pedir (1 indicador com contagem) | Cerca de 80 px em todas as páginas, com «despesa(s)» e «⚠» (C, contra voz.md). Para quem não arruma o livro é ruído (H) |
| **Falta** | «Quanto gastámos este mês face ao habitual?», «Já entrou tudo este mês?», «Dados até quando?» | O / diária | **Manter à vista** | Não existe na página (C). O motor já tem `pending` e as médias (C), mas o ritmo do mês é trabalho novo |

### 1.2 Visão geral › Ano (`DashboardYear`)
| Bloco | Pergunta | Uso / Freq. | Destino | Problemas |
|---|---|---|---|---|
| 4 números: receita, despesas, poupança (taxa), média/mês | «Como vai o ano?» | O / mensal | Juntar com a Análise (§5) | Iguais a Receitas › Resumo, Por categoria e Análise (C). Rodapés com «mês(es)» e «Separador de despesas não encontrado» (C) |
| Eventos (★) | «O que marcou o ano?» | O / rara | Ao pedir (marcas no gráfico) | — |
| Receitas e despesas (barras por mês) | «Em que meses gastámos mais do que ganhámos?» | O / mensal | Manter na vista «Ano» | É bom. A nota tem 2 frases técnicas (C) |
| Saldo acumulado | «Quanto já poupámos este ano?» | O / mensal | Juntar ao anterior ou ao número de poupança | Repete a informação do gráfico ao lado (H) |

### 1.3 Visão geral › Análise (`Analysis.tsx`): a página pedida pelo dono
| Bloco | Pergunta | Uso / Freq. | Destino | Problemas |
|---|---|---|---|---|
| Barra de controlos: Período (8), mês de referência (‹ mês ano › hoje), Comparar com (2), Incluir previsão | «Que janela quero ver?» | T / rara | Ao pedir, como avançado. Por omissão: 3 a 4 predefinições | São 32 combinações por mês de referência (C), antes de qualquer número (H8, H6). A previsão liga-se sozinha em 2 dos 8 períodos, e a explicação só está num `title`, que não se descobre e o teclado não mostra (C) |
| Frase do período («X contra Y…») | «O que estou a comparar?» | T | Manter, curta | Pode juntar até 4 avisos numa frase (C) |
| 6 números com delta (receita, despesa regular, média regular/mês, despesa temporária, poupança, património) | «Melhor ou pior do que antes?» | O / mensal | 3 números à vista e o resto ao pedir | Diz «Despesa temporária» em vez de «Extraordinária» (C, contra o glossário). Há 2 números de despesa regular (total e média) (H8) |
| **Em resumo** (subiram/desceram mais, receita, taxa) | «O que mudou e porquê?» | **O / mensal** | **Manter à vista e subir para o topo, ou levar para a Visão geral** | É o único bloco que interpreta em vez de despejar números (C). Fica abaixo da dobra (C) |
| Mês a mês (4 métricas, período e comparação) | «Em que mês houve diferença?» | T | Painel lateral | O detalhe aparece só ao passar o rato (C); com o teclado, depende da tabela alternativa (H) |
| Acumulado no ano (3 métricas) | «Vamos à frente do ano passado?» | O+T | Manter um só (poupança acumulada contra o ano anterior) | Sobrepõe-se ao Saldo acumulado do Ano (C) |
| Receitas por fonte (tabela) | «De onde veio a receita?» | T | Noutro sítio (Receitas) | Duplica Receitas › Resumo (C) |
| Categorias (tabela com ordenação, pesquisa, peso e minigráfico de 12 meses) | «Em que categorias gastámos mais ou menos?» | T / mensal | Noutro sítio (Despesas › Por categoria) | É o melhor conteúdo de categorias da app, mas está no sítio errado. Despesas › Por categoria tem uma versão mais pobre (C) |
| Futuro: até ao fim do ano · próximos 12 meses · **margem de segurança** (meses cobertos) | «Como vai acabar o ano?», «Quanto tempo aguentamos?» | O / mensal | «Até ao fim do ano» na vista Ano; margem → Planear › Autonomia | A margem de segurança é a mesma pergunta de #181 Autonomia e #182 fundo de emergência: 3 sítios para um só conceito, se nada mudar (C+H) |
| Ano | — | — | — | A Análise não usa o seletor de Ano e fica sempre no ano corrente (C: `isYearly` exclui-a e `Pages.tsx` passa `currentYear`), mas está ao lado de «Ano», que o usa. Inconsistente (H4) |

**Diagnóstico (Interpretação):** o dono descreve a Análise como «confusa e transmite pouco». O código explica porquê: o utilizador tem de **configurar antes de ver**, a página não diz **o que é bom ou mau** (só deltas) e **repete** 3 outras páginas. Recomendação: a Análise deixa de existir como página própria. O conteúdo vai para (a) uma vista «Ano» com comparação fixa contra o ano anterior e o «Em resumo» no topo, (b) Despesas › Por categoria (a tabela de categorias) e (c) Planear › Autonomia (a margem).

### 1.4 Despesas
| Secção / bloco | Pergunta | Uso / Freq. | Destino | Problemas |
|---|---|---|---|---|
| Mês a mês: grelha categorias × 12 meses + painel da célula | «Quanto foi para X em cada mês?», «Corrigir ou adicionar» | T / semanal | Manter (trabalho). Sem scroll: janela de meses e grupos que se recolhem | Com 14 categorias de exemplo já passa da altura (C). Um livro real terá mais (H). A ajuda fala em `=SUM(…)` e «na folha» (C, H2); «DESPESAS TEMPORÁRIAS» (C, glossário) |
| Por categoria: 4 números, anel por grupo, barras regulares, barras extraordinárias | «Em que gastamos?» | O+T / mensal | Ficar com a tabela de categorias da Análise (período contra o habitual). Os números de topo saem | A taxa de poupança não é uma pergunta de despesas (C, duplicada) |
| Importar extrato (período, PDF, revisão com filtros, mover para receitas, excluídos, saldos de fim de mês) | «Pôr o mês em dia» | T / mensal | Manter. Sem scroll: passos e lista paginada por filtro | É a página mais longa e com mais texto técnico (`valor+N(…)`) (C). É o fluxo que mais depende de listas compridas |

### 1.5 Receitas
| Secção / bloco | Pergunta | Uso / Freq. | Destino | Problemas |
|---|---|---|---|---|
| Resumo: números (total, por pessoa, outras) | «Quanto entrou?» | O / mensal | Manter 1 total + «por receber» | Cada pessoa aparece 3 vezes no ecrã: número, legenda do anel e tabela (C, H8) |
| Receitas mensais por fonte (barras) | «Entrou o habitual todos os meses?» | O / mensal | Manter | — |
| Por fonte (anel) | igual aos números | — | Remover | Duplicado (C) |
| Do bruto ao líquido (tabela) | «Quanto vai para IRS e SS?» | T / rara | Ao pedir | — |
| Receitas por ano | «Ganhamos mais do que no ano passado?» | T / anual | Ao pedir ou noutro sítio | Repete o «Por ano» da Visão geral (C) |
| Outras receitas por categoria | «De onde vêm os extras?» | T / rara | Outras receitas | Texto com `valor+N("[Categoria]…")` (C) |
| Vencimentos (por pessoa, até 9 colunas) | «Recibo bate com a tabela?» | T / mensal | Manter (trabalho), uma pessoa de cada vez | Largo, com 2 pessoas não cabe a 1280 px sem scroll (H) |
| Outras receitas (lista editável) · IRS | Registar, rever | T / mensal · anual | Manter (trabalho), paginado | — |

### 1.6 Contas (sem secções hoje)
| Bloco | Pergunta | Uso / Freq. | Destino | Problemas |
|---|---|---|---|---|
| Quanto tenho em cada conta + por tipo | «Quanto há em cada conta?» | O / semanal | Manter à vista | É a resposta certa para o que hoje é o anel «Por conta» da Visão geral (C) |
| Evolução das contas (seletor, saldo e capital aplicado, movimentos do mês) | «A conta X rende?» | T / mensal | Ao pedir (detalhe da conta) | — |
| Liquidações (tabela + formulário) | Registar saídas | T / rara | Secção própria | — |
| Movimentos (grelha contas × 12 meses) | Registar reforços e rendimentos | T / mensal | Secção própria | São 4 blocos grandes numa página sem secções (C): não cabe sem scroll. **Questiona `barra-topo.md`**: Contas precisa de secções (ex.: Saldos · Movimentos · Liquidações) |
| **Por vir** #184 IBAN, #185 titulares | «Qual é o IBAN da conta X?», «De quem é?» | O+T / ocasional | Ao pedir, no detalhe da conta (copiar IBAN) | Pode ser uma pergunta real da casa (H, validar) |

### 1.7 Planear
| Secção | Pergunta | Uso / Freq. | Destino | Problemas |
|---|---|---|---|---|
| Objetivos (lista, detalhe com gráfico, formulário) | «Vamos a tempo?», «Quanto falta?» | O+T / semanal | Lista com estado à vista; detalhe ao pedir | A nota fala em «separador “Objetivos” do ficheiro» (C) |
| Simular (#180), estado vazio | «Podemos comprar X?» | T / ocasional | Trabalho | A ligação «Ver a projeção atual» aponta para a Análise, mas a projeção está na Geral (C, H4) |
| Autonomia (#181), estado vazio | «Quanto tempo aguentamos sem rendimentos?» | O / mensal | **Herdar a «margem de segurança» da Análise e incluir o fundo de emergência (#182)** | Se #182 tiver página própria, a mesma pergunta fica em 3 sítios (H) |

### 1.8 Definições (7 secções)
Uso T, raro. Destino: Manter. Problemas: textos com «separador “Template despesas”», «Sumário» e «categoria(s)» (C). As listas de categorias crescem com o livro, por isso precisam de recolher grupos ou paginar para caber sem scroll. Não faz parte do modo olhar (H).

### 1.9 Transversais (Confirmado)
- **Jargão de folha no texto por omissão** (Sumário, separador, folha, `=SUM`, `valor+N`) em quase todas as notas dos cartões. Contraria o CLAUDE.md e pesa no ecrã: as notas ocupam 2 a 3 linhas por cartão. Recomendação: as notas passam para ajuda ao pedir e saem do ecrã.
- **Plurais com «(s)»** nos números de topo e nas faixas (contra voz.md).
- **Detalhes escondidos em `title`** nos controlos e nos rodapés: não se descobrem e o teclado não os mostra (C). As dicas dos gráficos e da barra já preveem rato e foco (`barra-topo.md` §2).

---

## 2. Trabalhos a fazer pela casa (JTBD)

Hipóteses priorizadas, para validar nas sessões (§4). «Olhar» = responder em menos de 5 s, sentado ou de pé a 1–2 m do ecrã do PC.

| # | Quando… quero saber… para… | Tipo | Freq. (H) | Página alvo | Existe hoje? |
|---|---|---|---|---|---|
| J1 | ao pensar numa compra: **quanto temos disponível agora**, para decidir se avançamos | Olhar | diária | Visão geral | Sim (Disponível) |
| J2 | durante o mês: **se já gastámos mais do que o habitual** até hoje, para travar a tempo | Olhar | várias por semana | Visão geral | **Não**: precisa de «gasto do mês contra o habitual a esta altura» |
| J3 | perto do dia do vencimento: **se já entrou tudo** o que esperamos este mês | Olhar | mensal (picos) | Visão geral | Em parte (`pending` só em rodapés) |
| J4 | **se os números estão em dia**: até que data há registos e quando foi atualizado | Olhar | sempre (condição de confiança) | Barra ou Visão geral | **Não** («Guardado há …» é outra coisa) |
| J5 | **se vamos a tempo dos objetivos** (férias, casa, carro) | Olhar | semanal | Visão geral → Planear | Sim |
| J6 | **em que gastámos mais este mês ou ano**, e o que subiu | Olhar → Trabalho | mensal | Visão geral (1 linha «Em resumo») → Despesas › Por categoria | Em parte (escondido na Análise) |
| J7 | **se estamos a poupar** este ano (quanto, taxa, contra o ano passado) | Olhar | mensal | Visão geral / Ano | Sim, duplicado |
| J8 | **quanto tempo aguentamos** se faltar um rendimento; se o fundo de emergência chega | Olhar | mensal / em crise | Planear › Autonomia (e um número na Visão geral) | Em parte (margem na Análise) |
| J9 | **para onde vai o património** a prazo | Olhar | mensal | Visão geral (pequeno) → ao pedir | Sim, grande de mais |
| J10 | **o IBAN ou o titular** de uma conta, para dar a alguém | Olhar | ocasional | Contas (detalhe) | Não (#184, #185) |
| D1 | registar uma despesa ou receita | Trabalho | semanal | Despesas / Receitas (PC) | Sim |
| D2 | importar o extrato do mês e arrumar descrições | Trabalho | mensal | Despesas › Importar extrato | Sim |
| D3 | conferir vencimentos e IRS | Trabalho | mensal / anual | Receitas | Sim |
| D4 | comparar períodos a fundo | Trabalho | rara | Ano (avançado) | Sim (Análise) |
| D5 | simular uma despesa grande | Trabalho | ocasional | Planear › Simular | #180 |
| D6 | configurar categorias, contas e pessoas | Trabalho | rara | Definições | Sim |

**Prioridade para o ecrã de casa (H):** J1, J2, J4 > J3, J5 > J6, J7, J8 > J9, J10. Fundamento: impacto em decisões do dia a dia, frequência provável e o facto de J4 condicionar a confiança em todos os outros. D1 a D6 acontecem no mesmo PC, por isso as ações «Adicionar» ficam visíveis nas páginas principais (Interpretação). Quem regista e quem só olha podem ser pessoas diferentes.

---


## 3. Contexto: um PC com a app sempre aberta em casa

### 3.1 Espaço (estimativas, medir na maqueta)
| Ecrã | Viewport CSS aprox. (browser com barras) | Altura útil depois da barra (68) e do cabeçalho atual (cerca de 120) | Nota |
|---|---|---|---|
| Portátil 1280 × 800 | 1280 × cerca de 680 | cerca de 490 | **O caso que manda.** Barra com rótulos (≥ 1100) |
| Portátil 1366 × 768 (comum em portáteis baratos) | 1366 × cerca de 650 | cerca de 460 | O mais baixo. Decidir se entra no mínimo suportado |
| Portátil 1440 × 900 | 1440 × cerca de 780 | cerca de 590 | — |
| Monitor 1920 × 1080 | 1920 × cerca de 960 | cerca de 770 | Ecrã típico de casa sempre ligado |
| Monitor 2560 × 1440 (escala 100 % ou 125 %) | 2560 ou 2048 × … | > 1000 | Não esticar: limitar a largura ou aumentar a letra (H) |
| Browser em ecrã inteiro (F11) ou janela a meio ecrã | varia | varia | Meio ecrã de 1920 = 960 px de largura: barra só com ícones (< 1100) |

Implicações:
1. No ecrã de casa, o cabeçalho tem de ser compacto: sem descrição e com as secções na linha do título. São cerca de 60 px recuperados (H).
2. Desenhar para cerca de 490 px de altura útil a 1280 × 800. Em ecrãs maiores, **crescer a letra e o espaço, e não acrescentar blocos**, para não haver páginas diferentes consoante o ecrã.
3. As notas dos cartões não cabem e saem para a ajuda.
4. Decidir o que acontece abaixo do mínimo de altura. Recomendação: a página principal reorganiza-se e nunca corta conteúdo em silêncio; o último recurso é o scroll, assinalado como defeito nos testes.

### 3.2 Leitura de longe
Para uma leitura rápida, a altura das maiúsculas deve rondar 1/200 da distância. Num monitor de 24" a 1920 × 1080 (cerca de 0,28 mm por px) isto dá, aproximadamente:
- **a 60 cm (sentado)**, cerca de 15 px de corpo, que é o atual;
- **a 1 m**, letra de cerca de 26–28 px. Os números de topo atuais (cerca de 22–24) ficam no limite, e os rótulos de 12 px em maiúsculas não se leem;
- **a 2 m (de passagem)**, cerca de 50–55 px: só 1 a 3 números de destaque e sinais de estado (forma, ícone e palavra, nunca só a cor).

Num portátil de 13–14" o píxel é mais pequeno, por isso tudo se lê de mais perto. Requisito: o ecrã de casa tem **2 níveis de leitura**. O nível de longe tem 1 a 4 números grandes, cada um com uma palavra de estado («dentro do habitual», «acima do habitual», «por receber»). O nível de perto tem o detalhe. Quanto maiores forem os números, menos blocos cabem: isto reforça o «só o relevante».

### 3.3 Rato e teclado
- **Painel lateral e página de detalhe (decisão do dono):** abrem com um clique num bloco ou com Enter, têm título e botão Fechar visíveis, fecham com Esc, e o foco volta ao bloco de origem. A página de detalhe tem endereço próprio e funciona com o Voltar do browser. Isto é o que o protocolo §4.3 (D1 a D4) testa.
- **Descobrir que um bloco abre detalhe:** num ecrã de olhar, os blocos clicáveis precisam de uma pista visível sem passar o rato («Ver detalhe ›» ou um ícone), não só um cursor diferente (H).
- Dicas dos gráficos: com rato e foco (C). Os `title` não chegam (§1.9).
- Roda do rato numa página sem scroll: as pessoas vão tentar rodar (H). O teste regista se o fazem e o que esperavam encontrar.

### 3.4 Ecrã sempre ligado, de dia e de noite
- O tema escuro segue o sistema (C). Validar o encandeamento numa sala escura (H).
- O ecrã pode adormecer pelas opções de energia do sistema. A app pode pedir para o manter ligado (Screen Wake Lock, suportado nos browsers de computador atuais, a confirmar) ou deixar isso ao sistema. Decisão do dono, não do UX.
- Em monitores OLED, um layout estático pode marcar o ecrã com o tempo (H, risco baixo).
- Animações: no ecrã de casa, números que contam a partir de 0 a cada atualização distraem (H). Considerar contar só quando o valor muda.
- Um separador em segundo plano durante dias: o browser pode suspendê-lo ou descartá-lo (H). Ao voltar, a app tem de mostrar a frescura certa e não números antigos sem aviso.

### 3.5 Frescura dos dados (risco principal)
- **Duas idades diferentes.** A idade da **leitura** («Atualizado às 14:05»: quando a app leu o ficheiro pela última vez) e a **completude** dos dados («Despesas registadas até 12 dez», «Extrato de novembro por importar»). A segunda não existe hoje (C). Sem ela, J2 engana: o mês parece barato porque falta registar (H forte).
- **Mudança de dia e de mês com a app aberta:** o «hoje» vem do motor no carregamento e as consultas ficam frescas 30 s (`queryClient.ts`, C). Não confirmei se o «hoje» se recalcula sem recarregar (H). Pedir ao QA um teste com a app aberta à meia-noite de 31 dez → 1 jan.
- **Alterações externas:** se alguém edita o ficheiro no Excel ou noutro computador, o modo completo já mostra «Alterado fora da app» quando a app tenta gravar (C). Num ecrã que só se olha, a app pode nunca gravar e nunca dar por isso (H). Proposta a avaliar com o arquiteto: verificar a data do ficheiro quando a janela ganha o foco, ou de tempos a tempos.
- **Modo limitado** (Safari, Firefox): os dados vivem em memória e a frescura depende de voltar a abrir o ficheiro (C, `ligar-pasta.md` §5). Recomendar Chrome ou Edge para o ecrã de casa.

### 3.6 Uso por várias pessoas
- Quem olha não é necessariamente quem regista. Os termos têm de ser os da casa e não os do livro (H2). Exemplo: «Disponível» precisa de ser percebido por todos (validar).
- Vencimentos por pessoa num ecrã partilhado: o dono decidiu que não há modo discreto. Fica registado como **risco aceite**; nas sessões só se observa se surge espontaneamente, sem perguntar.
- Conflito de intenções: um membro quer ver o mês, outro o objetivo. O ecrã de casa tem de responder a ambos sem navegação (H).
- Um ecrã sempre aberto e com escrita deixa alguém mudar o ficheiro por engano, e o Desfazer pode já não estar à vista de quem o fez (H). Ações de escrita sempre explícitas (botões com nome) e nunca no clique de um bloco de olhar.

---

## 4. Instrumentos para as sessões (o dono conduz)

### 4.1 Ética e preparação
- **Sempre com o livro de demonstração** (`scripts.make_demo`) ou com a maqueta do designer. Nunca com os dados reais no ecrã durante as tarefas cronometradas: assim, as notas não levam valores e as respostas «certas» são conhecidas.
- Consentimento verbal no início («é sobre a app, não sobre ti; podes parar quando quiseres; não gravo áudio nem vídeo; as notas não têm valores nem nomes»).
- Os participantes são identificados por código e papel (P1 = dono, P2 = companheiro/a, P3 = filho/a…), sem nomes.
- **Viés do condutor:** o dono fez o produto e é da família. Lê as perguntas tal como estão, não explica nem defende o ecrã e responde a dúvidas com «o que achas?». Faz a sessão de cada pessoa em separado, para que uma não ouça as respostas da outra.
- Amostra: 2 a 4 pessoas da casa. Os resultados descrevem esta casa e não se generalizam. Para generalizar, ficam as 5 pessoas do DW-3/DW-4 (`barra-topo.md` §11).

### 4.2 Guião de entrevista (20 min)
**1. Abertura (2 min).** Consentimento. «Não há respostas certas. Interessa-me como vocês tratam do dinheiro da casa.»

**2. Hábitos atuais (6 min)**
- «Lembra-te da última vez em que quiseste saber alguma coisa sobre o dinheiro da casa. O que querias saber? Onde foste ver?»
- «Em que alturas do mês pensas mais nisso?» (deixar responder; só depois, se for preciso: vencimento, fim do mês, uma compra grande, uma conta inesperada)
- «Quando falam de dinheiro cá em casa, sobre o que costuma ser a conversa?»
- «Há alguma coisa que perguntas a [quem trata das contas] em vez de ires ver?» (para quem não regista)

**3. O ecrã sempre aberto (5 min)**
- «Imagina o computador [no sítio previsto] com esta app sempre aberta. Quando é que olharias para ela? Sentado/a ou de passagem?»
- «Se só pudesses ver três coisas ao passar, quais seriam?» (escrever tal como foram ditas, pela ordem)
- «Há alguma coisa que te deixaria desconfiado/a de um número desse ecrã?» (sondar a frescura sem a nomear)
- «Quando estás ao computador e vês esse ecrã, querias fazer alguma coisa nele, ou só ver?»
- «Há alguma coisa que preferias que *não* estivesse sempre à vista?» (não insistir: é uma decisão já tomada)

**4. Reação à página Análise atual, com dados de exemplo (4 min)**
- Mostrar a Análise sem explicar nada. «Diz em voz alta o que esta página te diz.» Depois de 30 s: «O que farias a seguir com esta informação?»
- Registar: o que procura primeiro, onde hesita, se mexe nos controlos, se roda o rato à procura de mais, as palavras que usa.

**5. Ordenação de cartões, rápida (3 min).** Cartões em papel com o nome e uma frase, sem números. Pedir para os pôr em 4 montes: «Quero ver sempre» · «Quando peço mais» · «Raramente» · «Não me interessa».
Cartões: Disponível agora · Gasto do mês contra o habitual · O que falta receber este mês · Poupado este ano · Património total · Evolução do património · Objetivos · Quanto tempo aguentamos sem rendimentos · Categorias que subiram · Dados atualizados até… · Coisas por arrumar · Vencimento de cada pessoa · IRS · IBAN das contas · Próximos pagamentos previstos (*não existe; serve para testar procura*).

**6. Fecho (1 min).** «Há alguma coisa que eu devia ter perguntado?»

### 4.3 Protocolo de tarefas cronometradas (maqueta do designer, no PC)
**Montagem:** o PC onde o ecrã vai ficar (ou um portátil de 1280 × 800, o caso mais apertado), browser em janela maximizada, `painel.html` com dados sintéticos e o brilho habitual. Ecrã desligado ou tapado entre tarefas.

**A. Olhar (O1 a O7).** O participante fica **de pé a 1,5 m** (O1 a O4) e depois **sentado** (O5, O6). O condutor faz a pergunta, mostra o ecrã e começa a contar. O participante responde em voz alta e o condutor para o tempo. Limite de 10 s, sem tocar no rato. Registar: certo, errado ou não sabe; o tempo; se se aproximou; a confiança (1 a 3).

| ID | Pergunta (neutra) | Resposta certa (da tabela da maqueta) | Critério |
|---|---|---|---|
| O1 | «Quanto dinheiro há disponível agora?» | valor do Disponível | Certo em ≤ 5 s, sem se aproximar |
| O2 | «Este mês, estão a gastar mais, menos ou o mesmo do que é costume?» | estado do ritmo do mês | Certo em ≤ 5 s |
| O3 | «Já entrou todo o dinheiro esperado este mês?» | sim / não, e quanto falta | Certo em ≤ 5 s |
| O4 | «Estes números estão atualizados até quando?» | a data dos dados | Certo em ≤ 10 s |
| O5 | «Qual dos objetivos está mais atrasado?» | o nome do objetivo | Certo em ≤ 10 s |
| O6 | «Em que gastaram mais do que o costume?» | a categoria do «Em resumo» | Certo em ≤ 10 s |
| O7 | Repetir O1 e O2 com o **tema escuro e luz baixa** e numa **janela a meio ecrã** | — | Igual ao normal |

**B. Ver mais e voltar (decisão do dono: painel lateral e página de detalhe).** Rato e teclado à escolha do participante. Cronometrar do fim da pergunta até à resposta, e depois até voltar ao ecrã principal.

| ID | Tarefa | Sucesso | Registar |
|---|---|---|---|
| D1 | «Quero saber mais sobre o gasto deste mês. Mostra-me em que categorias foi.» | Abre o painel lateral a partir do bloco do mês sem ajuda, em ≤ 15 s | Onde clicou primeiro; se percebeu que o bloco abria detalhe; se rodou o rato na página principal |
| D2 | «Agora volta ao ecrã de antes.» | Fecha o painel (Fechar, Esc ou clique fora) em ≤ 5 s, e o ecrã fica como estava | Que forma usou; se se perdeu |
| D3 | «Vê como evoluiu o património nos últimos anos.» | Chega à página de detalhe e percorre-a (aqui o scroll é permitido) | Se esperava um painel ou uma página; se encontrou a informação abaixo da dobra |
| D4 | «Volta ao ecrã principal.» | Volta com o Voltar do browser ou com a ligação da página em ≤ 5 s | Se usou o Voltar e se funcionou como esperava |
| D5 | Só teclado: «Abre o detalhe dos objetivos e fecha-o outra vez.» | Chega com o Tab, abre com Enter, fecha com Esc e o foco volta ao bloco | Paragens de Tab; se o foco se perdeu |
| D6 | Com o painel aberto: «Quanto há disponível agora?» | Responde sem fechar o painel | Se o painel tapa a informação P1 |

**C. Trabalho (sentado), cronometrado sem limite.**
| ID | Tarefa | Sucesso |
|---|---|---|
| T1 | «Muda o valor de Restauração de março.» (Despesas › Mês a mês) | Chega à célula sem procurar scroll; regista se tentou rodar a roda do rato |
| T2 | «Que categoria subiu mais este ano face ao ano passado?» | Responde a partir de Por categoria ou do seu detalhe |
| T3 | «Mostra-me o movimento do extrato que ainda falta confirmar.» | Encontra o filtro ou a página certa |
| T4 | «Quantos meses aguentam sem rendimentos?» | Vai a Planear › Autonomia |
| T5 | «Vai ver as despesas do mês passado.» | Chega lá sem ajuda |

**Critérios de decisão (n pequeno: reportar contagens, não percentagens):**
- Um bloco P1 só se aceita se **todas** as pessoas responderem certo dentro do tempo. Um falhanço leva a mudar o tamanho, a palavra de estado ou a posição, e a testar outra vez.
- Painel e página de detalhe: D1 a D4 sem ajuda por todas as pessoas. Se alguém não percebe que um bloco abre detalhe, falta a pista visível (§3.3).
- Se ≥ 2 pessoas rodarem o rato numa página principal à procura de mais, a página está a esconder algo que esperavam ali: anotar o quê.

### 4.4 Modelo de notas (para o dono preencher, sem valores)
```
Sessão: ____  Data: ____  Participante: P_ (papel: ________)  Regista no livro? sim/não
Ecrã: portátil / monitor ___"   Resolução: ______   Janela: maximizada / meio ecrã   Tema: claro / escuro
Posição: de pé a ___ m / sentado

Entrevista
- Três coisas que quer ver sempre (palavras dele/dela, pela ordem): 1. ____ 2. ____ 3. ____
- Momentos em que olharia (sentado / de passagem): ____
- Quer só ver, ou também fazer alguma coisa no ecrã de casa? ____
- Motivos de desconfiança mencionados: ____
- Reação à Análise (o que viu primeiro / onde hesitou / rodou o rato? / palavras usadas): ____
- Ordenação de cartões: Sempre [ ] · Quando peço mais [ ] · Raramente [ ] · Não interessa [ ]
- Algo que não queria à vista (só se espontâneo): ____

Tarefas | Certo / Errado / NS | Tempo (s) | Voltar (s, só D) | Aproximou-se / rodou o rato? | Confiança 1-3 | Observação (sem valores)
O1 … O7, D1 … D6, T1 … T5 (uma linha cada)

Citações curtas (sem nomes nem valores): "____"
Surpresas: ____
```
Os valores da maqueta são sintéticos, por isso «certo» compara com a tabela de respostas da maqueta. Mesmo assim, não se escrevem números nas notas.

---

## 5. Requisitos por página (para o designer)

**P1 sempre visível na página principal · P2 no painel lateral · P3 numa página de detalhe, noutra página, ou remover.** Regra (decisão do dono): **as páginas principais não fazem scroll**. O painel lateral e a página de detalhe podem fazer.

Proposta de critério (Recomendação, a validar com D1 a D6):
- **Painel lateral:** detalhe de um bloco que se consulta e fecha, mantendo o contexto da página (categorias do mês, uma conta, um objetivo, a célula da grelha, «Por arrumar»). Não tapa os números P1.
- **Página de detalhe:** análise longa ou trabalho com várias partes, que merece endereço próprio e Voltar (evolução do património, comparação avançada de períodos, revisão do extrato, histórico por ano).
- Grelhas de trabalho (Despesas, Movimentos das contas, Vencimentos) ficam numa página principal e cabem por janela de meses e grupos recolhidos. O que não couber abre no painel.

### Barra e cabeçalho (todas as páginas)
- P1: frescura dos dados («Dados até …», «Atualizado às …»).
- P1: no ecrã de casa, cabeçalho compacto (h1 e secções na mesma linha, sem descrição).
- P2 (painel): «Por arrumar (n)» passa a um indicador que abre a lista no painel. A faixa sai de todas as páginas.
- P1: o aviso de ano em falta continua (raro e crítico).
- P3: as notas dos cartões passam a ajuda (painel), sem jargão.

### Visão geral (o ecrã de casa)
- **P1:** Disponível agora (herói), com a variação face ao mês anterior em palavras · **Este mês: gasto até hoje contra o habitual** (estado + barra de ritmo) · **Receita do mês: recebido / por receber** · Objetivos (1 a 3, com o estado em texto) · Frescura.
- **P1 condicional:** Autonomia em meses (quando existir #181/#182; até lá, a margem atual) · 1 frase «Em resumo» (o que mais mudou).
- **P2 (painel):** categorias do mês (do bloco do mês) · detalhe de um objetivo · composição do Disponível e das contas · receita do mês por pessoa e por fonte.
- **P3 (página de detalhe):** evolução do património com projeção, seletor «Projetar até» e Componentes/Empilhado · por ano.
- **P3 (noutro sítio ou remover):** Desde o início (→ Contas) · Onde está e Por conta (→ Contas).
- **Secções:** Geral · Ano (que absorve a Análise). A secção «Análise» sai.

### Visão geral › Ano (absorve Ano + Análise)
- **P1:** «Em resumo» no topo · 3 números: receita, despesas, poupança e taxa, contra o ano anterior · Receitas e despesas por mês, com o saldo acumulado sobreposto ou ao lado · até ao fim do ano (receita que falta, despesa prevista).
- **P2 (painel):** detalhe de um mês (clique numa barra).
- **P3 (página de detalhe «Comparar períodos»):** predefinições (Este mês · Ano até hoje · Últimos 12 meses), «Comparar com», mês de referência, previsão, mês a mês e acumulado: o que hoje é a Análise, para quem a quer.
- **P3 (noutro sítio):** receitas por fonte (→ Receitas), categorias (→ Despesas › Por categoria), margem de segurança (→ Planear › Autonomia).

### Despesas
- **Mês a mês. P1:** grelha com uma janela de meses que cabe no ecrã (12 a partir de cerca de 1440 px; menos em 1280, com navegação de meses), grupos que se recolhem e totais visíveis. **P2 (painel):** a célula (compras, editar, mover, copiar), como hoje. **P3:** a ajuda com `=SUM` (→ ajuda, em linguagem corrente).
- **Por categoria. P1:** categorias regulares do período contra o habitual ou o ano anterior (top N), extraordinárias num bloco à parte. **P2 (painel):** uma categoria (minigráfico de 12 meses, meses, compras). **P3 (página de detalhe):** a tabela completa com ordenação e pesquisa. **Remover:** a taxa de poupança e os números de topo duplicados.
- **Importar extrato.** É trabalho comprido: **P1** na página principal, o período, o ficheiro e o resumo do resultado (contagens por estado); **P3 página de detalhe** para a revisão da lista, os excluídos, mover para receitas e os saldos de fim de mês, com scroll. Notas com `valor+N(…)` → ajuda.

### Receitas
- **Resumo. P1:** total do ano (recebido + previsto) · por receber · barras mensais por fonte. **P2 (painel):** do bruto ao líquido · por pessoa. **P3:** receitas por ano (página de detalhe ou Ano) · outras por categoria (→ Outras receitas). **Remover:** o anel.
- **Vencimentos:** uma pessoa de cada vez (seletor) e meses em janela; o detalhe de um mês no painel. **Outras receitas · IRS:** a lista do mês ou do ano na página, o histórico completo numa página de detalhe.

### Contas (proposta: passar a ter secções)
- **Saldos. P1:** saldo de cada conta e total por tipo. **P2 (painel):** detalhe da conta: evolução, capital aplicado, **IBAN (copiar, #184)**, **titulares (#185)**.
- **Movimentos** (grelha, com janela de meses) e **Liquidações** (lista; o formulário no painel) como secções de trabalho.
- Isto muda `barra-topo.md` §1 (Contas «—»). Fundamento: 4 blocos que não cabem num ecrã (C).

### Planear
- **Objetivos. P1:** lista com o estado e o progresso. **P2 (painel):** detalhe e formulário.
- **Autonomia. P1:** meses que o dinheiro dura, contra a meta do fundo de emergência (#182 **dentro** desta secção, não numa página nova). **P2 (painel):** composição (disponível, poupança, investimento) e cenários.
- **Simular:** trabalho, com resultado e formulário no mesmo ecrã. A ligação passa a apontar para a projeção onde ela estiver.

### Definições
- P1: a lista de secções e o essencial de cada uma num ecrã. Listas longas (categorias, contas) com grupos recolhidos; editar no painel. Fora do modo olhar.

### Hipóteses abertas, a validar
| ID | Hipótese | Como validar |
|---|---|---|
| H1 | As pessoas percebem, sem ajuda, que um bloco abre detalhe, e sabem voltar (Esc, Fechar, Voltar) | D1 a D5 |
| H2 | As 3 perguntas mais importantes de longe são J1 (Disponível), J2 (ritmo do mês) e J4 (frescura) | Entrevista §4.2-3 + cartões |
| H3 | «Gasto do mês contra o habitual» percebe-se sem explicação, e a referência certa é a média regular de 12 meses proporcional ao dia | O2; perguntar «habitual comparado com quê?» |
| H4 | O mês incompleto engana sem um sinal de completude | O4 + reação a um mês com poucos registos na maqueta |
| H5 | «Disponível», «Autonomia» e «Extraordinária» são percebidos por quem não regista no livro | Pedir para explicar o termo por palavras próprias |
| H6 | O «Em resumo» em frase é mais útil do que números com deltas | Reação à Análise + O6 |
| H7 | O critério painel (consultar e fechar) contra página de detalhe (análise longa, com endereço) corresponde ao que as pessoas esperam | D1 e D3: perguntar «esperavas que abrisse aqui ao lado ou noutra página?» |
| H8 | No ecrã de casa, quem não regista só quer ver; quem regista aceita as ações de escrita em botões explícitos | Entrevista («só ver ou também fazer?») |
| H9 | A informação anual (Por ano, Receitas por ano) não faz falta no ecrã de casa | Cartões |
| H10 | A casa pergunta pelo IBAN e pelos titulares com frequência suficiente para justificar o detalhe da conta | Cartões (IBAN) + entrevista |
| H11 | De pé a 1,5–2 m, o ecrã não aguenta mais de 4 blocos P1 | O1 a O3 com 4 e com 6 blocos |
| H12 | 1280 × 800 é o mínimo de altura que interessa; 1366 × 768 também precisa de caber | Perguntar que computador fica aberto em casa |

**Conflitos com documentos aprovados (assinalados, não resolvidos):**
- (1) `barra-topo.md` §1: a Visão geral tem a secção «Análise» e Contas não tem secções. Proponho tirar a primeira e dar secções a Contas.
- (2) `barra-topo.md` §2: a barra fica fixa e as páginas longas faziam scroll por baixo; com páginas sem scroll, a regra do contorno depois de 4 px e o `scroll-padding-top` aplicam-se só às páginas de detalhe.
- (3) `ligar-pasta.md` regra [T] e a nota #188: deixam de ser relevantes para este trabalho (só PC).
- (4) O link de Simular aponta para a Análise.
