import { type ReactElement, useState } from "react";
import { standing } from "@/client/lib/fix-standing";
import { ago } from "@/client/lib/format";
import { isOpenFix, isWorkingFix } from "@/shared/fix-state";
import type { FixSummary } from "@/shared/types";
import { ActionTitle } from "./ActionTitle";
import { Mark } from "./Mark";

interface FixListProps {
  runs: FixSummary[];
  selectedId: string | undefined;
  nameOf: (slug: string) => string;
}

/** Stopped fixes still hold a branch and a copy of the repo until you throw them away. */
function needsYou(run: FixSummary): boolean {
  return (isOpenFix(run) && !isWorkingFix(run)) || ["failed", "stopped", "interrupted"].includes(run.status);
}

const ORDINALS = ["1st", "2nd", "3rd"];

function ordinal(position: number): string {
  return ORDINALS[position - 1] ?? `${position}th`;
}

/** "2nd try" for an item fixed more than once, so attempts at the same thing tell apart. */
function attempts(runs: FixSummary[]): Map<string, string> {
  const byItem = new Map<string, FixSummary[]>();
  for (const run of [...runs].sort((first, second) => first.startedAt.localeCompare(second.startedAt))) {
    byItem.set(run.itemKey, [...(byItem.get(run.itemKey) ?? []), run]);
  }
  const labels = new Map<string, string>();
  for (const tries of byItem.values()) {
    if (tries.length < 2) continue;
    for (const [index, run] of tries.entries()) labels.set(run.id, `${ordinal(index + 1)} try`);
  }
  return labels;
}

function FixRow({
  run,
  isSelected,
  nameOf,
  attempt,
}: {
  run: FixSummary;
  isSelected: boolean;
  nameOf: FixListProps["nameOf"];
  attempt: string | undefined;
}): ReactElement {
  const { words, mark } = standing(run);
  return (
    <li>
      <a
        className={`fix-row${isSelected ? " on" : ""}`}
        href={`#fix/${run.id}`}
        aria-current={isSelected ? "page" : undefined}
      >
        {mark ? <Mark kind={mark} /> : <span className="mark" aria-hidden="true" />}
        <ActionTitle text={run.action} className="fix-row-action" as="span" />
        <span className="fix-row-where">
          {words}, {nameOf(run.project)}, {attempt ? `${attempt}, ` : ""}
          {ago(run.endedAt ?? run.startedAt)}
        </span>
      </a>
    </li>
  );
}

/** Every fix in one place: the ones waiting for you, the ones Claude is on, and the earlier ones folded away. */
export function FixList({ runs, selectedId, nameOf }: FixListProps): ReactElement {
  const working = runs.filter(isWorkingFix);
  const waiting = runs.filter(needsYou);
  const earlier = runs.filter((run) => !working.includes(run) && !waiting.includes(run));
  const selectedIsEarlier = earlier.some((run) => run.id === selectedId);
  // Open when the fix on screen is an earlier one, until you fold it yourself.
  const [toggled, setToggled] = useState<boolean>();
  const earlierOpen = toggled ?? selectedIsEarlier;
  const attemptOf = attempts(runs);
  const groups: [string, FixSummary[]][] = [
    ["Waiting for you", waiting],
    ["Claude is working on", working],
  ];

  return (
    <nav className="fix-list" aria-label="Your fixes">
      {groups.map(([title, group]) =>
        group.length > 0 ? (
          <section key={title} className="fix-group">
            <h2 className="section-title">{title}</h2>
            <ol className="fix-rows">
              {group.map((run) => (
                <FixRow
                  key={run.id}
                  run={run}
                  isSelected={run.id === selectedId}
                  nameOf={nameOf}
                  attempt={attemptOf.get(run.id)}
                />
              ))}
            </ol>
          </section>
        ) : null
      )}
      {earlier.length > 0 && (
        <section className={`fix-group group${earlierOpen ? " open" : ""}`}>
          <button
            type="button"
            className="group-toggle"
            aria-expanded={earlierOpen}
            onClick={() => setToggled(!earlierOpen)}
          >
            <span className="group-chevron" aria-hidden="true" />
            Earlier
            <span className="figure">{earlier.length}</span>
          </button>
          {earlierOpen && (
            <ol className="fix-rows">
              {earlier.map((run) => (
                <FixRow
                  key={run.id}
                  run={run}
                  isSelected={run.id === selectedId}
                  nameOf={nameOf}
                  attempt={attemptOf.get(run.id)}
                />
              ))}
            </ol>
          )}
        </section>
      )}
    </nav>
  );
}
