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

Projects are listed in `data/projects.json` (`slug`, `name`, `path`, `status`: active, paused or archived).

## The daily review

`python3 -I scripts/review.py` collects facts every run. When a project changed since its last review, or was not reviewed for 7 days, it asks a read-only Claude Code agent (`claude -p`, only Read, Grep, Glob, WebSearch, WebFetch) to judge them, at most once a day. New findings raise a Mac notification. `--facts` checks facts only; `--force` reviews every active project now.

Schedule it with launchd (daily at 9:15) so it runs without you.

## Keys

`j`/`k` move, `x` done or accept, `d` dismiss, `⌫⌫` delete, `a` add, `r` check now, `i`/`p` inbox or projects, `esc` all projects.

## Security

The server listens on 127.0.0.1 only, refuses requests whose host is not local (DNS rebinding), and changes need a custom header and a local origin, so another website cannot change your data.
