# ADR-0003 — Ponto de ligação da API: uma só costura de transporte

**Estado:** decidido (2026-12-15); implementado em FE-1 (frontend) e no passo 2.3 (motor).

## Contexto
As páginas React falavam com o backend por HTTP. No alvo (ADR-0001) não há servidor: o motor está num Web Worker.

## Decisão
- **Frontend:** todas as chamadas passam por `frontend/src/api.ts` → `Transport` (`frontend/src/transport/`). `FetchTransport` fala com o harness em desenvolvimento; `WorkerTransport` fala com o worker no alvo. As páginas não mudam de um para o outro. Os erros chegam como `EngineError` com `code` estável.
- **Motor:** tabela de rotas sem framework (`app/router.py` + `app/api.py`, modelos pydantic). `app/worker_api.handle()` é a entrada do worker (JSON de entrada e saída, ficheiros como bytes).
- **FastAPI** (`app/main.py`) fica só como harness de desenvolvimento e de testes e regista as mesmas rotas. Foi medido no worker e rejeitado (+850 ms de arranque, +2,2 MB).

## Consequências
- Nada de `fetch`, `FormData` nem URLs nas páginas. Só `transport/fetch.ts` (API em dev) e o worker do motor (ficheiros do motor, mesma origem) fazem pedidos.
- Cada rota é testada pelos dois caminhos (`tests/test_api.py` com o fixture `client` parametrizado) e há um teste de paridade no frontend (`transport/parity.test.ts`).
- Os códigos de erro estáveis estão catalogados em `docs/design/mensagens.md` §3.
