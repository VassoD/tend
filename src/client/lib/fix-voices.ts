import type { FixCheck, FixRun } from "@/shared/types";

/** How a line reads at a glance: the same marks as the brief. */
export type Tone = "fine" | "look" | "broken" | "working";

/** A way the fix could have gone instead, from Claude or the second look. */
export interface OtherWay {
  option: string;
  why?: string;
  from: "Claude" | "the second look";
}

export interface ChecksSummary {
  tones: Tone[];
  /** "3 passed, 1 did not run". */
  text: string;
  /** The checks that did not pass, each with what it said. */
  problems: { text: string; note?: string }[];
}

export interface ReviewSummary {
  tone: Tone;
  text: string;
  /** Its own verdict, shown after a colon; otherwise the text says what it is doing. */
  isVerdict?: boolean;
  note?: string;
  concerns: string[];
}

const CHECK_TONE: Record<FixCheck["result"], Tone> = { passed: "fine", failed: "broken", "not run": "look" };
const CHECK_WORDS: Record<FixCheck["result"], string> = {
  passed: "passed",
  failed: "failed",
  "not run": "did not run",
};
const CHECK_ORDER: FixCheck["result"][] = ["passed", "failed", "not run"];

/** Claude's alternatives first, then the second look's, without saying the same option twice. */
export function otherWays(run: FixRun): OtherWay[] {
  const ways: OtherWay[] = [
    ...(run.alternatives ?? []).map((way): OtherWay => ({ ...way, option: capitalised(way.option), from: "Claude" })),
    ...(run.review?.alternatives ?? []).map(
      (way): OtherWay => ({ ...way, option: capitalised(way.option), from: "the second look" })
    ),
  ];
  const seen = new Set<string>();
  return ways.filter((way) => {
    const key = way.option.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** What to send back when you pick another way; you can still edit it before sending. */
export function tryInstead(way: OtherWay): string {
  const why = way.why ? ` (${way.why.replace(/\.+$/, "")})` : "";
  return `Do it this way instead: ${way.option}${why}. Keep the rest of the fix where it still fits, and run the checks again.`;
}

/** Nothing for a fix made before Claude reported its checks; otherwise one count and the ones that did not pass. */
export function checksSummary(run: FixRun): ChecksSummary | undefined {
  const checks = run.checks;
  if (!checks) return undefined;
  if (checks.length === 0) return { tones: ["look"], text: "Claude did not report any checks.", problems: [] };
  const counts = CHECK_ORDER.flatMap((result) => {
    const matching = checks.filter((check) => check.result === result);
    if (matching.length === 0) return [];
    // The problems are listed one by one below; the passes are only named here.
    const names = result === "passed" ? ` (${matching.map((check) => check.name).join(", ")})` : "";
    return [`${matching.length} ${CHECK_WORDS[result]}${names}`];
  });
  return {
    tones: checks.map((check) => CHECK_TONE[check.result]),
    text: counts.join(", "),
    problems: checks
      .filter((check) => check.result !== "passed")
      .map((check) => ({
        text: `${check.name} ${CHECK_WORDS[check.result]}`,
        ...(check.note ? { note: check.note } : {}),
      })),
  };
}

export function reviewSummary(run: FixRun): ReviewSummary | undefined {
  const review = run.review;
  if (!review) return undefined;
  if (review.status === "running") return { tone: "working", text: "is reading the diff…", concerns: [] };
  if (review.status === "failed") {
    return { tone: "look", text: "did not finish.", ...(review.error ? { note: review.error } : {}), concerns: [] };
  }
  const hasConcerns = review.concerns.length > 0;
  return {
    tone: hasConcerns ? "look" : "fine",
    ...(review.verdict
      ? { text: review.verdict, isVerdict: true }
      : { text: hasConcerns ? "has concerns." : "found nothing to fix." }),
    concerns: review.concerns,
  };
}

/** What the second look would send back, ready to edit; nothing when it had no concern worth fixing. */
export function suggestedInstruction(run: FixRun): string {
  return run.review?.status === "done" ? (run.review.instruction ?? "") : "";
}

/** Sending it back comes first when the second look asks for a change or a check failed. */
export function shouldSendBack(run: FixRun): boolean {
  return suggestedInstruction(run) !== "" || (run.checks ?? []).some((check) => check.result === "failed");
}

/** Everything this fix cost, the second look included. */
export function totalCost(run: FixRun): number | undefined {
  if (run.costUsd === undefined && run.review?.costUsd === undefined) return undefined;
  return (run.costUsd ?? 0) + (run.review?.costUsd ?? 0);
}

/** "Check Sonnet 5.5 sampling" reads as "check Sonnet 5.5 sampling" after "was asked to"; "CI is red" stays as it is. */
export function asTask(task: string): string {
  const [first = "", second = ""] = task;
  return second && second === second.toUpperCase() && /[A-Z]/.test(second)
    ? task
    : `${first.toLowerCase()}${task.slice(1)}`;
}

/** When Claude's latest round began: the last time you sent it back, or the start. */
export function roundStart(run: FixRun): string {
  return [...run.steps].reverse().find((step) => step.id.startsWith("sent-back-"))?.at ?? run.startedAt;
}

/** Claude's pick and its reason. */
export interface Suggestion {
  option: string;
  why?: string;
}

const BECAUSE = /^(.+?),?\s+because\s+(.+)$/s;

/** "claude-sonnet-5-5 | it is the named replacement"; older runs wrote one sentence, split at "because". */
function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function suggestion(run: FixRun): Suggestion | undefined {
  const raw = run.choice?.trim();
  if (!raw) return undefined;
  const choice = capitalised(raw);
  const [option = "", ...rest] = choice.split(" | ");
  if (rest.length > 0) return { option: option.trim(), why: rest.join(" | ").trim() };
  const match = BECAUSE.exec(choice);
  return match?.[1] && match[2] ? { option: match[1], why: `Because ${match[2]}` } : { option: choice };
}

/** Checks a tool lock stopped, by what Claude wrote about them. */
const BLOCKED = /approv|denied|not allowed|permission|blocked|refused/i;

/**
 * Commands tend's fix runs may not use. A note cannot unlock them, so the page says so instead of inviting
 * another round: the run's tools are fixed when it starts.
 */
export function blockedChecks(run: FixRun): string[] | undefined {
  const blocked = (run.checks ?? []).filter((check) => check.result === "not run" && BLOCKED.test(check.note ?? ""));
  if (blocked.length > 0) return blocked.map((check) => check.name);
  // A refused command only matters when a check is missing because of it; otherwise Claude found another way.
  const isCheckMissing = (run.checks ?? []).some((check) => check.result === "not run");
  return isCheckMissing && run.steps.some((step) => step.status === "refused") ? [] : undefined;
}

/** One warning about what the checks did not confirm, for the places where you keep or merge. */
export function checksWarning(run: FixRun): string | undefined {
  const checks = run.checks;
  if (!checks || checks.length === 0) return "Claude reported no checks, so nothing confirms this change works.";
  const failed = checks.filter((check) => check.result === "failed").map((check) => check.name);
  if (failed.length > 0) return `Failed on this change: ${failed.join(", ")}.`;
  const notRun = checks.filter((check) => check.result === "not run").map((check) => check.name);
  if (notRun.length === checks.length) return "No check ran on this change, so nothing confirms it works.";
  return notRun.length > 0 ? `Not run on this change: ${notRun.join(", ")}.` : undefined;
}

/** Words that claim a check passed. */
const CLAIMS_CHECK =
  /type-?checks?|tests? pass|pass(es)? (the |its |all )?tests|builds? (clean|fine|without)|compiles/i;

/** True when the second look says the code type-checks or passes tests, but no check passed on this change. */
export function reviewOverclaims(run: FixRun): boolean {
  const review = run.review;
  if (review?.status !== "done") return false;
  if ((run.checks ?? []).some((check) => check.result === "passed")) return false;
  return [review.verdict ?? "", ...review.concerns].some((text) => CLAIMS_CHECK.test(text));
}

/** Why sending it back comes first, in one sentence; nothing when keeping it is fine. */
export function sendBackReason(run: FixRun): string | undefined {
  if (suggestedInstruction(run) !== "") {
    return "The second look disagrees with Claude's change, so it drafted a note for Claude below. Send it, change it, or keep the change anyway.";
  }
  if ((run.checks ?? []).some((check) => check.result === "failed")) {
    return "A check failed. Tell Claude what to fix below before you keep the change.";
  }
  return undefined;
}

const REPORT_START = "The report follows:";

/**
 * A helper's report as Claude Code returns it: wrapped in notes for the model, and ending with its agent id and
 * token usage. None of that means anything to you, so only the report itself is kept.
 */
export function helperReport(report: string): string {
  const start = report.lastIndexOf(REPORT_START);
  return (start >= 0 ? report.slice(start + REPORT_START.length) : report)
    .replace(/<tools-used-before-summary>[\s\S]*?<\/tools-used-before-summary>/g, "")
    .replace(/^\s*\[Harness note[^\]]*\]\s*/, "")
    .replace(/<usage>[\s\S]*?<\/usage>/g, "")
    .replace(/\n*\s*agentId:\s*\S+[^\n]*\s*$/, "")
    .trim();
}

const CHECK_WORDS_IN_PLAN = /\b(run|runs|test|tests|typecheck|type-check|lint|check|checks|build)\b/i;

/** A finished plan step that names a check, when a reported check did not pass or did not run. */
export function isUnsureStep(text: string, checks: FixCheck[] | undefined): boolean {
  return CHECK_WORDS_IN_PLAN.test(text) && (checks ?? []).some((check) => check.result !== "passed");
}
