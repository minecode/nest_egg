#!/usr/bin/env python3
"""Keep the GitHub plan board in step with the commits on origin/main.

Every plan item (P0-1, FE-3, QA-D2, R-7, …) is one issue in minecode/nest_egg,
on the org Project "Pé-de-meia — plano", with its ID in the "Plan ID" field.
Work reaches main as one squash-merged PR per issue, so each commit subject
starts with its issue number ("#51 Make undo atomic (#170)"; the trailing
"(#170)" is the PR and is ignored). "Refs #N" / "Closes #N" lines in the body
add more references; GitHub closes the issue on "Closes".

For every issue referenced by a commit on origin/main, this script:
- sets the board fields "Commit" and "Commit date" to its latest commit;
- moves Status from "Todo" to "In Progress" while the issue is open, and to
  "Done" once it is closed;
- reports commits that reference no issue and references to unknown issues.

Dry run by default; pass --apply to write. Needs `gh` logged in with access to
minecode (scopes: repo, project). Uses only commit metadata: never reads
workbook or statement files.

    python3 scripts/sync_plan_board.py            # show what would change
    python3 scripts/sync_plan_board.py --apply    # do it
"""
import argparse
import json
import re
import subprocess
import sys

REPO = "minecode/nest_egg"
OWNER = "minecode"
PROJECT_TITLE = "Pé-de-meia — plano"
REV = "origin/main"

SUBJECT_RE = re.compile(r"^#(\d+) ")
REF_RE = re.compile(r"\b(?:Refs|Closes|Fixes|Resolves)\b:?\s+((?:#\d+[,\s]*)+)", re.I)
NUM_RE = re.compile(r"#(\d+)")


def run(args, cwd=None):
    r = subprocess.run(args, cwd=cwd, capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"Failed: {' '.join(args[:4])} …\n{r.stderr.strip()}")
    return r.stdout


def gh_json(args):
    return json.loads(run(["gh"] + args))


def commits(root):
    out = run(["git", "log", "--reverse", "--format=%H%x1f%h%x1f%ad%x1f%s%x1f%B%x1e",
               "--date=short", REV], cwd=root)
    for rec in out.split("\x1e"):
        rec = rec.strip("\n")
        if not rec:
            continue
        full, short, date, subject, body = rec.split("\x1f")
        m = SUBJECT_RE.match(subject)
        refs = [int(m.group(1))] if m else []
        for m in REF_RE.finditer(body):
            refs += [int(n) for n in NUM_RE.findall(m.group(1)) if int(n) not in refs]
        yield {"full": full, "short": short, "date": date, "subject": subject, "refs": refs}


def board():
    projects = gh_json(["project", "list", "--owner", OWNER, "--limit", "100", "--format", "json"])["projects"]
    proj = next((p for p in projects if p["title"] == PROJECT_TITLE), None)
    if not proj:
        sys.exit(f"Project «{PROJECT_TITLE}» not found in {OWNER}.")
    num = str(proj["number"])
    fields = {f["name"]: f for f in gh_json(["project", "field-list", num, "--owner", OWNER,
                                             "--limit", "100", "--format", "json"])["fields"]}
    for name in ("Status", "Commit", "Commit date", "Plan ID"):
        if name not in fields:
            sys.exit(f"Project field «{name}» is missing.")
    items = gh_json(["project", "item-list", num, "--owner", OWNER, "--limit", "5000",
                     "--format", "json"])["items"]
    by_number = {i["content"]["number"]: i for i in items
                 if i.get("content", {}).get("repository") == REPO and "number" in i.get("content", {})}
    return num, proj["id"], fields, by_number


def status_option(fields, name):
    return next(o["id"] for o in fields["Status"]["options"] if o["name"] == name)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--apply", action="store_true", help="write to GitHub (default: dry run)")
    ap.add_argument("--no-fetch", action="store_true", help=f"do not git fetch before reading {REV}")
    args = ap.parse_args()

    root = run(["git", "rev-parse", "--show-toplevel"]).strip()
    if not args.no_fetch:
        run(["git", "fetch", "--quiet", "origin", "main"], cwd=root)

    all_commits = list(commits(root))
    issues = {i["number"]: i for i in gh_json(["issue", "list", "-R", REPO, "--state", "all",
                                               "--limit", "5000", "--json", "number,state,title"])}
    num, pid, fields, by_number = board()

    latest, unlinked, unknown = {}, [], []
    for c in all_commits:
        if not c["refs"]:
            unlinked.append(c)
        for n in c["refs"]:
            if n in issues:
                latest[n] = c
            else:
                unknown.append((c, n))

    changes, off_board = [], []
    for n, c in sorted(latest.items()):
        item = by_number.get(n)
        if not item:
            off_board.append((n, c))
            continue
        edits = []
        if item.get("commit") != c["short"]:
            edits.append((fields["Commit"]["id"], ["--text", c["short"]], f"Commit={c['short']}"))
        if item.get("commit date") != c["date"]:
            edits.append((fields["Commit date"]["id"], ["--date", c["date"]], f"Data={c['date']}"))
        status = item.get("status")
        if issues[n]["state"] == "CLOSED":
            want = "Done"
        else:
            want = "In Progress" if status in (None, "", "Todo") else status
        if want != status:
            edits.append((fields["Status"]["id"], ["--single-select-option-id", status_option(fields, want)],
                          f"Status={want}"))
        if edits:
            changes.append((n, item["id"], edits))

    print(f"{len(all_commits)} commits on {REV}; {len(latest)} issues referenced; "
          f"{len(changes)} board items to update.")
    for n, _, edits in changes:
        print(f"  ~ #{n} {issues[n]['title'][:60]}: {', '.join(e[2] for e in edits)}")
    for n, c in off_board:
        print(f"  ! #{n} is referenced by {c['short']} but is not on the board")
    for c in unlinked:
        print(f"  ? {c['short']} {c['subject'][:70]}: subject does not start with '#N' and no 'Refs #N'")
    for c, n in unknown:
        print(f"  ! {c['short']} references #{n}, which does not exist")
    unpushed = run(["git", "rev-list", "--count", f"{REV}..HEAD"], cwd=root).strip()
    if unpushed != "0":
        print(f"Note: {unpushed} local commits are not on {REV} yet and are skipped until pushed.")
    if not args.apply:
        if changes:
            print("Dry run: nothing written. Re-run with --apply.")
        return

    for n, item_id, edits in changes:
        for fid, value, _ in edits:
            run(["gh", "project", "item-edit", "--id", item_id, "--project-id", pid,
                 "--field-id", fid] + value)
        print(f"updated #{n}", flush=True)
    print(f"Board: https://github.com/orgs/{OWNER}/projects/{num}")


if __name__ == "__main__":
    main()
