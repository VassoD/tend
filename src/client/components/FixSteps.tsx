import { type ReactElement, useState } from "react";
import { groupSteps, type StepRow } from "@/client/lib/fix-steps";
import { isUnsureStep } from "@/client/lib/fix-voices";
import { clock } from "@/client/lib/format";
import type { FixCheck, FixPlanItem, FixRun } from "@/shared/types";
import { Markdown, Prose } from "./Prose";

/** A note longer than this is folded to its first paragraph. */
const NOTE_FOLD_CHARS = 280;
const NOTE_FOLD_LEAD_CHARS = 160;

export function Plan({ plan, checks }: { plan: FixPlanItem[]; checks?: FixCheck[] }): ReactElement {
  return (
    <section className="plan" aria-labelledby="plan-title">
      <h2 id="plan-title" className="section-title">
        Claude's plan
      </h2>
      <ol>
        {plan.map((item) => {
          const isUnsure = item.state === "done" && isUnsureStep(item.text, checks);
          const label = isUnsure
            ? "Done, but a check did not pass"
            : { done: "Done", current: "Now", ahead: "Next" }[item.state];
          return (
            <li
              key={item.text}
              className={`plan-item ${item.state}${isUnsure ? " unsure" : ""}`}
              aria-current={item.state === "current" ? "step" : undefined}
            >
              <span className="plan-mark" role="img" aria-label={label} title={label} />
              {/* One grid cell for the words, so a code token inside them does not become a cell of its own. */}
              <span className="plan-text">
                <Prose text={item.text} />
              </span>
            </li>
          );
        })}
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
      <span className={`step-mark ${row.status}`} role="img" aria-label={statusWord} title={statusWord} />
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

/** Every step, alike ones grouped, each with its time since the fix started. */
export function StepList({ run }: { run: FixRun }): ReactElement {
  const rows = groupSteps(run.steps);
  if (rows.length === 0) return <p className="quiet">Nothing yet.</p>;
  return (
    <ol className="steps">
      {rows.map((row) => (
        <StepLine key={row.id} row={row} startedAt={run.startedAt} />
      ))}
    </ol>
  );
}

export function FilePath({ path }: { path: string }): ReactElement {
  const slash = path.lastIndexOf("/");
  return (
    <span className="fix-file">
      {slash > 0 && <span className="fix-dir">{path.slice(0, slash + 1)}</span>}
      {path.slice(slash + 1)}
    </span>
  );
}

export function DiffBlock({ diff }: { diff: string }): ReactElement {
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
