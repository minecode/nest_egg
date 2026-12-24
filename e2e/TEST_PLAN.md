# Phase 2 test plan: everything in the browser

Owner: QA. Scope: Phase 2 of the roadmap (engine in Pyodide in a Web Worker, the user's folder through the
File System Access API (FSA), limited mode in Safari and Firefox). Synthetic data only: `backend/tests/fixture_workbook.py`.
Status: draft, 2026-12-16. Executed results are in §7. Everything else in this plan is a plan, not evidence.

## 1. Layers and who owns them

| Layer | Tool | Runs | Owner |
|---|---|---|---|
| Engine | pytest, native and under Pyodide (`backend/pyodide`) | CI | backend |
| Frontend units, transport parity | Vitest + Testing Library (jsdom) | CI | frontend |
| Real browser | Playwright, Chromium (`e2e/`). Projects: `dev` (Vite + FastAPI), `prod` (built app + target CSP), `worker` (built app in worker mode, no server, mocked folder; `tests/worker-mode.spec.ts`, #140); opt-in `worker-firefox` and `worker-webkit` (limited mode in those engines, `E2E_OTHER_ENGINES=firefox,webkit`, #141) | CI: `worker` (job `e2e-worker`, #254); `dev`, `prod` and the other engines local | QA |
| Manual | Real Chrome/Edge with a real folder (OneDrive/iCloud), Excel, Safari, Firefox | before each release | QA |

**Why the real-browser layer matters here.** In jsdom, FSA, Web Locks, BroadcastChannel, workers, CSP and OPFS are all
fakes. Every Phase 2 risk below sits at one of those boundaries. The e2e FSA mock (`fixtures/fsa-mock.ts`) returns
real OPFS handles from Chrome. Writes therefore use Chrome's own writable semantics (commit on `close()`). Only the
picker, the permissions and the failure injection are scripted.

## 2. Top risks, ranked

Ranking = impact × likelihood × how hard the failure is to notice. "Data loss" means the user's `data.xlsx` or their
history (backups) ends up wrong without them knowing.

| # | Risk | Impact | Likelihood | Acceptance criteria | Layers | Coverage today |
|---|---|---|---|---|---|---|
| R1 | **Corrupted or partial `data.xlsx` after a failed sync or a tab closed mid-write.** The worker writes MEMFS, then syncs to disk. A crash, close or quota error between the two leaves disk ≠ memory. | Critical | Medium | (a) A failed or interrupted write leaves the file on disk byte-identical to either the old or the new version, never a mix. (b) The UI shows «Erro ao guardar» (state 6) and keeps the change in memory. (c) After a reload, the app opens the on-disk version and does not claim the change was saved. (d) No `.tmp`/`.crswap` leftovers are visible to the user after the next successful save. | Playwright (FSA mock `failWrites`, close page mid-sync), engine (atomic swap) | Engine atomicity: yes (`test_write_safety`, `test_history`). Browser: **harness ready** (two harness tests show that an aborted or unclosed OPFS writable keeps the original intact). **Gap:** no app-level test until worker mode lands. |
| R2 | **Two tabs writing the same folder** (Web Locks + BroadcastChannel, FE-2 `locked-elsewhere`). The engine's lock is per worker, so it does not protect here. | Critical | High (people do open two tabs) | Only one tab can write at any time. The second tab shows «Aberto noutra janela» with writes disabled. «Usar aqui» hands the lock over, and the old tab re-reads before it shows anything. Closing the writer frees the lock within 1 s. | Playwright (2 pages, same context) | **Gap.** Nothing exists yet (FE-2 in progress). |
| R3 | **External edit in Excel while the app is open** (`external-change`). The engine cache is keyed on mtime. A stale cache plus fresh file bytes in `transaction()` could write recalculated values that come from the old grids. | Critical | Medium | Before every write and on tab focus, a changed `data.xlsx` (size, mtime or hash) blocks writes with «Alterado fora da app». «Usar a versão do ficheiro» backs up the in-app state first. A write never merges stale grids with new bytes. | Playwright (rewrite the file through `folder.writeFile` mid-session), engine | **Gap:** no engine test where the file changes under a warm cache with the same or a coarse mtime (see §4, E3). |
| R4 | **Permission lost or folder gone** (`needs-permission`, `lost`). | High | High (each new session asks for permission again unless "every visit" is granted) | The picker and `requestPermission` only run from a user gesture, never on load. A reload with a stored handle shows P4 «Continuar com…». A missing folder shows state 7, keeps the changes in memory and offers «Descarregar ficheiro». | Playwright (mock: `permission: 'prompt'`, `loseFolder()`, IndexedDB round trip) | Mock contract: tested. **Gap:** app flows (FE-2). |
| R5 | **Undo and backup integrity** (one action = one save = one backup = one Desfazer, rotation of 20, redo). | High | Medium | Each user action adds exactly one file to `backups/`. Desfazer restores the previous state and moves the current one to `backups/redo/`. A failed action adds no backup. Rotation never deletes the newest backup. Hand-named files in `backups/` are never deleted. | Engine (pytest), Playwright (counts on disk in dev, in the mocked folder in worker mode) | Engine: strong. Browser: **2 e2e tests pass** (dev, prod). **Defect QA-D2:** fixed (2026-12-16, `storage.backup_then`; engine regression tests in `test_history.py`). E1 e2e: `tests/failed-save.spec.ts` (#159): a real failed save on disk keeps no backup, Desfazer then undoes the previous action, and with 20 backups a failure rotates nothing. E5 (#163): hand-named files in `backups/` were rotated out or restored by Desfazer; fixed, engine tests in `test_history.py`. #270: the UI's backup count (indicator, Desfazer enabled) now comes from the engine on boot, on every save and after «Tentar outra vez» / «Usar a versão do ficheiro»; e2e in `worker-mode.spec.ts` with hand-named files in `backups/`. |
| R6 | **Privacy: a request carries data.** Any non-same-origin request, or any request at all in worker mode apart from static GETs. | Critical (it breaks the product promise) | Low (rises with analytics, fonts, error reporting) | Worker mode: only same-origin GETs of static assets. No `/api`, no POST, no beacon, no websocket, no third-party origin. Dev: also same-origin `/api`. | Playwright guard on every test (`fixtures/guards.ts`) | **Done** for dev, prod and worker (#140: boot, add and undo with only static GETs). Self-tested in `harness.spec.ts`. |
| R7 | **CSP violations** under the policy served by the deploy (`vercel.json`, read by the suite: `script-src 'self' 'wasm-unsafe-eval'`, `style-src 'self'`, Trusted Types policy `engine-worker` only, `worker-src 'self'`). | High (blocks FE-5 and the operational privacy guarantee) | Medium (Pyodide, the worker bootstrap and chart libraries) | 0 violations across the main pages, the dialogs and a full worker boot plus a write. | Playwright `prod` and `worker` projects (policy injected on every response, documents and worker scripts) | **0 violations** on the built app in `prod` (6 pages, a dialog, an expense add and an undo). and in `worker` (#140: a full boot, an expense add and an undo, under the same policy). `frontend/src/engine/csp.test.ts` keeps the policy allowing the worker. |
| R8 | **Year boundary, December → January** (P0-12, DW-6). A write lands in the wrong year, or the current year has no tab. | High | Certain once a year | With "today" fixed at 31 Dec and at 1 Jan: the form defaults to the right year. The first write into a year still to come creates it in the same commit (P0-2, #49, ADR-0010); a year before the first, between two years of the file or after the horizon stays `year_missing` (no silent redirect). A file that starts after today (#195) says when the data starts, and «Adicionar» goes to January of that year only when asked. Backup names keep sorting across the boundary and across the end of summer time. | Vitest (`period.test.ts`, `AddEntry.test.tsx`: done), engine (`tests/test_year_rollover.py`), Playwright (`worker-mode.spec.ts`, the browser clock fixed in the page and in the engine worker) | Frontend: yes. Engine: yes (#162: writes, Sumário, `year_missing`, backups across midnight). Browser: yes (#162: two actions either side of midnight, backup names and Desfazer; #49: the first expense of 2028 creates the year, one backup, Desfazer restores the file). Engine: `tests/test_years.py` (#49). |
| R9 | **Limited mode loses unsaved changes** (Safari, Firefox). | High | High for those users | The indicator counts the changes not yet downloaded. `beforeunload` fires only when that count is ≥ 1. Reminders appear at 3 and at 10 min. The downloaded file is byte-valid xlsx and has all the changes. | Playwright (`fsaConfig: { support: 'absent' }`, a fake clock, the `download` event), manual on real Safari and Firefox | Mock: tested. App flow in the worker build (#141): Chromium (forced with `?storage=limited`), Firefox and WebKit, where the app finds no File System Access by itself. Open a file, one change counted, the reminder at 3 min (page clock), `beforeunload` asks and staying turns the indicator to error, the download is a workbook the engine reads with the change (`scripts/expense_total.py`), then leaving asks nothing. Not covered: real Safari and Firefox (manual). |
| R10 | **Engine crash and recovery** (worker OOM, Pyodide exception). | High | Low–Medium | Pending requests fail with `engine_crash`. The worker restarts and re-boots the folder before the next request. The banner text matches mensagens.md. After 3 crashes in 60 s the restarts stop. No write is replayed twice (idempotency). | Vitest (`transport.test.ts`: crash, restart, stop, done), Playwright (terminate the worker mid-write, pending) | Unit: yes. **Gap:** a real-browser crash during a write, and the folder re-boot after a restart. |
| R11 | Accessibility of the core flow (keyboard, axe). | Medium | — | Add, undo and the main pages work with the keyboard only. axe finds 0 serious or critical violations. | Playwright + axe | Keyboard add and undo: pass. axe: 0 known defects (QA-D1 fixed in `7fb2451`). |

## 3. Gaps against existing coverage (concrete)

- `backend/tests`: write safety is strong for single-process atomicity, rollback, rotation and clock skew. Nothing
  covers: (a) a failure between `storage.backup()` and `doc.save()` (**QA-D2, confirmed**); (b) a file changed outside
  the app while the cache is warm; (c) the 31 Dec / 1 Jan boundary in the engine; (d) concurrent writers from two
  processes (only a `threading.RLock` per process; not solvable in the engine, so it belongs to FE-2).
- `frontend/src/**/*.test.ts*`: transport crash and restart, parity, period/year logic, toasts and ErrorBoundary are
  covered. Nothing in jsdom can cover FSA, locks, CSP or workers, so those all land in e2e.
- The new `frontend/src/storage/*` (folderStore, gatedTransport, indicator) and `engine/folderSync.ts` have no tests
  yet as far as QA can see. The diffing sync (`path → (size, mtime, ino)`) is the highest-risk new code: request unit
  tests for "file deleted on disk", "same mtime, different bytes" and "sync fails halfway through backups/".

## 4. Engine write-safety review: top 5 missing cases (route to the backend developer)

Read: `test_write_safety.py`, `test_history.py`, `test_cache.py`, `test_ops.py`.

1. **E1 — A failed save must not leave a backup** (regression for QA-D2). **Done:** engine in `test_history.py`, e2e in `tests/failed-save.spec.ts` (#159, dev and prod). Make `XlsxDoc.save` raise inside
   `transaction()` (OSError ENOSPC, and the `_check_xml` ValueError). Assert: the backup count is unchanged, the newest
   backup still equals the state before the *previous* action, and a single `undo()` restores the previous action.
   Also assert rotation did not delete the oldest backup (`keep=3`, with 3 present).
2. **E2 — `_restore` failing after `push_redo`.** **Done (#160).** Confirmed: when `atomic_copy` failed during
   `undo()`, the redo entry saved before the swap stayed (a redo to the current state), `redo()` left an orphan backup,
   and both rotated before the swap. `_restore` now goes through `storage.backup_then` (`folder=` backups/redo/ or
   backups/): the copy is kept only if the swap happened, and rotation runs after it. Tests in `test_history.py`:
   the live file, `backups/` and `backups/redo/` are unchanged after a failed undo or redo.
3. **E3 — Cache vs a file changed outside the app.** **Done (#161).** Confirmed: after an app write (the cache holds
   its grids), another program rewrote `data.xlsx` with the old mtime, and the next write touching the same cell
   saved the new file's cells with values computed from the old grids. The cache now checks mtime (ns), size and
   inode on reads, and a SHA-256 of the content on writes (`workbook_cache._entry(verify=True)`): the write is the
   same as with a cold cache. Tests in `test_cache.py`: new mtime, old mtime, and the same size in place with the old
   mtime (only the hash sees it; that case fails without the hash check).
   Limits: the guarantee covers writes, not reads (a read trusts mtime, size and inode until the next write
   reloads); a program that replaces the file between the hash check and `XlsxDoc` reading it (or between the save
   and `store_grids`) is not caught, a window that existed before and is now limited to one write.
4. **E4 — Year boundary in the engine.** Run `add_expense` and `set_event` plus the summary with `today=date(Y,12,31)`
   and `today=date(Y+1,1,1)`, with and without the Y+1 tabs. Assert: no write goes into Y when Y+1 is asked for, and a
   missing year raises `year_missing` (a code, not text). Also cover backup naming across midnight on 31 Dec.
   **Done (#162):** `test_year_rollover.py` (writes, Sumário and `year_missing` already there; backups across midnight
   with the clock moving on, standing still or set back, and Desfazer undoing the newest action first) and, in the
   browser, `worker-mode.spec.ts`. No defect found.
5. **E5 — Overflow and junk in `backups/`.** Use 25 sequential actions with the default `KEEP_BACKUPS=20`, plus
   `backups/redo/` full. Assert: exactly 20 remain, the newest 20 by name; undo works 20 times and then raises
   `nothing_to_undo`; hand-named files and `.tmp` files are untouched and never restored. `test_cache.py` has only 2
   tests and none of them interleave undo, redo and writes against the cache. Add one, for example
   write → undo → write → read, comparing against `forget()` plus a fresh read.
   **Done (#163), a real defect.** `storage._snapshots` took every `data-*.xlsx` in the folder as a backup: a
   hand-named file such as `data-1.xlsx` was rotated out (deleted), one such as `data-copia.xlsx` sorted as the newest
   and Desfazer restored it (a valid workbook was swapped in silently), and `clear_redo` deleted hand-named files in
   `backups/redo/`. Now only the names the app writes (`data-YYYYMMDD-HHMMSS-ffffff.xlsx`, the only format it ever
   wrote) count. Tests: `test_history.py` (25 actions, `redo/` full, foreign files in both folders, 20 undos then
   `nothing_to_undo`, 20 redos; fails without the fix) and `test_cache.py` (cached grids equal a fresh read after
   each of 10 interleaved writes, undos and redos).

## 5. Real-browser scenarios backlog (e2e), in order

1. **Done (#140).** Worker mode boot: no server, a seeded synthetic `data.xlsx` in the mocked folder, then the dashboard renders. Network allow-list = static only; CSP = 0. Opening the folder writes nothing.
2. **Done for add and undo (#140).** One backup per action (the file before it), `data.xlsx` back byte for byte after Desfazer, the undone state in `backups/redo/`. Redo has no control in the UI yet (the engine has `/redo`): its e2e waits for it.
3. **Done (#164).** Write failure, injected inside the engine worker (the mock's `failWrites` only reaches the page): every write fails with `QuotaExceededError`, or only `data.xlsx` fails with `NoModificationAllowedError` (open in Excel; the copy is written). State 6 with its text, in the indicator and in a toast that stays (the dialog closes: the change is made, QA-D11); `data.xlsx` on disk unchanged; the change is kept in memory and «Descarregar ficheiro» has it; «Tentar outra vez» fails again while the failure lasts, then saves exactly what was kept, with one copy; Desfazer undoes that save. Found QA-D8 and QA-D9.
4. **Done (#164).** Tab closed mid-sync: close the page while a write is pending; the reopened file is the old or the new version, valid xlsx. Two tests: the window closed at several points of a save (right away, as soon as the indicator says «a guardar», after 30, 120 and 250 ms), and, deterministically, with the engine worker's writable held at `write()` or `close()` for a new copy or for `data.xlsx` (patched inside the worker). Every round is reopened in a new window: `data.xlsx` is always a whole old or new version the engine opens; a new file in `backups/` is the file before the save or an empty file that the app does not count; Desfazer then undoes a real save. Found QA-D7.
5. **Done (#76).** Two tabs: lock, «Usar aqui», handover, no double write. Two pages of one browser context (shared OPFS, IndexedDB and Web Locks): the second opens the saved folder read-only, its save is refused before the engine; «Usar aqui» moves the lock and re-reads the folder, so the next save keeps the other tab's change; the tab that lost the lock is refused too. Checked against two regressions: no Web Locks, and «Usar aqui» without re-reading the files. **#302:** two tabs with no saved folder that choose the same one share its lock too; without the fix, both were ready to write.
6. **Done (#109).** External change: rewrite `data.xlsx` mid-session; writes are blocked and the backup is taken before «Usar a versão do ficheiro». The file written from outside is the version before the app's change: the save is refused with nothing written, «Usar a versão do ficheiro» keeps the app's version as the newest copy and never writes `data.xlsx`, the next save starts from the file on disk (one expense on the original, not the old grids: R3), and two Desfazer bring back the file from outside, then the app's version. A second test: coming back to the tab (`visibilitychange`) notices the change before any save. Checked against two regressions: no external-change check, and «Usar a versão do ficheiro» without the copy.
7. **Done (#109).** Permission prompt on the next visit (P4), a denied permission, a lost folder (state 7) and «Descarregar ficheiro». Next visit with the permission at `prompt`: «Continuar com «Casa Teste»?», nothing read or written and no permission asked until «Abrir pasta» (asked once, with a user gesture), then the copy from the last visit still there for Desfazer. Denied: back to «Onde queres guardar os teus dados?» with the reason, the file untouched. Access taken away while the tab was hidden: «Sem acesso à pasta», writes refused, «Dar acesso outra vez» saves again. The folder deleted mid-session: «Sem acesso à pasta» (not «Alterado fora da app», QA-D6), and «Descarregar ficheiro» gives a workbook with the saved data. Checked against three regressions: opening the saved folder without asking, no permission check on coming back, and QA-D6 unfixed.
8. **Done (#141).** Limited mode: open, then edit, then the counter, `beforeunload`, the reminder (fake page clock; at 10 min it only re-renders the same text), and the download content, in Chromium, Firefox and WebKit. In WebKit `page.close({ runBeforeUnload: true })` never closes the page, even with no question pending: the last check navigates instead.
9. Engine crash mid-write: terminate the worker; the banner appears; no duplicate write after the restart.
10. **Done (#162).** Year boundary with the browser clock fixed at 31 Dec 23:59 and at 1 Jan 00:01 (worker mode, where "today" comes from the browser). Playwright's `page.clock` does not reach Web Workers: the spec also fixes `Date` inside the engine worker (`page.on('worker')`), which Python in Pyodide reads.

## 6. Defects found

| ID | Severity | Summary | Status |
|---|---|---|---|
| QA-D1 | Medium (WCAG 1.4.3 failure on every page) | Sidebar group titles ("Dinheiro", "Ferramentas", `.nav-group > .nav-title`) are `#74807a` on `#fafbf9` = **3.95:1** at 11 px in the light theme. 4.5:1 is required. Found by axe in both `dev` and `prod`. | Fixed in `7fb2451`; removed from the e2e baseline `fixtures/known-issues.ts` (2026-12-16). |
| QA-D2 | Medium–High (undo integrity, silent) | **A failed save leaves an orphan backup, so the next Desfazer does nothing.** `workbook_ops._save()` calls `storage.backup()` before `doc.save()`. If the save raises (disk full, I/O, or the `_check_xml` refusal), the backup stays. Repro on the synthetic workbook: copy `shared_path()`; `set_event(2026, 11, "A")` (1 backup); patch `XlsxDoc.save` to raise `OSError(ENOSPC)`; `set_event(2026, 12, "B")` raises; the file is unchanged (correct) but there are now **2 backups**; one `undo()` restores bytes identical to the current file, so the user sees nothing undone. With 20 backups present, the rotation also deletes the oldest real one. Script: `e2e/probes/orphan_backup.py` (`cd backend && .venv/bin/python ../e2e/probes/orphan_backup.py "$PWD"`). | Fixed (2026-12-16): `storage.backup_then` keeps a backup only if the save succeeded or the live file changed, and rotates only after success. The probe now reports 1 backup before and after, and Desfazer works. Engine regression tests in `test_history.py`; e2e E1 in `tests/failed-save.spec.ts` (#159), which fails with the fix removed. |
| QA-D3 | Low (a11y) | The "Tipo" field in the expense dialog: `Field` wraps the `Segmented` radio group in a `<label>`, so the first radio ("Regular") gets the accessible name "Tipo Temporária" instead of "Regular". The radiogroup has no name, and there is no arrow-key navigation inside it. The same `<label>` wrapping also pulls the hint text into the input names (for example "Valor (€) Negativo para reembolsos."). Observed in the ARIA snapshot. axe does not flag it. | Open (frontend, FE-7). |
| QA-D4 | Low (copy) | The UI still shows «Workspace» and «Gerir workspaces» in the sidebar, and «… movimento(s)» and «despesa(s) sem descrição» in default text. This contradicts the CLAUDE.md glossary rules (already known as debt; listed here so it is tracked). | Known debt. |
| QA-D6 | Medium (wrong recovery offered) | **A folder deleted, moved or on an unplugged disk showed «Alterado fora da app».** `folderSync.diskStamp` answered `null` (no data file) for any `NotFoundError`, so the check before a write saw a different stamp and reported `external_change`, offering «Usar a versão do ficheiro» for a file that no longer exists, instead of state 7 «Sem acesso à pasta» (ligar-pasta.md §4.1). Found by §5.7 (#109). | Fixed (#109): on `NotFoundError` for `data.xlsx`, `diskStamp` lists the folder; a folder that is gone throws, which `classify()` reads as `permission_lost`. A folder without `data.xlsx` still answers `null`. Unit test in `folderSync.test.ts`; the e2e fails with the fix removed. |
| QA-D7 | Medium (Desfazer blocked, silent) | **A window closed in the middle of a save could block Desfazer.** The browser creates a new file in `backups/` at `getFileHandle(…, { create: true })`, and its content only lands at `close()`: closed in between, an empty file with a valid copy name stays behind. The engine counted it and Desfazer tried it first, refused it as damaged and never reached the good copies. Closed after the copy and before `data.xlsx`, a copy identical to the file stayed on top: the next Desfazer changed nothing. `data.xlsx` itself was never damaged. Found by §5.4 (#164). | Fixed (#164): `storage._snapshots` ignores empty files (left where they are, not counted, never restored or rotated); `undo`/`redo` drop the newest copies byte-identical to the file (`storage.drop_identical`) before restoring. Engine tests in `test_history.py`; the e2e fails with the fix removed. |
| QA-D8 | Medium–High (no way to get the change out) | **While the folder could not be written, every read failed too, «Descarregar ficheiro» included.** The worker writes the folder after every request, and a failed write replaced the answer of a read with `write_failed`. With a full disk, the button offered to rescue the change did nothing, with no message. Found by §5.3 (#164). | Fixed (#164): in `engine/worker.ts` only a write request answers with the save error; a read answers from memory and the indicator stays in error. The e2e of §5.3 fails with the fix removed. |
| QA-D9 | High (silent data loss, narrow) | **«Tentar outra vez» overwrote a change made outside the app after the failed save.** `sync()` in `engine/worker.ts` did not compare `data.xlsx` with what was last read before writing it: only write requests did. After a failed save, the `sync` control and any read that repeats the save skipped the check. Repro: a save fails because the file is open in Excel; save in Excel and close it; «Tentar outra vez». The Excel version was replaced and was in no copy. Found while building §5.3 (#164). | Fixed (#164): `sync()` checks before writing anything and again right before `data.xlsx` is replaced, and refuses with `external_change` (a missing or empty file has nothing to lose); «Usar a versão do ficheiro» then keeps the app's version as the newest copy, so both survive, and leaving the folder before that asks first. The known stamp follows `data.xlsx` as soon as it is written, so a later failure (a copy not deleted) is not taken for an outside change; an outside change made before that retry is still noticed (#304). Three e2e tests (after a failed save, while a save is under way, a copy not deleted), each failing without its part of the fix; unit tests in `folderStore.test.ts`, `folderSync.test.ts` and `StorageIndicator.test.tsx`. |
| QA-D11 | High (duplicate entries, wrong row deleted) | **An action repeated after a failed save was made twice.** The engine had already made the change in memory, but the worker answered with the save error, so the page kept the form open and the old list on screen. Submitting an expense again added it twice; deleting a goal again deleted the next one, because goals are deleted by row. The same for every other write, Desfazer included. | Fixed (#304): the worker answers with the engine's own answer; the `save_failed` event tells the person the change is not in the folder yet, through the indicator and a toast that stays until it is saved («Tentar outra vez», «Dar acesso outra vez»; if the file was changed outside the app too, «Usar a versão do ficheiro», with where the change made here goes). No «… adicionada» toast meanwhile. A refusal for an outside change is still an error: the file's version, without the change, is what the person will take. The failure also says how many copies there are, so Desfazer is enabled for the change just made; a second click on «Dar acesso outra vez» never opens the folder again over it. Unit tests in `FolderGate.test.tsx`, `folderStore.test.ts`, `useUndo.test.tsx` and `Toast.test.tsx`; e2e in `worker-mode.spec.ts`, which fails without the fix. |
| QA-D5 | Low (copy, dev harness) | When a save fails in the dev harness (FastAPI), the add dialog shows the HTTP reason «Internal Server Error» in English, in `.ui-form-error` with no `role="alert"`, so a screen reader is not told. Found by E1 (#159). The worker mode maps engine errors to codes and pt-PT text; check there when write failures can be injected in the worker. | Open (frontend). |
| QA-D10 | High (silent data loss, narrow) | **A file saved outside the app while the folder was being opened could be overwritten by the next save, with no copy.** `boot()` in `engine/worker.ts` read `data.xlsx` first and took its stamp (size and date) only after copying `backups/` and starting the engine, so the stamp could belong to a version the app had not read. Also through «Usar a versão do ficheiro» and «Usar aqui», which open the folder again. | Fixed (#303): `copyIn` returns the stamp of the file it read. Unit test in `folderSync.test.ts`; e2e in `worker-mode.spec.ts` (choosing the folder and «Usar a versão do ficheiro»), which fails without the fix. Also covered there: a `data.xlsx` that arrives while a chosen file is being copied into an empty folder is kept (the check itself came with #276). |
| QA-D14 | Medium (data loss without a warning) | **Closing the tab with a change that was not in the folder did not ask.** After a failed save the change is only in memory, and the browser's question (`beforeunload`) existed only in limited mode. Found while reviewing #300. | Fixed (#307): `FolderGate.tsx` asks while a change is only in the window: a save under way or failed, and access lost or a file changed outside the app with a change pending. `lost` now records whether there is one, so with everything saved it never asks. Unit tests in `FolderGate.test.tsx` and `folderStore.test.ts`; e2e in `worker-mode.spec.ts`. Each fails without the fix. |

## 7. Execution record

Environment: macOS, Node 20.19, Playwright 1.66.0, Chrome Headless Shell 160, backend venv Python 3.13.
Ports 18765 (API), 15180 (Vite dev) and 15181 (preview). The documented ports 8765 and 5180 were in use by a docker
stack that serves the owner's real workspaces, so the suite never uses them and never reuses a server.

Latest full run (`npx playwright test`): **43 passed, 1 skipped, 0 failed** (the skip is by design: the CSP control
runs only in `prod`). Repeat run (`--repeat-each=3`): 129 passed, 3 skipped, 0 failed, 0 flaky.

Not executed: manual checks in real Safari, Firefox and Edge, and real folders on
OneDrive or iCloud.

## 8. Manual check before closing Phase 2 (#141)

What automation cannot reach: the browser's own picker and permission prompts, two real windows, a real Excel. Run
it on the deployed app in a **new folder with a copy of the workbook** (never the only copy). Note the browser and
version, and any step that differs from the expected result.

**Chrome or Edge, visible window**
1. *Picker and permission.* «Escolher pasta» → the browser's folder picker, then its question about viewing and
   saving files: «Permitir». Expected: the app opens; the indicator shows the folder's name and a saved state.
2. *Next visit.* Close the tab, open the app again. Expected: the browser asks again (unless «Permitir em todas as
   visitas» was chosen); after allowing, the same folder opens with no new picker. Refusing shows «Tentar outra vez».
3. *One change, one copy.* Add an expense. Expected: `backups/` in the folder gets one new file; Desfazer brings
   the file back and the expense disappears.
4. *Two windows.* Open the app in a second window on the same folder. Expected: one of them shows «Esta pasta está
   aberta noutra janela» with «Usar aqui»; «Usar aqui» moves the saving to that window and the other one stops
   saving. A change in either window is never written twice.
5. *Excel opens it (ADR-0008: read only).* With the app open, open `data.xlsx` in Excel. Expected: Excel reads it
   with no repair prompt and the totals match the app. Close Excel without saving.
6. *A change made outside (detected, not supported).* Edit and save a cell in Excel, then go back to the app.
   Expected: «Alterado fora da app»; «Usar a versão do ficheiro» keeps a copy of the app's state in `backups/` first.
   Nothing written by the app mixes the two versions.
7. *Folder on OneDrive or iCloud* (if used): steps 1 and 3 again in a synced folder.

**Firefox and Safari** (automated in Firefox and WebKit, `worker-firefox` and `worker-webkit`; this is the real-browser pass)
8. Expected: «Modo limitado» on entry. «Continuar em modo limitado» → «Abrir ficheiro de dados» → pick the copy.
   Add an expense: the indicator says «1 alteração por descarregar». Reload: the browser asks before leaving.
   «Descarregar ficheiro» saves `data.xlsx` (Safari: in Downloads); open it in Excel and find the expense.
