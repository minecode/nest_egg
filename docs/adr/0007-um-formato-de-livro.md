# ADR-0007 — Um só formato de livro; os livros antigos passam por um script de migração

**Estado:** Aceite (2026-12-19). Issue #212 (P0-8: versão do template). Substitui, para os livros antigos, o desenho «Ativar contas» em 3 passos (arquivado em `docs/design/redesign/contas/ativar-contas.md`) e a ideia de «converter ao abrir pela primeira vez».

> **Decisões do dono (2026-12-19)**: prevalecem sobre o resto deste documento.
> 1. As contas estão sempre ativas. Todo o livro tem «Tipos de conta», «Contas» e «Movimentos contas».
> 2. Só existem dois livros antigos, ambos do dono, e um deles já está na app. A app suporta **um só formato de livro**.
> 3. Os livros antigos são convertidos **uma vez, por um script** corrido pelo dono, com cópia de segurança. A compatibilidade com formatos antigos dentro da app acaba.
> 4. O livro que já está na app também passa pelo script. Não fica com uma exceção silenciosa: sem a versão, a app recusa-o como os outros.

## Contexto
- O livro é a fonte de verdade (desde a ADR-0008, já não tem de funcionar sozinho no Excel). Até aqui, a app aceitava vários formatos: livros sem a folha `_app`, sem as folhas das contas (`POST /accounts/enable` criava-as, com nomes de contas fixos no código) e com a antiga passagem automática para a poupança no Sumário (`Configurações` A5/B5), que a #216 convertia dentro da app, nas Definições.
- Cada um destes caminhos tinha ramos próprios no motor e no frontend (`accounts_enabled = false`, `legacy`, a caixa de conversão, o botão «Ativar contas», «Outras poupanças» para o dinheiro que nenhuma conta tinha), testes próprios e riscos de escrita próprios. Não havia versão do template (P0-8), por isso a app não sabia que formato tinha à frente.
- Só há dois livros antigos e são ambos do dono. Manter a compatibilidade dentro da app custa mais do que converter esses dois livros uma vez.

## Decisão
1. **Versão do template.** A folha oculta `_app` guarda `template_version` (`app_settings.TEMPLATE_VERSION`, hoje `2`: ver a S5 da ADR-0008, #230). Não é uma definição: `GET …/meta` não a mostra e a API de definições não a escreve. Só o script de migração a escreve.
2. **A app abre só a versão atual** (`app/workbook_format.py`). A verificação corre:
   - no arranque do worker (`FolderStore.check`, `worker_api.boot`) e ao escolher um ficheiro para a pasta (`validate_template`);
   - no harness, ao criar ou substituir um workspace e em cada pedido (`WorkspaceStore.file`, a partir das grelhas em cache: só lê a folha `_app`);
   - em Desfazer e Refazer, que nunca repõem uma cópia de outro formato.

   Um livro sem `_app`, sem versão ou com uma versão inválida ou mais baixa recebe `file_old_format`. Uma versão mais alta recebe `file_newer_format`. A app **nunca converte**. Só o download do próprio ficheiro continua a funcionar.
3. **O script `backend/scripts/migrate_workbook.py ENTRADA --out SAIDA [--dry-run]`** (`app/migration.py`):
   - Nunca escreve em ENTRADA nem por cima de um ficheiro que já exista. Trabalha numa cópia, numa pasta temporária, pelo caminho normal de escrita: um commit (`workbook_ops._commit`), escrita cirúrgica, `_check_xml` e recálculo completo.
   - Cria as folhas das contas com os tipos iniciais e duas contas, uma de poupança e uma de investimento (por omissão «Poupanças» e «Investimentos»; os nomes vêm do script, não do motor). Estas contas recebem o histórico do seu agregado: saldo inicial de `Configurações` B2/C2, reforços, juros e ganhos escritos no Sumário.
   - Converte a passagem automática com as funções da #216. As transferências dos meses antes do mês atual passam a reforços da conta de poupança, com a nota `savings_rule.NOTE`. As do mês atual em diante deixam de existir, e o dinheiro fica no Disponível. As quantias fixas de uma conversão feita na app antes da #212 (`frozen_transfers`) também passam a reforços.
   - Se o livro já tem as contas, cria só `_app` e regista as transferências na conta de poupança que existe. Se houver mais do que uma, pede `--conta-poupanca`.
   - Acrescenta `_app` com a versão. As colunas e as folhas do utilizador ficam intactas.
   - Compara os valores recalculados antes e depois: os três totais do Sumário (`Total`, `Total (previsto)` e `Total (sem investimentos)`) em todos os meses, e a Poupança, o Investimento e o Disponível nos meses antes do mês atual. Se alguma comparação falhar, sai com código 1 e não escreve nada.
   - Imprime só a estrutura e o resultado das verificações, em contagens. Nunca imprime valores, nomes, notas nem conteúdo de células. O `--dry-run` faz tudo e não escreve SAIDA.
4. **O que sai da app:**
   - a caixa de conversão das Definições e os estados `legacy`;
   - `POST /savings-rule/convert` (a função passou a ser usada só pela migração);
   - `POST /accounts/enable` e o ecrã «Ativar contas»;
   - os ramos `accounts_enabled = false` e o campo `enabled` de `/accounts`;
   - os nomes de contas fixos no código;
   - a cópia das definições antigas do registo do harness para o livro (`legacy_settings`): todo o livro atual já tem `_app`;
   - a continuação da regra antiga na projeção.

## Consequências
- Há um só formato para ler, escrever e testar. O livro sintético dos testes (`tests/fixture_workbook.py`) é o livro antigo (`build_old`) convertido pela própria migração (`build`). Os testes do script correm sobre variantes do livro antigo: a regra clássica, com espaços, com referência sem aspas, colunas e folhas extra do utilizador, e 31 dez / 1 jan.
- O dono converte os seus dois livros com o script e escolhe na app o ficheiro convertido. As cópias antigas que ficarem em `backups/` não são repostas por Desfazer (a app recusa-as com o mesmo código).
- **«Outras poupanças» fica.** Depois da migração, as transferências antigas estão numa conta. Um valor escrito à mão no Sumário antes da migração pode não estar em nenhuma conta. Com a ADR-0008, a edição à mão deixa de ser suportada e esta parte passa a candidata a sair (S6). **Saiu na #231 (2026-12-23):** com contas, a reserva conta só as contas, e o script de conversão avisa, com o número de meses, quando o Sumário e as contas não batem.
- As contas sempre ativas tornam cada escrita mais pesada: o recálculo inclui os `SUMIFS` sobre «Movimentos contas». No livro sintético, uma escrita passa de cerca de 25 ms para 75 ms em CPython. Em Pyodide é preciso medir.
- Uma versão futura do formato (`TEMPLATE_VERSION = 2`) vai precisar de um passo de migração no script e de uma nova decisão: converter dentro da app ou manter o script. **Decidido na #230 (2026-12-23):** manter o script. A versão 2 tira as fórmulas do Google Sheets do Sumário. Um livro da versão 1 é recusado como antigo (`file_old_format`) e passa outra vez pelo script, onde os passos já feitos não encontram nada para fazer. O Desfazer recusa as cópias de segurança da versão 1.
