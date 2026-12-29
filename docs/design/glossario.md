# Glossário pt-PT — Pé-de-meia (DW-1)

> Para: dono do produto e programadores do frontend. Estado: **aprovado (2026-12-15)**; alterações seguintes entram como decisões datadas no topo.
> Regra-mãe: o ecrã fala da vida da família (dinheiro, contas, vencimentos), nunca do ficheiro por dentro (separadores, células, fórmulas).
> Ver também: [voz.md](voz.md), [privacidade.md](privacidade.md), [mensagens.md](mensagens.md).

**Como ler a coluna "Ajuda"**
- **—**: o termo explica-se sozinho.
- **Dica**: tooltip curto (ícone ⓘ ou sublinhado pontilhado), uma frase.
- **Glossário**: popover com a definição e um exemplo, ligado a "O que quer dizer?" — usar a primeira vez que o termo aparece em cada página.

---


> **Decisões do dono do produto (2026-12-28, movimentos entre contas, #334, [ADR-0012](../adr/0012-movimentos-entre-contas.md))**: prevalecem sobre a §4 e sobre as decisões anteriores:
> - **Movimento** (§4): dinheiro que passa de uma conta para outra, com **«De»** e **«Para»**. Substitui, na página Contas, «reforço», «liquidação», «saída», «transferência» e «levantamento» como nomes de ações: é tudo um movimento. Os destinos «Voltou para a conta principal», «Passou para outra conta» e «Gastei-o ou levantei-o diretamente» passam a ser a escolha em «Para»: «Conta principal», o nome da conta ou **«Fora das contas»**.
> - **«Já o registei como receita»** fica, como opção de um movimento de uma conta para a conta principal.
> - **Rendimento** mantém-se à parte: não tem «De», porque o dinheiro não vem de outra conta.
> - **Textos da #334**, confirmados pelo dono: o sinal de um rendimento escolhe-se com **«Ganhou valor»** / **«Perdeu valor»**; **entradas** e **saídas** são os totais dos movimentos de uma conta num mês ou num ano. Só em totais e gráficos, nunca como nome de uma ação.
> - **«Repetir nos meses seguintes»**: grava o mesmo movimento ou rendimento em cada mês, até ao escolhido.
> - «Reforço» continua fora da página Contas, só nas projeções. Na importação do extrato passa a ser também um **movimento** (#335).

> **Decisão do dono do produto (2026-12-28, #348)**: uma **receita** já registada pode passar a ser um **movimento entre contas** ou o **vencimento** de uma pessoa. Deixa de ser receita: não fica nos dois sítios.

> **Decisões do dono do produto (2026-12-28, extrato de qualquer conta, #344)**:
> - **«Conta do extrato»**: a conta a que o extrato se refere, escolhida ao importar. Por omissão, «Conta principal».
> - **«Fora das contas»** passa a ser também uma origem («De»): dinheiro que entrou numa conta sem vir de outra. Não é uma receita nem um rendimento. No extrato de outra conta, é a escolha por omissão.
> - **Rendimento** é uma escolha da pessoa, nunca automática: a app só o sugere quando o texto do banco fala de juros ou dividendos.
> - Uma **despesa paga por outra conta** pode ter categoria, mas não é obrigatório.

> **Decisões do dono do produto (2026-12-28, extrato com contas e vencimentos, #335)**:
> - Na revisão do extrato, um movimento pode ser de outra conta: **«Passou para a conta»** (débito) ou **«Veio da conta»** (crédito). Nos totais diz-se **«movimento entre contas»**.
> - Um crédito pode ser o **«Vencimento de {pessoa}»**: o vencimento do mês passa a ter esse valor e fica **como recebido**. Quando a app o reconhece sozinha, diz «Vencimento detetado no extrato».

> **Decisões do dono do produto (2026-12-28, revisão do extrato, #327)**: prevalecem sobre as propostas abaixo (§6):
> - **Débito / crédito:** na revisão de um extrato os movimentos organizam-se por **«Débitos»** e **«Créditos»**, os nomes que o banco usa. Fora do extrato continua «despesa» / «receita».
> - **Uma só lista:** saem as vistas «Em falta», «Já registadas», «Diferenças», «Receitas» e «Todas». Os movimentos já registados ficam na lista, bloqueados, com «Editar».
> - **«Sem categoria»** passa a existir também nas despesas: um movimento pode ser adicionado sem categoria e categorizado depois, em «Por completar».

> **Decisão do dono do produto (2026-12-23, [ADR-0010](../adr/0010-anos-e-livro-em-branco-pelo-motor.md); textos de 2026-12-24, #195)**: o utilizador nunca prepara um ano. Saem os termos «Preparar {ano}» e «ainda não está preparado» (§1 e estados da importação). Quando o ficheiro começa depois de hoje, diz-se «Os teus dados começam em {ano}.»

> **Decisões do dono do produto (2026-12-24, assistente de início, #276, [assistente/assistente.md](assistente/assistente.md) §15–16)**: prevalecem sobre as propostas abaixo e sobre as decisões anteriores:
> - **Disponível** (§3): «O que sobra de cada mês, já descontadas as despesas e o que puseste de parte. Num ficheiro novo, começa em 0,00 €.» Sai «o que tens na conta principal»: um ficheiro novo abre o Disponível a 0,00 € e o saldo de uma «Conta à ordem» conta para o Património. Quando o motor aceitar um saldo inicial do Disponível (issue a abrir), a definição é revista. **Revista na #298 (decisão do dono, 2026-12-24):** um ficheiro novo pergunta o saldo da conta principal e o Disponível começa nele, por isso a definição volta a falar da conta principal (§3), e a de «conta principal» diz que podem ser várias, somadas (§4).
> - **Tipo de conta** (§4): os tipos que aparecem são os do ficheiro, **«Conta à ordem»**, **«Conta poupança»** e **«Investimento»**, com estes nomes em todo o lado (assistente e página Contas). Saem «conta como» e «Outra». No assistente, o tipo por omissão é «Conta poupança».
> - **Cópias de um ficheiro anterior** (§1, termo novo): as cópias que ficam em `backups/anteriores/`. Na UI diz-se «cópias de segurança de um ficheiro anterior»; a pasta é «uma pasta chamada «anteriores», dentro da pasta das cópias de segurança». «backups» continua a evitar-se, mesmo para ajudar a encontrar a pasta no computador: «anteriores» é o nome que se procura e já está em português.
> - **Nome da casa**: aparece no indicador da pasta, na barra de topo (o nome da pasta fica no popover). Sem nome da casa, o indicador mostra o nome da pasta, como até aqui.

> **Decisões do dono do produto (2026-12-21, o ficheiro deixa de funcionar sozinho no Excel, #227, [ADR-0008](../adr/0008-livro-deixa-de-funcionar-sozinho.md))**: prevalecem sobre as propostas abaixo e sobre as de 2026-12-15:
> - O **ficheiro de dados** é onde a app guarda os teus dados. Abre no Excel **para ler**, mas a app já não garante que funcione como folha de cálculo no Excel ou no Google Sheets. Editá-lo à mão não é suportado.
> - Definição de «ficheiro de dados»: «O ficheiro onde ficam todos os teus números. Podes abri-lo no Excel para os consultar.»
> - A linha «Editar o ficheiro no Excel» passa a «Ver o ficheiro de dados no Excel (só para ler)», com o texto «podes abrir o ficheiro de dados no Excel para consultares os teus dados». Sai a etiqueta **Abrir no Excel**: a app não tem esse botão, e para levar o ficheiro usa-se **Descarregar ficheiro**.
> - Evitar na UI: «editar no Excel», «abrir ou importar no Google Sheets» e «funciona no Excel». O Excel só aparece como programa para ler o ficheiro ou como o programa que o bloqueou ou alterou («Fecha o ficheiro no Excel e tenta outra vez», «Alterado fora da app»).

> **Decisões do dono do produto (2026-12-20, só vencimento líquido, #225, [ADR-0009](../adr/0009-so-vencimento-liquido.md))**: prevalecem sobre as propostas abaixo e sobre as de 2026-12-15:
> - Todos os vencimentos são **líquidos**. Saem da app o IRS, o vencimento bruto e a opção «vencimento bruto ou líquido» das Definições. Os termos de IRS da §5 (bruto, IRS descontado, Segurança Social, duodécimos, situação familiar, dependentes, tabelas de IRS, diferença para a tabela, Confirmar o IRS dos recibos) deixam de aparecer na interface e ficam só como histórico.
> - Continuam em uso: **vencimento**, **líquido**, **outros valores do recibo**, **Recebido** / **Por receber** e **Este mês e os seguintes**. A categoria de outras receitas «Reembolso IRS» mantém-se.

> **Decisões do dono do produto (2026-12-19)**: prevalecem sobre as propostas abaixo:
> - **«poupança automática» deixa de existir** (#216): a app já não passa dinheiro para a poupança sozinha. O valor que a disparava chama-se **«limite do Disponível»** (Definições › Contas): acima dele, a Visão geral avisa «Tens X € acima do limite de Y € no Disponível. Podes passar para a poupança.» Nos livros antigos, a ação única chama-se **«Desligar passagem automática»** e o que ela desliga, **«passagem automática para a poupança»**.

> **Decisões do dono do produto (2026-12-18)**: prevalecem sobre as propostas abaixo:
> - **«fundo de emergência»** passa a ter entrada própria (#182, `redesign/painel/fundo-emergencia.md` §7): a reserva para imprevistos que escolhes acompanhar, com uma meta em valor ou em meses de despesa. Continua a não ser o nome da secção Autonomia.
> - **«meta»** fica para a meta do fundo de emergência, para não se confundir com os Objetivos.

> **Decisões do dono do produto (2026-12-16)** — prevalecem sobre as propostas abaixo:
> - **Saldo do mês/ano = receitas − despesas.** Em todo o lado (gráficos, tabelas, dicas) chama-se **«Saldo»**, nunca «Balanço». O «saldo» de uma conta continua a ser o dinheiro que lá está; o contexto distingue os dois.
> - O KPI **«Poupado em {ano}»** pode ficar como título de destaque.

> **Decisões do dono do produto (2026-12-15)** — prevalecem sobre as propostas abaixo:
> - Frase de privacidade com **"não são enviados"** (não "nunca").
> - Categorias temporárias passam a **"Extraordinária"** ("despesa extraordinária", "categorias extraordinárias").
> - Mantém-se **"Vencimento"** (não "Salário") no menu, nos formulários e nas mensagens.
> - As duas formas de tirar dinheiro de uma conta (valor "Posto" negativo e saída/liquidação) **juntam-se numa só** (DW-10).
> - A situação familiar de IRS inclui **"união de facto"** junto de "casado(a)".
> - Nova opção permanente nas Definições: **vencimento bruto** (com tabelas de IRS) ou **vencimento líquido** (sem cálculo de IRS; o valor do vencimento é o que cai na conta).

## 1. Pasta, ficheiro e cópias (modelo ADR-001)

Um agregado familiar = **uma pasta** no computador do utilizador. Dentro dela: o ficheiro de dados e as cópias de segurança. Os servidores do Pé-de-meia não têm cópia nenhuma. No modo limitado, sem pasta, a app deixa uma cópia neste navegador (2026-12-28, #294).

| Conceito | Usar na UI | Evitar | Definição simples | Ajuda |
|---|---|---|---|---|
| Conjunto de dados de um agregado (antes "workspace") | **pasta** (mostrar o nome do agregado: "Casa Silva") | workspace, espaço de trabalho, projeto, conta, base de dados | A pasta do teu computador onde estão os dados de uma casa. | Dica, no seletor |
| `data.xlsx` | **ficheiro de dados** | data.xlsx (no texto por omissão), livro, folha, folha de cálculo, xlsx, template, fonte de dados | O ficheiro onde ficam todos os teus números. Podes abri-lo no Excel para os consultar. | Dica |
| `backups/` e cada ficheiro lá dentro | **cópias de segurança** / **uma cópia** | backups, snapshots, versões, .trash | Cópias automáticas do ficheiro de dados, feitas antes de cada alteração, na mesma pasta. | Glossário (dizer que ficam no mesmo disco) |
| A cópia que o modo limitado deixa no navegador (2026-12-28, #294) | **uma cópia neste navegador** | cópia de segurança, cópia de recuperação, backup, rascunho, guardado, cache, sessão | O teu ficheiro de dados, como estava na última alteração, para continuares na visita seguinte. O navegador pode apagá-la sem avisar: o que conta é o ficheiro que descarregas. | — |
| `backups/anteriores/` e as cópias lá dentro (2026-12-24) | **cópias de um ficheiro anterior** / **cópias de segurança de um ficheiro anterior**; a pasta: **uma pasta chamada «anteriores», dentro da pasta das cópias de segurança** | backups, arquivo, cópias antigas, histórico | Cópias de segurança de um ficheiro que esteve nesta pasta antes. Ficam guardadas à parte e não aparecem nas cópias do ficheiro atual. | — |
| `backups/danificados/` e os ficheiros lá dentro (2026-12-28, #322) | **o ficheiro que não conseguimos ler**; a pasta: **uma pasta chamada «danificados», dentro da pasta das cópias de segurança** | ficheiro corrompido, quarentena, backups | O ficheiro de dados que não abriu, e as cópias mais recentes que também não abriram, quando uma cópia passou para o lugar dele. A app nunca os apaga nem volta a eles. | — |
| Escolher a pasta (`showDirectoryPicker`) | **Escolher pasta** / **Criar pasta nova** | ligar, montar, importar workspace, upload | — | — |
| Retirar a pasta da app | **Esquecer esta pasta** | Apagar workspace, remover, eliminar | A app deixa de a mostrar. Os ficheiros ficam onde estão. | Dica obrigatória: "Não apaga nada do teu computador." |
| Autorização do navegador para a pasta | **dar acesso à pasta** / **autorizar** | permissão FSA, handle, re-grant | O navegador pergunta se o Pé-de-meia pode abrir e guardar ficheiros nesta pasta. | — |
| Guardar alterações | **Guardar** / **guardado** | Gravar, escrever na folha, commit, persistir | — | — |
| Exportar o ficheiro (modo limitado ou para partilhar) | **Descarregar ficheiro** | Download, exportar xlsx | — | — |
| Substituir ficheiro (`PUT /file`) | *(desaparece)* — em vez disso a app deteta **alterado fora da app** | Substituir ficheiro, upload | — | — |
| Repor uma cópia | **Repor esta cópia** | restaurar backup, rollback | Volta a pôr os dados como estavam nessa altura. Antes faz-se uma cópia do estado atual. | Dica |
| Ver o ficheiro de dados no Excel (só para ler) | texto: «podes abrir o ficheiro de dados no Excel para consultares os teus dados» (sem botão) | editar no Excel, abrir no Google Sheets, importar no Google Sheets, funciona no Excel, editar a folha, mexer no xlsx | O Excel mostra os teus dados. As alterações fazem-se na app. | — |
| Modo do Safari/Firefox | **modo limitado** | modo degradado, fallback, read-write em memória | Neste navegador a app não consegue guardar na pasta. Trabalhas e no fim descarregas o ficheiro. | Glossário |
| Ano de dados (separadores `Receitas AA`/`Despesas AA`) | **ano** («Os teus dados começam em 2027.») | separador, tab, sheet, «Despesas 26», ano preparado / por preparar | — | — |
| Criar um ano novo (P0-2, ADR-0010) | *(não nomear)*: o ano aparece sozinho e é criado no primeiro registo | Preparar {ano}, criar separador, novo template | — | — |

> `separador` só pode aparecer na área **Avançado › Onde fica no ficheiro**, porque é o nome que o Excel usa ("separador Despesas 26, célula F12"). Nunca no texto por omissão.
> Para as abas de navegação da própria app, a documentação usa **secções**; na UI não precisam de nome.

## 2. A app e o serviço

| Conceito | Usar | Evitar | Definição simples | Ajuda |
|---|---|---|---|---|
| Servidores da empresa | **os servidores do Pé-de-meia** | backend, cloud, nuvem, API, SaaS | — | — |
| Motor de cálculo no navegador | *(não nomear)*; em erros: **a app** | engine, worker, Pyodide, motor | — | — |
| Navegador | **navegador** (1.ª vez: "navegador (Chrome ou Edge)") | browser | — | — |
| Conta de utilizador | **conta** (email + plano) | perfil, login, utilizador | — | — |
| Subscrição | **plano** / **subscrição** | entitlement, licença, tier | — | — |
| Sem subscrição ativa | **só leitura** | read-only, bloqueado, expirado | Podes ver e descarregar tudo, mas não alterar. | Dica |
| Versão da app | **versão** ("versão 2027.01.3") | build, release, hash | — | — |
| Recalcular | *(não dizer)* — o resultado aparece | fórmulas recalculadas, recalcular a folha, reprocessar | — | — |
| Recarregar dados | **Ler o ficheiro outra vez** | Atualizar, refresh | — | — |
| Página de planeamento | **Planear** (Objetivos · Simular · Autonomia) | Planeamento, Futuro, Metas | Objetivos, simulações e quanto tempo dura o teu dinheiro. | — |
| Meses cobertos sem receitas | **Autonomia** | runway, fundo de emergência (como nome da secção), sobrevivência | Durante quantos meses consegues pagar as despesas habituais se deixares de ter receitas. | Dica |
| Secção ainda não feita | **Em preparação** (etiqueta) | Em breve, Brevemente, Beta, Disponível a… (sem datas prometidas) | Ainda não está disponível; mostra um estado vazio honesto. | — |

## 3. Dinheiro do dia a dia

| Conceito | Usar | Evitar | Definição simples | Ajuda |
|---|---|---|---|---|
| Despesa | **despesa** | gasto (aceitável em texto corrido), movimento | — | — |
| Itens que somam uma despesa do mês (argumentos do `=SUM`) | **compras** / **cada compra** | argumentos, `=SUM(…)`, movimentos lidos da fórmula, célula | — | — |
| Nota de uma compra (`+N("nota")`) | **descrição** | nota, `+N("nota")`, comentário | — | — |
| Categoria regular | **categoria** (sem adjetivo); quando é preciso distinguir: **habitual** | Regular (aceitável), linha do template | — | — |
| Categoria temporária / "Despesas temporárias" | **extraordinária** ("despesa extraordinária", "categorias extraordinárias") — decidido 2026-12-15 | Temporária, pontual, fora do Total, secção temporária | Gastos que não se repetem, só deste ano (ex.: obras, casamento). Ficam fora das médias. | Glossário |
| Grupo de categorias | **grupo** | — | — | — |
| Reembolso (despesa negativa) | **reembolso** / **devolução** | despesa negativa, `−X` | — | Dica: "Escreve o valor com sinal menos." |
| Receita (qualquer entrada) | **receita** / **dinheiro que entrou** | rendimento | — | — |
| Outras receitas | **outras receitas** | linha "Outras receitas" da folha | Tudo o que entra além dos vencimentos (vendas, reembolsos, juros…). | — |
| Evento no gráfico | **acontecimento** | evento, coluna Eventos do Sumário | Um marco que queres ver nos gráficos (ex.: "Carro novo"). | — |
| Objetivo | **objetivo** | meta (aceitável), métrica | — | — |
| Reserva para imprevistos que a app acompanha | **fundo de emergência** | reserva, almofada, colchão | A reserva para imprevistos que escolhes acompanhar, com uma meta em valor ou em meses de despesa. O dinheiro fica onde está. | Dica |
| Métrica do objetivo | **o que queres acompanhar** (património, poupança…) | métrica | — | — |
| Previsão / projeção | **previsão** (meses futuros); **projeção** só no gráfico de longo prazo | projeção da folha, extrapolação, fim da folha | Uma estimativa feita a partir dos últimos 12 meses. | Dica |
| Fim dos dados registados (`sheet_end`) | **até onde vão os teus dados** | fim da folha, última linha do Sumário | — | — |
| Disponível | **Disponível** | "Disponível" do Sumário | O que tens na conta principal: o saldo com que começaste mais o que sobra de cada mês, já descontadas as despesas e o que puseste de parte. Se não indicaste um saldo, começou em 0,00 €. (#298) | Glossário |
| Património | **Património** | Sumário, colunas do Sumário | Tudo o que tens: conta principal + poupanças + investimentos. | Dica |
| Alertas "por nomear" | **por descrever** / **sem categoria** | sem nota, por nomear | — | — |

## 4. Contas, poupança e investimento

| Conceito | Usar | Evitar | Definição simples | Ajuda |
|---|---|---|---|---|
| Conta principal | **conta principal** | Disponível do Sumário, conta à ordem principal | A conta, ou a soma das contas, onde recebes o vencimento e de onde pagas o dia a dia. (#298) | Dica |
| Tipo de conta + "Agrega em" | **tipo**: «Conta à ordem» · «Conta poupança» · «Investimento» (os tipos do ficheiro; 2026-12-24) | Agrega em, conta como, Outra, Outras contas (como escolha), bucket, coluna do Sumário | Diz em que parte do Património entra esta conta. | Dica |
| Reforço | **reforço** (coluna "Reforço") — *decidido pelo dono, 2026-12-15* | aporte, depósito, "posto" | Dinheiro que passaste da conta principal para esta conta. | Glossário |
| Rendimento (de uma conta) | **rendimento** (coluna "Rendimento") — *decidido pelo dono, 2026-12-15* | ganhos, juros (só quando são juros), valorização | Juros, dividendos ou valorização no mês. Negativo se perdeu valor. | Glossário |
| Liquidação | **tirar dinheiro** (ação "Tirar dinheiro da conta"; registo: **saída**) | liquidação, liquidar, resgate, levantamento direto | Dinheiro que saiu desta conta. Dizes para onde foi, para os totais ficarem certos. | Glossário |
| Destino: "Receita recebida" | **Já o registei como receita** | Receita recebida | — | Dica (evita contar duas vezes) |
| Destino: "Reforço noutra conta" | **Passou para outra conta** | Reforço noutra conta, transferência (técnico) | — | — |
| Destino: "Levantamento direto" | **Gastei-o ou levantei-o diretamente** | Levantamento direto | — | — |
| Destino: "Conta principal" | **Voltou para a conta principal** | Conta principal (sozinho) | — | — |
| Ativar contas (migração) | **Acompanhar cada conta em separado** | Ativar contas, migrar, criar separadores | — | — |
| Saldo real / reconciliação | **saldo no banco** / **Confirmar com o banco** | reconciliação, saldo real, bate certo na folha | — | — |
| Limite do Disponível (antiga regra automática da poupança) | **limite do Disponível** | Configurações A5, limiar, poupança automática (2026-12-19) | Acima deste valor, avisamos-te de que podes passar o resto para a poupança. | Dica |

## 5. Vencimentos e IRS

Desde 2026-12-20 (ADR-0009) só há vencimentos líquidos: dos termos abaixo, usam-se **vencimento**, **líquido**, **outros valores do recibo**, **Recebido** e **Este mês e os seguintes**; os de IRS e de bruto ficam como histórico.

Princípio (DW-10): por omissão o utilizador indica só o **líquido**. Os termos abaixo aparecem apenas em "Calcular a partir do bruto" e na secção IRS.

| Conceito | Usar | Evitar | Definição simples | Ajuda |
|---|---|---|---|---|
| Vencimento | **vencimento** (decidido 2026-12-15; documento: **recibo de vencimento**) | salário (como título), ordenado | Em botões, títulos, menus, contagens e mensagens diz-se sempre "vencimento(s)". "Salário" só na expressão fixa **"salário ou pensão"** (situação familiar de IRS e pessoas do agregado), próxima da linguagem oficial. | — |
| Líquido | **líquido (o que recebes)** | — | O valor que chega à conta. | Dica |
| Bruto | **bruto (antes de descontos)** | vencimento base bruto | O valor do contrato, antes de IRS e Segurança Social. | Dica |
| Retenção na fonte | **IRS descontado** | retenção, retenção IRS, taxa de retenção (por omissão) | O IRS que a entidade patronal desconta todos os meses. No recibo aparece como "retenção na fonte". | Glossário |
| Taxa SS | **Segurança Social (%)** | Taxa SS, SS | — | Dica: "Normalmente 11%." |
| Duodécimos | **subsídios pagos aos bocados** → label: "Recebes os subsídios de férias e de Natal repartidos pelos meses?" | duodécimos (como label) | Os subsídios de férias e de Natal divididos pelos 12 meses, em vez de pagos de uma vez. | Glossário (mencionar que o recibo lhes chama "duodécimos") |
| Extras do recibo | **outros valores do recibo** (subsídio de refeição, prémios…) | Extras, valores extra, acertos no fim da fórmula | — | Dica |
| Situação familiar "Não casado" | **Solteiro(a), divorciado(a) ou viúvo(a)** | Não casado | — | — |
| "Casado, dois titulares" | **Casado(a) ou em união de facto — os dois têm salário ou pensão** | dois titulares, titulares | — | Glossário (termo oficial: "dois titulares") ⚠ validar com especialista fiscal |
| "Casado, único titular" | **Casado(a) ou em união de facto — só um tem salário ou pensão** | único titular | — | idem |
| Dependentes | **filhos ou outros dependentes a cargo** | dependentes (sozinho) | — | Dica |
| Deficiência ≥ 60% | **com incapacidade de 60% ou mais** | deficiência ≥ 60%, c/ deficiência | — | — |
| Tabela I–VII | *(esconder)*; em Avançado: **tabela de retenção** | Tabela III, período, fator, despacho | — | Glossário (só em Avançado) |
| Tabelas de IRS (Definições) | **Tabelas de IRS** (em Avançado) | escalões, parcela a abater (por omissão) | — | — |
| Acerto de IRS | **diferença para a tabela** | acerto, tabela + acerto | Diferença de cêntimos entre o recibo e a tabela oficial. Fica registada para os números baterem certo. | Dica |
| Verificação do IRS | **Confirmar o IRS dos recibos** | Verificação, retenção da folha vs tabela | — | — |
| Recebido (s/n) | **Recebido** / **Por receber** | y / n, (y), (n), Recebido (s/n) | — | — |
| "Deste mês em diante" | **Este mês e os seguintes** | a_partir, deste mês em diante (aceitável) | — | — |

## 6. Importar extrato

| Conceito | Usar | Evitar | Definição simples | Ajuda |
|---|---|---|---|---|
| Extrato | **extrato do banco (PDF)** | statement | — | — |
| Movimento do extrato | **movimento** | transação, linha | — | — |
| Débito / crédito | **Débitos** / **Créditos** (decisão de 2026-12-28) | saída, entrada | — | — |
| Despesa sem categoria | **Sem categoria** | por classificar | — | — |
| Em falta | **Por registar** | Em falta | — | — |
| Já registada | **Já registado** | — | — | — |
| Ano sem separador | **Ano sem categorias** | Ano sem separador, Ano ainda não preparado | — | — |
| Dividida na folha | **Dividido em várias compras** | Dividida na folha | — | — |
| Confiança alta/baixa | **Correspondência certa / provável** | confiança | — | Dica |
| Ordenante | **quem enviou** | ordenante | — | — |
| Comerciante | **loja ou entidade** | comerciante, merchant | — | — |
| Regra aprendida | **"Da próxima vez sugerimos esta categoria"** | regra, income_rules | — | — |
