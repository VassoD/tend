import type { ReactElement } from "react";
import { useFix } from "@/client/hooks/FixContext";
import { ago, plural } from "@/client/lib/format";
import { isWorkingFix } from "@/shared/fix-state";
import type { FixSummary } from "@/shared/types";
import { ActionTitle } from "./ActionTitle";
import { Mark } from "./Mark";

/**
 * Where a working fix is, from what its summary holds: files show up as soon as Claude edits them, so a fix
 * with none is still reading. There is no sign of checking here, so it never claims one.
 */
function stage(run: FixSummary): string {
  if (run.status === "preparing") return "getting ready";
  if (run.status === "reviewing") return "second look";
  if (run.files.length > 0) return `changing ${plural(run.files.length, "file")}`;
  return run.sentBack?.length ? "reading your note" : "reading";
}

/** The fixes Claude is running now, so the live work stays in view beside the handover. */
export function ClaudeAtWork({ nameOf }: { nameOf: (slug: string) => string }): ReactElement {
  const working = useFix().runs.filter(isWorkingFix);
  return (
    <section className="at-work" aria-labelledby="at-work-title">
      <h2 id="at-work-title" className="section-title">
        Claude at work
      </h2>
      {working.length === 0 ? (
        <p className="quiet">Nothing right now. "Fix it" on an item hands it to Claude.</p>
      ) : (
        <ol>
          {working.map((run) => (
            <li key={run.id}>
              <a className="at-work-item" href={`#fix/${run.id}`}>
                <Mark kind="working" />
                <ActionTitle text={run.action} className="at-work-action" as="span" />
                <span className="at-work-where">
                  {nameOf(run.project)}, {stage(run)}, started {ago(run.startedAt)}
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
