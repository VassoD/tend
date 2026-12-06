import type { ReactElement } from "react";
import { plural, sinceVisit } from "@/client/lib/format";
import type { Away as AwayData } from "@/shared/types";

interface AwayProps {
  away: AwayData;
  names: Map<string, string>;
  onPick: (itemKey: string) => void;
}

const FINDINGS_LISTED = 5;

/** The past column: what changed while you were not looking. */
export function Away({ away, names, onPick }: AwayProps): ReactElement {
  const name = (slug: string): string => names.get(slug) ?? slug;
  const nothing = away.newFindings.length === 0 && away.doneTodos.length === 0 && away.moved.length === 0;
  return (
    <section className="away" aria-label="While you were away">
      <h2 className="column-title">While you were away</h2>
      <p className="away-since">{away.since ? sinceVisit(away.since) : "First look: the past week"}</p>
      {nothing && <p className="away-quiet">Nothing changed.</p>}

      {away.newFindings.length > 0 && (
        <div className="away-block">
          <p className="away-count">{plural(away.newFindings.length, "new finding")}</p>
          <ul>
            {away.newFindings.slice(0, FINDINGS_LISTED).map((finding) => (
              <li key={finding.id}>
                <button type="button" className="away-link" onClick={() => onPick(finding.id)}>
                  <span className={`mark small ${finding.severity}`} aria-hidden="true" />
                  <span>
                    {finding.title} <span className="away-project">{name(finding.project)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {away.newFindings.length > FINDINGS_LISTED && (
            <p className="away-more">and {away.newFindings.length - FINDINGS_LISTED} more on your plate</p>
          )}
        </div>
      )}

      {away.doneTodos.length > 0 && (
        <div className="away-block">
          <p className="away-count">{plural(away.doneTodos.length, "todo")} done</p>
          <ul>
            {away.doneTodos.map((todo) => (
              <li key={todo.id} className="away-done">
                <span className="mark small done" aria-hidden="true" />
                <span>{todo.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {away.moved.length > 0 && (
        <div className="away-block">
          <p className="away-count">Work that moved</p>
          <ul>
            {away.moved.map((entry) => (
              <li key={entry.project} className="away-moved">
                <span>{name(entry.project)}</span>
                <span className="figure">{plural(entry.commits, "commit")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
