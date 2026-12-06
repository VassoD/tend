import { type ReactElement, useEffect, useState } from "react";
import { useFix } from "@/client/hooks/FixContext";
import { fixError, useFixRun } from "@/client/hooks/useFix";
import { latestThought, stageOf, touchedFiles } from "@/client/lib/fix-steps";
import { roundStart } from "@/client/lib/fix-voices";
import { clock, duration } from "@/client/lib/format";
import { isWorkingFix } from "@/shared/fix-state";
import type { FixRun } from "@/shared/types";
import { ActionTitle } from "./ActionTitle";
import { FixList } from "./FixList";
import { FixOutcome } from "./FixOutcome";
import { FilePath, Plan, StepList } from "./FixSteps";
import { Gardener } from "./Gardener";
import { ModelFact } from "./ModelFact";
import { Prose } from "./Prose";

const STATIONS = ["Reading", "Changing", "Checking", "Second look", "Ready for you"];
const SECOND_LOOK_STATION = 3;
const THOUGHT_CHARS = 240;
const SENT_BACK_CHARS = 120;
const SECOND_MS = 1000;

/** The furthest station the steps reach; a finished fix is at the last one. */
function stationOf(run: FixRun): number {
  if (run.status === "ready" || run.status === "kept") return STATIONS.length - 1;
  if (run.status === "reviewing") return SECOND_LOOK_STATION;
  const firstChange = run.steps.findIndex((step) => step.kind === "change");
  if (firstChange === -1) return 0;
  const lastChange = run.steps.findLastIndex((step) => step.kind === "change");
  return run.steps.slice(lastChange).some((step) => step.kind === "run") ? 2 : 1;
}

function shorten(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1).trimEnd();
  // A cut inside `code` would leave its opening backtick showing, so the unfinished code goes.
  const isInsideCode = (cut.match(/`/g)?.length ?? 0) % 2 === 1;
  return `${isInsideCode ? cut.slice(0, cut.lastIndexOf("`")).trimEnd() : cut}…`;
}

function useNow(isTicking: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!isTicking) return;
    const timer = setInterval(() => setNow(Date.now()), SECOND_MS);
    return () => clearInterval(timer);
  }, [isTicking]);
  return now;
}

function headingFor(run: FixRun, projectName: string): string {
  switch (run.status) {
    case "preparing":
      return `Claude is setting up a copy of ${projectName}`;
    case "running":
      return run.sentBack?.length
        ? `Claude is changing what you sent back in ${projectName}`
        : `Claude is fixing this in ${projectName}`;
    case "reviewing":
      return `A second Claude is looking at the change in ${projectName}`;
    case "ready":
      return `Claude finished in ${projectName}. Here is what it did and what else it weighed.`;
    case "kept":
      if (run.pullRequest?.state === "merged") return `Merged in ${projectName}`;
      return run.pullRequest ? `Pull request open in ${projectName}` : `Kept on ${run.branch} in ${projectName}`;
    case "discarded":
      return "Thrown away. Nothing changed in your project.";
    default:
      return `Claude stopped in ${projectName}`;
  }
}

function nowLine(run: FixRun): string {
  if (run.status === "preparing") return "Making a separate copy of the repo…";
  if (run.status === "reviewing") return "Reading the diff, without Claude's reasoning…";
  return [...run.steps].reverse().find((step) => step.kind !== "note")?.label ?? "Reading the task…";
}

/** The last stop says where the fix ended up: ready for you, kept, merged, or stopped. */
function lastLabel(run: FixRun, stopped: boolean, label: string): string {
  if (stopped) return "Stopped";
  if (run.pullRequest?.state === "merged") return "Merged";
  if (run.status === "kept") return run.pullRequest ? "Pull request open" : "Kept";
  return label;
}

function Track({ run }: { run: FixRun }): ReactElement {
  const reached = stationOf(run);
  const stage = stageOf(run);
  const stopped = stage === "stopped" || run.status === "discarded";
  const working = isWorkingFix(run);
  return (
    <div className="track-wrap">
      <div className="gardener-slot" style={{ left: `${(reached / STATIONS.length) * 100}%` }}>
        <Gardener stage={run.status === "discarded" ? "stopped" : stage} isWorking={working} />
      </div>
      <ol className="track" aria-label="Progress">
        {STATIONS.map((label, index) => {
          const isLast = index === STATIONS.length - 1;
          let state = index < reached ? "passed" : index === reached ? "current" : "ahead";
          if (index === reached && !working) state = stopped ? (isLast ? "failed" : "current") : "passed";
          if (isLast && stopped) state = "failed";
          return (
            <li key={label} className={`station ${state}`} aria-current={state === "current" ? "step" : undefined}>
              <span className="station-mark" aria-hidden="true" />
              <span className="station-label">{isLast ? lastLabel(run, stopped, label) : label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Your send-back notes: the latest under the title, every round one click away, so a loop shows as one. */
function SentBack({ notes }: { notes: string[] }): ReactElement | null {
  const latest = notes.at(-1);
  if (!latest) return null;
  if (notes.length === 1) {
    return (
      <p className="sent-back-line">
        <strong>You sent it back:</strong> <Prose text={shorten(latest, SENT_BACK_CHARS)} />
      </p>
    );
  }
  return (
    <details className="sent-back-line sent-back-history">
      <summary>
        <strong>You sent it back {notes.length} times.</strong> Latest:{" "}
        <Prose text={shorten(latest, SENT_BACK_CHARS)} />
      </summary>
      <ol>
        {notes.map((note, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rounds only ever grow at the end
          <li key={index}>
            <Prose text={note} />
          </li>
        ))}
      </ol>
    </details>
  );
}

/** One page from start to finish: the track and the gardener, then the live work or, once done, the outcome. */
function FixPage({ run, projectName }: { run: FixRun; projectName: string }): ReactElement {
  const { actions } = useFix();
  const working = isWorkingFix(run);
  const now = useNow(working);
  const thought = run.status === "running" ? latestThought(run) : undefined;
  const touched = touchedFiles(run);
  const failure = fixError(actions, run.id);
  const isFinished = run.status === "ready" || run.status === "kept";
  const showsPlan = !isFinished && run.plan !== undefined && run.plan.length > 0;

  return (
    <section className={`fix-page ${run.status}`} aria-live="polite">
      <p className="note-heading">{headingFor(run, projectName)}</p>
      <ActionTitle text={run.action} className="action fix-action" />
      <SentBack notes={run.sentBack ?? []} />

      <div className={`fix-stage${showsPlan ? " with-plan" : ""}`}>
        <div className="fix-stage-main">
          <Track run={run} />
          {working && (
            <p className="fix-now">
              {nowLine(run)}
              <span className="fix-clock">{clock(roundStart(run), now)}</span>
            </p>
          )}
          {thought && (
            <p className="fix-thought">
              <Prose text={shorten(thought, THOUGHT_CHARS)} />
            </p>
          )}
        </div>
        {showsPlan && run.plan && <Plan plan={run.plan} />}
      </div>
      {isFinished ? <FixOutcome run={run} /> : <LiveWork run={run} working={working} now={now} touched={touched} />}
      {!isFinished && failure && <p className="problem">{failure.message}</p>}
    </section>
  );
}

/** While Claude works, or after it stopped: Stop or Throw it away, every step, and the files so far. */
function LiveWork({
  run,
  working,
  now,
  touched,
}: {
  run: FixRun;
  working: boolean;
  now: number;
  touched: string[];
}): ReactElement {
  const { actions } = useFix();
  return (
    <>
      {run.error && !working && run.status !== "discarded" && <p className="problem">{run.error}</p>}

      <div className="fix-actions">
        {working && (
          <button type="button" onClick={() => actions.stop.mutate(run.id)} disabled={actions.stop.isPending}>
            {actions.stop.isPending ? "Stopping…" : run.status === "reviewing" ? "Skip the second look" : "Stop Claude"}
          </button>
        )}
        {["failed", "stopped", "interrupted"].includes(run.status) && (
          <button type="button" onClick={() => actions.discard.mutate(run.id)} disabled={actions.discard.isPending}>
            {actions.discard.isPending ? "Throwing it away…" : "Throw it away"}
          </button>
        )}
      </div>

      <div className="fix-columns">
        <section aria-labelledby="steps-title">
          <h2 id="steps-title" className="section-title">
            What Claude did
          </h2>
          <StepList run={run} />
        </section>
        <aside className="fix-side" aria-label="Files">
          <h2 className="section-title">Files changed</h2>
          {run.files.length > 0 ? (
            <ul className="fix-files">
              {run.files.map((file) => (
                <li key={file.path}>
                  <FilePath path={file.path} />
                  <span className="figure">
                    <span className="added">+{file.added}</span> <span className="removed">−{file.removed}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : touched.length > 0 ? (
            <ul className="fix-files">
              {touched.map((file) => (
                <li key={file}>
                  <FilePath path={file} />
                  <span className="quiet">{working ? "being changed" : ""}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="quiet">{working ? "None yet." : "None."}</p>
          )}
          <dl className="fix-facts">
            <div>
              <dt>Branch</dt>
              <dd>{run.branch || "being made"}</dd>
            </div>
            <ModelFact run={run} />
            <div>
              <dt>Time</dt>
              <dd className="figure">
                {duration(roundStart(run), run.endedAt && !working ? new Date(run.endedAt).getTime() : now)}
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </>
  );
}

export function FixView({
  names,
  selectedId,
}: {
  names: Map<string, string>;
  selectedId: string | undefined;
}): ReactElement {
  const { runs } = useFix();
  // The Fixes tab lists every fix; one fix gets its own page, with a way back to the list.
  const id = selectedId ?? (runs.length === 1 ? runs[0]?.id : undefined);
  const selected = useFixRun(id);

  // A fix opens at its top, not where the last page was scrolled to.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolling is what a new id should cause
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [id]);
  const run = selected.data;
  const nameOf = (slug: string): string => names.get(slug) ?? slug;

  if (runs.length === 0 && !selectedId) {
    return (
      <section className="fix-page">
        <h1 className="page-title">No fix yet</h1>
        <p className="quiet">Press "Fix it" on any item and Claude will work on it here, in a copy of the project.</p>
      </section>
    );
  }

  if (!id) {
    return (
      <section className="fix-page">
        <h1 className="page-title">Your fixes</h1>
        <FixList runs={runs} selectedId={undefined} nameOf={nameOf} />
      </section>
    );
  }

  return (
    <>
      {runs.length > 1 && (
        <p className="back-line">
          <a href="#fix">All fixes ({runs.length})</a>
        </p>
      )}
      {selected.isError ? (
        <section className="fix-page">
          <p className="problem">{selected.error.message}</p>
        </section>
      ) : run ? (
        <FixPage key={run.id} run={run} projectName={nameOf(run.project)} />
      ) : (
        <p className="loading">Opening the fix…</p>
      )}
    </>
  );
}
