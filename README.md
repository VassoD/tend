# tend

A local dashboard for your projects: the todos you would otherwise forget, and a daily review that catches what rots (retired AI models, outdated packages, security advisories, failing CI).

Runs only on your machine, on http://localhost:4747. Your data stays in `data/` and is never committed.

![tend on sample projects: the Brief, a fix Claude finished and waiting for your call, its plan and steps, and how each project is doing](docs/tend.gif)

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
- It runs `claude -p --output-format stream-json` with only Read, Edit, Write, Glob, Grep, Bash, WebSearch, Skill and Task, and no MCP servers (`--tools`, `--strict-mcp-config`). Bash is limited to the project's tests, lint, typecheck, read-only git, `npm audit`, `npm ls`, `npm view`, `npm explain`, `npm outdated` and `npm install --package-lock-only`, so a dependency fix can update `package.json` and the lockfile. It cannot install into `node_modules` (`npm ci`, `npm install`, `npm audit fix`), commit, push, delete files or use curl; run `npm ci` yourself after keeping. Anything else is refused and shown as "Not allowed".
- Claude writes its plan first, and the page ticks it off as it goes, with tend's gardener walking from Reading to Ready.
- When Claude finishes, a second Claude reads only the diff and says whether it would keep it, with up to three concerns. It can read and look things up but not edit.
- Before it edits, Claude weighs two or three ways to do the fix and reports the one it chose and the others. The page then shows what Claude did and why, the other ways (each with "Try this instead"), a sentence each from its helpers, the checks and the second look, and your call. "Keep Claude's change" commits on the branch (with any edits you made in your editor) and removes the worktree, nothing is pushed. "Send to Claude" gives your note to the same Claude session in the same worktree, then the second look runs again. "Throw it away" removes the worktree and the branch. Once kept, "Push and open a pull request" pushes the branch and opens a pull request with `gh` (summary, why, other ways, checks, review notes and open questions as its description, no AI trailer). Once it is open, "Merge it" (with one confirmation) merges it on GitHub with the method the repo allows, squash first, deletes the branch there, and marks the item done at once; the panel says first whether GitHub would merge it now (blocked, behind, failing checks, conflicts, draft). Every 5 minutes tend asks GitHub about the pull requests it opened; when one is merged, the item is marked done with "Merged: <pull request title> (#n)" as its note on the Done page. "Open in editor" opens the worktree.
- Each fix runs on the model its task needs, from Haiku to Opus. Whoever creates the task picks it with a reason: the daily review for each finding, tend's own check for a failing build or deploy (Opus, the cause is unknown), and a quick Haiku look when you press Fix it on a todo you wrote. A todo made from a finding keeps the finding's pick. When nothing can size it, the fix gets Opus. The fix page shows the model and why. The second look always uses Opus.
- Up to ten fixes work at once, one per item, each in its own worktree with its own Claude process. A fix stops after 20 minutes (the second look after 10). Your Claude Code settings and hooks apply.
- With more than one fix, the Fixes page lists them: waiting for you (ready, kept or with an open pull request, stopped), the ones Claude is working on, and the earlier ones (thrown away, merged) folded away. Each fix has its own address, `#fix/<id>`, so the back button and bookmarks work. "See the fix" on the Brief opens that item's own fix.
- The Brief opens with "Waiting for you": every fix that needs your call, above the first action. An item Claude is working on shows a sage sprout. Ticking a todo off shows "Ticked off: … Undo" for 6 seconds.

| Variable | Default | Purpose |
| --- | --- | --- |
| `TEND_REVIEW_MODEL` | `opus` | the model for the second look |
| `TEND_EDITOR` | `code` | the command that opens a folder in your editor (`cursor`, `zed`, ...) |
| `TEND_GH` | The GitHub CLI used to open pull requests and see when they are merged. Default `gh`. |
| `TEND_CLAUDE` | `claude` | the Claude Code command |
| `TEND_WORKTREES` | `~/.local/share/tend/worktrees` | where the worktrees live |

## Keys

`j`/`k` move, `x` done or take on, `f` `f` let Claude fix it, `n` not today, `d` not a problem, `⌫⌫` delete, `a` write something down, `r` check now, `b`/`p` brief or projects, `?` show every key, `esc` close the open item or the key list.

## Security

The server listens on 127.0.0.1 only, refuses requests whose host is not local (DNS rebinding), and changes need a custom header and a local origin, so another website cannot change your data.
