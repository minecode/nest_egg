"""Convert an old Pé-de-meia workbook to the one format the app opens (ADR-0007, #212).

    cd backend && .venv/bin/python -m scripts.migrate_workbook ENTRADA.xlsx --dry-run
    cd backend && .venv/bin/python -m scripts.migrate_workbook ENTRADA.xlsx --out SAIDA.xlsx

ENTRADA is only read, never changed. The conversion runs on a copy in a temporary folder, through the
engine's normal write path (app/migration.py: one commit, surgical writes, the XML check and the full
recalculation). Then the Sumário's monthly totals of the recalculated copy are compared with the ones of
the original (recalculated the same way); only if every month is equal is the copy written to SAIDA, which
must not exist yet. --dry-run does everything except writing SAIDA.

The output has counts and check results only: no values, names, notes or cell contents, so it can be
shared. Exit code 0 when the conversion is (or, with --dry-run, would be) written; 1 when it was refused
or a check failed (nothing written); 2 for wrong arguments.
"""

from __future__ import annotations

import argparse
import os
import shutil
import sys
import tempfile
from pathlib import Path

DEFAULT_SAVINGS = "Poupanças"
DEFAULT_INVESTMENTS = "Investimentos"


def _plural(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


def _report_lines(plan: dict, done: dict, check: dict) -> list[str]:
    """Counts only (the privacy test checks it)."""
    rules = plan["rule_classic"] + plan["rule_today"] + plan["rule_frozen"]
    out = [
        "Formato de origem: antigo",
        f"Sumário: {_plural(plan['months'], 'mês', 'meses')}",
        f"Regra antiga da poupança: {_plural(rules, 'fórmula reconhecida', 'fórmulas reconhecidas')} "
        f"({plan['rule_classic']} clássicas, {plan['rule_today']} só no futuro, {plan['rule_frozen']} já convertidas)",
        f"Transferências automáticas: {plan['transfers_kept']} passam a reforços da conta de poupança, "
        f"{plan['transfers_dropped']} a partir do mês atual deixam de existir (o dinheiro fica no Disponível)",
        "Folhas a criar: " + (", ".join(f"«{s}»" for s in plan["sheets_to_create"]) or "nenhuma"),
        f"Contas a criar: {done['accounts_created']}",
        f"Movimentos a criar: {done['movements']}",
        f"Colunas novas no Sumário: {plan['new_columns']}",
        f"Colunas do utilizador no Sumário, mantidas: {plan['user_columns']}",
        f"Folhas do utilizador, mantidas: {plan['user_sheets']}",
        f"Verificação: totais iguais em {check['totals_equal']}/{check['months']} meses",
        f"Verificação: investimento, reforços e juros iguais em {check['flows_equal']}/{check['months']} meses "
        "(com as transferências guardadas como reforços)",
        f"Verificação: Poupança e Disponível certos em {check['balances_equal']}/{check['months']} meses "
        f"(iguais nos {check['past_months']} antes do mês atual; depois, menos as transferências que deixam de existir)",
    ]
    return out


def _refuse(msg: str) -> int:
    print(f"Recusado: {msg} Nada foi escrito.", file=sys.stderr)
    return 1


def _copy_bytes(inp, out) -> None:
    shutil.copyfileobj(inp, out)


def _write_new(src: Path, dst: Path) -> None:
    """Copy src to dst, which must not exist. dst is first created empty and exclusively (never an existing file,
    even in a race), the bytes go to a temporary file in the same folder, which then replaces that empty dst. On any
    error both are removed, so no partial dst is ever left."""
    os.close(os.open(dst, os.O_CREAT | os.O_EXCL | os.O_WRONLY))  # FileExistsError if it exists
    fd, tmp = tempfile.mkstemp(prefix=f".{dst.stem}-", suffix=".tmp", dir=dst.parent)
    try:
        with os.fdopen(fd, "wb") as out, open(src, "rb") as inp:
            _copy_bytes(inp, out)
            out.flush()
            os.fsync(out.fileno())
        os.replace(tmp, dst)
    except BaseException:
        for leftover in (tmp, dst):
            try:
                os.unlink(leftover)
            except FileNotFoundError:
                pass
        raise


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="migrate_workbook", description=__doc__.splitlines()[0])
    ap.add_argument("entrada", type=Path, help="o livro antigo (.xlsx); só é lido")
    ap.add_argument("--out", type=Path, help="o livro convertido (.xlsx); não pode existir")
    ap.add_argument("--dry-run", action="store_true", help="faz tudo, verifica, e não escreve nada")
    ap.add_argument("--conta-poupanca", default=DEFAULT_SAVINGS,
                    help=f"nome da conta de poupança a criar (por omissão «{DEFAULT_SAVINGS}»)")
    ap.add_argument("--conta-investimento", default=DEFAULT_INVESTMENTS,
                    help=f"nome da conta de investimento a criar (por omissão «{DEFAULT_INVESTMENTS}»)")
    args = ap.parse_args(argv)

    src: Path = args.entrada
    if not src.is_file():
        return _refuse("o ficheiro de entrada não existe.")
    if args.out is None and not args.dry_run:
        ap.error("indica --out SAIDA.xlsx (ou --dry-run)")
    if args.out is not None:
        if args.out.resolve() == src.resolve():
            return _refuse("a saída não pode ser o ficheiro de entrada.")
        if args.out.exists():
            return _refuse("o ficheiro de saída já existe.")
        if not args.out.parent.is_dir():
            return _refuse("a pasta do ficheiro de saída não existe.")

    from app import accounts as acc
    from app import migration, workbook_format
    from app import workbook_ops as ops
    from app.workbook_cache import forget, workbook_grids

    with tempfile.TemporaryDirectory(prefix="pdm-migrate-") as tmp:
        work = Path(tmp) / "data.xlsx"
        shutil.copyfile(src, work)
        try:
            # the original, recalculated by the engine (the cached values may come from another program)
            ops._commit(work, lambda doc, ctx: {}, make_backup=False)
            values, formulas = workbook_grids(work)
            kind = workbook_format.status(values)
            if kind == workbook_format.CURRENT:
                return _refuse("o ficheiro já está no formato atual.")
            if kind == workbook_format.NEWER:
                return _refuse("o ficheiro é de uma versão mais recente da app.")
            # a copy: the grids are patched in place by the next commit
            before = {acc.SUMMARY: [list(row) for row in values[acc.SUMMARY]]} if acc.SUMMARY in values else {}
            ctx = ops.Context(values, formulas)
            migration.summary_columns(values)  # refuses a Sumário without a column the check needs, by its name
            plan = migration.report(ctx)
            kept, dropped = migration.transfer_plan(ctx)
            cutoff = ops._today().year, ops._today().month
            done = migration.migrate(work, savings=args.conta_poupanca, investments=args.conta_investimento,
                                     make_backup=False)
            after, _ = workbook_grids(work)
            check = migration.check(before, after, cutoff, kept, dropped)
            current = workbook_format.status(after) == workbook_format.CURRENT
        except ops.OpError as exc:  # messages meant for the user: they never carry values
            return _refuse(str(exc))
        except Exception as exc:  # noqa: BLE001 - the type only: a message could carry workbook content
            return _refuse(f"erro inesperado ({type(exc).__name__}).")
        finally:
            forget(work)

        for line in _report_lines(plan, done, check):
            print(line)
        if not check["ok"] or not current:
            print("Resultado: a verificação falhou. Nada foi escrito.")
            return 1
        if args.dry_run:
            print("Resultado: tudo certo. Nada foi escrito (--dry-run).")
            return 0
        try:
            _write_new(work, args.out)
        except FileExistsError:
            return _refuse("o ficheiro de saída já existe.")
        except OSError as exc:  # the type only: a message can carry a path
            return _refuse(f"não foi possível gravar o ficheiro de saída ({type(exc).__name__}).")
        print(f"Resultado: tudo certo. Livro convertido gravado em {args.out}")
        return 0


if __name__ == "__main__":
    sys.exit(main())
