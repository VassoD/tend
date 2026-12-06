import type { Fixer } from "./fixer.js";
import { mergedNote } from "./pull-request.js";
import type { Store } from "./store.js";

/** GitHub is asked every few minutes; merges are not urgent, and gh has rate limits. */
export const MERGE_CHECK_MS = 5 * 60 * 1000;

interface MergeWatch {
  fixer: Fixer;
  store: Store;
  log: (entry: Record<string, unknown>) => void;
  intervalMs?: number;
}

/** When a pull request tend opened is merged, marks its item done with the pull request's title. */
export async function recordMerges({ fixer, store, log }: Omit<MergeWatch, "intervalMs">): Promise<number> {
  const merged = await fixer.mergedPullRequests();
  for (const run of merged) {
    await store.completeItem(run.itemKey, mergedNote(run));
    await fixer.markItemDone(run.id);
    log({ level: "info", message: "pull request merged, item marked done", id: run.id, itemKey: run.itemKey });
  }
  return merged.length;
}

/** Checks now and then every interval; returns a function that stops it. */
export function watchMerges({ intervalMs = MERGE_CHECK_MS, ...watch }: MergeWatch): () => void {
  let isChecking = false;
  const check = async (): Promise<void> => {
    if (isChecking) return;
    isChecking = true;
    try {
      await recordMerges(watch);
    } catch (error) {
      watch.log({ level: "warn", message: "could not check merged pull requests", error: (error as Error).message });
    } finally {
      isChecking = false;
    }
  };
  void check();
  const timer = setInterval(() => void check(), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
