# tend design

## Product and audience

A local page that tells one developer, each morning, what to do first across all her projects and why, so nothing gets forgotten. She has many projects at once, forgets what is out of sight, and opens the page once a day with a lot on her mind. She hands some items to Claude and comes back to decide on its fixes. In the first five seconds she needs what waits for her, the first action and its reason, and whether anything is broken. The data is thin: a few findings, a dozen todos, two or three dates, at most ten fixes at once.

## Direction: One handover

The brief reads like a shift handover note from yesterday-you, the review agent and Claude to today-you. This comes from nursing handovers (say first where to focus, plainly what is unfinished, what to watch) and from air traffic flight strips, where who holds a strip is always visible. Every item, on every page, is one item passing between hands: tend noticed it, it became yours, Claude took it, it waits for you, it is done.

- **Note (left):**
  - "Handover, since Thursday evening".
  - **Waiting for you:** Claude's fixes that need your call (ready, kept but not pushed, a pull request not merged), each with "See Claude's fix". Their items leave the lists below, so nothing shows twice.
  - The **first action** as one large serif sentence, with its state ("Broken since 30 Nov, Inteply") above it and "Why it matters." under it. When Claude works on it, a second line says so, with the sprout.
  - **Then:** the next four items.
  - **While you were away:** one sentence.
  - **Everything else:** folded by project.
- **Margin (right, after one vertical rule):** "Write it down" (quick capture), "Watch for" (dates ahead) and "Claude at work". On narrow screens the margin moves to just after "Then".
- **Claude at work:** every fix Claude is running, with the working sprout, its action, then the project, its stage and when it started, in pencil; each links to its fix. The stage comes from the fix's summary and never claims more than it knows: getting ready, reading (no file edited yet), changing n files, second look. With none running: "Nothing right now. "Fix it" on an item hands it to Claude."
- **Footer:** the garden sits on a rule-coloured soil line, on every page, with a quiet "Keys ?" link at its right end. The gardener rests there (arms down, no motion) beside one grown sage flower per thing done in the last 7 days, so the colour still means done. The whole garden links to the Done page. Its count ("2 things done this week", or "Nothing grown yet this week" beside one seedling) shows only on hover or focus, because the away line already says what got done; hovering a flower names the todo. At most 12 flowers, 5 on phones.
- **Keys:** a key shows as a badge on the control it works ("Check now r", the Brief and Projects tabs, "Write it down a"). There is no line of key hints. `?` or the footer link opens a small panel with every key, including j and k, which belong to no button; `?` or Esc closes it. On touch screens, key badges and the Keys link are hidden.
- **Fixes tab:** the list of every fix ("Waiting for you", "Claude is working on", "Earlier" folded). Each fix has its own page, `#fix/<id>`, with "All fixes (n)" above it.
- **Projects:** worst first. Each project gets a 21-day strip of commit cells, like a status page's uptime bars, plus its facts.

Ranking lives in `src/server/board.ts`:
1. What is already broken comes first, except a broken low-severity finding, which ranks with medium ones.
2. Then serious findings and todos due within 3 days.
3. Then your todos, oldest first.
4. Then smaller findings.

A todo made from a finding keeps that finding's urgency and date.

## Tokens

| Role | Light | Dark |
| --- | --- | --- |
| Paper | #F6F6F3 | #121412 |
| Sheet (open rows, panels) | #FDFDFB | #191B19 |
| Ink | #1C1E1B | #E6E8E3 |
| Pencil (secondary text) | #6B706B | #9AA09B |
| Rule | #DCDDD7 | #2E332F |
| Berry: broken | #9E2F4E | #D9607F |
| Amber: a date ahead | #B7791F | #E0A84A |
| Sage: done, commits, Claude at work | #5C7A62 | #7DAF84 |

- **The note** (first action, why, section titles, the away sentence): Iowan Old Style, then Charter and Georgia as fallbacks. **Controls and lists:** system-ui. Figures use tabular numbers.
- **Headline:** 2.4rem (1.9rem on phones). On a finished fix the task drops to 1.7rem, so Claude's pick is the one large sentence. Model ids, versions and code wrap whole, never inside.
- **Layout:** the note is at most 66ch wide; the margin is 300px, with a 56px gap.

## Marks: who holds it

One shape per holder, the same on every page, each with a hover label:

- **Box:** your todo. Click it to tick it off; a sage tick shows on hover. Berry outline when it is broken. Every tick (box, Done or `x`) shows "Ticked off: … Undo" at the bottom for 6 seconds.
- **Round:** tend noticed it. Pencil ring: worth a look. Ink dot: serious. Berry dot: broken.
- **Sage sprout, breathing:** Claude is working on it (also while the second look reads).
- **Ink ring with a dot:** Claude's fix waits for you. The one loud mark.
- **Sage tick:** done (a check that passed, a merged fix).
- **Amber diamond:** a date ahead.

On the fix page, "What Claude did" shows one mark for all checks, the worst one; plan steps and steps use the same tick for done. The track keeps its filled dots: ink behind Claude, sage at the end. The Fixes tab carries the waiting mark while a fix waits for you, the sprout while Claude works. Marks sit on the first line of their text.

## The fix page

Watching Claude work should feel like looking over a gardener's shoulder, not watching a log scroll.

- **The gardener:** tend's own character (not anyone's mascot), drawn in ink with a sage smock. It stands over the station Claude has reached and walks to the next: a book while reading, a trowel while changing, a watering can while checking, a wave and a grown sprout when ready, arms down when stopped. It bobs gently while working; no motion when reduced motion is set.
- **Track:** Reading, Changing, Checking, Second look, Ready for you. The stage comes from the steps, so it is honest: an edit after the checks goes back to Changing. During the second look the gardener reads again and Stop becomes "Skip the second look".
- **Claude's plan:** Claude writes `PLAN:` lines first and `NOW: n` as it moves on; tend shows them as a checklist beside the track (sage dot done, breathing ring now, pencil ring next).
- **Live line and thought:** the last thing Claude did with a clock, and under it Claude's latest words in serif italic with a sage rule.
- **Steps:** plain words. Alike steps in a row share a line ("Read 4 pages on platform.claude.com", "Typecheck (3 times)"); the raw command sits under it in small code. Long notes fold to their opening with "Show all". A refused tool shows a berry mark and "Not allowed".
- **Files** appear as soon as Claude edits them ("being changed"), with counts once it finishes. Folder in small pencil above the file name.
- **Helpers:** a helper's own words never become notes in the steps; its answer is kept whole as its report.
- **Model:** the margin says which model the fix runs on (Haiku, Sonnet or Opus), with the reason and who picked it in small pencil under it. The exact model id shows on hover.

### Ready: one page that finishes

The page never changes shape: the track and the gardener stay, the gardener waves next to a grown sprout at Ready for you, and the outcome appears under the track. The goal is Claude's output plus the other ways it weighed, so you choose rather than approve. Code lives in your editor.

- **Claude suggests** first, on the left: the pick in large serif (from `CHOSE: option | why`), its reason under it, then the second look's verdict and concerns.
- **Your call on Claude's change** sits in a sheet panel in the right margin, sticky while you read (after the suggestion on phones), so it never reads as part of the second opinion. It holds Claude's `OPEN:` questions (each with "Answer it in your note"), the note to Claude (kept per fix while you look at other fixes), then the buttons. "Send to Claude" leads once there is a note or the second look asks for a change, otherwise "Keep Claude's change" leads. "Throw it away" asks once. Every label says whose change or whose note it is. With no files changed the panel says "Claude changed nothing" and offers no Keep. When a check did not run because a tool is locked, it says a note cannot unlock it. Where you keep, push or merge, one line says what the checks did not confirm. The panel only sticks when it fits the window.
- **Other ways:** each `ALTERNATIVE:` from Claude, then from the second look, with a pencil rule on the left, why in pencil on its own line, who suggested it, and "Try this instead", which puts it in the send-back box for you to edit and send.
- **After keeping:** the same panel says "Kept on its own branch" with one button, "Push and open a pull request". Then "Pull request #n is open" with what GitHub says about merging, "Merge it" (asks once: "Merge pull request #n into main?") and "Open it on GitHub", then "Pull request #n is merged" once tend sees the merge and marks the item done. The track's last stop follows: Kept, Pull request open, Merged. Done items closed this way show their note ("Merged: <title> (#n)") under the text.
- **What Claude did:** its summary, a sentence each for the helpers and the checks, "What it learned on the way" folded, the files line with Open in editor and Show the changes here. "Step by step" folds at the end.
- **The second look** is a separate Claude run on the staged diff, your send-back notes and the reported checks, never the fixer's reasoning, so it is not talked into agreeing. It may not claim the code builds or passes a check it could not run. It can read and look things up but not edit, and it also says when a simpler or cheaper way would do.
- **Your fixes:** the Fixes tab lists "Waiting for you", "Claude is working on", then "Earlier" folded. Each row is the action, then where it stands, the project and when, in pencil, with the holder's mark. Rows are links to `#fix/<id>`; repeat attempts at one item say "2nd try". Up to ten fixes run at once, one per item; "Fix it" on an item with an open fix becomes "See the fix".
- **Commands only you can allow:** a fix may not push, delete branches or run gh. When a task needs such a command, Claude writes it as a `RUN:` line and the panel says "Claude needs your go-ahead", shows each command word for word (lines break only between words) and offers "Let Claude run it", which asks once. Claude is then resumed with exactly those commands allowed, for one round. A note never unlocks anything, and Claude is told never to ask in words. With no files changed, "Throw it away" becomes "Close it", without asking, since there is nothing to lose.
- **Claude weighs options before editing:** the fix prompt asks for two or three ways (another model, library or approach, and a cheaper or simpler one) and never the obvious swap without saying what else would do.

## Words

- Fixing: "Fix it", "Stop Claude", "Keep Claude's change", "Send to Claude", "Throw it away", "Open in editor". Never "apply" or "accept". "Merge it" only for the pull request on GitHub.
- Labels say whose it is: "Claude's fix", "Your call", "To Claude".
- A finding is "taken on" (it becomes a todo). A todo is "Done". A finding you disagree with is "Not a problem". "Not today" puts the first item off until tomorrow.
- States never blame: "Broken since 30 Nov", "Due in 3 days", "Noted 12 days ago". A fresh todo shows no date at all.

## Avoid

- Monospace labels, all-caps labels, middle dots.
- Cream with terracotta.
- Identical cards and dense newspaper columns.
- Decorative motion. The only motion is the gardener, the breathing sprout and plan ring while Claude works, and the chevron of a fold; none when reduced motion is set.
- Two marks that differ only in size or shade.
- An action that cannot be undone without asking once, or a tick without Undo.
- Colour that is not a status.
- More than one large sentence on the page.
