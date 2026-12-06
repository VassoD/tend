import type { ReactElement } from "react";
import { standing } from "@/client/lib/fix-standing";
import { ago } from "@/client/lib/format";
import type { FixSummary } from "@/shared/types";
import { ActionTitle } from "./ActionTitle";
import { Mark } from "./Mark";

interface WaitingForYouProps {
  runs: FixSummary[];
  nameOf: (slug: string) => string;
}

/** The top of the handover: Claude's fixes that wait for your call, before anything else. */
export function WaitingForYou({ runs, nameOf }: WaitingForYouProps): ReactElement {
  return (
    <section className="waiting-for-you" aria-labelledby="waiting-title">
      <h2 id="waiting-title" className="section-title">
        Waiting for you
      </h2>
      <ol className="rows">
        {runs.map((run) => (
          <li key={run.id} className="row waiting-row">
            <Mark kind="waiting" />
            <a className="row-text waiting-link" href={`#fix/${run.id}`}>
              <ActionTitle text={run.action} className="row-action" as="span" />
              <span className="row-meta">
                Claude's fix: {standing(run).words.charAt(0).toLowerCase()}
                {standing(run).words.slice(1)}, {nameOf(run.project)}, {ago(run.endedAt ?? run.startedAt)}
              </span>
              <span className="button waiting-open">See Claude's fix</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
