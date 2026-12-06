import type { ReactElement } from "react";
import { plural } from "@/client/lib/format";
import type { Todo } from "@/shared/types";
import { Gardener } from "./Gardener";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_DAYS = 7;
/** Past this many the row would crowd a phone; the caption still gives the full count. */
const MOST_SPROUTS = 12;
/** Where each stem ends, so the row grows unevenly like a real bed instead of a bar chart. */
const STEM_TOPS = [11, 17, 13, 19, 15, 12, 18];
const SEEDLING_TOP = 30;

function doneThisWeek(done: Todo[], now: number): Todo[] {
  const since = now - WEEK_DAYS * DAY_MS;
  return done.filter((todo) => todo.doneAt && new Date(todo.doneAt).getTime() >= since);
}

function Sprout({ top, label }: { top: number; label?: string }): ReactElement {
  const grown = label !== undefined;
  const leafY = grown ? top + 10 : 33;
  return (
    <svg className="garden-sprout" viewBox="0 0 20 40" aria-hidden="true">
      {label && <title>{label}</title>}
      <path className="g-stem" d={`M10 40V${grown ? top : 30}`} />
      <path className="g-leaf" d={`M10 ${leafY + 3}q-5-1-6-5q5 0 6 5zM10 ${leafY + 1}q5-1 6-5q-5 0-6 5z`} />
      {grown && <circle className="g-bloom" cx="10" cy={top - 1} r="2.8" />}
    </svg>
  );
}

/**
 * The footer's garden: one flower for each thing done this week, tended by the gardener at rest.
 * It leads to the Done page; the count shows on hover, since the away line already says what got done.
 */
export function Garden({ done, names }: { done: Todo[]; names: Map<string, string> }): ReactElement {
  const grown = doneThisWeek(done, Date.now());
  const shown = grown.slice(0, MOST_SPROUTS);
  const count = grown.length === 0 ? "Nothing grown yet this week" : `${plural(grown.length, "thing")} done this week`;
  return (
    <a className="garden" href="#done" aria-label={`${count}. See what you finished`}>
      <span className="garden-bed">
        <Gardener stage="resting" isWorking={false} />
        {shown.length === 0 ? (
          <Sprout top={SEEDLING_TOP} />
        ) : (
          shown.map((todo, index) => (
            <Sprout
              key={todo.id}
              top={STEM_TOPS[index % STEM_TOPS.length] ?? SEEDLING_TOP}
              label={`${todo.text} (${names.get(todo.project) ?? todo.project})`}
            />
          ))
        )}
      </span>
      <span className="garden-caption" aria-hidden="true">
        {count}
      </span>
    </a>
  );
}
