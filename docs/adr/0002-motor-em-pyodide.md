# ADR-0002 — O motor Python corre em Pyodide

**Estado:** decidido (2026-12-15), confirmado por spike. Não é preciso portar para TypeScript.

## Contexto
O motor (`backend/app/*.py`) usa quase só a biblioteca standard, mais `openpyxl` (Python puro), `pydantic` e `pdfplumber`. Reaproveitá-lo poupa ~6 mil linhas testadas, incluindo o avaliador de fórmulas.

## Decisão
Correr o motor Python existente em Pyodide, num Web Worker. Só portar partes para TypeScript se as medições o exigirem.

Critérios do spike: arranque a frio < 5 s, a quente < 1,5 s; recálculo completo < 0,5 s; todos os testes do motor a passar em Pyodide.

## Resultado do spike
Pyodide 314.0.8 (CPython 3.14), Chrome headless, CSP `script-src 'self' 'wasm-unsafe-eval'` sem violações, livro de tamanho real (só tempos medidos).

| Medida | Resultado | Alvo |
|---|---|---|
| Pronto, cache quente | ~1,5 s | < 1,5 s (no limite) |
| Arranque a frio (servidor local, sem contar o download) | ~1,6 s | < 5 s |
| Gravar (recálculo + gravação + backup), mediana | ~0,32 s | < 0,5 s |
| Memória (heap WASM) | 62 MiB | — |
| Primeiro download (brotli) | ~5,6 MB | — |

## Consequências
- O motor **tem de continuar a correr em Pyodide**: sem rede, sem subprocessos, sem extensões nativas fora da distribuição Pyodide; imports pesados dentro das funções. O CI corre os testes do motor em Pyodide (`backend/pyodide`).
- O openpyxl dominava o tempo de leitura; na leitura foi substituído por `app/xlsx_reader.py` (passagem única, comparado célula a célula com o openpyxl nos testes).
- **PDF de extratos:** fica o `pdfplumber` no worker, **sem** `pypdfium2` (só serve para imagens). Num teste local com 3 formatos de extrato, os resultados foram iguais ao parser atual, nativo e em Pyodide. A stack de PDF carrega-se de forma lazy na primeira importação, sem os CMaps CJK (~2,6 MB). O pdf.js não é necessário.
- Para baixar o arranque a quente: snapshot de memória do Pyodide, ou mostrar a interface antes de o motor estar pronto (FE-3).
