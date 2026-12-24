# ADR-0010 — O motor cria os anos e gera o livro em branco

**Estado:** Aceite (2026-12-23). Decisões do dono registadas nas issues #49 (P0-2) e #48 (P0-1, sub-issue #274).

> **Decisões do dono (2026-12-23)**: prevalecem sobre o resto deste documento.
> 1. A app não mostra se um ano existe no ficheiro. O utilizador nunca prepara um ano: o motor cria-o quando é preciso.
> 2. A app mostra os anos até ao ano atual mais um horizonte, por omissão 10 anos. O horizonte é uma definição do livro.
> 3. Os anos do ficheiro depois do horizonte ficam escondidos e nunca são apagados.
> 4. O livro em branco de quem começa do zero é gerado pelo motor no browser, não é um ficheiro-modelo servido pelo SaaS. O openpyxl pode escrever esse ficheiro novo. Um livro do utilizador continua a nunca ser gravado com o openpyxl.
> 5. (2026-12-24) Ao criar o livro em branco numa pasta que já tem cópias de segurança de um ficheiro anterior, essas cópias passam para `backups/anteriores/`: nunca são apagadas, e o Desfazer e a contagem de cópias começam com o livro novo. Vale também para as versões desfeitas (`backups/redo/`): depois de um Desfazer, a versão mais recente do ficheiro anterior pode só existir aí (#276).

## Contexto
Até aqui, o motor não sabia acrescentar um ano. A 1 de janeiro, qualquer escrita no ano novo dava `year_missing` e a app pedia ao utilizador que acrescentasse os separadores do ano no Excel. Era jargão de folha e um passo manual (#195). A P0-1 (#48) também precisa de um livro novo para quem não tem ficheiro: o único código que montava um livro era o dos testes (`tests/fixture_workbook.py`), que monta o formato antigo e o converte com a migração.

A regra «nunca gravar com openpyxl» existe porque o openpyxl perde os gráficos, os valores em cache e partes do XML de um livro que já existe. Num ficheiro novo não há nada para perder.

## Decisão
1. **Anos (`app/years.py`):**
   - A lista de anos da app (`meta.years`) tem os anos do ficheiro até `ano atual + year_horizon` e, depois do último ano do ficheiro, os anos que ainda faltam até ao horizonte. `meta.hidden_years` são os anos do ficheiro depois do horizonte.
   - Ler um ano que ainda não existe nunca escreve. O ano lê-se como o criaria a primeira escrita: as categorias do último ano sem valores, e o vencimento líquido de dezembro de cada pessoa sem os extras, não recebido.
   - A primeira escrita num ano que ainda não existe cria-o dentro da mesma transação, com os anos que faltem pelo meio. É uma edição normal, não estrutural: só acrescenta folhas e linhas no fim do Sumário. Continua a ser uma ação, uma gravação, uma cópia de segurança e um Desfazer.
   - O ano novo é uma cópia do último ano do ficheiro, com as mesmas linhas e estilos:
     - nas despesas, cada categoria fica a 0 em todos os meses e as categorias extraordinárias ficam de fora;
     - nas receitas, o vencimento líquido de dezembro sem os extras, «Recebido» a «n», «Outras receitas» a 0 e o «Total» escrito para o ano novo;
     - no Sumário, doze linhas copiadas de dezembro: as referências ao Sumário descem e as referências às folhas do ano anterior passam para as do ano novo, na coluna do mesmo mês.
     
     O que pende das relações da folha copiada (gráficos, desenhos, comentários, tabelas, hiperligações) não é copiado.
   - Nunca se cria um ano antes do primeiro do ficheiro, entre dois anos do ficheiro, nem depois do horizonte: nesses casos mantém-se o `year_missing`. As operações estruturais (`_commit_structural`, por exemplo acrescentar uma categoria extraordinária) também não criam anos.
   - O horizonte é a chave `year_horizon` de `_app`: um número inteiro de 0 a 50, por omissão 10. Um valor ilegível vale o valor por omissão. Muda-se em Definições › Projeção (`PUT /api/w/{id}/year-horizon`).
2. **Livro em branco (#274):** o motor gera com o openpyxl só o esqueleto de um ficheiro novo: os modelos, o Sumário, as contas e `_app` com a `TEMPLATE_VERSION` atual. A seguir faz um `_commit` normal, com o recálculo completo e a verificação do XML. O openpyxl nunca abre nem grava um ficheiro que já exista. O livro é feito num diretório temporário fora da pasta e só entra nela no fim, sem nunca escrever por cima de um `data.xlsx`. As cópias de segurança de um ficheiro anterior vão para `backups/anteriores/`, incluindo as de `backups/redo/`, para o Refazer não o trazer de volta.

O formato não muda: a `TEMPLATE_VERSION` mantém-se e a migração não ganha nenhum passo. A chave nova de `_app` é preservada pelas versões antigas da app como qualquer chave desconhecida.

## Consequências
- **A viragem do ano deixa de bloquear o utilizador.** A ação «Preparar {ano}» não chega a existir, e a app já não pede para preparar um ano nem para acrescentar separadores (#195). O único caso normal em que o ano atual falta é um livro que começa depois de hoje: a app diz quando começam os dados e, em «Adicionar», leva ao primeiro ano com um passo, nunca sozinha (P0-12).
- **Gráficos:** os do Sumário não crescem com as linhas novas, porque os intervalos ficam como estavam. É aceitável pela ADR-0008. Os gráficos de uma folha de ano não passam para o ano novo.
- **Projeção:** com o horizonte, a lista de anos estende-se dez anos para a frente. Os anos que ainda não existem leem-se vazios, salvo o vencimento projetado. A projeção do património (`projection.until`) continua a ser uma definição separada.
- **Livro editado à mão:** se o último ano não tiver os doze meses ou o Sumário não acabar em dezembro, a criação recusa com `file_damaged` e não escreve nada.
- **Testes:**
  - `tests/test_years.py`: a lista de anos, a cópia, o Sumário, os anos pelo meio, o horizonte, uma transação e a leitura sem escrita;
  - `tests/test_year_rollover.py`: a escrita a 1 de janeiro cria o ano e um Desfazer repõe o ficheiro;
  - `tests/test_api.py`: as duas pontas da API.

## Alternativas consideradas
- **Gerar o ano novo a partir dos parâmetros ou dos modelos em vez de copiar o último ano:** perderia os estilos e as colunas próprias do utilizador no Sumário. A cópia segue o que o livro já tem.
- **Criar o ano ao ler ou ao navegar:** traria escritas escondidas, cópias de segurança sem uma ação do utilizador e conflitos com o modo só de leitura e com a demonstração. Rejeitada.
- **Montar o livro em branco no formato antigo e convertê-lo com a migração:** arrastaria para o livro novo as linhas de IRS e de bruto e a regra automática de poupança. Rejeitada pelo arquiteto.
- **Um ficheiro-modelo servido pelo SaaS (P1-5):** obrigaria a manter um ficheiro a par de cada `TEMPLATE_VERSION` e a ir à rede. Rejeitada pelo dono.
