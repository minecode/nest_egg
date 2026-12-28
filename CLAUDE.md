# Pé-de-meia: instruções para agentes

Web app de finanças pessoais sobre um livro `.xlsx` (o "Balanço financeiro"). O livro guarda os dados da app na pasta do utilizador. Já não tem de funcionar sozinho no Excel nem no Google Sheets (ADR-0008), mas continua a ser um `.xlsx` válido que o Excel abre para ler.

**Produto alvo (decidido a 2026-12-15, ver [docs/adr/](docs/adr/README.md)):** app estática servida por um SaaS. A UI e o motor Python correm no browser (Pyodide num Web Worker). Na pasta escolhida pelo utilizador só ficam `data.xlsx` e `backups/`, e nenhum dado financeiro sobe para a rede. A primeira versão é gratuita e sem contas; a monetização vem no fim. Hoje ainda corre em local: FastAPI como harness e Vite em dev.

Instruções detalhadas por área: [backend/CLAUDE.md](backend/CLAUDE.md) e [frontend/CLAUDE.md](frontend/CLAUDE.md). Funcionalidades e API: [README.md](README.md).

## Privacidade: regra n.º 1
- `data/data.xlsx`, `workspaces/` e os extratos bancários são **dados financeiros reais do dono**. Não os abras, não os imprimas e não copies nada deles (valores, nomes, comerciantes, datas de eventos) para código, testes, docs, commits ou relatórios.
- Testes e exemplos usam sempre o livro sintético `backend/tests/fixture_workbook.py`. Para demos: `cd backend && .venv/bin/python -m scripts.make_demo`.
- Quando `data/data.xlsx` existe, `test_workbook.py` acrescenta casos `[real]`, só de leitura. Se um deles falhar, descreve a falha sem colar a mensagem, porque pode conter valores reais. Para gerar output que vais partilhar, corre com `PDM_SKIP_REAL=1` (os casos `[real]` passam a skipped).
- `.claude/settings.json` bloqueia Read/Edit em `data/` e `workspaces/`. Não contornes o bloqueio (por exemplo com um script que abra esses ficheiros).
- Logs nunca levam valores, nomes nem descrições: só chaves, tipos e frames. O `detail` mostrado ao utilizador pode repetir um nome que ele escreveu, mas nunca valores nem fórmulas (o código antigo ainda o faz: não copies esse padrão).
- **Nunca arranques a app nem o Docker com a configuração por omissão:** semeia a partir de `data/data.xlsx` e escreve em `workspaces/`. Para ver a app a funcionar, usa um diretório temporário (ver Comandos). `docker compose up` só quando o dono pedir.

## Arquitetura (resumo)
```
frontend/src/api.ts → transport/ (Transport: FetchTransport em dev, WorkerTransport no alvo)
  → backend/app/worker_api.handle()  |  main.py (FastAPI, só harness de dev/testes)
  → router.py + api.py (rotas sem framework, modelos pydantic)
  → engine.py Workbook(path) (camada de serviço)
  → workbook_ops.py transaction() → xlsx_reader / xlsx_writer / formula + workbook_calc / storage.py
```
Definições que pertencem aos dados ficam na folha oculta `_app` (`app_settings.py`). O tema e as "Animações" são preferências do dispositivo e ficam no browser.

## Invariantes: não quebrar
- **Nada de rede no motor** (`backend/app/`): nem imports de rede nem subprocessos. No frontend, só `transport/fetch.ts` (API em dev) e `engine/worker.ts` (ficheiros do motor, com verificação de mesma origem) chamam `fetch`; o teste estático de rede garante-o.
- **O motor tem de correr em Pyodide:** só stdlib, `openpyxl`, `pydantic` e `pdfplumber`, sem extensões nativas novas. O `fastapi` só pode aparecer em `main.py` e nos testes.
- **Escrita cirúrgica:** só mudam as células tocadas, e gráficos, estilos e fórmulas ficam intactos. Nunca gravar com openpyxl um livro que já existe (só o esqueleto de um livro novo, ADR-0010). Manter `_check_xml` e o recálculo completo depois de escrever: a app lê os valores em cache (Sumário, totais das categorias), por isso o avaliador é o motor de cálculo da app e não só um serviço ao Excel (ADR-0008).
- **Uma ação do utilizador = um commit = um save, um backup, um Desfazer.** O commit é `transaction()`/`_commit` ou, para alterações estruturais, `_commit_structural`, que não pode correr dentro de uma transação. Nada de escrever fora de `workbook_ops` nem de saltar o lock ou o backup.
- **Formato do livro (ADR-0008):** `valor+N("nota")`, o prefixo «dd/mm», a inserção de categorias como linha e os nomes de folhas e rótulos são o formato que a app lê. Mudá-los exige `TEMPLATE_VERSION` nova e um passo no script de migração. A edição à mão do ficheiro é lida e detetada, mas não é suportada.
- **I/O de ficheiros:** os backups, o redo e os restauros passam só por `storage.py`, e substituir é sempre atómico. Ainda há I/O legado em `xlsx_writer.save`, `workspaces.py`, `api._upload_to_temp` e nos `unlink` de `workbook_ops`: não acrescentar mais fora de `storage.py`.
- **Um só formato de livro (ADR-0007, decisão do dono de 2026-12-19):** a app abre só livros com `template_version` atual em `_app`. Um livro antigo ou de outra versão é recusado (`file_old_format` / `file_newer_format`) e nunca é convertido pela app. Os livros antigos passam uma vez pelo script `backend/scripts/migrate_workbook.py`, que nunca escreve por cima da entrada e só grava depois de verificar os totais. A entrada fica intacta e serve de cópia de segurança. Não renomear folhas nem rótulos do utilizador e preservar chaves desconhecidas de `_app`.
- **Frontend:** as páginas falam com o motor só pela `Transport` (`api.ts`). Texto vindo do livro é sempre texto: `dangerouslySetInnerHTML`, `eval` e scripts inline são proibidos (CSP estrita é o alvo).

## Comandos
| O quê | Comando |
|---|---|
| Tudo o que o CI corre (+ `tokens:check`) | `scripts/check.sh` (`--fast` salta o Pyodide e os e2e: `worker` e tamanhos de telemóvel e tablet) |
| Backend: setup | `cd backend && python3.13 -m venv .venv && .venv/bin/pip install -r requirements.lock` |
| Backend: testes | `cd backend && .venv/bin/python -m pytest -q -rs` (cerca de 12 s) |
| Motor em Pyodide | `cd backend/pyodide && npm test`; na primeira vez `npm ci && ./fetch_wheels.sh`, que faz downloads |
| Frontend | `cd frontend && npm run lint && npm run build && npm test` (só o `build` corre o `tsc`) |
| Arrancar em dev (agentes) | `cd backend && .venv/bin/python -m scripts.make_demo && WORKSPACES_DIR=$(mktemp -d) SEED_XLSX=../data/demo.xlsx .venv/bin/python -m uvicorn app.main:app --port 8765` + `cd frontend && npm run dev` → http://localhost:5180 |
| Converter um livro antigo (ADR-0007) | `cd backend && .venv/bin/python -m scripts.migrate_workbook ANTIGO.xlsx --dry-run`, depois `--out NOVO.xlsx`. Corre-o o dono; os agentes só sobre livros sintéticos (`tests/fixture_workbook.build_old`) |
| Docker | `docker compose up --build`: usa os dados reais, só a pedido do dono |
| Quadro do plano no GitHub | `python3 scripts/sync_plan_board.py` (dry-run): atualiza Status, «Commit» e «Commit date» das issues referidas pelo `#N` do assunto ou por `Refs`/`Closes #N`, e lista commits sem issue; `--apply` depois de um merge e a pedido do dono |

## Testes e validação
| Se mexeste em… | Corre |
|---|---|
| `backend/app/` | backend + Pyodide |
| escrita (`xlsx_writer`, `workbook_ops`, `storage`, `workbook_cache`) | backend completo; confirma `test_write_safety`, `test_history`, `test_cache`, `test_ops` |
| leitura de livros (`xlsx_reader`, `legacy_reader`, `structure`) | backend + Pyodide; acrescenta à fixture o caso de livro antigo |
| `api.py`, `router.py`, `worker_api.py`, `frontend/src/api.ts`, `transport/` | backend + frontend (paridade nos dois lados) |
| `frontend/src/` | lint + build + test |
| ecrãs, CSS ou diálogos | `cd e2e && npm run test:phones` (320 a 1024 px, nos dois temas; no CI é o job `e2e-phones`, só de noite ou à mão) |
| datas e períodos | um teste com "hoje" fixado em 31 dez e outro em 1 jan (ver `backend/tests/test_year_rollover.py`) |
| dependências ou `requirements.lock` | as três suites |

- Nunca enfraqueças, apagues, saltes nem marques como `todo` um teste, nem atualizes um snapshot, só para ficar verde. Exceção prevista: o snapshot de paridade quando acrescentas uma chamada (ver frontend/CLAUDE.md); revê o diff.
- Cada bug corrigido leva um teste de regressão que falha sem a correção. Os testes do motor não dependem da rede nem do relógio real: na leitura, `today=date(...)`; na escrita e nas fórmulas, `formula.TODAY_OVERRIDE`, sempre reposto num `finally`.
- **Pronto** quer dizer: as suites da matriz passaram sem skips novos, a resposta lista os comandos corridos e o número de testes passados e saltados, e diz o que ficou por validar. Se mexeste na escrita, explica porque o livro não pode ficar corrompido; se mexeste na leitura, explica a compatibilidade com livros antigos.

## Língua e texto da interface
- **UI e mensagens para o utilizador:** português de Portugal, tratando o utilizador por «tu». **Identificadores:** inglês, com os conceitos de domínio em português sem acentos (`situacao`, `reforco`, `vencimento`); não traduzir os que já existem. **Comentários, commits, issues e PRs:** inglês (ver «Fluxo no GitHub»).
- Fontes canónicas em `docs/design/`: `glossario.md` (termos), `voz.md` (tom e formatação), `privacidade.md`, `mensagens.md` (catálogo e códigos de erro). `glossario.md`, `voz.md` e `mensagens.md` estão aprovados (2026-12-15); mudanças entram como **decisões datadas do dono** no topo, que prevalecem sobre o resto do texto.
- Regras-chave:
  - na UI escreve-se «pasta», nunca «workspace»;
  - «Vencimento», nunca «Salário»;
  - as categorias temporárias chamam-se «Extraordinária»;
  - mantêm-se «Reforço» e «Rendimento»;
  - aspas sempre «»;
  - dinheiro com separador de milhares, `1 234,50 €`;
  - sem jargão de folha (separador, célula, fórmula, Sumário) no texto que aparece por omissão;
  - sem `(s)` nos plurais, sem «!» e sem emojis.
- A frase de privacidade é exatamente esta: «Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Pé-de-meia.» No modo limitado, sem pasta, é esta (decisão do dono de 2026-12-28, #294): «Os teus dados financeiros ficam neste navegador e no ficheiro que descarregares, e não são enviados para os servidores do Pé-de-meia.» Nunca prometer «grátis para sempre», «100% privado» nem «encriptado».
- O código ainda tem desvios conhecidos a estas regras: aspas “” e '…', «workspace», `confirm()` nativo, valores e fórmulas no `detail` dos erros, mensagens em inglês em `legacy_reader.py`. Corrige-os só quando o teu trabalho tocar nesses sítios ou quando for pedido.

## Design e UX
- A direção visual é a B «Aurora», toda em sans-serif (Plus Jakarta Sans). A referência fica em `docs/design/redesign/` (`direcoes.md`, `tokens-proposta.md`, `movimento.md`, `ultimas-alteracoes.md`); a pasta, o indicador de armazenamento e o modo limitado estão em `docs/design/ligar-pasta/`.
- Contraste WCAG 2.2 nos dois temas: texto ≥ 4,5:1, contornos, foco e gráficos ≥ 3:1. Nunca usar só a cor para transmitir um estado.
- Tudo tem de funcionar com o teclado, e o foco tem de ser visível. Não usar `confirm()`, `alert()` nem `prompt()` nativos. Só tokens, nunca hex ou espaçamentos soltos.
- Respeitar a preferência «Animações» (Sistema / Reduzidas / Completas). Só os números de destaque contam a partir de 0, no máximo 6 por página.
- A app funciona nos telemóveis (decisão do dono de 2026-12-24, ADR-0011, substitui a #174): não há largura mínima de 768 px nem ecrã «abre no computador». Os layouts de telemóvel e tablet estão em `docs/design/telemovel/telemovel.md` (#281).
- O modo depende do browser, não da largura: com `showDirectoryPicker` há modo de pasta; sem ele há modo limitado (iPhone e iPad sempre; Android em modo limitado até o modo de pasta ser verificado num aparelho, regra em `frontend/src/storage/storageMode.ts`). Não detetar telemóveis pelo user agent.
- No telemóvel, o modo limitado é o caso principal, e o iOS não avisa ao sair. Por isso, em todo o modo limitado (também no Safari e no Firefox do computador), as alterações por descarregar ficam numa cópia de recuperação no IndexedDB (ADR-0011, `frontend/src/storage/recovery.ts`), que nunca substitui o ficheiro descarregado e, depois de descarregado, se apaga na primeira visita passados 7 dias. Na UI diz-se «uma cópia neste navegador». O indicador de armazenamento é a principal superfície de confiança.

## Equipa (agentes em `~/.claude/agents/`)
Consulta o especialista quando a tarefa entra na área dele. Não chames a equipa toda por rotina.
- **Decisão do dono (2026-12-18), para poupar tokens:** os ajustes pequenos (texto, cor, alinhamento, espaçamento, um estado visual, uma correção localizada) fazem-se diretamente, sem agentes. Os agentes ficam para o que é crítico ou estrutural: escrita no livro, contratos e API, arquitetura, ecrãs ou fluxos novos, redesenhos e revisões de alterações grandes. As verificações da matriz «Testes e validação» continuam obrigatórias.
- `software-architect`: limites entre motor, worker e armazenamento, contratos, segurança, Pyodide.
- `senior-backend-developer`: motor Python. `senior-frontend-developer`: React, transporte, tokens.
- `senior-product-designer`: ecrãs, fluxos e componentes novos; tokens; Desfazer e histórico; indicador de armazenamento.
- `product-copywriter`: qualquer texto novo da UI que o glossário não cubra.
- `qa-engineer`: escrita no livro, viragem de ano, compatibilidade de livros antigos, risco de release.
- `code-reviewer`: depois de alterações ao caminho de escrita ou aos contratos.
- `product-strategist`, `ux-researcher`: âmbito, prioridades, validação com utilizadores.

Se encontrares um conflito entre o código e os documentos de design, assinala-o; não o resolvas em silêncio.

## Roadmap e decisões
- Decisões de arquitetura versionadas: [docs/adr/](docs/adr/README.md) (ADR-0001..0012). Uma decisão nova ou alterada entra lá.
- O plano de trabalho (fases, P0–P3, pacotes FE/DW, progresso, decisões do dono) vive fora do repositório, em `~/.claude/plans/pasted-content-id-2945-i-want-toasty-lemur.md`, com uma cópia `.pt.md` que tem de se manter sincronizada. Os IDs P0-x, FE-x e DW-x que aparecem nos commits e nos comentários vêm daí.
- Não faças commit, push nem PR sem pedido explícito. O `main` está no remoto público `minecode/nest_egg` (`origin`), com o quadro do plano no GitHub (Project «Pé-de-meia — plano»).

## Fluxo no GitHub
- **Tudo em inglês:** issues, commits e PRs.
- **1 issue → 1 ramo → 1 PR → 1 commit.** O ramo chama-se `<N>-<slug>`. A PR entra no `main` só por **squash and merge** (o repositório só permite este tipo de merge e apaga o ramo depois). Nunca fazer push direto para o `main`. **Os testes de browser não correm nas PRs, por agora** (decisão do dono de 2026-12-28, para o CI ser mais rápido): os jobs `e2e-worker` e `e2e-phones` correm todas as noites no `main` e à mão, com `gh workflow run ci.yml --ref <ramo>`. Na mesma decisão, **cada lado só corre os seus testes quando muda**: `backend` e `backend-pyodide` com alterações em `backend/`, `frontend` com alterações em `frontend/` (mais os poucos ficheiros que cada suite lê fora da sua pasta, listados no job `changes` de `ci.yml`: um teste que passe a ler outro acrescenta-o lá); de noite e à mão correm todos. O ruleset «main: e2e-worker must pass» (2026-12-23) continua ativo, mas um job saltado conta como passado, por isso não trava o merge. Quem muda `frontend/`, o motor ou a CSP corre em local o projeto `worker` antes de abrir a PR e diz na PR o resultado: o `main` vai para produção sem mais nenhum teste de browser.
- **O commit e o título da PR começam pelo número da issue:** `#51 Make undo atomic`, no imperativo, com o ID do plano entre parênteses no fim quando existir (`… (P0-4)`). O corpo da PR leva `Closes #N` (conclui) ou `Refs #N` (avança).
- **Cada item do plano é uma issue**, criada antes do trabalho, com o template `.github/ISSUE_TEMPLATE/plan-item.md`: `## Description`, `## Current behavior`, `## Expected behavior`. Título `<ID do plano> · <título>`.
- **Agrupamento:** labels `team: DEV|DESIGN|QA|COPY|INFRA` e `domain: backend|frontend` (as duas, se tocar nos dois); o **tipo é o campo nativo da issue** (Feature, Bug ou Task, para melhorias); a **milestone é a fase** do roteiro (`Phase N — …`; o backlog fica sem milestone). No quadro, os campos Team, Domain e Plan ID repetem isto para agrupar.
