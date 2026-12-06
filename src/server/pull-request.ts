import { z } from "zod";
import type { FixPullRequest, FixRun } from "../shared/types.js";

const stateSchema = z.object({
  state: z.enum(["OPEN", "MERGED", "CLOSED"]),
  title: z.string(),
  mergedAt: z.string().nullable().optional(),
  mergeStateStatus: z.string().optional(),
  baseRefName: z.string().optional(),
});

const MERGE_STATES: Record<string, NonNullable<FixPullRequest["mergeState"]>> = {
  CLEAN: "clean",
  HAS_HOOKS: "clean",
  BLOCKED: "blocked",
  BEHIND: "behind",
  DIRTY: "conflicts",
  UNSTABLE: "failing",
  DRAFT: "draft",
};

const methodSchema = z.object({
  squashMergeAllowed: z.boolean(),
  mergeCommitAllowed: z.boolean(),
  rebaseMergeAllowed: z.boolean(),
});

/** The fields tend asks gh about a pull request. */
export const PULL_REQUEST_FIELDS = "state,title,mergedAt,mergeStateStatus,baseRefName";

export type MergeMethod = "squash" | "merge" | "rebase";

const PULL_NUMBER = /\/pull\/(\d+)/;

function section(title: string, lines: string[]): string[] {
  return lines.length > 0 ? [`## ${title}`, "", ...lines, ""] : [];
}

/** The pull request description: what the fix page shows, so reviewers see the same reasons and doubts. */
export function pullRequestBody(run: FixRun): string {
  const review = run.review?.status === "done" ? run.review : undefined;
  return [
    ...section("What changed", run.summary ? [run.summary] : []),
    ...section("Why this way", run.choice ? [run.choice.replace(" | ", ": ")] : []),
    ...section(
      "Other ways considered",
      (run.alternatives ?? []).map((way) => `- ${way.option}${way.why ? `: ${way.why}` : ""}`)
    ),
    ...section(
      "Checks",
      (run.checks ?? []).map((check) => `- ${check.name}: ${check.result}${check.note ? ` (${check.note})` : ""}`)
    ),
    ...section("Review notes", [
      ...(review?.verdict ? [review.verdict] : []),
      ...(review?.concerns ?? []).map((concern) => `- ${concern}`),
    ]),
    ...section(
      "Open questions",
      (run.questions ?? []).map((question) => `- ${question}`)
    ),
  ]
    .join("\n")
    .trim();
}

/** "https://github.com/o/r/pull/12" is pull request 12. */
export function pullRequestNumber(url: string): number | undefined {
  const match = PULL_NUMBER.exec(url);
  return match?.[1] ? Number(match[1]) : undefined;
}

/** What `gh pr view --json state,title,mergedAt` says, or nothing when it says something else. */
export function parsePullRequestState(
  output: string
): Pick<FixPullRequest, "state" | "title" | "mergedAt" | "mergeState" | "base"> | undefined {
  try {
    const parsed = stateSchema.safeParse(JSON.parse(output));
    if (!parsed.success) return undefined;
    const { state, title, mergedAt, mergeStateStatus, baseRefName } = parsed.data;
    return {
      state: state === "MERGED" ? "merged" : state === "CLOSED" ? "closed" : "open",
      title,
      ...(mergedAt ? { mergedAt } : {}),
      ...(mergeStateStatus ? { mergeState: MERGE_STATES[mergeStateStatus] ?? "unknown" } : {}),
      ...(baseRefName ? { base: baseRefName } : {}),
    };
  } catch {
    return undefined;
  }
}

/** The note on the done item: what was merged, in the pull request's own words. */
export function mergedNote(run: FixRun): string {
  const pullRequest = run.pullRequest;
  const number = pullRequest?.number ? ` (#${pullRequest.number})` : "";
  return `Merged: ${pullRequest?.title ?? run.action}${number}`;
}

/** "https://github.com/owner/repo/pull/7" belongs to owner/repo. */
export function repoOf(url: string): string | undefined {
  return /github\.com\/([^/]+\/[^/]+)\/pull\//.exec(url)?.[1];
}

/** Squash keeps a fix as one commit on main; otherwise whatever the repo allows. Squash when gh does not say. */
export function mergeMethod(output: string): MergeMethod {
  try {
    const parsed = methodSchema.safeParse(JSON.parse(output));
    if (!parsed.success || parsed.data.squashMergeAllowed) return "squash";
    if (parsed.data.mergeCommitAllowed) return "merge";
    return parsed.data.rebaseMergeAllowed ? "rebase" : "squash";
  } catch {
    return "squash";
  }
}
