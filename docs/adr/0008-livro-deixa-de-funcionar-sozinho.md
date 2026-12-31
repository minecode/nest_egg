# ADR-0008 — O livro deixa de ter de funcionar sozinho no Excel e no Google Sheets

**Estado:** Aceite (2026-12-20), com as recomendações (a) a (d). Issue #226. Substitui a regra «o livro tem de continuar a funcionar sozinho no Excel e no Google Sheets» (primeira linha do `CLAUDE.md` da raiz) e muda parte das razões da ADR-0006 e da ADR-0007. A primeira simplificação é a #225 (só vencimento líquido, ADR-0009).

> **Decisões do dono (2026-12-20)**: prevalecem sobre o resto deste documento.
> 1. Regra geral: o `.xlsx` deixa de ter de funcionar sozinho no Excel ou no Google Sheets. Continua a guardar os dados na pasta do utilizador, mas as fórmulas, a disposição e os valores em cache só têm de servir a app.
> 2. Só vencimento líquido: o IRS e os vencimentos brutos saem da app (#225).

Neste documento, **Confirmado** quer dizer visto no código; **Hipótese** quer dizer plausível mas não verificado.

## Contexto
A regra «funciona sozinho» moldou o motor desde o início: escrita cirúrgica, recálculo completo depois de cada escrita, fórmulas do Google Sheets mantidas, categorias inseridas «como uma linha», `valor+N("nota")`, nomes de folhas e rótulos intocáveis. Antes de a largar, é preciso separar o que serve só o Excel do que a própria app usa. A investigação mostra que **quase tudo o que parecia servir o Excel serve, na verdade, a app**.

### 1. A app lê os valores que o avaliador calcula (Confirmado)
- O motor lê os números calculados a partir dos **valores em cache** do ficheiro (`workbook_cache.workbook_grids`, grelha `values`), não das fórmulas.
- Do Sumário vêm: Poupança, Investimento, Disponível, Outras contas, Total, Total (previsto), Lucro total, Balanço e Despesa total prevista. Usam-nos `repository.build_summary` (campo `sheet` e `net_worth`), `repository.timeline`, `analytics.py` e, por eles, a Autonomia, a vista de crise, o fundo de emergência e o património (ADR-0006, decisões 5, 8 e 13).
- As colunas Poupança e Investimento do Sumário são `SUMIFS` sobre «Movimentos contas» (`accounts.py`). O Disponível depende do mês anterior, por isso o modelo de património do Sumário está todo em fórmulas.
- O montante de cada categoria de despesa é o valor em cache da célula `=SUM(…)` (`legacy_reader.read_expense_tab`); os itens vêm da fórmula.
- O valor em cache só fica certo porque `workbook_ops._save` corre `WorkbookCalc.recalc` (`formula.py` + `workbook_calc.py`) depois de cada escrita e grava os resultados.

**Consequência:** o avaliador e o recálculo depois de escrever são o **motor de cálculo da app**. Tirá-los obrigaria a calcular o Sumário inteiro em Python.

### 2. O Excel não precisa dos valores em cache da app
- Cada gravação marca o livro com `fullCalcOnLoad="1"` (`XlsxDoc.request_full_recalc`). (Confirmado)
- Com essa marca, o Excel recalcula tudo ao abrir. O Google Sheets também recalcula as fórmulas ao importar. (Hipótese forte: é o comportamento documentado, mas não foi testado aqui.) O LibreOffice pode depender da opção «Recalcular ao carregar» de cada utilizador. (Hipótese)
- Assim, «o Excel mostra valores desatualizados» nunca foi o problema. Os valores em cache servem a app e os programas que mostram o ficheiro sem calcular, como as pré-visualizações do sistema e dos telemóveis (Hipótese).

### 3. As fórmulas exclusivas do Google Sheets
- No Sumário do livro real, as colunas «receita do mês», «despesa do mês» e «temporárias» são exportadas como `IFERROR(__xludf.DUMMYFUNCTION("…"), <valor>)`. (Confirmado)
- `workbook_calc.dummy` resolve-as pelo significado, e `structure.py` desloca os números de linha dentro do texto quando se insere uma categoria. (Confirmado)
- Nenhum teste nem o livro sintético têm estas fórmulas: o caminho só corre no livro do dono. (Confirmado)
- No Excel, a função desconhecida dá erro e o `IFERROR` devolve o `<valor>` literal da exportação do Google Sheets, que a app nunca atualiza. (Confirmado que a app não reescreve o literal. Hipótese que o Excel mostre esse valor antigo; falta confirmar num Excel.) Se se confirmar, essas colunas e tudo o que delas depende **já hoje** não estão certas no Excel.

### 4. Fórmulas com `TODAY()`
- O Total de cada «Receitas AA» pode ser `IF(AND(B9="n",DATE(ano,mês,1)<=TODAY()),0,B7)` (`workbook_ops`, `people.py`). (Confirmado)
- A app só recalcula ao gravar; abrir a pasta não recalcula (`worker_api.boot` só verifica o formato). (Confirmado)
- Logo, os valores em cache que dependem de `TODAY()` ficam com o dia da última gravação até à próxima escrita. O impacto previsto é pequeno: um vencimento marcado «n» no mês que acabou de começar continua a contar no Sumário. (Hipótese quanto ao impacto)

### 5. Convenções de escrita: quem depende delas
| Mecanismo | Existe para o Excel? | A app depende? |
|---|---|---|
| Escrita cirúrgica (`xlsx_writer`): só as células tocadas mudam | Sim (gráficos, estilos) | **Sim.** O openpyxl deita fora os valores em cache, que a app lê. Também é o caminho mais rápido e já está testado. |
| `_check_xml` | Sim | **Sim.** Um XML inválido também deixa o leitor da app sem ficheiro. |
| `fullCalcOnLoad` | Só o Excel | Não. Custa uma linha. |
| Recálculo completo depois de escrever | Em parte | **Sim** (ponto 1). |
| `valor+N("nota")` nas células | Sim (nota visível, soma certa) | **Sim.** É o armazenamento dos itens de despesa e das outras receitas (`parsing.formula_items`). |
| Prefixo «dd/mm» na nota (ADR-0006) | Em parte (data visível) | **Sim.** É a data do item. |
| Inserir categorias «como uma linha» (`structure.py`) | Gráficos, formatação condicional, células unidas | **Sim** para fórmulas e totais: o Total e o Sumário são intervalos sobre as linhas. **Não** para gráficos, âncoras de desenhos e formatação condicional. |
| Não mudar o nome a folhas nem rótulos | Sim | **Sim.** O leitor encontra folhas e linhas pelo nome e pelo rótulo (`normalize(...)`, `PAYSLIP_LABELS`, colunas do Sumário). |
| Fórmulas do Google Sheets no Sumário | Só o Google Sheets | Sim, enquanto estiverem no ficheiro (ponto 3). |
| Fórmula do líquido a partir do bruto, IRS e SS; colunas do IRS em cada pessoa nova (`people.py`) | Sim | Só no modo bruto, que a #225 remove. |
| Tolerância a edições à mão (valor simples conta como item, `…+212.4` lido como extra, «Outras poupanças», `cell_not_editable`) | Sim | Só para ler livros já editados à mão. |

## Decisão
1. **Regra.** O `.xlsx` na pasta do utilizador é o **armazenamento dos dados da app**. As fórmulas, a disposição e os valores em cache só têm de servir a app. A app deixa de garantir que o livro funciona como folha de cálculo no Excel ou no Google Sheets, que os gráficos continuam certos e que se pode editar à mão.

2. **O que fica, porque não depende do Excel:**
   - os dados ficam só na pasta do utilizador; nada sobe para a rede (ADR-0001, ADR-0005, `privacidade.md`);
   - uma ação do utilizador = um commit = uma gravação, uma cópia de segurança, um Desfazer (`workbook_ops.transaction`, `_commit`, `_commit_structural`);
   - cópias de segurança, redo e restauros só por `storage.py`, com substituição atómica;
   - nada de rede no motor, e o motor corre em Pyodide (ADR-0002);
   - um só formato de livro, verificado por `template_version` em `_app`, com o script de migração (ADR-0007);
   - **o avaliador de fórmulas e o recálculo completo depois de escrever**, porque a app lê os resultados (Contexto, ponto 1);
   - **a escrita cirúrgica e o `_check_xml`**, porque guardam os valores em cache que a app lê e o ficheiro válido de que a app precisa;
   - `valor+N("nota")`, o prefixo «dd/mm», a inserção de categorias como linha e os nomes de folhas e rótulos, porque são o formato que a app lê. Mudar qualquer um destes é mudar o formato: obriga a `TEMPLATE_VERSION` nova e a um passo no script de migração (ADR-0007, Consequências).

3. **O mínimo que o ficheiro continua a garantir** (questões (a) e (b), recomendação):
   - é um `.xlsx` válido, que o Excel abre sem pedir para o reparar;
   - os dados que o utilizador escreveu (itens, notas, datas, vencimentos, movimentos, contas, objetivos, eventos) estão lá e legíveis;
   - os valores em cache que a app grava são os que a app mostra;
   - não garante que os gráficos, as fórmulas do Google Sheets ou as colunas que a app não usa continuem certos.

4. **Edição à mão** (questão (c), recomendação): **lê-se como está, deteta-se, não se suporta.**
   - A deteção de «Alterado fora da app» do worker fica (`engine/worker.ts`, `external_change`).
   - O leitor mantém a tolerância que já tem, mas não ganha tolerância nova.
   - O que a app não reconhece continua a dar `file_damaged` ou `cell_not_editable`, e o caminho de saída passa a ser repor uma cópia de segurança ou resolver dentro da app, não «abre no Excel».

5. **O que pode sair.** Cada item é uma issue própria, com a sua revisão de risco. Nada muda no código com esta ADR.

| # | O quê | O que quer dizer neste código | Valor | Esforço | Risco |
|---|---|---|---|---|---|
| S1 | **#225: só vencimento líquido** ([ADR-0009](0009-so-vencimento-liquido.md)) | Sai `irs.py`, `irs_situation.py`, as rotas do IRS, o ramo bruto de `engine.set_salary` e as colunas de IRS que `people.py` escreve numa pessoa nova. A leitura continua a aceitar livros com bruto e lê só o líquido. O avaliador continua a calcular as fórmulas de líquido que já existam. Não muda o formato: `TEMPLATE_VERSION` fica 1. | Alto | M | Médio: números errados se a escrita de um mês com fórmula de bruto partir a fórmula vizinha. Precisa de um teste sobre um livro com bruto. |
| S2 (#227) | **Texto que promete o Excel** | Rever a UI e os documentos da lista da questão (d). | Médio (a promessa deixa de ser verdade) | S | Baixo |
| S3 (#228) | **Recalcular ao abrir quando o mês mudou** | Corrigir o ponto 4 do Contexto. **Feito (2026-12-21, com o arquiteto):** `workbook_cache` guarda os valores do ficheiro e, à parte, os mesmos valores recalculados em memória para o dia de hoje. Recalcula ao abrir e sempre que a data muda, só se o livro tiver `TODAY()` ou `NOW()`. Não grava, não faz cópia de segurança nem Desfazer. As leituras e as edições usam os valores de hoje. A gravação seguinte recalcula contra os valores do ficheiro, por isso o que estava desatualizado fica gravado. Rejeitado (não adiado): tirar o `TODAY()` das fórmulas. A regra do «Recebido» precisa dele, e tirá-lo obrigaria a app a reescrever fórmulas quando o mês muda, uma escrita sem ação do utilizador. Rejeitado também: uma marca em `_app` com a data do cálculo, porque seria formato novo e um restauro deixá-la-ia errada. | Médio (números certos) | S–M | Baixo. Medido no livro sintético: ~0,10 s em Pyodide (0,05 s em CPython) ao abrir ou quando a data muda, só em livros com `TODAY()`; não escreve. **Alterado na #371 (2026-12-29):** a despesa prevista do Sumário também depende do mês atual (ADR-0006, decisão 15), por isso num livro sem `TODAY()` recalcula-se só o Sumário. |
| S4 (#229) | **`cell_not_editable` resolvido na app** | Em vez de «abre o ficheiro no Excel», oferecer «Substituir pelo valor»: grava o valor atual da célula como item e perde a fórmula escrita à mão. É um commit com cópia de segurança e Desfazer. **Feito (2026-12-21):** a ação chama-se «Transformar em despesa» (copywriter), existe no painel de Despesas e grava o valor exato, sem arredondar aos cêntimos (`replace_expense_cell_with_value`). Nas Outras receitas não há painel equivalente. | Médio | S–M | Baixo: perde uma fórmula manual, que o Desfazer recupera. |
| S5 (#230) | **Tirar as fórmulas do Google Sheets** | Um passo do script de migração troca as `DUMMYFUNCTION` do Sumário por fórmulas normais equivalentes (o livro sintético já usa `SUM` sobre a secção das temporárias). Depois saem `workbook_calc.dummy`, o caso especial do `IFERROR` em `formula.py` e a deslocação em `structure.py`. Obriga a `TEMPLATE_VERSION = 2` e a voltar a correr o script no livro do dono. **Feito (2026-12-23):** o passo reconhece cada `DUMMYFUNCTION` pelo mesmo critério que o motor usava e escreve a fórmula normal (`='Receitas AA'!<col>11`, `=IF('Despesas AA'!<col><total>=0,<ref>,'Despesas AA'!<col><total>)`, `=SUM('Despesas AA'!<col><início>:<col>999)`). Uma que não reconhece passa ao valor em cache e é contada no relatório. A verificação do script compara também estas três colunas em todos os meses. Saem `workbook_calc.dummy`, o caso do `IFERROR` e a deslocação em `structure.py`. Uma `DUMMYFUNCTION` que sobre fica com o valor em cache, nunca com o literal do `IFERROR`. Juntou-se à versão 2 só esta mudança (a S3 rejeitou tirar o `TODAY()`). A primeira corrida no livro do dono falhou a verificação: os valores em cache destas fórmulas vinham de um cálculo antigo e diferiam em frações de cêntimo, que o Disponível acumulava. Agora a cópia de trabalho parte do que a app mostrava, a verificação compara os valores calculados pelo motor dos dois lados, célula a célula (sem a margem de escrita do recálculo), e as três colunas continuam a ser comparadas com os valores que o ficheiro tinha. | Médio: tira um caminho sem testes que só o livro real usa e, de caminho, acerta essas colunas no Excel | M | **Alto:** números errados no Sumário. O script já compara os totais do Sumário em todos os meses antes e depois e não escreve se falhar. Precisa de uma variante do livro antigo com `DUMMYFUNCTION` nos testes. |
| S6 (#231) | **«Outras poupanças» / «Outros investimentos»** | Esta parte existe porque o Sumário pode ter dinheiro escrito à mão que nenhuma conta tem (ADR-0007, Consequências; `autonomy.ts`). Sem edição à mão suportada, pode sair, depois de o dono confirmar que no livro convertido a diferença é zero. **Feito (2026-12-23):** o dono confirmou que a Autonomia do seu livro convertido não mostra nenhuma das duas linhas. Com contas, a reserva (Autonomia, vista de crise, fundo de emergência, Visão geral) é o Disponível mais o saldo das contas; saem `OTHER_PART`, a linha `other` e a nota. Decisão do dono para um livro que ainda tenha diferença: a app não a mostra nem a conta, e o script de conversão avisa com o número de meses em que a poupança ou o investimento do Sumário não batem com as contas (`migration.account_gaps`), sem falhar. | Baixo | S | Médio: se a diferença não for zero, a reserva deixa de somar o património. |
| S7 (#232) | *(não fazer agora)* **Calcular o Sumário em Python ou guardar os dados num livro-razão** | Tirar o avaliador (~750 linhas), o recálculo e as fórmulas do livro, e guardar movimentos numa tabela (ADR-0006, opção D). Seria um formato novo. | Só com uma necessidade medida (tempo de escrita em Pyodide, itens com identificador estável) | L | **Alto:** é reescrever o cálculo do património. |

6. **O que fica, mesmo sendo só para o Excel**, porque tirá-lo custa mais do que mantê-lo: `fullCalcOnLoad`; a deslocação de gráficos, desenhos, células unidas e formatação condicional em `structure.py`. Uma referência solta depois de inserir uma linha faz o Excel pedir para reparar o ficheiro, o que quebra o ponto 3. Não se escreve código novo só para isto: um gráfico novo do template não tem de acompanhar a app.

## Questões para o dono
**(a) O utilizador ainda pode abrir o ficheiro no Excel para o ler? Que valores têm de estar certos?**
Recomendação: sim, só para ler e como saída. Têm de estar certos os dados escritos pelo utilizador e os valores que a app mostra (os totais das categorias e o Sumário que a app lê). O resto (gráficos, colunas que a app não usa, as colunas do Google Sheets enquanto existirem) pode estar desatualizado.
Trade-off: prometer menos que isto torna «o ficheiro é teu» uma promessa fraca. Prometer mais obriga a testar o livro no Excel em cada mudança.

**(b) O ficheiro continua a ser um `.xlsx` normal, que o Excel abre sem erros?**
Recomendação: sim, como formato de exportação e de cópia de segurança. É também a saída do utilizador se deixar de usar a app («Tu tens o controlo», `privacidade.md` §3). Fica o `_check_xml`, e falta um teste que abra o livro sintético depois de cada tipo de escrita com um segundo leitor (openpyxl) e verifique que não há referências soltas.
Trade-off: prende o escritor ao formato OOXML. Custa pouco, porque o escritor já o cumpre.

**(c) O que acontece se alguém editar o ficheiro à mão?**
Recomendação: lê-se como está, deteta-se e não se suporta (Decisão 4). Recusar à partida obrigaria a guardar em `_app` uma impressão dos dados e a compará-la ao abrir. Mas o Excel regrava o XML todo ao guardar, por isso qualquer abertura com gravação bloquearia o utilizador.
Trade-off: uma edição à mão que esteja certa no formato mas errada no sentido dá números errados sem aviso. Uma fórmula escrita à mão que o avaliador não conhece fica com o último valor em cache (`WorkbookCalc` mantém-no em silêncio).

**(d) Que textos prometem compatibilidade com o Excel ou o Google Sheets e têm de mudar?**
Recomendação: mudam todos os que prometem que o livro *funciona* no Excel ou no Google Sheets, ou que mandam o utilizador editar lá. Ficam os que só falam do Excel como programa que bloqueia ou altera o ficheiro («Fecha o ficheiro no Excel e tenta outra vez», «Alterado fora da app»). Lista:
- `docs/design/privacidade.md` §3 («Tu tens o controlo… abre no Excel ou no Google Sheets»);
- `docs/design/glossario.md`: a definição de «ficheiro de dados» e a linha «Editar o ficheiro no Excel / Abrir no Excel»;
- `docs/design/mensagens.md`: as linhas de `Expenses.tsx:132`, `Workspaces.tsx:48`, `workbook_ops.py:180…` (`file_damaged`), `workbook_ops.py:208` (`cell_not_editable`) e os textos de `file_damaged` e `cell_not_editable` do catálogo §3;
- `README.md`: a primeira linha, «Descarregar… abrir no Excel ou importar no Google Sheets», «Escrever na folha» (a razão do recálculo e as fórmulas do Google Sheets) e a linha «Categorias»;
- `frontend/src/Settings.tsx:80` («como "Inserir linha" no Excel: totais, gráficos e Sumário acompanham»);
- `frontend/src/Workspaces.tsx:62` («descarrega-o para o abrires no Excel ou importares no Google Sheets»);
- `frontend/src/Expenses.tsx:309` («abre o ficheiro no Excel ou no Google Sheets»);
- comentários que dão a razão antiga: `frontend/src/autonomy.ts:107-109`, `backend/app/workbook_ops.py:6-8` e `backend/app/formula.py:3-6`. Os dois últimos devem passar a dizer que o recálculo serve a app.

## Ordem dos trabalhos seguintes
1. **Aceitar esta ADR e alinhar os documentos** (`CLAUDE.md` da raiz e por área, ADR-0006, ADR-0007, índice). Sem código.
2. **#225 (S1)**, com a ADR-0009. Riscos: números errados num livro com bruto; livros antigos sem risco novo (o formato não muda).
3. **S2**, em paralelo com a #225: só texto e documentos. A frase de privacidade não muda.
4. **S3**: corrige um risco de números errados que já existe. Testar com «hoje» no último e no primeiro dia do mês (`test_year_rollover.py`).
5. **S4**: depende da questão (c).
6. **S5**: a única que muda o formato. Junta numa só `TEMPLATE_VERSION = 2` qualquer outra mudança de formato que esteja à espera, para o dono correr o script uma só vez. Riscos:
   - **perda de dados:** nenhuma se o script mantiver as regras da ADR-0007 (nunca escreve na entrada nem por cima de um ficheiro, só grava depois de verificar os totais);
   - **números errados:** cobertos pela comparação de totais do script e por uma variante do livro antigo com `DUMMYFUNCTION`;
   - **livros antigos:** o livro na versão 1 passa a ser recusado com `file_old_format` até o dono o converter, e as cópias de segurança da versão 1 deixam de poder ser repostas pelo Desfazer (como na ADR-0007);
   - **script de migração:** ganha o passo 1 → 2 e tem de aceitar tanto o livro antigo sem `_app` como o da versão 1.
7. **S6**, depois de o dono confirmar a diferença zero no seu livro.
8. **S7** só com uma necessidade medida e uma ADR própria.

## Consequências
- O `CLAUDE.md` da raiz deixa de dizer que o livro tem de funcionar sozinho. As invariantes da escrita ficam, mas com outra razão: a app lê o que escreve.
- **Ninguém deve tirar o avaliador nem o recálculo a pensar que só servem o Excel.** Sem eles, o património, a Autonomia e os totais das categorias ficam desatualizados na própria app.
- A ADR-0006 escolheu a opção A (data na nota) em parte pelo efeito no Excel. A decisão mantém-se, porque a app depende dela, mas um livro-razão (opção D) deixa de ter contra si a perda da convenção «escrevo `=SUM(…)` à mão».
- A ADR-0007 justificava a migração também com o livro continuar editável no Excel, e mantinha «Outras poupanças» por causa das edições à mão. O formato único e o script continuam, e «Outras poupanças» passa a candidata a sair (S6).
- A promessa ao utilizador passa a ser: «o ficheiro é teu, fica na tua pasta, abre no Excel e tem lá os teus dados», e não «funciona sem a app».
