import type { FixRun } from "./types.js";

type FixState = Pick<FixRun, "status" | "pullRequest">;

/** Fixes Claude works on at the same time: each is its own Claude process, so this caps cost and load. */
export const MAX_WORKING_FIXES = 10;

const WORKING: ReadonlySet<FixRun["status"]> = new Set(["preparing", "running", "reviewing"]);

/** Claude is at it: setting up, fixing, or the second look is reading the change. */
export function isWorkingFix(run: FixState | null | undefined): boolean {
  return run !== null && run !== undefined && WORKING.has(run.status);
}

/** A fix that still needs you: Claude is on it, it waits for your call, or its pull request is not merged yet. */
export function isOpenFix(run: FixState | null | undefined): boolean {
  if (!run) return false;
  if (isWorkingFix(run) || run.status === "ready") return true;
  return run.status === "kept" && run.pullRequest?.state !== "merged" && run.pullRequest?.state !== "closed";
}
