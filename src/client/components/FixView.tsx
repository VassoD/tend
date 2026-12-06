import { type ReactElement, useEffect, useState } from "react";
import { useFix } from "@/client/hooks/FixContext";
import { isWorking, useFixDiff } from "@/client/hooks/useFix";
import { plural } from "@/client/lib/format";
import type { FixRun, FixStep } from "@/shared/types";
import { Prose } from "./Prose";

type Stage = "reading" | "changing" | "checking" | "ready";

const STAGES: { key: Stage; label: string }[] = [
  { key: "reading", label: "Reading" },
  { key: "changing", label: "Changing" },
  { key: "checking", label: "Checking" },
  { key: "ready", label: "Ready for you" },
];

const SECOND_MS = 1000;
/** A change this small is shown straight away; a bigger one waits for "Show the changes". */
const DIFF_SHOWN_LINES = 80;
const MINUTE_S = 60;

/** How far Claude got: it reads first, then changes files, then runs the project's checks. */
function stageOf(run: FixRun): Stage {
  if (run.status !== "preparing" && run.status !== "running") return "ready";
  const firstChange = run.steps.findIndex((step) => step.kind === "change");
  if (firstChange === -1) return "reading";
  const checkedAfter = run.steps.slice(firstChange).some((step) => step.kind === "run");
  return checkedAfter ? "checking" : "changing";
}

function clock(fromIso: string, toMs: number): string {
  const seconds = Math.max(0, Math.round((toMs - new Date(fromIso).getTime()) / SECOND_MS));
  return `${Math.floor(seconds / MINUTE_S)}:${String(seconds % MINUTE_S).padStart(2, "0")}`;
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
      return `Claude is fixing this in ${projectName}`;
    case "ready":
      return `Claude finished in ${projectName}. Look before you keep it.`;
    case "kept":
      return `Kept on ${run.branch} in ${projectName}`;
    case "discarded":
      return "Thrown away. Nothing changed in your project.";
    default:
      return `Claude stopped in ${projectName}`;
  }
}

function Track({ run }: { run: FixRun }): ReactElement {
  const current = stageOf(run);
  const reached = STAGES.findIndex((stage) => stage.key === current);
  const failed = ["failed", "stopped", "interrupted"].includes(run.status);
  return (
    <ol className="track" aria-label="Progress">
      {STAGES.map((stage, index) => {
        let state = index < reached ? "passed" : index === reached ? "current" : "ahead";
        if (stage.key === "ready" && index === reached) state = failed ? "failed" : "passed";
        if (isWorking(run) && index === reached) state = "current";
        return (
          <li key={stage.key} className={`station ${state}`} aria-current={state === "current" ? "step" : undefined}>
            <span className="station-mark" aria-hidden="true" />
            <span className="station-label">{failed && stage.key === "ready" ? "Stopped" : stage.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function StepLine({ step, startedAt }: { step: FixStep; startedAt: string }): ReactElement {
  if (step.kind === "note") {
    return (
      <li className="step note">
        <span className="step-time">{clock(startedAt, new Date(step.at).getTime())}</span>
        <p className="step-note">
          <Prose text={step.detail ?? step.label} />
        </p>
      </li>
    );
  }
  const statusWord = { running: "Working", ok: "Done", failed: "Failed", refused: "Not allowed" }[step.status];
  return (
    <li className={`step ${step.status}`}>
      <span className="step-time">{clock(startedAt, new Date(step.at).getTime())}</span>
      <span className={`step-mark ${step.status}`} role="img" aria-label={statusWord} />
      <span className="step-text">
        {step.label}
        {step.detail && <code className="step-detail">{step.detail}</code>}
        {step.status === "refused" && <span className="step-detail">Not allowed, so Claude did not do it.</span>}
      </span>
    </li>
  );
}

function DiffBlock({ diff }: { diff: string }): ReactElement {
  const lines = diff.trimEnd().split("\n");
  return (
    <pre className="diff">
      {lines.map((line, index) => {
        const kind =
          line.startsWith("+++") || line.startsWith("---")
            ? "file"
            : line.startsWith("+")
              ? "added"
              : line.startsWith("-")
                ? "removed"
                : line.startsWith("@@")
                  ? "hunk"
                  : line.startsWith("diff ") || line.startsWith("index ")
                    ? "head"
                    : "";
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines of one fixed diff, never reordered
          <span key={index} className={`diff-line ${kind}`}>
            {line || " "}
            {"\n"}
          </span>
        );
      })}
    </pre>
  );
}

export function FixView({ names }: { names: Map<string, string> }): ReactElement {
  const { latest: run, actions } = useFix();
  const [diffToggle, setDiffToggle] = useState<boolean | undefined>(undefined);
  const changedLines = run?.files.reduce((sum, file) => sum + file.added + file.removed, 0) ?? 0;
  const isShowingDiff = diffToggle ?? changedLines <= DIFF_SHOWN_LINES;
  const now = useNow(isWorking(run));
  const canSeeDiff = run?.status === "ready";
  const diff = useFixDiff(run?.id, isShowingDiff && canSeeDiff);

  if (!run) {
    return (
      <section className="fix-page">
        <h1 className="page-title">No fix yet</h1>
        <p className="quiet">Press "Fix it" on any item and Claude will work on it here, in a copy of the project.</p>
      </section>
    );
  }

  const projectName = names.get(run.project) ?? run.project;
  const working = isWorking(run);
  const lastAction = [...run.steps].reverse().find((step) => step.kind !== "note");
  const failure = Object.values(actions).find((mutation) => mutation.isError)?.error;

  return (
    <section className={`fix-page ${run.status}`} aria-live="polite">
      <p className="note-heading">{headingFor(run, projectName)}</p>
      <h1 className="action fix-action">{run.action}</h1>

      <Track run={run} />

      {working && (
        <p className="fix-now">
          {run.status === "preparing"
            ? "Making a separate copy of the repo…"
            : (lastAction?.label ?? "Reading the task…")}
          <span className="fix-clock">{clock(run.startedAt, now)}</span>
        </p>
      )}
      {failure && <p className="problem">{failure.message}</p>}
      {run.error && !working && run.status !== "discarded" && <p className="problem">{run.error}</p>}

      {run.summary && (
        <div className="fix-summary">
          <p className="why">
            <strong>What Claude says.</strong> <Prose text={run.summary} />
          </p>
        </div>
      )}

      <div className="fix-actions">
        {working && (
          <button type="button" onClick={() => actions.stop.mutate(run.id)} disabled={actions.stop.isPending}>
            Stop Claude
          </button>
        )}
        {run.status === "ready" && (
          <>
            <button
              type="button"
              className="primary"
              onClick={() => actions.keep.mutate(run.id)}
              disabled={actions.keep.isPending || run.files.length === 0}
              title={run.files.length === 0 ? "Claude changed nothing." : undefined}
            >
              Keep it
            </button>
            <button type="button" onClick={() => setDiffToggle(!isShowingDiff)} aria-expanded={isShowingDiff}>
              {isShowingDiff ? "Hide the changes" : "Show the changes"}
            </button>
          </>
        )}
        {["ready", "failed", "stopped", "interrupted"].includes(run.status) && (
          <button type="button" onClick={() => actions.discard.mutate(run.id)} disabled={actions.discard.isPending}>
            Throw it away
          </button>
        )}
      </div>
      {run.status === "ready" && run.files.length > 0 && (
        <p className="quiet fix-explain">
          Keep it commits the change on <code>{run.branch}</code>. Your own checkout and main stay as they are, and
          nothing is pushed.
        </p>
      )}
      {run.status === "kept" && (
        <p className="quiet">
          It is committed on its own branch. Nothing is pushed: push it and open a pull request when you are ready.
        </p>
      )}

      {isShowingDiff && canSeeDiff && (
        <div className="fix-diff">
          {diff.isPending && <p className="quiet">Reading the changes…</p>}
          {diff.isError && <p className="problem">{diff.error.message}</p>}
          {diff.data && <DiffBlock diff={diff.data.diff} />}
        </div>
      )}

      <div className="fix-columns">
        <section aria-labelledby="steps-title">
          <h2 id="steps-title" className="section-title">
            What Claude did
          </h2>
          {run.steps.length === 0 ? (
            <p className="quiet">Nothing yet.</p>
          ) : (
            <ol className="steps">
              {run.steps.map((step) => (
                <StepLine key={step.id} step={step} startedAt={run.startedAt} />
              ))}
            </ol>
          )}
        </section>
        <aside className="fix-side" aria-label="Files and details">
          <h2 className="section-title">Files changed</h2>
          {run.files.length === 0 ? (
            <p className="quiet">{working ? "Shown when Claude finishes." : "None."}</p>
          ) : (
            <ul className="fix-files">
              {run.files.map((file) => (
                <li key={file.path}>
                  <span className="fix-file">{file.path}</span>
                  <span className="figure">
                    <span className="added">+{file.added}</span> <span className="removed">−{file.removed}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <dl className="fix-facts">
            <div>
              <dt>Branch</dt>
              <dd>{run.branch || "being made"}</dd>
            </div>
            {run.model && (
              <div>
                <dt>Model</dt>
                <dd>{run.model}</dd>
              </div>
            )}
            <div>
              <dt>Time</dt>
              <dd className="figure">{clock(run.startedAt, run.endedAt ? new Date(run.endedAt).getTime() : now)}</dd>
            </div>
            {run.turns !== undefined && (
              <div>
                <dt>Turns</dt>
                <dd className="figure">{plural(run.turns, "turn")}</dd>
              </div>
            )}
            {run.costUsd !== undefined && (
              <div>
                <dt>Cost if billed by the API</dt>
                <dd className="figure">${run.costUsd.toFixed(2)}</dd>
              </div>
            )}
          </dl>
        </aside>
      </div>
    </section>
  );
}
