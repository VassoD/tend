# tend design

## Product and audience

A local page that tells one developer, each morning, what to do today across all her projects, so nothing gets forgotten. She opens it once a day, often with a lot on her mind. In the first five seconds she should see the one thing to do and whether anything broke.

## Direction: Morning brief

One bold element, the **time band**: the last visit on the left (tinted), a Today line at 30% of the width, and what breaks later on the right. The Today line runs down into the page and separates the past ("While you were away") from today (the one thing, then the plate). The rest of the page stays quiet.

## Tokens

| Role | Light | Dark |
| --- | --- | --- |
| Background | #F3F4F1 | #121412 |
| Ink | #1B1D1A | #E6E8E3 |
| Slate (secondary text, rules) | #6E7470 | #959B96 |
| Sage: done, calm | #5C7A62 | #7DAF84 |
| Amber: due, medium | #C98A1B | #E6B24C |
| Berry: broken, high | #9E2F4E | #D9607F |

- **Headings, the one thing, section titles:** Iowan Old Style, then Charter and Georgia as fallbacks.
- **Interface text:** system-ui. Figures use tabular numbers.
- **Layout:** the brief grid is 30% / 70%, matching `PAST_SHARE` in `src/client/lib/timeline.ts`. Text is left aligned and at most about 70 characters per line.

## Marks

The same small shapes appear everywhere a status appears:

- **Berry filled square:** high or broken.
- **Amber ring:** medium.
- **Slate ring:** low.
- **Hollow circle:** a todo; click it to tick it.
- **Sage dot:** done.
- **Amber diamond:** a deadline.
- **Slate tick:** commits on a day.

## Avoid

- Monospace labels, all-caps labels and middle dots.
- Cream with terracotta.
- Identical cards.
- Decorative motion.
- Colour that is not a status signal.
