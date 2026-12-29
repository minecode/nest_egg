# Backend (motor Python)

Lido ao trabalhar em `backend/`. As regras gerais (privacidade, invariantes, testes) estão no [CLAUDE.md da raiz](../CLAUDE.md).

O motor vive em `app/` e vai correr em Pyodide num Web Worker (ADR-002/003). O `main.py` (FastAPI) é só harness de desenvolvimento e de testes.

## Comandos (a partir de `backend/`)
- Setup (igual ao CI, Python 3.13): `python3.13 -m venv .venv && .venv/bin/pip install -r requirements.lock`. Não uses só `requirements.txt`: faltariam o openpyxl e o pdfplumber (runtime do motor, listados em `requirements-dev.txt`) e as ferramentas de teste.
- Testes: `.venv/bin/python -m pytest -q -rs` (com `PDM_SKIP_REAL=1` não corre os casos `[real]` sobre `data/data.xlsx`). Teste isolado: `… pytest -q tests/test_api.py::test_salary_api_is_net_only` ou `-k nome`.
- Pyodide: `cd pyodide && npm test [-- -k nome]`. Os argumentos passam para o pytest. Na primeira vez, `npm ci && ./fetch_wheels.sh` (faz downloads; as wheels da distribuição do Pyodide e as da stack de PDF têm checksum).
- Livro de demonstração: `.venv/bin/python -m scripts.make_demo` → `../data/demo.xlsx`, com dados fictícios, refeito sempre na versão atual do formato (#253). Os «dados de exemplo» da app não vêm daqui: o build do motor gera-os com `backend/pyodide/make_demo.mjs`. Não uses `--workspace` sem `WORKSPACES_DIR=<tmp>`: por omissão regista em `workspaces/`, que é real.
- Livro antigo → formato atual (ADR-0007): `.venv/bin/python -m scripts.migrate_workbook ENTRADA.xlsx --out SAIDA.xlsx [--dry-run] [--conta-poupanca N] [--conta-investimento N]` (`app/migration.py`). O livro sintético dos testes é o antigo (`fixture_workbook.build_old`) convertido por esta migração (`build`); as variantes antigas servem para testar o script.
- Servidor de dev, sempre isolado dos dados reais: `WORKSPACES_DIR=$(mktemp -d) SEED_XLSX=../data/demo.xlsx .venv/bin/python -m uvicorn app.main:app --port 8765 --reload`. Sem estas variáveis, semeia a partir de `data/data.xlsx` e escreve em `workspaces/`.
- Dependências: edita `requirements*.txt` e regenera o lock mantendo o cabeçalho: `.venv/bin/pip install -r requirements.txt -r requirements-dev.txt && { head -2 requirements.lock; .venv/bin/pip freeze; } > requirements.lock.new && mv requirements.lock.new requirements.lock`. Se o pacote for preciso em runtime, junta-o também a `pyodide/fetch_wheels.sh` e confirma que existe em Pyodide.
- Não há linter nem formatter configurados. Segue o estilo dos ficheiros vizinhos.

## Camadas
`api.py` (handlers + modelos pydantic) → `engine.Workbook` (serviço; ações com vários passos) → `workbook_ops` e os módulos de domínio (`accounts`, `main_account`, `projection`, `savings_rule`, `statement`, `reconciliation`, `people`, `structure`…) → `xlsx_reader` / `xlsx_writer` / `formula` + `workbook_calc` / `storage`.

- `router.py` despacha as rotas no worker. `worker_api.handle()` é a entrada do worker: recebe e devolve JSON, e os ficheiros passam como bytes.
- O `main.py` regista sozinho todas as rotas JSON a partir de `router.routes`. Só os uploads e os downloads precisam de um wrapper manual.
- O `xlsx_reader.py` é um leitor próprio de passagem única, e os testes comparam-no célula a célula com o openpyxl.
- O `formula.py` e o `workbook_calc.py` formam o avaliador de fórmulas, validado contra milhares de fórmulas reais. Qualquer alteração aqui tem de ter testes. A app lê os valores que ele calcula (Sumário, totais das categorias): não o tires a pensar que só serve o Excel (ADR-0008).
- `workspaces.py` e `config.py` são o registo multi-workspace do harness. Não encaixam no modelo de pasta única do alvo (passo 2.2, adaptador FSA). Não os alargues.
- Pasta única (alvo): `worker_api.boot(pasta)` fixa um `folder.FolderStore` em `api._folder`; o `ws_id` é sempre `"pasta"` e os backups ficam em `<pasta>/backups/`. Não escreve nada fora da pasta nem semeia. Testes: `tests/test_worker_boot.py` (repõe `api._folder` no fim).

## Acrescentar uma operação ou rota
1. Põe a lógica no módulo de domínio. A escrita é uma função `edit(doc, ctx)` passada a `workbook_ops._commit(path, edit)`, ou a `_commit_structural` se mover linhas ou colunas. Uma ação com vários passos vai para um método de `engine.Workbook`, dentro de `with self.transaction():` (uma só transação).
2. Cria o handler em `api.py` com `@router.<verbo>("/api/w/{ws_id}/...")`. O corpo herda de `api.BaseModel` (recusa NaN e Infinity) e as restrições usam `Field(...)` e `Literal`. As escritas devolvem `_done(ws_id, ...)`.
3. Testa em `tests/test_api.py` com o fixture `client`, que corre a mesma rota em FastAPI e no router. Junta um teste de unidade sobre uma **cópia** de `shared_path()` (ver o fixture `book` em `test_ops.py`).
4. No frontend, a chamada nova entra em `frontend/src/api.ts` e em `frontend/src/test/apiCalls.ts` (ver [frontend/CLAUDE.md](../frontend/CLAUDE.md)).
5. Corre o backend e o Pyodide.

## Convenções
- Todos os módulos começam com `from __future__ import annotations` e usam type hints modernos (`X | None`). Docstrings e comentários em inglês; texto para o utilizador em pt-PT (`docs/design/voz.md`, `glossario.md`).
- Imports pesados (openpyxl, pdfplumber) ficam dentro das funções, por causa do tempo de arranque em Pyodide.
- Erros para o utilizador: `ops.OpError` ou `WorkspaceError` (400, `{"detail": ...}`), ou `ApiError(status, detail)`. O 422 nunca ecoa os valores submetidos. Em código novo, nunca ponhas células, fórmulas nem valores em `detail`; podes repetir um nome escrito pelo utilizador. O código antigo (`workbook_ops`, `accounts`) ainda o faz: não copies esse padrão.
- Códigos de erro estáveis (`docs/design/mensagens.md` §3): todas as respostas de erro são `{"detail": ..., "code": ...}` (`router.error_body`, lista em `router.ERROR_CODES`). `OpError`, `WorkspaceError` e `StatementError` aceitam `code` (por omissão `validation`): ao criar um erro novo, escolhe o código do catálogo (`conflict`, `not_found`, `file_damaged`, `year_missing`…). `ApiError` deriva o código do status.
- Logs com `logging.getLogger(__name__)`: só chaves, tipos e frames, nunca valores.

## Armadilhas
- **Testes e dados reais:** o fixture `client` define `SEED_XLSX=""` e `WORKSPACES_DIR=<tmp>`. Sem isso, `api.store()` semeia o primeiro workspace a partir de `data/data.xlsx`, que é o livro real. Qualquer fixture nova que crie um store tem de fazer o mesmo.
- O `shared_path()` gera o livro sintético uma vez por sessão. Copia-o com `shutil.copy2` antes de escrever.
- Datas: na leitura passa `today=date(2026, 12, 3)` (ou a data de que o teste precisa); na escrita e nas fórmulas, fixa `formula.TODAY_OVERRIDE` e repõe `None` num `finally` (ver `test_ops.py`). Nunca o relógio real. A fronteira 31 dez → 1 jan está coberta em `tests/test_year_rollover.py`.
- Guarda de rede: `tests/test_no_network.py` falha se `app/` importar rede ou subprocessos, ou `fastapi`/`starlette`/`uvicorn` fora de `main.py`.
- **Anos (P0-2, ADR-0010):** uma escrita num ano que o ficheiro ainda não tem cria-o na mesma transação (`_tab` e `_summary_row` chamam `years.ensure_year` quando há `ctx.doc`), até `ano atual + year_horizon`. Num teste que escreve num ano novo, fixa o `TODAY_OVERRIDE` e lê dentro dessa data. A leitura de um ano ainda por vir nunca escreve (`api._year`).
- **Ficheiro que não se consegue ler (#322):** o `boot()` responde `file_invalid` com `params` (quantas cópias há e qual é a mais recente que abre, `workbook_ops.newest_copy`). `worker_api.open_copy` põe essa cópia no lugar do `data.xlsx` com `storage.put_back`, que guarda primeiro o danificado em `backups/danificados/` e não mexe nas cópias. O `FolderStore.check` lê todas as partes do ficheiro (`storage.is_intact`), por isso uma só folha danificada também dá `file_invalid`, com `reason: damaged` (#362). Testes: `tests/test_open_copy.py`.
- **Desfazer e Refazer** escolhem a cópia com `workbook_ops._way_back` (#322, #362): saltam as iguais ao ficheiro, que só se apagam depois de passadas, e as danificadas, que nunca se apagam. O que é mais recente do que uma cópia igual ao ficheiro não conta como passo; por isso a cópia reposta fica em `backups/` enquanto houver por cima uma danificada. A resposta traz `skipped`, e a app avisa quando é maior do que 0. Sem nenhuma cópia inteira, recusam com `file_damaged`; uma de outro formato também (`RESTORE_TEXTS`).
- **Livro em branco (P0-1, #274, ADR-0010):** `blank_workbook.create` gera com o openpyxl o esqueleto de um ficheiro novo, num diretório temporário fora da pasta, faz um `_commit` sem backup (valores em cache e verificação do XML) e só depois o põe na pasta com `storage.publish_new`, que nunca escreve por cima; as cópias de um ficheiro anterior passam para `backups/anteriores/` (`storage.set_aside`, nunca apagadas), incluindo as versões desfeitas de `backups/redo/`. As categorias de base estão só em `DEFAULT_GROUPS`. No worker, `worker_api.create(pasta, json)` cria o ficheiro e serve-o como o `boot`. Se mudares o formato do livro, muda também este gerador: `tests/test_blank_workbook.py` abre todas as páginas sobre ele.
- **`TODAY()` sem escrita (S3, #228):** `workbook_grids` devolve os valores recalculados em memória para o dia de hoje (`formula._today()`, que respeita o `TODAY_OVERRIDE`). Num teste que grava com uma data fixada e depois lê, lê também dentro dessa data. A escrita usa `write_grids`, e o `_save` recalcula contra os valores do ficheiro, nunca contra os de memória. `workbook_grids(path, refresh=False)` dá os valores como estão no ficheiro.
- A gravação do livro vivo (`XlsxDoc.save`) faz temp + `os.replace` sem `fsync`. Só `storage.atomic_copy` faz `fsync`. Antes da troca, o `save` relê o ficheiro novo (`storage.is_intact`) e recusa com `FileProblem` (`write_refused`) se não o conseguir ler por inteiro; o `atomic_copy` confirma que a cópia é igual ao original (#74).
- PDF em Pyodide: `pdfplumber` + `pdfminer.six` (wheel sem CMaps CJK, gerada por `fetch_wheels.sh`) + `charset-normalizer` + `cryptography` (da distribuição do Pyodide). Nunca importes `pypdfium2` nem `pdfplumber.display` (há um teste). O `fpdf2` (com pillow e fonttools) é só para os testes. A stack carrega-se de forma lazy no worker.
