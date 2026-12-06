import type { FixRun, FixStep } from "@/shared/types";

export type Stage = "preparing" | "reading" | "changing" | "checking" | "reviewing" | "ready" | "stopped";

/** A line of "What Claude did": one step, or several alike in a row. */
export interface StepRow {
  id: string;
  at: string;
  kind: FixStep["kind"];
  label: string;
  detail?: string;
  /** For grouped rows: what each step touched, shown under the line. */
  details: string[];
  status: FixStep["status"];
  count: number;
}

const NAMES_SHOWN = 3;
const STATUS_WEIGHT: Record<FixStep["status"], number> = { ok: 0, running: 1, failed: 2, refused: 3 };

function basename(file: string): string {
  return file.split("/").at(-1) ?? file;
}

function names(files: string[]): string {
  const unique = [...new Set(files.map(basename))];
  const shown = unique.slice(0, NAMES_SHOWN);
  const rest = unique.length - shown.length;
  if (rest > 0) return `${shown.join(", ")} and ${rest} more`;
  return shown.length < 2 ? shown.join("") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

/** Steps that belong on one line: the same command again, pages of one site, files read or changed in a row. */
function groupKey(step: FixStep): string | undefined {
  if (step.kind === "note") return undefined;
  if (step.kind === "read" && step.label.startsWith("Read ") && !step.detail) return "read-files";
  if (step.kind === "change" && step.path) return `change:${step.path}`;
  return `same:${step.kind}:${step.label}`;
}

function rowLabel(group: FixStep[]): string {
  const [first] = group;
  if (!first) return "";
  if (group.length === 1) return first.label;
  const key = groupKey(first);
  if (key === "read-files") return `Read ${names(group.map((step) => step.label.slice("Read ".length)))}`;
  if (key?.startsWith("change:")) return `${first.label} (${group.length} edits)`;
  if (first.kind === "lookup" && first.label.startsWith("Read "))
    return `Read ${group.length} pages on ${first.label.slice("Read ".length)}`;
  return `${first.label} (${group.length} times)`;
}

export function groupSteps(steps: FixStep[]): StepRow[] {
  const groups: FixStep[][] = [];
  for (const step of steps) {
    const last = groups.at(-1);
    const key = groupKey(step);
    if (last?.[0] && key && groupKey(last[0]) === key) last.push(step);
    else groups.push([step]);
  }
  return groups.map((group) => {
    const first = group[0] as FixStep;
    const lastStep = group.at(-1) as FixStep;
    const worst = group.reduce((current, step) =>
      STATUS_WEIGHT[step.status] > STATUS_WEIGHT[current.status] ? step : current
    );
    const status = lastStep.status === "running" ? "running" : worst.status;
    const isFileGroup = groupKey(first) === "read-files" && group.length > NAMES_SHOWN;
    const details = isFileGroup ? group.map((step) => step.label.slice("Read ".length)) : [];
    const pageDetails = first.kind === "lookup" && group.length > 1 ? group.flatMap((step) => step.detail ?? []) : [];
    return {
      id: first.id,
      at: first.at,
      kind: first.kind,
      label: rowLabel(group),
      ...(lastStep.detail && group.length === 1 ? { detail: lastStep.detail } : {}),
      ...(lastStep.detail && group.length > 1 && first.kind === "run" ? { detail: lastStep.detail } : {}),
      details: [...details, ...pageDetails],
      status,
      count: group.length,
    };
  });
}

/** Where Claude is: it reads first, then changes files, then runs the project's checks. */
export function stageOf(run: FixRun): Stage {
  if (run.status === "preparing") return "preparing";
  if (run.status === "reviewing") return "reviewing";
  if (["failed", "stopped", "interrupted"].includes(run.status)) return "stopped";
  if (run.status !== "running") return "ready";
  const firstChange = run.steps.findIndex((step) => step.kind === "change");
  if (firstChange === -1) return "reading";
  const lastChange = run.steps.findLastIndex((step) => step.kind === "change");
  const checkedAfter = run.steps.slice(lastChange).some((step) => step.kind === "run");
  return checkedAfter ? "checking" : "changing";
}

/** The files Claude has touched so far, before the final count is in. */
export function touchedFiles(run: FixRun): string[] {
  return [...new Set(run.steps.flatMap((step) => (step.kind === "change" && step.path ? [step.path] : [])))];
}

/** The id prefixes of the notes the server records for you: a send-back, or commands you let Claude run. */
const YOUR_STEPS = ["sent-back-", "allowed-"];

/** Claude's most recent words while it works, the closest thing to hearing it think. */
export function latestThought(run: FixRun): string | undefined {
  // Your own send-back note is shown under the title; the thought line is Claude's.
  return run.steps.findLast((step) => step.kind === "note" && !YOUR_STEPS.some((prefix) => step.id.startsWith(prefix)))
    ?.label;
}
