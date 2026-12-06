import type { FixPlanItem, FixRun, FixStep, FixStepKind } from "../shared/types.js";

const COMMAND_SHOWN = 90;
const SUMMARY_FALLBACK_CHARS = 600;
const BRANCH_WORDS_CHARS = 40;
const COMMIT_MAX_CHARS = 72;
const CONVENTIONAL = /^(fix|feat|chore|docs|refactor|test|perf|build|ci)(\([a-z0-9-]+\))?: \S/;
const REFUSED = /requires approval|permission|not allowed|denied/i;

/** Tools that only plan, load other tools or talk get no step of their own. */
const SILENT_TOOLS = new Set(["TodoWrite", "ExitPlanMode", "ToolSearch"]);
const PLAN_LINE = /^PLAN:\s*(.+)$/gm;
const NOW_LINE = /^NOW:\s*(\d+)\s*$/gm;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function relative(file: string, root: string): string {
  return file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file;
}

function firstLine(command: string): string {
  const line = command.split("\n")[0] ?? "";
  return line.length > COMMAND_SHOWN ? `${line.slice(0, COMMAND_SHOWN - 1)}…` : line;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const READERS = new Set(["cat", "head", "tail", "less", "more", "bat", "wc"]);
const LISTERS = new Set(["ls", "find", "tree", "fd"]);
const SEARCHERS = new Set(["grep", "rg", "ag", "ack"]);
const GIT_READS = new Set(["diff", "status", "log", "show", "blame"]);
const MAX_PHRASES = 3;

function listWords(words: string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

function unquote(word: string): string {
  return word.replace(/^["']|["']$/g, "");
}

/** One simple command, before any pipe, in words: "read days.js", "ran npm test". */
function describeSimple(simple: string): { kind: FixStepKind; phrase: string } | undefined {
  const words = simple
    .trim()
    .split(/\s+/)
    .filter((word) => word && !/^\d?>/.test(word) && !word.startsWith("/dev/"));
  const [program = "", ...args] = words;
  const operands = args.filter((word) => !word.startsWith("-")).map(unquote);
  if (!program || program === "cd" || program === "echo") return undefined;
  if (READERS.has(program))
    return { kind: "read", phrase: operands.length ? `read ${listWords(operands)}` : "read a file" };
  if (LISTERS.has(program)) return { kind: "search", phrase: "listed files" };
  if (SEARCHERS.has(program))
    return { kind: "search", phrase: operands[0] ? `searched for ${operands[0]}` : "searched the code" };
  if (program === "git" && GIT_READS.has(operands[0] ?? ""))
    return { kind: "read", phrase: `looked at git ${operands[0]}` };
  return { kind: "run", phrase: `ran ${[program, ...args.slice(0, program.startsWith("np") ? 2 : 1)].join(" ")}` };
}

/** "ls; cat a.md | head; npm test" becomes "Listed files, read a.md, ran npm test". */
export function describeCommand(command: string): { kind: FixStepKind; label: string } {
  const described = command
    .split(/\n|;|&&|\|\|/)
    .map((segment) => describeSimple(segment.split("|")[0] ?? ""))
    .filter((part) => part !== undefined);
  if (described.length === 0) return { kind: "run", label: `Ran ${firstLine(command)}` };
  const phrases = [...new Set(described.map((part) => part.phrase))];
  const shown = phrases.slice(0, MAX_PHRASES).join(", ") + (phrases.length > MAX_PHRASES ? " and more" : "");
  const kinds = described.map((part) => part.kind);
  const kind = kinds.includes("run") ? "run" : kinds.includes("read") ? "read" : "search";
  return { kind, label: `${shown.charAt(0).toUpperCase()}${shown.slice(1)}` };
}

/** A list of names in braces reads as a list; any other pattern stays a pattern. */
function readablePattern(pattern: string): string {
  const choices = /^\{([^{}]+)\}$/.exec(pattern)?.[1]?.split(",");
  if (!choices) return `files like ${pattern}`;
  return choices.length === 1 ? choices.join("") : `${choices.slice(0, -1).join(", ")} or ${choices.at(-1)}`;
}

/** "mcp__teamroom__teamroom_post_note" reads as "teamroom: post note". */
function mcpLabel(name: string): string {
  const [, server = "", tool = ""] = name.split("__");
  const words = tool.replace(new RegExp(`^${server}_`), "").replace(/_/g, " ");
  return `${server}: ${words}`;
}

function pathOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

/** How a tool call reads on the page: "Read src/app.ts", "Ran npm test". */
export function describeTool(
  name: string,
  input: Json,
  root: string
): { kind: FixStepKind; label: string; detail?: string; path?: string } {
  const file = relative(text(input.file_path) || text(input.notebook_path), root);
  switch (name) {
    case "Read":
      return { kind: "read", label: `Read ${file}` };
    case "Glob":
      return { kind: "search", label: `Looked for ${readablePattern(text(input.pattern))}` };
    case "Grep":
      return { kind: "search", label: `Searched the code for "${text(input.pattern)}"` };
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return { kind: "change", label: `Changed ${file}`, path: file };
    case "Write":
      return { kind: "change", label: `Wrote ${file}`, path: file };
    case "Bash": {
      // Claude usually describes a command in words; without that, tend says what the parts do.
      const description = text(input.description);
      const command = firstLine(text(input.command).replaceAll(`${root}/`, "").replaceAll(root, "."));
      const parts = describeCommand(text(input.command));
      return { kind: parts.kind, label: description || parts.label, detail: command };
    }
    case "WebSearch":
      return { kind: "lookup", label: `Looked up ${text(input.query)}` };
    case "WebFetch":
      return { kind: "lookup", label: `Read ${hostOf(text(input.url))}`, detail: pathOf(text(input.url)) };
    case "Skill":
      return { kind: "read", label: `Opened the ${text(input.skill) || "skill"} guide` };
    case "Task":
    case "Agent": {
      const task = text(input.description);
      return { kind: "search", label: task ? `Asked a helper: ${task}` : "Asked a helper to look around" };
    }
    case "SendMessage":
      return { kind: "search", label: "Gave a helper more to look into" };
    default:
      return name.startsWith("mcp__")
        ? { kind: "lookup", label: mcpLabel(name) }
        : { kind: "search", label: `Used ${name}` };
  }
}

/**
 * Claude writes "PLAN: ..." lines before it starts and "NOW: 2" when it moves to step 2.
 * A new set of PLAN lines replaces the plan; NOW ticks off everything before it.
 */
export function readPlan(words: string, plan: FixPlanItem[] | undefined): FixPlanItem[] | undefined {
  const lines = [...words.matchAll(PLAN_LINE)].map((match) => (match[1] ?? "").trim()).filter(Boolean);
  let next: FixPlanItem[] | undefined = lines.length
    ? lines.map((line, index) => ({ text: line.replace(/^\d+[.)]\s*/, ""), state: index === 0 ? "current" : "ahead" }))
    : plan;
  for (const match of words.matchAll(NOW_LINE)) {
    const current = Number(match[1]) - 1;
    next = next?.map((item, index) => ({
      ...item,
      state: index < current ? "done" : index === current ? "current" : "ahead",
    }));
  }
  return next;
}

function finishPlan(plan: FixPlanItem[] | undefined): FixPlanItem[] | undefined {
  return plan?.map((item) => ({ ...item, state: "done" }));
}

/** Claude ends with "SUMMARY: ..." and "COMMIT: ..." lines. Without them, its last words are the summary. */
export function parseClosing(result: string): { summary: string; commitMessage?: string } {
  const summaryMatch = /^SUMMARY:\s*(.+(?:\n(?!COMMIT:).+)*)/m.exec(result);
  const commitMatch = /^COMMIT:\s*(.+)$/m.exec(result);
  const summary = summaryMatch?.[1]?.trim() ?? result.trim().slice(0, SUMMARY_FALLBACK_CHARS);
  const commit = commitMatch?.[1]?.trim().replace(/^["'`]|["'`]$/g, "");
  return { summary, ...(commit && CONVENTIONAL.test(commit) ? { commitMessage: commit } : {}) };
}

/** Claude's words without the closing, plan and progress lines, which the page shows on their own. */
function withoutClosing(words: string): string {
  return words
    .replace(/^SUMMARY:[\s\S]*$/m, "")
    .replace(PLAN_LINE, "")
    .replace(NOW_LINE, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A commit subject in the user's style: conventional, short, no em dashes. */
export function commitSubject(run: Pick<FixRun, "commitMessage" | "action">): string {
  const fallback = `fix: ${run.action.charAt(0).toLowerCase()}${run.action.slice(1)}`;
  const subject = (run.commitMessage ?? fallback)
    .replace(/\s*—\s*/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
  return subject.length > COMMIT_MAX_CHARS ? `${subject.slice(0, COMMIT_MAX_CHARS - 1).trimEnd()}…` : subject;
}

/** "fix/replace-claude-sonnet-4-5-with", unique among the branches that exist. */
export function branchName(action: string, taken: Set<string>): string {
  const words = action
    .toLowerCase()
    .replace(/^fix\b/, "")
    .replace(/[^a-z0-9.\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  let slug = "";
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word;
    if (next.length > BRANCH_WORDS_CHARS) break;
    slug = next;
  }
  const cleaned = (slug || "tend").replace(/^fix-/, "").replace(/\.+/g, "-").replace(/-+/g, "-").replace(/-$/, "");
  const base = `fix/${cleaned}`;
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

/** Claude's last words after its last action repeat the summary, which the page shows on its own. */
function withoutClosingNotes(steps: FixStep[]): FixStep[] {
  let end = steps.length;
  while (end > 0 && steps[end - 1]?.kind === "note") end -= 1;
  return steps.slice(0, end);
}

function step(id: string, at: string, kind: FixStepKind, label: string, detail?: string): FixStep {
  return { id, at, kind, label, status: kind === "note" ? "ok" : "running", ...(detail ? { detail } : {}) };
}

/**
 * Folds one event of `claude -p --output-format stream-json` into the run. Unknown events are
 * ignored, so a newer Claude Code that adds events does not break the page.
 */
export function applyEvent(run: FixRun, event: unknown, root: string, now = new Date()): FixRun {
  if (!isObject(event)) return run;
  const at = now.toISOString();

  if (event.type === "system" && event.subtype === "init") {
    return { ...run, ...(text(event.model) ? { model: text(event.model) } : {}) };
  }

  if (event.type === "assistant" && isObject(event.message) && Array.isArray(event.message.content)) {
    const steps = [...run.steps];
    let plan = run.plan;
    for (const block of event.message.content) {
      if (!isObject(block)) continue;
      if (block.type === "tool_use" && !SILENT_TOOLS.has(text(block.name))) {
        const described = describeTool(text(block.name), isObject(block.input) ? block.input : {}, root);
        const entry = step(
          text(block.id) || `tool-${steps.length}`,
          at,
          described.kind,
          described.label,
          described.detail
        );
        steps.push(described.path ? { ...entry, path: described.path } : entry);
      } else if (block.type === "text") {
        plan = readPlan(text(block.text), plan);
        const words = withoutClosing(text(block.text));
        if (words) steps.push(step(`note-${steps.length}`, at, "note", words));
      }
    }
    return { ...run, steps, ...(plan ? { plan } : {}) };
  }

  if (event.type === "user" && isObject(event.message) && Array.isArray(event.message.content)) {
    const results = new Map<string, FixStep["status"]>();
    for (const block of event.message.content) {
      if (!isObject(block) || block.type !== "tool_result") continue;
      const content = typeof block.content === "string" ? block.content : JSON.stringify(block.content ?? "");
      results.set(text(block.tool_use_id), block.is_error ? (REFUSED.test(content) ? "refused" : "failed") : "ok");
    }
    if (results.size === 0) return run;
    return { ...run, steps: run.steps.map((entry) => ({ ...entry, status: results.get(entry.id) ?? entry.status })) };
  }

  if (event.type === "result") {
    const { summary, commitMessage } = parseClosing(text(event.result));
    const isError = event.is_error === true || event.subtype !== "success";
    return {
      ...run,
      status: run.status === "running" ? (isError ? "failed" : "ready") : run.status,
      endedAt: at,
      summary,
      ...(commitMessage ? { commitMessage } : {}),
      ...(typeof event.total_cost_usd === "number" ? { costUsd: event.total_cost_usd } : {}),
      ...(typeof event.num_turns === "number" ? { turns: event.num_turns } : {}),
      ...(isError ? { error: summary || "Claude stopped with an error." } : {}),
      ...(run.plan && !isError ? { plan: finishPlan(run.plan) } : {}),
      steps: withoutClosingNotes(run.steps).map((entry) =>
        entry.status === "running" ? { ...entry, status: "ok" } : entry
      ),
    };
  }

  return run;
}
