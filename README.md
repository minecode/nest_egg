# Pé-de-meia (financial tool)

Web UI sobre um livro .xlsx local (o "Balanço financeiro", exportado do Google Sheets ou do Excel).
O livro continua a ser a fonte de verdade: a app lê-o e escreve nele, sem enviar dados para a rede. Plano completo: ver secção "Roadmap".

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
| **Visão geral** | **Geral** · **Ano** | **Geral** não depende do ano: património, **Disponível**, variação em 12 meses, desde o início, evolução do património (componentes ou empilhada), onde está, **por conta** (inclui a conta principal / Disponível), objetivos e histórico por ano. **Ano** é o ano escolhido contra o anterior, em três perguntas: como vai o ano (receitas, despesas e saldo do ano inteiro, com a previsão nos meses que faltam), o que mudou (o saldo, as categorias regulares que mais subiram e desceram nos meses fechados dos dois anos, as extraordinárias à parte) e como vamos acabar (cada mês, ou o saldo acumulado contra o ano anterior). Um mês ou uma categoria abrem um painel lateral; a comparação avançada é a página de detalhe **Comparar períodos** (`#dashboard/ano/comparar`; o antigo `#dashboard/analise` abre o Ano). O seletor de ano só aparece nas páginas que dependem do ano (Visão geral › Ano, Receitas exceto IRS, Despesas, Contas) |
| **Objetivos** | — | Objetivos (criar, editar, apagar) e, para o objetivo aberto, o plano até ao prazo |
| **Receitas** | **Resumo** · **Vencimentos** · **Outras receitas** · IRS | Sem scroll, menos o IRS. **Resumo**: as receitas do ano (recebido, por receber e previsto), o que está por receber, a média por mês contra o ano anterior e as receitas de cada mês por fonte; «Por pessoa e do bruto ao líquido» abre um painel lateral. **Vencimentos**: uma pessoa de cada vez, com bruto, IRS descontado, Segurança Social, líquido e estado; um mês abre o painel com o recibo todo, a situação de IRS, as taxas, os duodécimos, os outros valores do recibo e a diferença para a tabela, onde também se marca como recebido. **Outras receitas**: a lista por mês (o mais recente primeiro) e o total por categoria, que filtra a lista; uma receita abre o painel para a editar, mudar de mês ou apagar. **IRS**: situação familiar e verificação (ainda com scroll) |
| **Despesas** | **Mês a mês** · **Por categoria** | Sem scroll, como a Visão geral. **Mês a mês**: «Um mês» mostra cada categoria contra a despesa prevista do mês (a regra do Sumário), o total e as maiores despesas; «Ano inteiro» é a grelha categorias × meses (os meses que cabem, ‹ › para os outros). Uma linha ou uma célula abrem um painel lateral com as despesas (editar, copiar, apagar, adicionar). **Por categoria**: as categorias regulares que mais mudaram (este mês contra o previsto, ou o ano até hoje contra o mesmo período do ano anterior), as regulares do ano e as extraordinárias; **Ver todas** abre a página de detalhe **Todas as categorias** (`#despesas/analise/categorias`), com pesquisa, ordenação, peso, o ano anterior e a linha mês a mês. O «Importar extrato» fica na barra de topo |
| **Contas** | — | Saldos, evolução de cada conta, liquidações, reforços e rendimentos |
| **Importar extrato** | — | Ler o PDF do banco e lançar o que falta (antes era um diálogo) |
| **Definições** | Categorias · Contas e poupança · Pessoas · Tabelas de IRS · Projeção · Aparência | Em Projeção: até que ano projetar e os pressupostos depois da folha. Em Aparência: tema e cores |

**Tema**: claro, escuro ou igual ao sistema. Muda-se no fundo da barra lateral ou em
Definições → Aparência e fica guardado no browser. As cores dos gráficos têm uma versão para cada tema.

## Workspaces

Cada workspace é um ficheiro .xlsx com o template do "Balanço financeiro" (Sumário, `Receitas AA`,
`Despesas AA`). Criam-se em **Workspaces → Novo workspace** (nome + upload do ficheiro, validado contra o
template). No primeiro arranque é criado o workspace "Principal" a partir de uma **cópia** de `data/data.xlsx`.

- Ficam em `workspaces/<id>/data.xlsx` (fora do git); cada escrita guarda antes uma cópia em
  `workspaces/<id>/backups/` (últimas 20) — o botão **Desfazer** repõe a última.
- **Descarregar** devolve o ficheiro atualizado (para abrir no Excel ou importar no Google Sheets);
  **Substituir ficheiro** carrega uma versão nova (por ex. depois de editares no Google Sheets).
- Apagar move a pasta para `workspaces/.trash/`.
- Para abrir um workspace ou o formulário diretamente: `?ws=<id>` e `?add=despesa|salario|outra|evento`.

## Escrever na folha

A app escreve no xlsx **de forma cirúrgica** (só as células alteradas; gráficos, estilos e fórmulas
ficam intactos) e depois **recalcula todas as fórmulas** com um avaliador próprio
(`backend/app/formula.py`, validado contra as 6 841 fórmulas do livro: 0 diferenças), gravando os
novos valores em cache. Inclui as fórmulas exclusivas do Google Sheets do Sumário.

| Ação | O que muda na folha |
|---|---|
| Despesa | acrescenta um argumento ao `=SUM(...)` da categoria/mês; a nota opcional vai como `+N("nota")` (vale 0). A data opcional (#189, ADR-0006) fica no início da nota: `+N("05/12 nota")`; o ano vem do separador (±1 na viragem do ano) e as notas antigas que já começam por `dd/mm` leem-se como data. Mover para um mês fora da janela da data (mês ± 1) tira-lhe a data (`date_cleared`) |
| Editar / mover / remover despesa | reescreve o `=SUM(...)` da célula sem esse argumento (ou com o novo valor/nota); ao mover, acrescenta-o à célula de destino. Um valor simples (sem fórmula) conta como um item. Se a folha mudou entretanto, a operação é recusada |
| Copiar despesa para um mês | no detalhe da célula, **Copiar** junta o mesmo valor à mesma categoria no mês (e ano) escolhido, com ou sem o descritivo; o original fica |
| Nova categoria temporária | nova linha na secção "Despesas temporárias" |
| Vencimento líquido | escreve o "Vencimento líquido" desse mês/pessoa |
| Vencimento bruto (PT) | (modo por omissão) escreve bruto, taxa, retenção IRS, SS, duodécimos e o líquido como fórmula. Escolhe-se a **situação familiar** (não casado · casado, dois titulares · casado, único titular), dependentes (e quantos com deficiência ≥ 60%), titular com deficiência e, se casado único titular, cônjuge com deficiência; a tabela I–VII é resolvida a partir disso (ex.: casado dois titulares com dependentes → tabela I com a parcela por dependente; com deficiência → VI). Parcelas extra a abater: 84,82 € por dependente com deficiência (42,41 € por titular se casados dois titulares) e 135,71 € pelo cônjuge com deficiência |
| Valores extra no vencimento | subsídio de refeição, prémios, acertos (líquidos; negativo para descontos) ficam no fim da fórmula do "Vencimento líquido": `=…+SUM(120+N("Subsídio de refeição"),50+N("Prémio"))`. Explicam a diferença entre bruto − descontos e o líquido. Editáveis na coluna **Extras** dos vencimentos (separador Receitas) ou no formulário do vencimento; os valores que já estavam escritos à mão no fim da fórmula (`…+212.4`) são lidos como extras sem descrição. Ao recalcular a partir do bruto os extras do mês mantêm-se; "deste mês em diante" só os põe no 1.º mês (ou em todos, se pedido) |
| Vencimento "deste mês em diante" | o mesmo, em cada mês até ao limite escolhido (ou até ao fim do último separador de Receitas); IRS calculado mês a mês; "Recebido" só no 1.º mês; o Sumário não é alterado |
| Recebido / por receber | separador Receitas (vencimentos): clicar no estado escreve `y`/`n` em "Recebido (s/n)", em qualquer mês. Meses futuros contam **sempre** para a projeção; `n` só tira o vencimento às contas no mês atual (ou passados). Para a folha fazer o mesmo, o Total de cada "Receitas AA" passa (na 1.ª alteração) de `IF(B9="n",0,B7)` para `IF(AND(B9="n",DATE(ano,mês,1)<=TODAY()),0,B7)`. "Editar" abre o vencimento desse mês (só esse mês ou daí em diante) |
| Categorias (Definições) | renomear uma categoria/grupo regular muda o "Template despesas" (todos os anos); adicionar insere uma linha no template e em todos os "Despesas AA", como "Inserir linha": totais, fórmulas do Sumário (incl. as do Google Sheets) e gráficos acompanham. Categorias temporárias: por ano |
| Importar extrato | as despesas aceites entram como `valor+N("dd/mm descrição")`, todas num só passo (um só "Desfazer") |
| Outra receita | acrescenta ao `=SUM(...)` de "Outras receitas" do mês, com categoria e descrição na nota: `40+N("[Vendas] OLX bicicleta")`, e a data opcional depois da categoria: `40+N("[Vendas] 03/12 OLX bicicleta")`. No separador **Receitas** cada valor dessa linha pode ser editado (valor, categoria, descrição, mês) ou removido; valores antigos sem nota aparecem como "Sem categoria" |
| Evento | coluna "Eventos" do Sumário (aparece nos gráficos) |
| Objetivo | separador `Objetivos` (criado se não existir): Nome, Valor, Data (AAAA, AAAA-MM ou AAAA-MM-DD), Métrica, Nota, Criado em. Objetivos sem "Criado em" assumem o mês atual |
| Pessoas (Definições) | renomear muda os cabeçalhos "Salário base (X)"/"Idade (X)" do Sumário; adicionar insere uma coluna no fim de cada mês em todos os "Receitas AA" e no "Template receitas" (só nas linhas do recibo, até ao Total; a tabela de IRS por baixo não mexe), com fórmulas de taxa/retenção/SS/líquido e o Total refeito; remover apaga essa coluna e limpa os cabeçalhos do Sumário (as colunas do Sumário ficam, sem uso). Uma pessoa nova não tem coluna "Idade" |
| Contas (sempre ativas, ADR-0007) | todo o livro tem `Tipos de conta` (Tipo, Agrega em, Nota), `Contas` (Conta, Tipo, Saldo inicial, Ativa, Nota, Agrega em = fórmula) e `Movimentos contas` (Ano, Mês, Conta, Agrega em, Reforço, Rendimento, Nota). As colunas do Sumário são `SUMIFS` sobre `Movimentos contas` por tipo ("Agrega em": Investimento, Poupança ou Outras contas); Configurações B2/C2 somam os saldos iniciais das contas; "Outras contas"/"Reforço outras contas" entram no Total e saem do Disponível. Um livro antigo ganha-as com o script de migração (abaixo), nunca na app |
| Contas: reforço / rendimento | separador **Contas**: no topo o saldo de cada conta hoje (inicial + reforços + rendimentos, com totais e do ano) e um donut por tipo; por baixo a grelha por ano (conta × mês); cada célula é uma linha de `Movimentos contas`; "Gravar" escreve todas as alterações num só passo |
| Modo de vencimento (Definições › Vencimento) | **bruto** (com tabelas de IRS: situação familiar, retenção, verificação dos recibos) ou **líquido** (sem cálculo do IRS: o vencimento é o valor que cai na conta; tudo o que é IRS fica escondido). Fica na folha oculta `_app`; sem escolha, um livro com bases brutas fica em bruto e os outros em líquido. Mudar não reescreve vencimentos já gravados; no modo líquido, gravar a partir do bruto é recusado |
| Limite do Disponível (Definições › Contas; #216) | "Configurações" A5 é o limite do Disponível: acima dele, o cartão «Disponível agora» da Visão geral avisa «Tens X € acima do limite de Y € no Disponível. Podes passar para a poupança.» A app nunca passa o dinheiro sozinha. A antiga passagem automática (B5 somado à Poupança quando o Disponível do mês anterior chegava a A5) só existe nos livros antigos, e o script de migração converte-a: as transferências antes do mês atual passam a reforços da conta de poupança, as outras deixam de existir. B5 e C5 deixam de ser usados |
| Livro antigo (ADR-0007) | a app abre só o formato atual (`template_version` em `_app`) e recusa os outros (`file_old_format` / `file_newer_format`), sem converter. Conversão, uma vez: `cd backend && .venv/bin/python -m scripts.migrate_workbook ANTIGO.xlsx --dry-run`, depois `--out NOVO.xlsx` (nunca escreve por cima; só grava se os totais mensais do Sumário ficarem iguais; o output tem só contagens) |
| Liquidar valor (Contas) | cada liquidação é uma linha própria de `Movimentos contas`, com as colunas **Liquidação** (destino) e **Ligado a**; a grelha mensal nunca a junta ao reforço/rendimento do mês. Destinos: *Receita recebida* (o dinheiro entrou na conta principal e já está numa receita — Rendimento −x, para o Disponível não subir duas vezes; Ligado a = a receita), *Reforço noutra conta* (Reforço −x nesta e +x na outra; Ligado a `→ destino` / `← origem`; remover uma remove as duas), *Levantamento direto* (Rendimento −x: sai do património) e *Conta principal* (Reforço −x: o Disponível sobe). Cada liquidação pode ser editada (qualquer campo, incluindo o destino) ou removida. As fórmulas do Sumário não mudam |
| Saldo no banco no fim do mês | só ao importar um extrato PDF (o último saldo de cada mês pode ser gravado no separador `Saldos reais`) |
| Cores (Definições → Cores) | grupos de despesa (as categorias de cada grupo herdam a cor do grupo), categorias temporárias (cada uma com a sua cor; por omissão 12 cores distintas, validadas para daltonismo), tipos de conta, contas e pessoas; ↺ volta à cor por omissão. Ficam nas definições do workspace (não no xlsx) e acompanham renomeações |

Tabelas de retenção na fonte (Continente, I–VII): `backend/app/data/irs_tables.json`, organizadas em
**períodos** com data de entrada em vigor (um vencimento usa o período em vigor no dia 1 do mês):
2025 jan–jul (Despacho 236-A/2025), 2025 ago–set (tabelas I-A…VII-A do Despacho 8464-A/2025, com o
acerto retroativo), 2025 out–dez (8464-A/2025, retificado) e 2026 (Despacho 233-A/2026) e novembro de 2026
(Despacho 12523-A/2026: as tabelas de 2026 com retenção × 0,5, exceto no último escalão; em dezembro voltam as
de 2026). Um período pode ter um fator sobre a retenção, opcionalmente sem efeito no último escalão. Em **Definições → Tabelas de IRS**:
- **Editar** qualquer tabela, incluindo as oficiais: ao gravar fica uma cópia tua com o mesmo id no lugar dela
  (badge "oficial editada"); **Repor oficial** apaga a cópia.
- **+ Nova tabela**: cópia de outra, com o intervalo de meses em que se aplica (desde / até opcional) e,
  se quiseres, um fator sobre a retenção. Serve também para anos sem tabelas na app (antes de 2025).
- **Escalões**: editar limites, taxas, parcelas e parcela por dependente de cada tabela (I–VII), inserir
  ou remover escalões.
- **Aplicar aos vencimentos**: escreve a tabela nos vencimentos do intervalo. Ou mantém os valores da
  folha e regista a diferença como acerto, ou usa a tabela (a retenção muda e o líquido acompanha). Os
  meses futuros podem usar sempre a tabela.

As tabelas ficam nas definições do workspace; na folha fica o resultado de cada mês.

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
despesas sem descrição, outras receitas sem categoria ou sem descrição, e valores extra de vencimento sem descrição.
Cada alerta leva ao sítio onde se corrige:
- **Despesas**: as categorias com compras sem nota levam um ícone de lápis (e o nome acessível diz quantas faltam), e, vindo de «Por completar», a página abre no último mês com alguma por nomear.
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
categorizar, remover) e, por baixo, os vencimentos de cada pessoa. Categorias por omissão:
Reembolsos, Reembolso IRS, Juros e dividendos, Vendas, Ofertas, Cashback, Transferências, Outros
(qualquer outra escrita na nota também conta).

### Situação familiar (IRS) mês a mês

Separador `Situação IRS` da folha (criado pela app): uma linha por alteração — Ano, Mês, Pessoa,
Situação (Não casado · Casado, dois titulares · Casado, único titular), Dependentes, Dependentes c/
deficiência, Titular c/ deficiência (s/n), Cônjuge c/ deficiência (s/n), Tabela (fórmula) e Nota. Vale
desde esse mês até à alteração seguinte da mesma pessoa. Edita-se em **Receitas → Situação familiar
(IRS)**; o formulário do vencimento parte da situação em vigor nesse mês e, se a mudares, regista uma
alteração a partir desse mês. Com "deste mês em diante", cada mês usa a situação registada para ele.

**Verificação do IRS** compara a retenção de cada mês na folha com a que resulta da situação em vigor e
das tabelas desse período (a app tem tabelas desde jan 2025; antes disso a folha usa a tabela do próprio
separador, ou cria uma em Definições).

**Acerto de IRS**: quando o recibo não bate com a tabela (ex.: a tabela de "Receitas 26" tem 488,66 € de
parcela no escalão até 3 305 €, o Despacho 233-A/2026 diz 487,66 €, e o recibo retém 815 € onde a tabela dá
816 €), a retenção fica escrita na folha como **tabela + acerto**:
`=-(816+SUM(-1+N("Acerto IRS")))`. O valor (815 €) e o líquido ficam iguais; a diferença fica visível. Isto
pode fazer-se de três formas:
- em cada linha dos vencimentos: carregar na retenção, que mostra tabela + acerto = retenção e se o
  líquido muda;
- na verificação: "Registar acerto" num mês, ou de uma vez para todas as diferenças ≤ 1 €;
- em Definições → Tabelas de IRS → Aplicar aos vencimentos.

"Usar a tabela" troca a retenção pela da tabela (mais o acerto já registado); o líquido, que é uma fórmula
sobre a retenção, acompanha. Ao gravar um vencimento a partir do bruto, o acerto do mês mantém-se.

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

Em **Importar extrato** (na barra de topo): carrega o PDF (com palavra-passe se tiver) e indica o período.
O período é sempre o do utilizador, nunca lido do documento (decisão de 2026-12-16): num extrato **mensal**
(ano + mês) só entram os movimentos com data nesse mês (o mês pode ser mudado linha a linha na revisão);
num extrato **anual** (só o ano) só entram os desse ano, cada um no mês da sua data. Os restantes não são
registados nem comparados: voltam numa lista à parte (`excluded`, motivo `outside_period`, ou `invalid_date` para um dia que o ano escolhido não tem, como 29/02, com `date` nulo e `date_text` tal como impresso). Os avisos de saldo e de sinal só falam de movimentos importados. Num extrato anual em que as datas sem ano passam de dezembro para janeiro (ou o contrário), os movimentos ficam no ano escolhido e os do lado do fim do ano vêm marcados com `maybe_previous_year`, para os confirmares. As datas sem
ano (`dd.mm`, `12 nov`) usam o ano escolhido; as que têm ano são comparadas tal como estão. Mudar o
período é ler o PDF outra vez. O leitor é genérico:
linhas que começam por data (`dd-mm-aaaa`, `dd/mm/aaaa`, `dd.mm`, `aaaa-mm-dd`, `12 nov`), valores
em formato PT ou EN; o sinal vem das colunas Débito/Crédito, da variação do saldo ou do `-`.
Cada débito é comparado com os itens já na folha (mesmo valor; no mesmo mês, ou no mês ao lado só na viragem do mês — 7 primeiros/últimos dias; a
nota com o mesmo `dd/mm` dá confiança alta), um-para-um; entre valores iguais ganha o item cuja
categoria condiz com o comerciante (Hospital → Hospital/Dentista, ATM → Levantamentos). Um reforço de
conta (`Movimentos contas`) com nota `dd/mm …` do mesmo dia e valor também conta como registado.
Para os que faltam sugere categoria por:
regra aprendida (a categoria escolhida fica memorizada por comerciante, nas definições do workspace),
notas anteriores e palavras-chave (Continente, Galp, Via Verde, farmácia, Netflix…). O PDF não é
guardado.

Em **Diferenças**, o que sobra depois da comparação exata é explicado (sempre dentro do mesmo mês):
movimento dividido por 2–3 despesas (crédito auto = Carro 612,35 + 9,40), compra com a devolução descontada
(mesmo comerciante, ≤ 30 dias), devolução registada como despesa negativa, e valor próximo mas
diferente (≤ 1 € ou 3%) com botão "Corrigir" (só muda esse item). Por baixo, as despesas da folha
desses meses sem movimento no extrato.

**Despesas negativas que parecem receitas**: quando um crédito bate com uma despesa negativa (−X numa
categoria) e não é a devolução de uma compra no mesmo comerciante (transferência/MB Way de alguém,
reembolso do seguro, venda…), aparece um cartão no topo a sugerir passá-lo para "Outras receitas" do
mesmo mês, com categoria e descrição. A poupança do mês não muda; despesas e receitas sobem o mesmo.

Em **Receitas**, cada crédito é comparado com os vencimentos e com **cada valor** de "Outras
receitas" (mesmo valor, mês igual ou, na viragem do mês, o do lado). Os que faltam podem ser juntados às "Outras receitas"
do mês com categoria e descrição (`TRF. P/O MARIA` → `[Transferências] 10/08 Transf. de MARIA`); os
já registados sem categoria/descrição recebem-na. A categoria sugerida vem da regra aprendida por
ordenante (`income_rules` nas definições do workspace) ou de palavras-chave (juros, IRS, Vinted/OLX,
cashback, devolução, MB WAY/transferência). Resgates de poupança são assinalados (normalmente são um
reforço negativo da conta, não receita).

Em **Já registadas**, as despesas sem nota recebem a descrição do extrato, limpa de nº de cartão,
referências e IBAN (`03/06 PayPal Europe`, `08/06 Levantamento BTA CENTRO`), só como nota
(`valor+N("…")`) — valores e totais não mudam. Confiança baixa vem desmarcada. Testado com o
Millennium bcp (datas `mm.dd`, data do cabeçalho `aa/mm/dd`, milhares com espaço `1 241.60`).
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
| `GET/POST /api/w/{id}/categories` · `POST categories/rename` | listar / adicionar (regular num grupo, novo grupo, temporária num ano) / renomear |
| `POST /api/w/{id}/statement/to-income` | despesas negativas → "Outras receitas" |
| `POST /api/w/{id}/income/received` | marcar recebido (`y`) / por receber (`n`) |
| `POST /api/w/{id}/expenses/item` | editar / mover / remover um item (`index` + `expected` como verificação) |
| `POST /api/w/{id}/statement` · `statement/apply` · `statement/notes` | ler e reconciliar um extrato PDF (multipart `file`, `password` opcional, `year` obrigatório, `month` 1–12 opcional: sem mês = extrato anual; a resposta traz `assigned_period` `{year, month}`, `excluded` (`date`, `description`, `amount`, `reason`) e `period`, o intervalo de todas as datas lidas) / adicionar as despesas escolhidas / juntar a descrição do extrato às despesas já registadas |
| `PUT /api/w/{id}/goals/{linha}` · `DELETE /api/w/{id}/goals/{linha}` · `POST /api/w/{id}/undo` | apagar objetivo / desfazer |
| `GET /api/irs/tables?ws=` · `POST /api/irs/simulate` | períodos/tabelas (incl. os do workspace) e simulação bruto → líquido (`ws` para usar os ajustes) |
| `POST/PUT/DELETE /api/w/{id}/irs/periods[/{pid}]` | criar (cópia de um período, datas, fator) / editar (incl. escalões) / apagar um período próprio |
| `GET/POST /api/w/{id}/people` · `POST people/rename` · `people/remove` | pessoas |
| `GET /api/w/{id}/accounts` | tipos, contas, movimentos, saldos mensais por conta e da conta principal |
| `POST/PUT /api/w/{id}/accounts` · `POST accounts/delete` · idem `accounts/types` | contas e tipos de conta |
| `POST /api/w/{id}/accounts/movements` · `movements/batch` | reforço / rendimento de uma conta num mês |
| `POST /api/w/{id}/accounts/liquidations` · `PUT`/`DELETE …/liquidations/{linha}` | liquidar valor (`kind`: principal, receita, transferencia, levantamento; `target`, `link`, `note`) / editar / remover |
| `GET/PUT /api/w/{id}/projection` | projeção para lá da folha: ano final e pressupostos (guardado no workspace) |
| `GET/PUT /api/w/{id}/savings-rule` | limite do Disponível: ler (`configurable`, `limit`) / alterar (`limit`, `null` tira o aviso) |
| `GET /api/w/{id}/income-history` | todos os anos: líquido por pessoa (recebido / por receber), outras receitas por categoria e cada valor de "Outras receitas" |
| `POST /api/w/{id}/income/other` · `income/other/item` | juntar outra receita (`category`, `note`) / editar, mover (`to_year`, `to_month`) ou apagar um valor (`index`, `expected`) |
| `POST /api/w/{id}/statement/income` | créditos do extrato: `add` (novas outras receitas) e `notes` (categoria/descrição de valores existentes); aprende ordenante → categoria |
| `GET/PUT /api/w/{id}/irs/situation` | situação IRS por pessoa ao longo do tempo (separador `Situação IRS`; PUT substitui a lista) |
| `GET /api/w/{id}/irs/check` · `POST /api/w/{id}/irs/recalc` | retenção da folha vs a da tabela em vigor, por mês (com o acerto registado) / escrever tabela + acerto (`mode`: `acerto` mantém o valor, `tabela` usa a tabela; `acerto` por item para um valor manual) |
| `GET/POST /api/w/{id}/reconciliation` | saldo real vs folha por conta e mês / gravar saldos reais (`real: null` apaga) |
| `PUT /api/w/{id}/colors` | `{kind: people\|accounts\|types\|groups\|categories\|temporary, name, color: "#rrggbb"\|null}` |

## Roadmap

1. ✅ Dashboard sobre o formato atual.
2. ✅ Workspaces, escrita no xlsx (despesas, vencimentos líquido/bruto com IRS, outras receitas, eventos, objetivos), desfazer.
   ✅ Editar/mover/remover despesas; vencimento num mês ou "deste mês em diante"; importação de extratos PDF com reconciliação.
3. Migração para separadores em formato tabela (`Movimentos`, `Vencimentos`, `Pessoas`, `Categorias`, `TabelaIRS`) com nota opcional por valor; vistas antigas regeneradas por fórmula; formulário de novas receitas/despesas.
4. Previsto vs realizado, orçamentos, comparação anual, simulador de IRS.
5. Extratos: afinar o parser para outros bancos e CSV.
