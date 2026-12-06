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

Watching Claude work should feel like looking over a gardener's shoulder, not watching a log scroll.

- **The gardener:** tend's own character (not anyone's mascot), drawn in ink with a sage smock. It stands over the station Claude has reached and walks to the next: a book while reading, a trowel while changing, a watering can while checking, a wave and a grown sprout when ready, arms down when stopped. It bobs gently while working; no motion when reduced motion is set.
- **Track:** Reading, Changing, Checking, Ready for you. The stage comes from the steps, so it is honest: an edit after the checks goes back to Changing.
- **Claude's plan:** Claude writes `PLAN:` lines first and `NOW: n` as it moves on; tend shows them as a checklist beside the track (sage dot done, breathing ring now, pencil ring next).
- **Live line and thought:** the last thing Claude did with a clock, and under it Claude's latest words in serif italic with a sage rule.
- **Steps:** plain words. Alike steps in a row share a line ("Read 4 pages on platform.claude.com", "Typecheck (3 times)"); the raw command sits under it in small code. Long notes fold to their opening with "Show all". A refused tool shows a berry mark and "Not allowed".
- **Files** appear as soon as Claude edits them ("being changed"), with counts once it finishes. Folder in small pencil above the file name.
- **Ready:** "What Claude says", then Keep it, Show the changes, Throw it away. A diff up to 80 changed lines opens by itself.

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
