import type { Mark } from "@/client/lib/describe";
import { isOpenFix, isWorkingFix } from "@/shared/fix-state";
import type { FixSummary } from "@/shared/types";

export interface Standing {
  words: string;
  /** Who holds it now, as one of the brief's marks; none for a fix that needs nothing more. */
  mark?: Mark;
}

/** Where a fix stands, in a few words and one of the brief's marks. */
export function standing(run: FixSummary): Standing {
  const pullRequest = run.pullRequest;
  const number = pullRequest?.number ? ` #${pullRequest.number}` : "";
  switch (run.status) {
    case "preparing":
    case "running":
      return {
        words: run.sentBack?.length ? "Claude is changing it again" : "Claude is working on it",
        mark: "working",
      };
    case "reviewing":
      return { words: "The second look is reading it", mark: "working" };
    case "ready":
      return { words: "Ready for your call", mark: "waiting" };
    case "kept":
      if (pullRequest?.state === "merged") return { words: `Merged${number}`, mark: "done" };
      if (pullRequest?.state === "closed") return { words: `Pull request${number} closed` };
      if (pullRequest) return { words: `Pull request${number} open, merge it when you are ready`, mark: "waiting" };
      return { words: "Kept, push it when you are ready", mark: "waiting" };
    case "discarded":
      return { words: "Thrown away" };
    default:
      return { words: "Stopped", mark: "broken" };
  }
}

/** A fix that waits for you: ready for your call, kept but not pushed, or a pull request not merged yet. */
export function isWaitingForYou(run: FixSummary): boolean {
  return isOpenFix(run) && !isWorkingFix(run);
}
