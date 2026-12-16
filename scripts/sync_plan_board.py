#!/usr/bin/env python3
"""Mirror pushed commits onto the GitHub plan board.

For every commit on origin/main that has no issue yet, create one in
minecode/nest_egg (title = commit subject, body = commit link + message with
bullets as checked tasks), close it as completed and add it to the org Project
"Pé-de-meia — plano" with Status Done, "Commit", "Data do commit" and
"ID do plano". Commits are matched to issues by the full hash in the body, so
running it again only touches new commits. Issues left half-done by an
interrupted run (not on the board) are closed and added.

Dry run by default; pass --apply to write. Needs `gh` logged in as an account
with access to minecode (scopes: repo, project). Uses only commit metadata:
never reads workbook or statement files.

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

ID_RE = re.compile(r"\b(P\d-\d+|FE-\d+|DW-\d+|ADR-\d+|M\d+|0\.\d+)\b")
COMMIT_URL_RE = re.compile(r"/commit/([0-9a-f]{40})")
PLAN_COLORS = {"P0": "b60205", "P1": "d93f0b", "P2": "fbca04", "FE": "1d76db",
               "DW": "5319e7", "ADR": "0e8a16", "M": "c5def5", "0.": "bfdadc"}
OTHER_COLORS = {"backend": "006b75", "frontend": "0052cc", "docs": "0075ca",
                "infra": "666666", "privacidade": "e99695"}


def run(args, cwd=None):
    r = subprocess.run(args, cwd=cwd, capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"Failed: {' '.join(args[:4])} …\n{r.stderr.strip()}")
    return r.stdout


def gh_json(args):
    return json.loads(run(["gh"] + args))


# --- commits -----------------------------------------------------------------

def commits(root):
    out = run(["git", "log", "--reverse", "--format=%H%x1f%h%x1f%ad%x1f%s%x1f%b%x1e",
               "--date=short", REV], cwd=root)
    for rec in out.split("\x1e"):
        rec = rec.strip("\n")
        if not rec:
            continue
        full, short, date, subject, body = rec.split("\x1f")
        files = run(["git", "show", "--name-only", "--format=", full], cwd=root).split()
        yield {"full": full, "short": short, "date": date, "subject": subject,
               "body": body, "files": files}


def plan_ids(subject):
    m = re.search(r"\(([^()]*)\)\s*$", subject)
    return ID_RE.findall(m.group(1)) if m else []


def labels_for(c):
    areas = set()
    for f in c["files"]:
        if f.startswith("backend/"):
            areas.add("backend")
        if f.startswith("frontend/"):
            areas.add("frontend")
        if f.startswith("docs/") or f.endswith(".md"):
            areas.add("docs")
        if f.startswith((".github/", "scripts/", "e2e/")) or "docker" in f.lower():
            areas.add("infra")
    extra = ["privacidade"] if "fictitious" in c["subject"].lower() else []
    return plan_ids(c["subject"]) + sorted(areas) + extra


def issue_body(c):
    lines = [l for l in c["body"].splitlines() if not l.startswith("Co-Authored-By:")]
    text = re.sub(r"(?m)^- ", "- [x] ", "\n".join(lines).strip())
    if "- [x] " not in text:
        text = (text + "\n\n" if text else "") + "- [x] Implementado e commitado"
    files = c["files"]
    top = sorted({f.split("/")[0] + ("/" if "/" in f else "") for f in files})
    foot = (f"<sub>{len(files)} ficheiros alterados em: {', '.join(top)}</sub>" if files
            else "<sub>Commit sem alterações de ficheiros.</sub>")
    return (f"**Commit:** https://github.com/{REPO}/commit/{c['full']} "
            f"(`{c['short']}`, {c['date']})\n\n{text}\n\n{foot}")


def label_color(name):
    for prefix, color in PLAN_COLORS.items():
        if name.startswith(prefix):
            return color
    return OTHER_COLORS.get(name, "ededed")


# --- GitHub ------------------------------------------------------------------

def existing_issues():
    """Map full commit hash -> {number, state, url} for issues already mirrored."""
    issues = gh_json(["issue", "list", "-R", REPO, "--state", "all", "--limit", "5000",
                      "--json", "number,state,url,body"])
    found = {}
    for i in issues:
        m = COMMIT_URL_RE.search(i["body"] or "")
        if m:
            found[m.group(1)] = i
    return found


def board():
    projects = gh_json(["project", "list", "--owner", OWNER, "--limit", "100", "--format", "json"])["projects"]
    proj = next((p for p in projects if p["title"] == PROJECT_TITLE), None)
    if not proj:
        sys.exit(f"Project «{PROJECT_TITLE}» not found in {OWNER}.")
    num = str(proj["number"])
    fields = {f["name"]: f for f in gh_json(["project", "field-list", num, "--owner", OWNER,
                                             "--limit", "100", "--format", "json"])["fields"]}
    for name in ("Status", "Commit", "Data do commit", "ID do plano"):
        if name not in fields:
            sys.exit(f"Project field «{name}» is missing.")
    items = gh_json(["project", "item-list", num, "--owner", OWNER, "--limit", "5000",
                     "--format", "json"])["items"]
    on_board = {i["content"].get("number") for i in items
                if i.get("content", {}).get("repository") == REPO}
    return num, proj["id"], fields, on_board


def put_on_board(c, url, num, pid, fields):
    item = gh_json(["project", "item-add", num, "--owner", OWNER, "--url", url, "--format", "json"])["id"]
    done = next(o["id"] for o in fields["Status"]["options"] if o["name"] == "Done")
    edits = [(fields["Status"]["id"], ["--single-select-option-id", done]),
             (fields["Data do commit"]["id"], ["--date", c["date"]]),
             (fields["Commit"]["id"], ["--text", c["short"]])]
    ids = plan_ids(c["subject"])
    if ids:
        edits.append((fields["ID do plano"]["id"], ["--text", ", ".join(ids)]))
    for fid, value in edits:
        run(["gh", "project", "item-edit", "--id", item, "--project-id", pid, "--field-id", fid] + value)


def close(c, ref):
    run(["gh", "issue", "close", str(ref), "-R", REPO, "--reason", "completed",
         "--comment", f"Concluída no commit {c['full']}."])


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--apply", action="store_true", help="write to GitHub (default: dry run)")
    ap.add_argument("--no-fetch", action="store_true", help=f"do not git fetch before reading {REV}")
    args = ap.parse_args()

    root = run(["git", "rev-parse", "--show-toplevel"]).strip()
    if not args.no_fetch:
        run(["git", "fetch", "--quiet", "origin", "main"], cwd=root)
    run(["gh", "repo", "view", REPO, "--json", "name"])  # fails early without access

    all_commits = list(commits(root))
    issues = existing_issues()
    num, pid, fields, on_board = board()

    new = [c for c in all_commits if c["full"] not in issues]
    repair = [(c, issues[c["full"]]) for c in all_commits
              if c["full"] in issues and issues[c["full"]]["number"] not in on_board]

    print(f"{len(all_commits)} commits on {REV}, {len(issues)} already mirrored, "
          f"{len(new)} new, {len(repair)} to repair.")
    for c in new:
        print(f"  + {c['short']} {c['date']} {c['subject']}  {labels_for(c)}")
    for c, i in repair:
        print(f"  ~ #{i['number']} {c['short']} not on the board")
    unpushed = run(["git", "rev-list", "--count", f"{REV}..HEAD"], cwd=root).strip()
    if unpushed != "0":
        print(f"Note: {unpushed} local commits are not on {REV} yet and are skipped until pushed.")
    if not args.apply:
        if new or repair:
            print("Dry run: nothing written. Re-run with --apply.")
        return

    wanted = {l for c in new for l in labels_for(c)}
    have = {l["name"] for l in gh_json(["label", "list", "-R", REPO, "--limit", "500", "--json", "name"])}
    for name in sorted(wanted - have):
        run(["gh", "label", "create", name, "-R", REPO, "--color", label_color(name)])

    for c, i in repair:
        if i["state"] == "OPEN":
            close(c, i["number"])
        put_on_board(c, i["url"], num, pid, fields)
        print(f"repaired {c['short']} -> {i['url']}", flush=True)

    for c in new:
        cmd = ["gh", "issue", "create", "-R", REPO, "--title", c["subject"], "--body", issue_body(c)]
        for name in labels_for(c):
            cmd += ["--label", name]
        url = run(cmd).strip().splitlines()[-1]
        close(c, url)
        put_on_board(c, url, num, pid, fields)
        print(f"{c['short']} -> {url}", flush=True)

    print(f"Board: https://github.com/orgs/{OWNER}/projects/{num}")


if __name__ == "__main__":
    main()
