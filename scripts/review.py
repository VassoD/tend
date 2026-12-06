"""tend's daily check: collects facts about every tracked project (git, GitHub, npm, AI model
IDs), then asks a read-only Claude Code agent to review the projects that changed (or were
not reviewed for a week) and records its findings. Stdlib only.

Run daily by launchd (fyi.vassi.tend-review). Facts are collected every run; the agent only
runs when a project needs a review, at most once a day.

    python3 -I scripts/review.py            facts, then a review if one is due
    python3 -I scripts/review.py --facts    facts only (what "Check now" in tend runs)
    python3 -I scripts/review.py --force    review every active project now

Writes data/facts.json and data/review.json. data/projects.json (your projects and todos)
is only read here: the tend server owns it, so nothing in this script can lose a todo.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

DATA_DIR = Path(os.environ.get("TEND_DATA_DIR", Path(__file__).resolve().parent.parent / "data"))
PROJECTS_FILE = DATA_DIR / "projects.json"
FACTS_FILE = DATA_DIR / "facts.json"
REVIEW_FILE = DATA_DIR / "review.json"
# Outside any repo, so the agent loads no project CLAUDE.md.
AGENT_WORKDIR = Path.home() / ".local" / "share" / "project-review"

HOME_BIN = str(Path.home() / ".local" / "bin")
os.environ["PATH"] = os.pathsep.join([HOME_BIN, "/opt/homebrew/bin", "/usr/local/bin", os.environ.get("PATH", "/usr/bin:/bin")])

REVIEW_EVERY = timedelta(days=7)
MIN_GAP_BETWEEN_REVIEWS = timedelta(hours=20)
COMMAND_TIMEOUT_SECONDS = 120
AGENT_TIMEOUT_SECONDS = 1800
AGENT_MODEL = "sonnet"
RECENT_COMMITS_SHOWN = 60
RECENT_COMMITS_DAYS = 21
OUTDATED_SHOWN_PER_DIR = 25
MODEL_LOCATIONS_SHOWN = 3
MAX_SCANNED_FILE_BYTES = 512 * 1024

SEVERITIES = ("high", "medium", "low")
KINDS = ("model", "dependency", "security", "ci", "todo-done", "docs", "other")
FIX_MODELS = ("haiku", "sonnet", "opus")

SKIPPED_FILES = re.compile(r"(^|/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|uv\.lock|Cargo\.lock|.*\.min\.js|.*\.map)$")
SCANNED_EXTENSIONS = {
    ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".rs", ".go", ".rb", ".java", ".kt",
    ".json", ".toml", ".yaml", ".yml", ".env", ".example", ".md", ".mdx", ".txt", ".sh", ".sql",
}
MODEL_ID = re.compile(
    r"""['"`=:]\s*("""
    r"claude-[a-z0-9][a-z0-9.\-]*|gpt-[a-z0-9][a-z0-9.\-]*|o[1-4](?:-mini|-pro|-preview)?(?:-\d{4}-\d{2}-\d{2})?"
    r"|gemini-[a-z0-9][a-z0-9.\-]*|(?:open-)?mistral-[a-z0-9][a-z0-9.\-]*|codestral-[a-z0-9.\-]+|magistral-[a-z0-9.\-]+"
    r"|ministral-[a-z0-9.\-]+|pixtral-[a-z0-9.\-]+|devstral-[a-z0-9.\-]+|voxtral-[a-z0-9.\-]+|text-davinci-\d+"
    r"|text-embedding-[a-z0-9\-]+|command-r[a-z0-9\-+]*|grok-[a-z0-9.\-]+|deepseek-[a-z0-9.\-]+|llama-?\d[a-z0-9.\-]*"
    r""")(?=['"`\s,;)\]]|$)""",
    re.IGNORECASE,
)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(moment: datetime) -> str:
    return moment.isoformat(timespec="seconds")


def parse_iso(value: object) -> "datetime | None":
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def run(args: list, cwd: "Path | None" = None, timeout: int = COMMAND_TIMEOUT_SECONDS, stdin: "str | None" = None) -> "tuple[int, str]":
    try:
        result = subprocess.run(args, cwd=cwd, input=stdin, capture_output=True, text=True, timeout=timeout)
        return result.returncode, result.stdout
    except (OSError, subprocess.TimeoutExpired) as error:
        return -1, str(error)


def read_json(path: Path, fallback: dict) -> dict:
    try:
        parsed = json.loads(path.read_text("utf8"))
        return parsed if isinstance(parsed, dict) else fallback
    except (OSError, json.JSONDecodeError):
        return fallback


def write_json(path: Path, value: dict) -> None:
    descriptor, temporary = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    with os.fdopen(descriptor, "w", encoding="utf8") as handle:
        json.dump(value, handle, indent=2, ensure_ascii=False)
        handle.write("\n")
    os.replace(temporary, path)


def log(message: str) -> None:
    print(f"{iso(now_utc())} {message}", flush=True)


# ---------- facts ----------

def git(path: Path, *args: str) -> str:
    code, output = run(["git", "-C", str(path), *args])
    return output.strip() if code == 0 else ""


def github_repo(path: Path) -> "str | None":
    match = re.search(r"github\.com[:/]([^/\s]+/[^/\s]+?)(?:\.git)?$", git(path, "remote", "get-url", "origin"))
    return match.group(1) if match else None


def gh_json(*args: str) -> object:
    code, output = run(["gh", *args])
    if code != 0:
        return None
    try:
        return json.loads(output)
    except json.JSONDecodeError:
        return None


FAILED_STATUSES = {"failure", "error"}
FAILED_CONCLUSIONS = {"failure", "timed_out", "startup_failure"}


def latest_commit_checks(repo: str, branch: str) -> "dict | None":
    """What GitHub shows next to the branch's latest commit: commit statuses (Vercel, Netlify) and check runs.

    Only that commit counts, so an old failed run of a workflow that no longer runs is never reported as broken.
    """
    commit = gh_json("api", f"repos/{repo}/commits/{branch}")
    if not isinstance(commit, dict) or not commit.get("sha"):
        return None
    sha = commit["sha"]
    status = gh_json("api", f"repos/{repo}/commits/{sha}/status")
    runs = gh_json("api", f"repos/{repo}/commits/{sha}/check-runs?per_page=100")
    checks = []
    for entry in (status or {}).get("statuses", []) if isinstance(status, dict) else []:
        state = entry.get("state")
        result = "failure" if state in FAILED_STATUSES else "pending" if state == "pending" else "success"
        checks.append({"name": entry.get("context", "status"), "result": result, "url": entry.get("target_url") or "", "at": entry.get("updated_at") or ""})
    for entry in (runs or {}).get("check_runs", []) if isinstance(runs, dict) else []:
        if entry.get("status") != "completed":
            result = "pending"
        elif entry.get("conclusion") in FAILED_CONCLUSIONS:
            result = "failure"
        else:
            result = "success"
        checks.append({"name": entry.get("name", "check"), "result": result, "url": entry.get("html_url") or entry.get("details_url") or "", "at": entry.get("completed_at") or entry.get("started_at") or ""})
    if not checks:
        return None
    failing = [check for check in checks if check["result"] == "failure"]
    pending = [check for check in checks if check["result"] == "pending"]
    shown = (failing or pending or checks)[0]
    return {
        "conclusion": "failure" if failing else "pending" if pending else "success",
        "workflowName": shown["name"],
        "url": shown["url"],
        "at": shown["at"],
        "sha": sha,
        "subject": (commit.get("commit", {}).get("message") or "").split("\n")[0],
        "failing": [check["name"] for check in failing],
    }


def github_facts(repo: str) -> dict:
    default_branch = gh_json("repo", "view", repo, "--json", "defaultBranchRef")
    branch = (default_branch or {}).get("defaultBranchRef", {}).get("name") if isinstance(default_branch, dict) else None
    facts: dict = {"repo": repo, "defaultBranch": branch}
    if branch:
        ci = latest_commit_checks(repo, branch)
        if ci:
            facts["ci"] = ci
    pulls = gh_json("pr", "list", "-R", repo, "--state", "open", "--limit", "50", "--json", "number,title,url,isDraft,author")
    if isinstance(pulls, list):
        me = gh_json("api", "user")
        login = me.get("login") if isinstance(me, dict) else None
        facts["openPullRequests"] = len(pulls)
        facts["myPullRequests"] = [
            {"number": pull["number"], "title": pull["title"], "url": pull["url"], "isDraft": pull["isDraft"]}
            for pull in pulls
            if login and pull.get("author", {}).get("login") == login
        ]
    return facts


def major(version: object) -> "int | None":
    match = re.match(r"\D*(\d+)", version) if isinstance(version, str) else None
    return int(match.group(1)) if match else None


def npm_facts(path: Path, tracked: list) -> "tuple[list, dict, list]":
    """Outdated packages and audit counts for every npm folder that is installed."""
    outdated: list = []
    vulnerabilities = {"critical": 0, "high": 0, "moderate": 0, "low": 0}
    notes: list = []
    lock_dirs = sorted({str(Path(file).parent) for file in tracked if Path(file).name == "package-lock.json"})
    for relative in lock_dirs:
        folder = path / relative
        label = "." if relative == "." else relative
        if not (folder / "node_modules").is_dir():
            notes.append(f"{label}: npm packages not installed, not checked")
            continue
        _, output = run(["npm", "outdated", "--json"], cwd=folder)
        try:
            packages = json.loads(output or "{}")
        except json.JSONDecodeError:
            packages = {}
        rows = []
        for name, info in packages.items() if isinstance(packages, dict) else []:
            if not isinstance(info, dict) or "latest" not in info:
                continue
            current = info.get("current")
            rows.append({
                "dir": label, "name": name, "current": current, "wanted": info.get("wanted"), "latest": info["latest"],
                "major": major(current) is not None and major(current) != major(info["latest"]),
            })
        rows.sort(key=lambda row: (not row["major"], row["name"]))
        outdated.extend(rows[:OUTDATED_SHOWN_PER_DIR])
        _, output = run(["npm", "audit", "--json"], cwd=folder)
        try:
            counts = json.loads(output or "{}").get("metadata", {}).get("vulnerabilities", {})
            for level in vulnerabilities:
                vulnerabilities[level] += int(counts.get(level, 0))
        except (json.JSONDecodeError, AttributeError, ValueError):
            notes.append(f"{label}: npm audit gave no answer")
    for file in tracked:
        name = Path(file).name
        if name in ("yarn.lock", "pnpm-lock.yaml", "uv.lock", "Cargo.toml", "go.mod", "requirements.txt") and file.count("/") <= 2:
            notes.append(f"{file}: not checked by the script (the agent reads it)")
    return outdated, vulnerabilities, notes


def model_facts(path: Path, tracked: list) -> list:
    found: dict = {}
    for file in tracked:
        suffix = Path(file).suffix.lower() or Path(file).name.lower()
        if SKIPPED_FILES.search(file) or (suffix not in SCANNED_EXTENSIONS and not Path(file).name.startswith(".env")):
            continue
        full = path / file
        try:
            if full.stat().st_size > MAX_SCANNED_FILE_BYTES:
                continue
            lines = full.read_text("utf8", errors="ignore").splitlines()
        except OSError:
            continue
        for number, line in enumerate(lines, start=1):
            for match in MODEL_ID.finditer(line):
                model = match.group(1).lower()
                if not (re.search(r"\d", model) or model.endswith("-latest")):
                    continue
                entry = found.setdefault(model, {"id": model, "count": 0, "locations": []})
                entry["count"] += 1
                if len(entry["locations"]) < MODEL_LOCATIONS_SHOWN:
                    entry["locations"].append(f"{file}:{number}")
    return sorted(found.values(), key=lambda entry: entry["id"])


def project_facts(project: dict, last_reviewed: "datetime | None") -> dict:
    facts: dict = {"slug": project["slug"], "checkedAt": iso(now_utc())}
    path = Path(os.path.expanduser(project.get("path", "")))
    if not project.get("path") or not path.is_dir():
        facts["error"] = f"folder not found: {project.get('path', '(no path)')}"
        return facts
    since = iso(last_reviewed or now_utc() - REVIEW_EVERY)
    facts["branch"] = git(path, "branch", "--show-current")
    last = git(path, "log", "-1", "--format=%cI%x09%s")
    if last:
        date, _, subject = last.partition("\t")
        facts["lastCommit"] = {"date": date, "subject": subject}
    facts["commitsSinceReview"] = int(git(path, "rev-list", "--count", f"--since={since}", "HEAD") or 0)
    facts["recentCommits"] = [
        {"date": date, "subject": subject}
        for date, _, subject in (line.partition("\t") for line in git(path, "log", f"--since={RECENT_COMMITS_DAYS} days ago", f"-{RECENT_COMMITS_SHOWN}", "--format=%cI%x09%s").splitlines() if line)
    ]
    facts["uncommitted"] = len([line for line in git(path, "status", "--porcelain").splitlines() if line])
    tracked = [file for file in git(path, "ls-files").splitlines() if file]
    repo = project.get("repo") or github_repo(path)
    if repo:
        facts["github"] = github_facts(repo)
    facts["outdated"], facts["vulnerabilities"], facts["notes"] = npm_facts(path, tracked)
    facts["models"] = model_facts(path, tracked)
    return facts


# ---------- review ----------

AGENT_PROMPT = """You review the user's software projects once a day at most, read-only. Today is {today}.
You cannot change any file. Your answer is parsed by a script, so reply with one JSON object and nothing else.

For each project below, look for things that are broken or will break, and say what to do:
- AI model IDs (listed under "models"): check each provider's official deprecation or models page
  (Anthropic, OpenAI, Google, Mistral...) with WebSearch/WebFetch. Report IDs that are retired,
  deprecated, or have a shutdown date, with the date and the provider's suggested replacement.
  Do not report a model only because a newer one exists.
- Dependencies: report outdated majors that matter (framework, SDK, security, end of life), not every
  bump. For files the script did not check (yarn, uv, Cargo...), read the manifest and judge the
  important ones. Report audit vulnerabilities that are high or critical.
- CI: a failing run on the default branch.
- Open todos: if the recent commits or the code show a todo is done, report it with kind "todo-done",
  its todoId, and the commit as evidence. Never guess: no evidence, no finding.
- Anything else clearly broken or risky that you notice while reading (docs that contradict code,
  a missing privacy notice on a public server...). Keep it short and concrete.

Rules:
- Only report what you verified. Put the source (URL, file:line, commit) in "evidence".
- When the issue has a date (a model shutdown, an end of life, a deadline), put it in "dueDate" as YYYY-MM-DD,
  past or future. Only dates you read on the source; otherwise null.
- Keep finding ids stable across runs: "<kind>:<short-subject>", lowercase, e.g. "model:gpt-4o-2024-05-13",
  "dependency:next-14", "todo-done:<todoId>". Reuse an id from "previousFindings" when it is the same issue.
- Do not report ids listed in "dismissed".
- For each finding Claude could fix in code, pick the smallest model that will do it well, with one sentence why
  ("fixModel", "fixModelWhy"). Same scale as tend's own (src/server/model-pick.ts):
  - haiku: a mechanical change with an obvious answer, in one or two places: swap a model id, bump a patch or
    minor version, fix a typo or a doc line, delete a stale file.
  - sonnet: an ordinary change with a known approach, across a few files: a major bump with small API changes,
    an audit fix in the lockfile, a small feature, a bug whose cause is clear.
  - opus: the cause is unknown or the change is risky: a failing build or deploy to investigate, a framework
    major upgrade, security or auth, data or migrations, a change across many files.
  For "todo-done", or anything that is not a code change, use null for both.
- Never use em dashes. Plain, short sentences.

Reply with exactly this shape:
{{"summary": "one or two sentences for the whole run",
  "projects": {{"<slug>": [{{"id": "...", "severity": "high|medium|low", "kind": "model|dependency|security|ci|todo-done|docs|other",
    "title": "short", "detail": "what is wrong and what to do", "evidence": "source", "suggestedTodo": "todo text or null",
    "todoId": "id of the todo, only for todo-done, else null", "dueDate": "YYYY-MM-DD or null",
    "fixModel": "haiku|sonnet|opus or null", "fixModelWhy": "one sentence or null"}}]}}}}
Every project below must appear under "projects", with an empty list when there is nothing to report.

Projects to review:
{projects}
"""


def due_for_review(project: dict, facts: dict, last_reviewed: "datetime | None", force: bool) -> bool:
    if project.get("status") != "active" or "error" in facts:
        return False
    if force or last_reviewed is None:
        return True
    return facts.get("commitsSinceReview", 0) > 0 or now_utc() - last_reviewed >= REVIEW_EVERY


def project_brief(project: dict, facts: dict, todos: list, previous: list) -> dict:
    return {
        "slug": project["slug"],
        "name": project["name"],
        "path": str(Path(os.path.expanduser(project["path"]))),
        "facts": facts,
        "openTodos": [{"todoId": todo["id"], "text": todo["text"]} for todo in todos if todo.get("project") == project["slug"] and not todo.get("done")],
        "previousFindings": [{"id": finding["id"], "title": finding["title"]} for finding in previous if finding.get("project") == project["slug"]],
    }


def extract_json(text: str) -> "dict | None":
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        parsed = json.loads(text[start:end + 1])
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def clean_finding(slug: str, raw: object, todo_ids: set) -> "dict | None":
    if not isinstance(raw, dict):
        return None
    text = lambda key: raw.get(key).strip() if isinstance(raw.get(key), str) else ""
    # The agent sees previous ids as "<slug>/<key>" and often echoes them whole; keep only the key so ids stay stable.
    raw_id = text("id").lower().removeprefix(f"{slug}/")
    finding_id = re.sub(r"[^a-z0-9:._\-]", "-", raw_id)[:120]
    if not finding_id or not text("title") or raw.get("severity") not in SEVERITIES or raw.get("kind") not in KINDS:
        return None
    todo_id = text("todoId")
    due_date = text("dueDate")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", due_date):
        due_date = ""
    if raw["kind"] == "todo-done" and todo_id not in todo_ids:
        return None
    fix_model = text("fixModel").lower()
    picked = {"fixModel": fix_model, "fixModelWhy": text("fixModelWhy")} if fix_model in FIX_MODELS else {}
    return {
        "id": f"{slug}/{finding_id}", "project": slug, "severity": raw["severity"], "kind": raw["kind"],
        "title": text("title"), "detail": text("detail"), "evidence": text("evidence"),
        "suggestedTodo": text("suggestedTodo") or None, "todoId": todo_id or None, "dueDate": due_date or None,
        **picked,
    }


def run_agent(briefs: list, dismissed: list) -> "dict | None":
    AGENT_WORKDIR.mkdir(parents=True, exist_ok=True)
    payload = json.dumps({"projects": briefs, "dismissed": dismissed}, indent=1, ensure_ascii=False)
    prompt = AGENT_PROMPT.format(today=now_utc().date().isoformat(), projects=payload)
    args = [
        "claude", "-p", "--model", AGENT_MODEL, "--output-format", "text",
        "--allowedTools", "Read,Grep,Glob,WebSearch,WebFetch",
        "--disallowedTools", "Bash,Edit,Write,NotebookEdit",
    ]
    for brief in briefs:
        args += ["--add-dir", brief["path"]]
    code, output = run(args, cwd=AGENT_WORKDIR, timeout=AGENT_TIMEOUT_SECONDS, stdin=prompt)
    if code != 0:
        log(f"agent failed (exit {code}): {output[-500:]}")
        return None
    parsed = extract_json(output)
    if parsed is None:
        log(f"agent answer was not JSON: {output[-500:]}")
    return parsed


def notify(title: str, message: str) -> None:
    script = f"display notification {json.dumps(message)} with title {json.dumps(title)}"
    run(["osascript", "-e", script])


def main(argv: list) -> int:
    facts_only, force = "--facts" in argv, "--force" in argv
    data = read_json(PROJECTS_FILE, {})
    projects = [project for project in data.get("projects", []) if isinstance(project, dict) and project.get("slug") and project.get("status") != "archived"]
    if not projects:
        log(f"no projects in {PROJECTS_FILE}")
        return 1
    review = read_json(REVIEW_FILE, {"findings": [], "lastReviewedAt": {}, "seenFindingIds": []})
    last_reviewed = {slug: parse_iso(value) for slug, value in review.get("lastReviewedAt", {}).items()}

    with ThreadPoolExecutor(max_workers=4) as pool:
        collected = list(pool.map(lambda project: project_facts(project, last_reviewed.get(project["slug"])), projects))
    facts_by_slug = {facts["slug"]: facts for facts in collected}
    write_json(FACTS_FILE, {"checkedAt": iso(now_utc()), "projects": facts_by_slug})
    log(f"facts written for {len(collected)} projects")
    if facts_only:
        return 0

    last_run = parse_iso(review.get("ranAt"))
    if not force and last_run and now_utc() - last_run < MIN_GAP_BETWEEN_REVIEWS:
        log("reviewed less than 20 hours ago, skipping the agent")
        return 0
    due = [project for project in projects if due_for_review(project, facts_by_slug[project["slug"]], last_reviewed.get(project["slug"]), force)]
    if not due:
        log("no project changed since its last review, skipping the agent")
        return 0

    todos = [todo for todo in data.get("todos", []) if isinstance(todo, dict)]
    dismissed = [item for item in data.get("dismissed", []) if isinstance(item, str)]
    previous = [finding for finding in review.get("findings", []) if isinstance(finding, dict)]
    log(f"reviewing {', '.join(project['slug'] for project in due)}")
    answer = run_agent([project_brief(project, facts_by_slug[project["slug"]], todos, previous) for project in due], dismissed)
    if answer is None:
        return 1

    todo_ids = {todo["id"] for todo in todos if isinstance(todo.get("id"), str)}
    reviewed = {project["slug"] for project in due}
    first_seen = {finding["id"]: finding.get("firstSeenAt") for finding in previous}
    ran_at = iso(now_utc())
    fresh = []
    by_project = answer.get("projects") if isinstance(answer.get("projects"), dict) else {}
    for slug in reviewed:
        for raw in by_project.get(slug, []) if isinstance(by_project.get(slug), list) else []:
            finding = clean_finding(slug, raw, todo_ids)
            if finding:
                finding["firstSeenAt"] = first_seen.get(finding["id"]) or ran_at
                fresh.append(finding)
    kept = [finding for finding in previous if finding.get("project") not in reviewed]
    seen = set(review.get("seenFindingIds", []))
    new = [finding for finding in fresh if finding["id"] not in seen and finding["id"] not in dismissed]

    review.update({
        "ranAt": ran_at,
        "summary": answer.get("summary") if isinstance(answer.get("summary"), str) else "",
        "findings": kept + fresh,
        "lastReviewedAt": {**review.get("lastReviewedAt", {}), **{slug: ran_at for slug in reviewed}},
        "seenFindingIds": sorted(seen | {finding["id"] for finding in fresh}),
    })
    write_json(REVIEW_FILE, review)
    log(f"review written: {len(fresh)} findings, {len(new)} new")
    if new:
        projects_hit = len({finding["project"] for finding in new})
        notify("tend", f"{len(new)} new finding{'s' if len(new) != 1 else ''} in {projects_hit} project{'s' if projects_hit != 1 else ''}. Open localhost:4747")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
