# tend

A local dashboard for your projects: the todos you would otherwise forget, and a daily review that catches what rots (retired AI models, outdated packages, security advisories, failing CI).

Runs only on your machine, on http://localhost:4747. Your data stays in `data/` and is never committed.

## Run

```sh
npm install
npm run build      # the page
npm start          # the server on 127.0.0.1:4747
npm run dev        # page with hot reload on :5173 (run `npm run dev:server` beside it)
npm run check      # typecheck, lint, tests
```

## Data

| File | Written by | Holds |
| --- | --- | --- |
| `data/projects.json` | the server (the page) | projects, your todos, dismissed findings |
| `data/facts.json` | `scripts/review.py` | git, CI, PRs, npm outdated/audit, AI model IDs per project |
| `data/review.json` | `scripts/review.py` | the agent's findings |
| `data/fixes/<id>.json` | the server | each Fix it run: steps, files changed, summary, branch |

Projects are listed in `data/projects.json` (`slug`, `name`, `path`, `status`: active, paused or archived).

## The daily review

`python3 -I scripts/review.py` collects facts every run. When a project changed since its last review, or was not reviewed for 7 days, it asks a read-only Claude Code agent (`claude -p`, only Read, Grep, Glob, WebSearch, WebFetch) to judge them, at most once a day. New findings raise a Mac notification. `--facts` checks facts only; `--force` reviews every active project now.

Schedule it with launchd (daily at 9:15) so it runs without you.

## Fix it

"Fix it" (or `f` twice) hands one item to Claude Code and shows its progress on the Fix page: reading, changing, checking, ready.

- Claude works in its own git worktree, on a new `fix/...` branch from the default branch. Your checkout is never touched.
- It runs `claude -p --output-format stream-json` with only Read, Edit, Write, Glob, Grep, Bash, WebSearch, Skill and Task, and no MCP servers (`--tools`, `--strict-mcp-config`). Bash is limited to the project's tests, lint, typecheck and read-only git. It cannot install packages, commit, push, delete files or use curl. Anything else is refused and shown as "Not allowed".
- Claude writes its plan first, and the page ticks it off as it goes, with tend's gardener walking from Reading to Ready.
- When it is done you read the summary and the diff. "Keep it" commits on the branch and removes the worktree, nothing is pushed. "Throw it away" removes both.
- One fix at a time, stopped after 20 minutes. Your Claude Code settings and hooks apply.

| Variable | Default | Purpose |
| --- | --- | --- |
| `TEND_FIX_MODEL` | `opus` | the model Claude Code uses for fixes |
| `TEND_CLAUDE` | `claude` | the Claude Code command |
| `TEND_WORKTREES` | `~/.local/share/tend/worktrees` | where the worktrees live |

## Keys

`j`/`k` move, `x` done or take on, `f` `f` let Claude fix it, `n` not today, `d` not a problem, `⌫⌫` delete, `a` write something down, `r` check now, `b`/`p` brief or projects, `esc` close the open item.

## Security

The server listens on 127.0.0.1 only, refuses requests whose host is not local (DNS rebinding), and changes need a custom header and a local origin, so another website cannot change your data.
