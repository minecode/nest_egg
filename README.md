# Pé-de-meia (financial tool)

Web UI sobre um livro .xlsx local (o "Balanço financeiro"). O livro é o armazenamento da app: ela lê-o e escreve nele, sem
enviar dados para a rede. Continua a ser um `.xlsx` válido que o Excel abre para ler, mas já não tem de funcionar
sozinho no Excel nem no Google Sheets, e a edição à mão não é suportada (ADR-0008). Plano completo: ver secção "Roadmap".

## Arrancar

```bash
cp .env.example .env            # opcional

# backend (http://127.0.0.1:8765)
cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m uvicorn app.main:app --port 8765 --reload

# frontend (http://localhost:5180)
cd frontend && npm install && npm run dev
```

Testes: `cd backend && .venv/bin/python -m pytest`

Os mesmos testes do motor dentro do Pyodide (WebAssembly, como no browser): `cd backend/pyodide && npm ci && ./fetch_wheels.sh && npm test`

### Com Docker (modo dev)

```bash
docker compose up --build                            # http://localhost:5180 (API em :8765)
docker compose run --rm backend python -m pytest -q  # testes dentro do contentor
docker compose down
```

O código é montado nos contentores (o backend recarrega sozinho e o frontend tem HMR). As portas só
ficam abertas em `127.0.0.1`, porque a API ainda não tem autenticação. `workspaces/` é a mesma pasta
do arranque sem Docker: não corras os dois ao mesmo tempo. Se as alterações não forem detetadas,
acrescenta `VITE_USE_POLLING: "1"` ao `environment` do frontend.

## Organização da app

Barra lateral com as páginas (em ecrãs estreitos passa para o topo); as páginas com várias partes têm
separadores por baixo do título, e cada um tem endereço próprio (ex.: `#receitas/vencimentos`).

| Página | Separadores | O que tem |
|---|---|---|
| **Visão geral** | **Geral** · **Ano** | **Geral** não depende do ano: património, **Disponível**, variação em 12 meses, desde o início, evolução do património (componentes ou empilhada), onde está, **por conta** (inclui a conta principal / Disponível), objetivos e histórico por ano. **Ano** é o ano escolhido contra o anterior, em três perguntas: como vai o ano (receitas, despesas e saldo do ano inteiro, com a previsão nos meses que faltam), o que mudou (o saldo, as categorias regulares que mais subiram e desceram nos meses fechados dos dois anos, as extraordinárias à parte) e como vamos acabar (cada mês, ou o saldo acumulado contra o ano anterior). Um mês ou uma categoria abrem um painel lateral; a comparação avançada é a página de detalhe **Comparar períodos** (`#dashboard/ano/comparar`; o antigo `#dashboard/analise` abre o Ano). O seletor de ano só aparece nas páginas que dependem do ano (Visão geral › Ano, Receitas, Despesas, Contas) |
| **Objetivos** | — | Objetivos (criar, editar, apagar) e, para o objetivo aberto, o plano até ao prazo |
| **Receitas** | **Resumo** · **Vencimentos** · **Outras receitas** | Sem scroll. Só vencimentos líquidos: o IRS e os vencimentos brutos saíram da app (ADR-0009). **Resumo**: as receitas do ano (recebido, por receber e previsto), o que está por receber, a média por mês contra o ano anterior e as receitas de cada mês por fonte; «Por pessoa» abre um painel lateral. **Vencimentos**: uma pessoa de cada vez, com o líquido e o estado; um mês abre o painel com o líquido, os outros valores do recibo e o estado, que ali se muda. **Outras receitas**: a lista por mês (o mais recente primeiro) e o total por categoria, que filtra a lista; uma receita abre o painel para a editar, mudar de mês ou apagar. O antigo `#receitas/irs` abre o Resumo |
| **Despesas** | **Mês a mês** · **Por categoria** | Sem scroll, como a Visão geral. **Mês a mês**: «Um mês» mostra cada categoria contra a despesa prevista do mês (a média dos 12 meses anteriores), o total e as maiores despesas; «Ano inteiro» é a grelha categorias × meses (os meses que cabem, ‹ › para os outros). Uma linha ou uma célula abrem um painel lateral com as despesas (editar, copiar, apagar, adicionar). **Por categoria**: as categorias regulares que mais mudaram (este mês contra o previsto, ou o ano até hoje contra o mesmo período do ano anterior), as regulares do ano e as extraordinárias; **Ver todas** abre a página de detalhe **Todas as categorias** (`#despesas/analise/categorias`), com pesquisa, ordenação, peso, o ano anterior e a linha mês a mês. O «Importar extrato» fica na barra de topo |
| **Contas** | — | Saldos, evolução de cada conta, totais mês a mês, movimentos entre contas e rendimentos |
| **Importar extrato** | — | Ler o PDF do banco e lançar o que falta (antes era um diálogo) |
| **Definições** | Categorias · Contas e poupança · Pessoas · Projeção · Aparência | Em Projeção: até que ano projetar e os pressupostos depois da folha. Em Aparência: tema e cores |

**Tema**: claro, escuro ou igual ao sistema. Muda-se no fundo da barra lateral ou em
Definições → Aparência e fica guardado no browser. As cores dos gráficos têm uma versão para cada tema.

## Workspaces

Cada workspace é um ficheiro .xlsx com o template do "Balanço financeiro" (Sumário, `Receitas AA`,
`Despesas AA`). Criam-se em **Workspaces → Novo workspace** (nome + upload do ficheiro, validado contra o
template). No primeiro arranque é criado o workspace "Principal" a partir de uma **cópia** de `data/data.xlsx`.

- Ficam em `workspaces/<id>/data.xlsx` (fora do git); cada escrita guarda antes uma cópia em
  `workspaces/<id>/backups/` (últimas 20) — o botão **Desfazer** repõe a última.
- **Descarregar** devolve o ficheiro atualizado (abre no Excel para leres os dados);
  **Substituir ficheiro** carrega uma versão nova (por ex. uma cópia de segurança).
- Apagar move a pasta para `workspaces/.trash/`.
- Para abrir um workspace ou o formulário diretamente: `?ws=<id>` e `?add=despesa|salario|outra|evento`.

## Escrever na folha

A app escreve no xlsx **de forma cirúrgica** (só as células alteradas; gráficos, estilos e fórmulas
ficam intactos) e depois **recalcula todas as fórmulas** com um avaliador próprio
(`backend/app/formula.py`, validado contra as 6 841 fórmulas do livro: 0 diferenças), gravando os
novos valores em cache. A app lê esses valores (o Sumário e o total de cada categoria), por isso o
recálculo é o cálculo da própria app e não um serviço ao Excel (ADR-0008). Desde a versão 2 do
formato (#230), o Sumário já não tem fórmulas exclusivas do Google Sheets: o script de migração troca-as
por fórmulas normais com o mesmo cálculo. Há uma exceção às fórmulas: a despesa prevista do mês atual e dos
que faltam, e os balanços dos meses que faltam, seguem a regra da app (`backend/app/forecast.py`, ADR-0006,
decisão 15), para que um mês que ainda não aconteceu não conte como um mês sem despesas. As fórmulas ficam nas
células, e o Excel pode mostrar outros números.

| Ação | O que muda na folha |
|---|---|
| Despesa | acrescenta um argumento ao `=SUM(...)` da categoria/mês; a nota opcional vai como `+N("nota")` (vale 0). A data opcional (#189, ADR-0006) fica no início da nota: `+N("05/12 nota")`; o ano vem do separador (±1 na viragem do ano) e as notas antigas que já começam por `dd/mm` leem-se como data. Mover para um mês fora da janela da data (mês ± 1) tira-lhe a data (`date_cleared`) |
| Editar / mover / remover despesa | reescreve o `=SUM(...)` da célula sem esse argumento (ou com o novo valor/nota); ao mover, acrescenta-o à célula de destino. Um valor simples (sem fórmula) conta como um item. Se a folha mudou entretanto, a operação é recusada |
| Copiar despesa para um mês | no detalhe da célula, **Copiar** junta o mesmo valor à mesma categoria no mês (e ano) escolhido, com ou sem o descritivo; o original fica |
| Nova categoria temporária | nova linha na secção "Despesas temporárias" |
| Vencimento líquido | escreve o "Vencimento líquido" desse mês/pessoa; é o único tipo de vencimento (ADR-0009). Num livro com linhas de bruto e IRS, gravar um mês troca a fórmula de bruto desse mês pelo valor; as células de bruto, IRS e Segurança Social ficam, sem uso |
| Valores extra no vencimento | subsídio de refeição, prémios, acertos (líquidos; negativo para descontos) ficam no fim da fórmula do "Vencimento líquido": `=…+SUM(120+N("Subsídio de refeição"),50+N("Prémio"))`. Fazem parte do líquido do mês. Editáveis no painel do recibo (Receitas › Vencimentos); os valores que já estavam escritos à mão no fim da fórmula (`…+212.4`) são lidos como extras sem descrição. Gravar um líquido num só mês mantém os extras do mês dentro dele |
| Vencimento "deste mês em diante" | o mesmo, em cada mês até ao limite escolhido (ou até ao fim do último separador de Receitas): o valor é o total do 1.º mês e, nos seguintes, os outros valores do recibo que cada mês já tenha (ex.: subsídio de férias) somam-se a ele; "Recebido" só no 1.º mês; o Sumário não é alterado |
| Recebido / por receber | separador Receitas (vencimentos): clicar no estado escreve `y`/`n` em "Recebido (s/n)", em qualquer mês. Meses futuros contam **sempre** para a projeção; `n` só tira o vencimento às contas no mês atual (ou passados). Para a folha fazer o mesmo, o Total de cada "Receitas AA" passa (na 1.ª alteração) de `IF(B9="n",0,B7)` para `IF(AND(B9="n",DATE(ano,mês,1)<=TODAY()),0,B7)`. "Editar" abre o vencimento desse mês (só esse mês ou daí em diante) |
| Categorias (Definições) | renomear uma categoria/grupo regular muda o nome em todos os anos que a têm (pelo "Template despesas", ou no próprio separador quando o nome está escrito lá); adicionar insere uma linha no template e em cada "Despesas AA" que tenha o grupo, no sítio desse ano. Cada ano é lido pelas suas próprias linhas, por isso podem ter categorias diferentes: as Definições mostram «só em 2025» nas que não são de todos. Totais e fórmulas do Sumário acompanham, para a app ler os valores certos; os gráficos do ficheiro também se deslocam. Categorias temporárias: por ano |
| Importar extrato | as despesas entram como `valor+N("dd/mm descrição")` e os créditos nas "Outras receitas" do mês, todos num só passo (um só "Desfazer"). Uma despesa sem categoria fica na categoria extraordinária «Sem categoria» desse ano, criada nesse mesmo passo se ainda não existir. O que for de outra conta entra em `Movimentos contas` e um vencimento na linha «Vencimento líquido» do mês, com «Recebido» |
| Outra receita | acrescenta ao `=SUM(...)` de "Outras receitas" do mês, com categoria e descrição na nota: `40+N("[Vendas] OLX bicicleta")`, e a data opcional depois da categoria: `40+N("[Vendas] 03/12 OLX bicicleta")`. No separador **Receitas** cada valor dessa linha pode ser editado (valor, categoria, descrição, mês) ou removido; valores antigos sem nota aparecem como "Sem categoria" |
| Evento | coluna "Eventos" do Sumário (aparece nos gráficos) |
| Objetivo | separador `Objetivos` (criado se não existir): Nome, Valor, Data (AAAA, AAAA-MM ou AAAA-MM-DD), Métrica, Nota, Criado em. Objetivos sem "Criado em" assumem o mês atual |
| Pessoas (Definições) | renomear muda os cabeçalhos "Salário base (X)"/"Idade (X)" do Sumário; adicionar insere uma coluna no fim de cada mês em todos os "Receitas AA" e no "Template receitas" (só nas linhas do recibo, até ao Total; o que está por baixo não mexe), vazia exceto "Recebido", e o Total refeito; remover apaga essa coluna e limpa os cabeçalhos do Sumário (as colunas do Sumário ficam, sem uso). Uma pessoa nova não tem coluna "Idade" |
| Contas (sempre ativas, ADR-0007) | todo o livro tem `Tipos de conta` (Tipo, Agrega em, Nota), `Contas` (Conta, Tipo, Saldo inicial, Ativa, Nota, Agrega em = fórmula) e `Movimentos contas` (Ano, Mês, Conta, Agrega em, Reforço, Rendimento, Nota). As colunas do Sumário são `SUMIFS` sobre `Movimentos contas` por tipo ("Agrega em": Investimento, Poupança ou Outras contas); Configurações B2/C2 somam os saldos iniciais das contas; "Outras contas"/"Reforço outras contas" entram no Total e saem do Disponível. Um livro antigo ganha-as com o script de migração (abaixo), nunca na app |
| Contas: movimentos e rendimentos (#334, [ADR-0012](docs/adr/0012-movimentos-entre-contas.md)) | página **Contas**: no topo, o saldo de cada conta hoje (inicial + entradas − saídas + rendimentos). «Mês a mês» mostra os totais do ano, só para ler; escolher um mês ou uma conta mostra os movimentos na lista. Cada **movimento** tem «De», «Para», mês, valor e nota, e cada **rendimento** tem conta, mês, valor (pode ser negativo) e nota. Cada um fica em linhas próprias de `Movimentos contas`, nunca somado aos do mesmo mês. «Repetir nos meses seguintes» grava um por mês, até ao mês escolhido, num só passo. Editar ou apagar confirma primeiro que a linha ainda tem o que o ecrã mostrava (`conflict`) |
| Saldo inicial da conta principal (Contas e Definições › Contas; #311) | é o Disponível da primeira linha do Sumário; a app muda a parcela final de `Configurações` A2 (ou soma a diferença, se lá estiver um número), e todos os meses mudam o mesmo. O motor ensaia o resultado antes de gravar: se a fórmula for de outra forma, ou se um mês tiver o Disponível ou o Total escrito à mão, não escreve nada e a app diz que não dá para mudar |
| Limite do Disponível (Definições › Contas; #216) | "Configurações" A5 é o limite do Disponível: acima dele, o cartão «Disponível agora» da Visão geral avisa «Tens X € acima do limite de Y € no Disponível. Podes passar para a poupança.» A app nunca passa o dinheiro sozinha. A antiga passagem automática (B5 somado à Poupança quando o Disponível do mês anterior chegava a A5) só existe nos livros antigos, e o script de migração converte-a: as transferências antes do mês atual passam a reforços da conta de poupança, as outras deixam de existir. B5 e C5 deixam de ser usados |
| Livro antigo (ADR-0007) | a app abre só o formato atual (`template_version` em `_app`) e recusa os outros (`file_old_format` / `file_newer_format`), sem converter. Conversão, uma vez: `cd backend && .venv/bin/python -m scripts.migrate_workbook ANTIGO.xlsx --dry-run`, depois `--out NOVO.xlsx` (nunca escreve por cima; só grava se os totais mensais do Sumário ficarem iguais; o output tem só contagens). O relatório avisa, com o número de meses, quando a poupança ou o investimento do Sumário não batem com as contas: com contas, a Autonomia conta só o dinheiro das contas (#231) |
| Contas: o que cada movimento escreve | conta principal → conta: Reforço +x. Conta → conta principal: Reforço −x (o Disponível sobe), com **Liquidação** «Conta principal»; se o dinheiro **já está registado como receita**, Rendimento −x com «Receita» e a receita em **Ligado a**, para o Disponível não subir duas vezes. Conta → outra conta: duas linhas, Reforço −x e +x, ligadas uma à outra em **Ligado a**. Conta → fora das contas (gasto ou levantado diretamente): Rendimento −x com «Levantamento» (o património desce). De fora das contas → conta (#344): o inverso, Rendimento +x com «Levantamento» e «← Fora das contas» em **Ligado a** (o património sobe e o Disponível não muda). Rendimento: Rendimento ±x |
| Saldo no banco no fim do mês | só ao importar um extrato PDF (o último saldo de cada mês pode ser gravado no separador `Saldos reais`) |
| Cores (Definições → Cores) | grupos de despesa (as categorias de cada grupo herdam a cor do grupo), categorias temporárias (cada uma com a sua cor; por omissão 12 cores distintas, validadas para daltonismo), tipos de conta, contas e pessoas; ↺ volta à cor por omissão. Ficam nas definições do workspace (não no xlsx) e acompanham renomeações |

### Botão "+ Adicionar"

Depende da página: **Despesas** → despesa; **Receitas** → vencimento ou outra receita;
**Visão geral** → evento. O extrato tem página própria (**Importar extrato**).

### Objetivos

Página **Objetivos** (resumo na Visão geral). Cada objetivo pode ser editado (nome, valor, prazo,
métrica, nota — a data de criação mantém-se). O cartão mostra só o essencial: quanto há hoje, o
objetivo, o prazo e uma frase com o veredicto. A etiqueta (no caminho / atrasado / fora do caminho)
segue o **ritmo dos últimos 12 meses** (subida média mensal da métrica).

Ao abrir um objetivo: hoje, quanto falta, quanto é preciso juntar por mês até ao prazo, quanto se
está a juntar e quando se chega lá (ao ritmo atual e pela projeção da folha). O gráfico vai dos
últimos 24 meses até ao prazo (ou até se chegar lá, se for depois): o valor real, a projeção da
folha, o ritmo atual prolongado e o caminho que chega ao objetivo a tempo.

### Alertas "por nomear"
Por baixo do título da página (exceto em Definições e Importar extrato) aparece um banner com o que falta nomear ou categorizar
no ano selecionado, só nos meses já passados:
despesas sem descrição ou em «Sem categoria», outras receitas sem categoria ou sem descrição, e valores extra de vencimento sem descrição.
Cada alerta leva ao sítio onde se corrige:
- **Despesas**: as categorias com compras sem nota levam um ícone de lápis (e o nome acessível diz quantas faltam), e, vindo de «Por completar», a página abre no último mês com alguma por nomear. Quando falta a categoria, abre logo o painel de «Sem categoria», onde cada despesa se muda para a categoria certa.
- **Outras receitas**: a lista abre já filtrada por «Sem categoria» ou «Sem descrição».
- **Outros valores do recibo**: abre Receitas › Vencimentos na pessoa que os tem; os meses com valores sem descrição levam um ícone de lápis.

O ✕ esconde o banner até os números mudarem.

### Projeção para lá da folha

O Sumário só projeta até à sua última linha. Em **Definições › Projeção**, ou no seletor “Projetar até”
do gráfico do património, escolhe-se um ano até 2100. A partir do fim da folha, a app continua a projeção sozinha
e não escreve nada no ficheiro:

- os últimos 12 meses da folha repetem-se: a receita e a despesa de cada mês e os reforços de cada conta;
- a regra automática da poupança (Configurações A5/B5/C5) continua a aplicar-se;
- há pressupostos opcionais por ano: subida da receita, subida da despesa, rendimento da poupança e
  rendimento do investimento. Por omissão ficam a 0, o que continua a folha tal como está.

Os meses projetados pela app aparecem na evolução do património (depois da linha “fim da folha”), no
histórico por ano e nos objetivos. O ano escolhido fica guardado no workspace.

### Visão geral — histórico por ano

Gráfico de barras com receitas e despesas de cada ano do Sumário: a parte sólida já aconteceu, a parte
às riscas é projeção (meses futuros e, no ano corrente, o que ainda está por receber). O tooltip mostra
balanço, taxa de poupança, património no fim do ano e variação.

### Receitas

Separador com tudo o que entra (antes "Vencimentos"): gráfico por ano com o líquido de cada pessoa
e as outras receitas (às riscas o que está por receber ou é projeção), as **outras receitas por
categoria** ao longo dos anos, a lista dos valores de "Outras receitas" do ano (editar, mudar de mês,
categorizar, remover) e, por baixo, os vencimentos de cada pessoa. Uma receita que afinal era dinheiro de outra
conta ou um vencimento muda-se em «O que é» (#348): sai das receitas e fica o movimento ou o vencimento do mês, num
só passo. Dá também em «Editar», na revisão do extrato. Categorias por omissão:
Reembolsos, Reembolso IRS, Juros e dividendos, Vendas, Ofertas, Cashback, Transferências, Outros
(qualquer outra escrita na nota também conta).

### Comparar períodos (Visão geral → Ano → Comparar períodos)

Qualquer janela temporal contra o **mesmo período do ano anterior** ou o **período anterior**:
mês (MTD), trimestre (QTD), ano até hoje (YTD), últimos 3/6/12 meses, ano completo (com previsão)
e próximos 12 meses. O mês de referência escolhe-se à parte (por omissão, o atual).
- As comparações de despesas usam só as **despesas regulares**, e só categorias com valor nos dois
  períodos; as temporárias aparecem à parte, sem comparação.
- KPIs com a diferença em € e %: receita, despesa regular, média regular por mês, despesa
  temporária (sem comparação), poupança (com a taxa) e variação do património.
- "Em resumo": despesa regular, as categorias regulares que mais subiram/desceram, a receita e a taxa.
- Mês a mês (despesa regular, despesa total, receita, poupança) com a linha do período de comparação.
- Acumulado no ano contra os dois anos anteriores, com o fim do ano previsto.
- Futuro: o que falta até dezembro, os próximos 12 meses contra os últimos 12, o património
  daqui a um ano e quantos meses de despesa o disponível + poupança cobrem.
- Despesas regulares por categoria (ordenável, com pesquisa, peso e a linha dos últimos 12 meses) e
  receitas por fonte (pessoas e categorias de "Outras receitas").

**Previsão**: até ao mês atual conta o que foi registado/recebido; com "Incluir previsão", o mês
atual conta a receita esperada e pelo menos a despesa média, e os meses futuros a receita
prevista e a despesa projetada pelo Sumário (que usa a média quando ainda não há despesas). A
parte da previsão sem categoria aparece numa linha própria. Dados: `GET /api/w/{id}/analytics`.

### Importar extrato (PDF)

Em **Importar extrato** (na barra de topo): carrega o PDF (com palavra-passe se tiver) e indica a conta e o período.
A conta é a **Conta principal**, se não escolheres outra (ver «Extrato de outra conta», abaixo).
O período é sempre o do utilizador, nunca lido do documento (decisão de 2026-12-16): num extrato **mensal**
(ano + mês) só entram os movimentos com data nesse mês (o mês pode ser mudado linha a linha na revisão);
num extrato **anual** (só o ano) só entram os desse ano, cada um no mês da sua data. Os restantes não são
registados nem comparados: voltam numa lista à parte (`excluded`, motivo `outside_period`, ou `invalid_date` para um dia que o ano escolhido não tem, como 29/02, com `date` nulo e `date_text` tal como impresso). Os avisos de saldo e de sinal só falam de movimentos importados. Num extrato anual em que as datas sem ano passam de dezembro para janeiro (ou o contrário), os movimentos ficam no ano escolhido e os do lado do fim do ano vêm marcados com `maybe_previous_year`, para os confirmares. As datas sem
ano (`dd.mm`, `12 nov`) usam o ano escolhido; as que têm ano são comparadas tal como estão. Mudar o
período é ler o PDF outra vez. O leitor é genérico:
linhas que começam por data (`dd-mm-aaaa`, `dd/mm/aaaa`, `dd.mm`, `aaaa-mm-dd`, `12 nov`), valores
em formato PT, EN ou suíço (`1'234.50`); o sinal vem das colunas Débito/Crédito, da variação do saldo ou do `-`.
O saldo impresso é comparado com a soma dos movimentos desde o saldo anterior (há bancos que só o imprimem no último
movimento do dia); se não bater, aparece um aviso. Os valores são lidos como euros, seja qual for a moeda do extrato.
Cada débito é comparado com os itens já na folha (mesmo valor; no mesmo mês, ou no mês ao lado só na viragem do mês — 7 primeiros/últimos dias — ou quando a data completa é a mesma; a
nota com o mesmo `dd/mm` dá confiança alta), um-para-um; entre valores iguais ganha o item cuja
categoria condiz com o comerciante (Hospital → Hospital/Dentista, ATM → Levantamentos). Os débitos e os créditos também
são comparados com os movimentos entre a conta principal e outra conta (`Movimentos contas`, #335): com o mesmo valor e
sentido e a nota `dd/mm …` do mesmo dia, é esse movimento (entre dois iguais no mesmo dia, o que tem o mesmo texto ou
diz o nome da conta); sem dia na nota (registado à mão em Contas), só no mesmo mês e quando o texto do banco fala de uma
transferência ou diz o nome da conta, com confiança baixa. Uma transferência que diz o nome de uma conta nunca é
explicada por uma soma de despesas. A mesma transferência pode ter outro dia no extrato da outra conta: até 3 dias de
diferença é reconhecida, com confiança baixa (#344).
Para os que faltam sugere categoria por:
regra aprendida (a categoria escolhida fica memorizada por comerciante, nas definições do workspace),
notas anteriores e palavras-chave (Continente, Galp, Via Verde, farmácia, Netflix…). O PDF não é
guardado.

A revisão é **uma só lista** (#327), com dois grupos: **Débitos** e **Créditos**. «Selecionar todos» existe para a
lista inteira e para cada grupo, e um só botão adiciona despesas e receitas (um só "Desfazer"). A categoria não é
obrigatória: o que ficar «Sem categoria» aparece em «Por completar» para categorizar depois.

Em vez de uma categoria, cada movimento pode ter (#335):
- uma **conta**: num débito, para onde foi o dinheiro; num crédito, de onde veio. Fica em Contas como um movimento entre
  a conta principal e essa conta, com o dia do extrato, e não conta como despesa nem como receita;
- num crédito, o **vencimento** de uma pessoa: o vencimento desse mês passa a ter o valor do crédito, com os outros
  valores do recibo incluídos, e fica como recebido. Dois créditos não podem ser o mesmo vencimento.

Um vencimento **por receber** é detetado e já vem escolhido: basta guardar para ficar como recebido. É o crédito com o
mesmo valor ou, se o texto do banco disser que é um vencimento («ordenado», «salário»…), com um valor até 20 % diferente,
quando só falta receber o de uma pessoa nesse mês, ou o texto diz o nome dela. Se não der para saber de quem é, a linha
pede para o escolheres. Nos primeiros 7 dias do mês, se o vencimento também puder ser o do mês anterior, vem preenchido mas
não selecionado, para confirmares o mês. Ler um extrato nunca grava nada.

Os movimentos **já registados** ficam na mesma lista, bloqueados, com o sítio onde estão e **Editar** (categoria, mês
e descrição; na viragem do ano, também o dezembro anterior ou o janeiro seguinte); um vencimento, um movimento de uma conta ou um movimento dividido por várias despesas têm uma ligação
para a página onde se editam (um movimento entre contas edita-se ali: conta, mês e descrição; só os que a app não sabe
alterar abrem Contas). Quando a comparação exata não chega, a linha diz porquê (sempre dentro do mesmo mês):
movimento dividido por 2–3 despesas (crédito auto = Carro 612,35 + 9,40), compra com a devolução descontada
(mesmo comerciante, ≤ 30 dias), devolução registada como despesa negativa, e valor próximo mas
diferente (≤ 1 € ou 3%) com botão "Corrigir" (só muda esse item). Quando a correspondência é só provável, **Não é este
movimento** desbloqueia a linha, para a registares. Por baixo da lista, as despesas do ficheiro
nesses meses que não aparecem no extrato.

**Despesas negativas que parecem receitas**: quando um crédito bate com uma despesa negativa (−X numa
categoria) e não é a devolução de uma compra no mesmo comerciante (transferência/MB Way de alguém,
reembolso do seguro, venda…), aparece um cartão no topo a sugerir passá-lo para "Outras receitas" do
mesmo mês, com categoria e descrição. A poupança do mês não muda; despesas e receitas sobem o mesmo.

Cada crédito é comparado com os vencimentos e com **cada valor** de "Outras
receitas" (mesmo valor, mês igual ou, na viragem do mês, o do lado). Os que faltam podem ser juntados às "Outras receitas"
do mês com categoria e descrição (`TRF. P/O MARIA` → `[Transferências] 10/08 Transf. de MARIA`); os
já registados sem descrição podem recebê-la; a categoria em falta escolhe-se em «Editar», que abre na sugerida. A categoria sugerida vem da regra aprendida por
ordenante (`income_rules` nas definições do workspace) ou de palavras-chave (juros, IRS, Vinted/OLX,
cashback, devolução, MB WAY/transferência). Resgates de poupança são assinalados, para escolheres a conta de onde
vieram.

**Extrato de outra conta** (#344): escolhe-se em «Conta do extrato». Cada movimento é comparado só com os movimentos e os
rendimentos dessa conta (`Movimentos contas`), nunca com as despesas nem com as receitas. O que falta fica, por omissão, com
origem ou destino **Fora das contas**: muda só o saldo dessa conta. Em vez disso, podes escolher:
- a **Conta principal** ou outra conta: um movimento entre as duas;
- num crédito, **Rendimento** (juros, por exemplo);
- num débito, uma **categoria** (opcional): é uma compra que essa conta pagou. Ficam a despesa e um movimento dessa conta para
  a Conta principal, com o mesmo dia e texto, por isso o Disponível não muda. No extrato da Conta principal, essa despesa só é
  uma correspondência provável, porque o banco dela nunca a mostra.

Um vencimento só se regista no extrato da Conta principal. O saldo do fim do mês é comparado com o da conta escolhida, e é
gravado como dela. Quando há um movimento igual, com o mesmo texto, até 3 dias antes ou depois e de um dia que este extrato
não abrange, a linha avisa em vez de decidir: pode ser a mesma transferência ou outra igual.

Se o mesmo dinheiro já estiver registado de outra forma (na outra conta como «Fora das contas», ou como despesa ou receita
sem categoria na Conta principal), a linha avisa e fica de fora do «Selecionar todos», para não contar duas vezes. **É o mesmo
movimento** junta os dois lados num só movimento.

Em «Completar com a descrição do extrato», as despesas e as outras receitas sem descrição recebem a do extrato, limpa de nº de cartão,
referências e IBAN (`03/06 PayPal Europe`, `08/06 Levantamento BTA CENTRO`), só como nota
(`valor+N("…")`) — valores e totais não mudam. As de confiança baixa ficam de fora: confirmam-se uma a uma, em "Editar". Testado com o
Millennium bcp (datas `mm.dd`, data do cabeçalho `aa/mm/dd`, milhares com espaço `1 241.60`) e com um extrato
suíço em francês (colunas `Valeur`, `Débit`, `Crédit` e `Solde`; a descrição fica sem nº de cartão, hora, telefone nem referência).
O parser está em `backend/app/statement.py`.

Separadores reconhecidos: `Receitas AA` (N colunas por mês = N pessoas; nomes vindos do Sumário),
`Despesas AA` (grupos → categorias; secção "Despesas temporárias" depois do Total), `Sumário`
(uma linha por mês, com património e projeção) e `Objetivos`.

## API

| Rota | O quê |
|---|---|
| `GET/POST /api/workspaces` | listar / criar (multipart `name`, `file`) |
| `PATCH/DELETE /api/workspaces/{id}` | renomear / apagar |
| `GET/PUT /api/workspaces/{id}/file` | descarregar / substituir o xlsx |
| `GET /api/w/{id}/meta` | anos, pessoas, separadores |
| `GET /api/w/{id}/summary/{ano}` | sumário mensal, KPIs, eventos, património |
| `GET /api/w/{id}/income/{ano}` · `expenses/{ano}` · `timeline` · `goals` | detalhe |
| `POST /api/w/{id}/expenses` · `expenses/batch` · `income/salary` · `income/other` · `events` · `goals` | escrever (`expenses`, `expenses/item`, `income/other` e `income/other/item` aceitam `date: "AAAA-MM-DD" \| null`; numa edição, sem `date` a data fica; nos itens lidos `date` vem à parte e `note`/`description` sem o prefixo; `income/salary` aceita `scope: mes\|a_partir`, `until_year`, `until_month`, `situacao`, `dependentes_deficiencia`, `conjuge_deficiencia`, `extras: [{amount, note}]`, `extras_all_months`) |
| `POST /api/w/{id}/income/extras` | substituir os valores extra (subsídios, prémios) de um mês/pessoa: `{year, month, person_index, extras: [{amount, note}]}` |
| `GET/POST /api/w/{id}/categories` · `POST categories/rename` | listar / adicionar (regular num grupo, novo grupo, temporária num ano) / renomear: `{old, new, section, year?, kind?: group\|category, group?}`. As duas escritas respondem com os `years` a que se aplicaram |
| `POST /api/w/{id}/statement/to-income` | despesas negativas → "Outras receitas" |
| `POST /api/w/{id}/income/received` | marcar recebido (`y`) / por receber (`n`) |
| `POST /api/w/{id}/expenses/item` | editar / mover / remover um item (`index` + `expected` como verificação) |
| `POST /api/w/{id}/statement` · `statement/apply` | ler e reconciliar um extrato PDF (multipart `file`, `password` opcional, `year` obrigatório, `month` 1–12 opcional: sem mês = extrato anual, `account` opcional: sem ela, a Conta principal; a resposta traz `assigned_period` `{year, month}`, `excluded` (`date`, `description`, `amount`, `reason`) e `period`, o intervalo de todas as datas lidas, e o que se pode escolher: `accounts`, `people` (por ano) e `salaries`) / guardar tudo o que se escolheu na revisão, num só passo: `items` (débitos; `category: null` = «Sem categoria»), `income.add` (novas outras receitas; aprende ordenante → categoria), `moves` (movimentos com outra conta: `account` e `amount` com o sinal do extrato; ou `kind` `main`, `outside` ou `rendimento`, só com `account` no corpo), `salaries` (`person_index`, `amount`: o total do mês, recebido) e `notes` / `income.notes` (descrição e categoria do que já estava registado). `account`, no corpo, é a conta do extrato: com ela, `items` são compras que essa conta pagou, sempre com categoria, e não há `income`, `salaries` nem `notes`. Responde `added`, `income_added`, `moves_added`, `rendimentos_added`, `salaries_updated`, `updated` e `skipped` |
| `PUT /api/w/{id}/goals/{linha}` · `POST …/goals/{linha}/delete` · `POST /api/w/{id}/undo` | alterar / apagar objetivo (`expected`: o que o ecrã mostrava, `{name, value, when, metric, note}`; se a linha já não o tiver, `conflict`) / desfazer |
| `GET/POST /api/w/{id}/people` · `POST people/rename` · `people/remove` | pessoas |
| `GET /api/w/{id}/accounts` | tipos, contas, movimentos, saldos mensais por conta e da conta principal, e o saldo inicial desta (`main_opening`: `value`, `year`, `month`, `editable`) |
| `PUT /api/w/{id}/accounts/main` | alterar o saldo inicial da conta principal (`value`, `null` = 0) |
| `POST/PUT /api/w/{id}/accounts` · `POST accounts/delete` · idem `accounts/types` | contas e tipos de conta |
| `POST /api/w/{id}/accounts/movements` · `PUT …/movements/{linha}` · `POST …/movements/{linha}/delete` | movimento (`source` → `target`, cada um `{kind: main, account ou outside, name}`) ou rendimento (só `target`): adicionar (`until_month` repete-o nos meses seguintes) / editar / apagar; `expected` é o que o ecrã mostrava |
| `GET/PUT /api/w/{id}/projection` | projeção para lá da folha: ano final e pressupostos (guardado no workspace) |
| `GET/PUT /api/w/{id}/savings-rule` | limite do Disponível: ler (`configurable`, `limit`) / alterar (`limit`, `null` tira o aviso) |
| `GET /api/w/{id}/income-history` | todos os anos: líquido por pessoa (recebido / por receber), outras receitas por categoria e cada valor de "Outras receitas" |
| `POST /api/w/{id}/income/other` · `income/other/item` · `income/other/convert` | juntar outra receita (`category`, `note`) / editar, mover (`to_year`, `to_month`) ou apagar um valor (`index`, `expected`) / mudá-lo para um movimento com `account` ou para o vencimento de `person_index` (um dos dois; `amount`, `note`, `date`, `to_year` e `to_month` como na edição) |
| `GET/POST /api/w/{id}/reconciliation` | saldo real vs folha por conta e mês / gravar saldos reais (`real: null` apaga) |
| `PUT /api/w/{id}/colors` | `{kind: people\|accounts\|types\|groups\|categories\|temporary, name, color: "#rrggbb"\|null}` |

## Roadmap

1. ✅ Dashboard sobre o formato atual.
2. ✅ Workspaces, escrita no xlsx (despesas, vencimentos, outras receitas, eventos, objetivos), desfazer.
   ✅ Editar/mover/remover despesas; vencimento num mês ou "deste mês em diante"; importação de extratos PDF com reconciliação.
3. Migração para separadores em formato tabela (`Movimentos`, `Vencimentos`, `Pessoas`, `Categorias`, `TabelaIRS`) com nota opcional por valor; vistas antigas regeneradas por fórmula; formulário de novas receitas/despesas.
4. Previsto vs realizado, orçamentos, comparação anual.
5. Extratos: afinar o parser para outros bancos e CSV.
