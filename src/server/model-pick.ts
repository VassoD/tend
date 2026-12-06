import { execFile } from "node:child_process";
import { FIX_MODELS, type FixModel, type InboxItem, type ModelPick } from "../shared/types.js";

/** The same scale the daily review uses (scripts/review.py), so a task gets the same model whoever sizes it. */
export const MODEL_SCALE = [
  "- haiku: a mechanical change with an obvious answer, in one or two places: swap a model id, bump a patch or",
  "  minor version, fix a typo or a doc line, delete a stale file.",
  "- sonnet: an ordinary change with a known approach, across a few files: a major bump with small API changes, an",
  "  audit fix in the lockfile, a small feature, a bug whose cause is clear.",
  "- opus: the cause is unknown or the change is risky: a failing build or deploy to investigate, a framework",
  "  major upgrade, security or auth, data or migrations, a change across many files.",
].join("\n");

/** When nothing sized the task, the strongest model, so a hard task is never starved. */
export const FALLBACK_PICK: ModelPick = {
  model: "opus",
  why: "Nothing sized this task, so it gets the strongest model.",
  by: "fallback",
};

const TRIAGE_MODEL: FixModel = "haiku";
const TRIAGE_TIMEOUT_MS = 90 * 1000;
const TRIAGE_TOOLS = "Read,Grep,Glob";

function isFixModel(value: string): value is FixModel {
  return (FIX_MODELS as readonly string[]).includes(value);
}

/** The pick made by whoever created the task: the review for its findings, carried by a todo made from one. */
export function pickFromItem(item: InboxItem): ModelPick | undefined {
  const finding = item.type === "finding" ? item.finding : item.source;
  if (!finding?.fixModel) return undefined;
  const by = finding.kind === "ci" && finding.id.includes("/ci:") ? "check" : "review";
  return { model: finding.fixModel, why: finding.fixModelWhy ?? "", by };
}

export function triagePrompt(item: InboxItem): string {
  const task =
    item.type === "finding"
      ? [item.finding.suggestedTodo ?? item.finding.title, item.finding.detail, item.finding.evidence]
      : [item.todo.text, item.source?.detail ?? ""];
  return [
    "Pick the model that should do this task in this project, by how hard it is. Do not do the task.",
    "You may glance at the code with Read, Grep and Glob, but keep it short.",
    "",
    "Task:",
    ...task.filter(Boolean),
    "",
    "The scale, smallest first. Pick the smallest model that will do it well:",
    MODEL_SCALE,
    "",
    "Reply with exactly two lines and nothing else:",
    "MODEL: haiku, sonnet or opus",
    "WHY: one short sentence a person reads before the fix starts. Never use em dashes.",
  ].join("\n");
}

/** Reads the triage's two lines; undefined when the model is not one of ours. */
export function parseTriage(output: string): ModelPick | undefined {
  const model = /^MODEL:\s*(\w+)/im.exec(output)?.[1]?.toLowerCase();
  if (!model || !isFixModel(model)) return undefined;
  const why = /^WHY:\s*(.+)$/im.exec(output)?.[1]?.trim() ?? "";
  return { model, why, by: "triage" };
}

/** A quick Haiku look at a task nobody sized, like a todo you wrote. Falls back to Opus when it fails. */
export async function triage(claude: string, item: InboxItem, cwd: string): Promise<ModelPick> {
  const output = await new Promise<string>((resolve) => {
    const child = execFile(
      claude,
      [
        "-p",
        "--model",
        TRIAGE_MODEL,
        "--output-format",
        "text",
        "--strict-mcp-config",
        "--tools",
        TRIAGE_TOOLS,
        "--allowedTools",
        TRIAGE_TOOLS,
      ],
      { cwd, timeout: TRIAGE_TIMEOUT_MS },
      (error, stdout) => resolve(error ? "" : stdout)
    );
    child.stdin?.end(triagePrompt(item));
  });
  return parseTriage(output) ?? FALLBACK_PICK;
}

/** The model a fix runs on: the creator's pick when there is one, otherwise a quick triage. */
export async function pickModel(claude: string, item: InboxItem, cwd: string): Promise<ModelPick> {
  return pickFromItem(item) ?? (await triage(claude, item, cwd));
}
