# ADR-0005 — Porta de armazenamento: o motor usa caminhos; o adaptador sincroniza com a pasta

**Estado:** decidido (2026-12-15, fase 1, P0-3). Adaptador File System Access: passo 2.2.

## Contexto
O motor mexia no sistema de ficheiros em dezenas de sítios. No browser, a pasta do utilizador só é acessível pela File System Access API, que é assíncrona e não é um sistema de ficheiros POSIX.

## Decisão
- Em Pyodide, o motor **continua a usar caminhos** sobre o sistema de ficheiros em memória do Emscripten.
- Um adaptador File System Access sincroniza `data.xlsx` e `backups/` entre esse sistema em memória e a pasta do utilizador, **na fronteira** (ao abrir e depois de cada gravação).
- `app/storage.py` é o sítio único para copiar, trocar, restaurar e apagar cópias de segurança (temp + `fsync` + `os.replace`). A camada de serviço é `app/engine.py` (`Workbook(path)`); cada ação = um commit = uma gravação, uma cópia de segurança, um Desfazer.
- Concorrência: hoje `threading.RLock`; no browser, Web Locks entre separadores, com a cache por separador.

## Consequências
- Não acrescentar I/O de ficheiros fora de `storage.py`. Ainda há I/O legado: gravação do livro vivo em `xlsx_writer.XlsxDoc.save` (temp + `os.replace`, sem `fsync`), `workspaces.py`, `api._upload_to_temp` e alguns `unlink` em `workbook_ops`.
- `workspaces.py` e `config.py` (vários workspaces, `SEED_XLSX`) são do harness e serão substituídos pelo modelo de pasta única.
