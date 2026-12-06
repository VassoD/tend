import type { ReactElement } from "react";
import { plural } from "@/client/lib/format";
import type { Away } from "@/shared/types";

const PROJECTS_NAMED = 2;

/** "23 commits in teamroom, 4 in Inteply and 3 elsewhere" */
function movedPhrase(away: Away, name: (slug: string) => string): string | undefined {
  if (away.moved.length === 0) return undefined;
  const [first, ...others] = away.moved;
  if (!first) return undefined;
  const named = others.slice(0, PROJECTS_NAMED - 1).map((entry) => `${entry.commits} in ${name(entry.project)}`);
  const rest = others.slice(PROJECTS_NAMED - 1).reduce((sum, entry) => sum + entry.commits, 0);
  const parts = [`${plural(first.commits, "commit")} in ${name(first.project)}`, ...named];
  if (rest > 0) parts.push(`${rest} elsewhere`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
}

/** What changed while you were not looking, as one sentence. */
export function AwayLine({ away, names }: { away: Away; names: Map<string, string> }): ReactElement {
  const name = (slug: string): string => names.get(slug) ?? slug;
  const parts = [
    movedPhrase(away, name),
    away.doneTodos.length > 0 ? `${plural(away.doneTodos.length, "todo")} done` : undefined,
    away.newFindings.length > 0 ? `${plural(away.newFindings.length, "new finding")} from the review` : undefined,
  ].filter((part): part is string => part !== undefined);

  return (
    <p className="away">
      <strong>While you were away.</strong> {parts.length === 0 ? "Nothing changed." : `${parts.join("; ")}.`}
    </p>
  );
}
