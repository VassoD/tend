import { type ReactElement, useEffect, useState } from "react";
import { useFix } from "@/client/hooks/FixContext";
import { isWorking, useFixDiff } from "@/client/hooks/useFix";
import { groupSteps, latestThought, type StepRow, stageOf, touchedFiles } from "@/client/lib/fix-steps";
import { plural } from "@/client/lib/format";
import type { FixPlanItem, FixRun } from "@/shared/types";
import { Gardener } from "./Gardener";
import { Markdown, Prose } from "./Prose";

const STATIONS = ["Reading", "Changing", "Checking", "Ready for you"];
/** A note longer than this is folded to its first paragraph. */
const NOTE_FOLD_CHARS = 280;
const THOUGHT_CHARS = 240;
const NOTE_FOLD_LEAD_CHARS = 160;

const SECOND_MS = 1000;
/** A change this small is shown straight away; a bigger one waits for "Show the changes". */
const DIFF_SHOWN_LINES = 80;
const MINUTE_S = 60;

/** The furthest station the steps reach; a finished fix is at the last one. */
function stationOf(run: FixRun): number {
  if (run.status === "ready" || run.status === "kept") return STATIONS.length - 1;
  const firstChange = run.steps.findIndex((step) => step.kind === "change");
  if (firstChange === -1) return 0;
  const lastChange = run.steps.findLastIndex((step) => step.kind === "change");
  return run.steps.slice(lastChange).some((step) => step.kind === "run") ? 2 : 1;
}

function shorten(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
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
  const reached = stationOf(run);
  const stage = stageOf(run);
  const stopped = stage === "stopped" || run.status === "discarded";
  const working = isWorking(run);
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
              <span className="station-label">{isLast && stopped ? "Stopped" : label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Plan({ plan }: { plan: FixPlanItem[] }): ReactElement {
  return (
    <section className="plan" aria-labelledby="plan-title">
      <h2 id="plan-title" className="section-title">
        Claude's plan
      </h2>
      <ol>
        {plan.map((item) => (
          <li
            key={item.text}
            className={`plan-item ${item.state}`}
            aria-current={item.state === "current" ? "step" : undefined}
          >
            <span
              className="plan-mark"
              role="img"
              aria-label={{ done: "Done", current: "Now", ahead: "Next" }[item.state]}
            />
            <Prose text={item.text} />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The opening paragraphs of a long note, enough to say what it is about. */
function foldedPart(text: string): string {
  const blocks = text.split(/\n\s*\n/);
  const shown: string[] = [];
  for (const block of blocks) {
    shown.push(block);
    if (shown.join(" ").length >= NOTE_FOLD_LEAD_CHARS) break;
  }
  return shown.join("\n\n");
}

function Note({ text }: { text: string }): ReactElement {
  const [isOpen, setOpen] = useState(false);
  const first = foldedPart(text);
  const isLong = text.length > NOTE_FOLD_CHARS && first.length < text.length;
  return (
    <div className="step-note">
      {isLong && !isOpen ? <Markdown text={first} /> : <Markdown text={text} />}
      {isLong && (
        <button type="button" className="link-button" onClick={() => setOpen(!isOpen)} aria-expanded={isOpen}>
          {isOpen ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

function StepLine({ row, startedAt }: { row: StepRow; startedAt: string }): ReactElement {
  const time = <span className="step-time">{clock(startedAt, new Date(row.at).getTime())}</span>;
  if (row.kind === "note") {
    return (
      <li className="step note">
        {time}
        <Note text={row.label} />
      </li>
    );
  }
  const statusWord = { running: "Working", ok: "Done", failed: "Failed", refused: "Not allowed" }[row.status];
  return (
    <li className={`step ${row.status}`}>
      {time}
      <span className={`step-mark ${row.status}`} role="img" aria-label={statusWord} />
      <span className="step-text">
        {row.label}
        {row.detail && <code className="step-detail">{row.detail}</code>}
        {row.details.length > 0 && (
          <span className="step-detail step-list">
            {row.details.map((detail) => (
              <code key={detail}>{detail}</code>
            ))}
          </span>
        )}
        {row.status === "refused" && <span className="step-detail">Not allowed, so Claude did not do it.</span>}
      </span>
    </li>
  );
}

function FilePath({ path }: { path: string }): ReactElement {
  const slash = path.lastIndexOf("/");
  return (
    <span className="fix-file">
      {slash > 0 && <span className="fix-dir">{path.slice(0, slash + 1)}</span>}
      {path.slice(slash + 1)}
    </span>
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
  const thought = working ? latestThought(run) : undefined;
  const touched = touchedFiles(run);
  const rows = groupSteps(run.steps);
  const failure = Object.values(actions).find((mutation) => mutation.isError)?.error;

  return (
    <section className={`fix-page ${run.status}`} aria-live="polite">
      <p className="note-heading">{headingFor(run, projectName)}</p>
      <h1 className="action fix-action">{run.action}</h1>

      <div className={`fix-stage${run.plan?.length ? " with-plan" : ""}`}>
        <div className="fix-stage-main">
          <Track run={run} />
          {working && (
            <p className="fix-now">
              {run.status === "preparing"
                ? "Making a separate copy of the repo…"
                : (lastAction?.label ?? "Reading the task…")}
              <span className="fix-clock">{clock(run.startedAt, now)}</span>
            </p>
          )}
          {thought && (
            <p className="fix-thought">
              <Prose text={shorten(thought, THOUGHT_CHARS)} />
            </p>
          )}
        </div>
        {run.plan && run.plan.length > 0 && <Plan plan={run.plan} />}
      </div>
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
          {rows.length === 0 ? (
            <p className="quiet">Nothing yet.</p>
          ) : (
            <ol className="steps">
              {rows.map((row) => (
                <StepLine key={row.id} row={row} startedAt={run.startedAt} />
              ))}
            </ol>
          )}
        </section>
        <aside className="fix-side" aria-label="Files and details">
          <h2 className="section-title">Files changed</h2>
          {run.files.length === 0 && touched.length > 0 ? (
            <ul className="fix-files">
              {touched.map((file) => (
                <li key={file}>
                  <FilePath path={file} />
                  <span className="quiet">{working ? "being changed" : ""}</span>
                </li>
              ))}
            </ul>
          ) : run.files.length === 0 ? (
            <p className="quiet">{working ? "None yet." : "None."}</p>
          ) : (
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
