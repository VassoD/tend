# tend design

## Product and audience

A local page that tells one developer, each morning, what to do first across all her projects and why, so nothing gets forgotten. She has many projects at once, forgets what is out of sight, and opens the page once a day with a lot on her mind. In the first five seconds she needs the first action, the reason, and whether anything is broken. The data is thin: a few findings, a dozen todos, two or three dates.

## Direction: Handover

The brief reads like a shift handover note from yesterday-you and the review agent to today-you. This comes from nursing handovers: say first where to focus, say plainly what is unfinished, list what to watch. It also borrows Axios's "why it matters".

- **Note (left):**
  - "Handover, since Thursday evening".
  - The **first action** as one large serif sentence, with its state ("Broken since 30 Nov, Inteply") above it and "Why it matters." under it.
  - **Then:** the next four items.
  - **While you were away:** one sentence.
  - **Everything else:** folded by project.
- **Margin (right, after one vertical rule):** "Write it down" (quick capture) and "Watch for" (dates ahead). On narrow screens the margin moves to just after "Then".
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
| Sheet (open rows, inputs) | #FDFDFB | #191B19 |
| Ink | #1C1E1B | #E6E8E3 |
| Pencil (secondary text) | #6B706B | #9AA09B |
| Rule | #DCDDD7 | #2E332F |
| Berry: broken | #9E2F4E | #D9607F |
| Amber: a date ahead | #B7791F | #E0A84A |
| Sage: done, commits | #5C7A62 | #7DAF84 |

- **The note** (first action, why, section titles, the away sentence): Iowan Old Style, then Charter and Georgia as fallbacks. **Controls and lists:** system-ui. Figures use tabular numbers.
- **Headline:** 2.4rem (1.9rem on phones). Model ids and versions wrap whole, never inside.
- **Layout:** the note is at most 66ch wide; the margin is 300px, with a 56px gap.

## Marks

The same shape means the same thing everywhere (brief, projects):

- **Berry square:** broken.
- **Ink dot:** serious.
- **Pencil ring:** worth a look.
- **Ink circle:** your todo; click it to tick it.
- **Amber diamond:** a date ahead.
- **Sage dot:** done, or nothing on the plate.

## The fix page

Watching Claude work should feel like reading over a colleague's shoulder, not watching a log scroll.

- **Track:** four stations, Reading, Changing, Checking, Ready for you. The current one breathes (no motion when reduced motion is set); a stopped run ends in berry "Stopped". The stage comes from the steps, so it is honest: no change yet means still reading.
- **Live line:** the last thing Claude did, in serif italic, with a running clock.
- **Steps:** one line each, in plain words ("Read days.js", "Ran npm test"); the raw command, when there is one, sits under it in small code. A refused tool shows a berry mark and "Not allowed". Claude's own words appear as quiet notes.
- **Ready:** "What Claude says", then Keep it, Show the changes, Throw it away, and one line saying Keep it commits on the branch and pushes nothing. A diff up to 80 changed lines opens by itself.
- The Fix tab only appears once there has been a fix, with a dot while Claude works.

## Words

- Fixing: "Fix it", "Stop Claude", "Keep it", "Throw it away". Never "apply", "merge" or "accept".
- A finding is "taken on" (it becomes a todo). A todo is "Done". A finding you disagree with is "Not a problem". "Not today" puts the first item off until tomorrow.
- States never blame: "Broken since 30 Nov", "Due in 3 days", "Noted 12 days ago". A fresh todo shows no date at all.

## Avoid

- Monospace labels, all-caps labels, middle dots.
- Cream with terracotta.
- Identical cards and dense newspaper columns.
- Decorative motion. The only motion is the group chevron turning when you open a group.
- Colour that is not a status.
- More than one large sentence on the page.
