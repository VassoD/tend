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

function FixRow({
  run,
  isSelected,
  nameOf,
}: {
  run: FixSummary;
  isSelected: boolean;
  nameOf: FixListProps["nameOf"];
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
          {words}, {nameOf(run.project)}, {ago(run.endedAt ?? run.startedAt)}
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
                <FixRow key={run.id} run={run} isSelected={run.id === selectedId} nameOf={nameOf} />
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
                <FixRow key={run.id} run={run} isSelected={run.id === selectedId} nameOf={nameOf} />
              ))}
            </ol>
          )}
        </section>
      )}
    </nav>
  );
}
