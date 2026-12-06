import {
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/client/lib/api";
import type { FixRun } from "@/shared/types";

const FIX_KEY = ["fix", "latest"] as const;
const WHILE_WORKING_MS = 1_000;
const WHILE_IDLE_MS = 20_000;

/** A fix that is still going, or finished and waiting for you to keep or throw it away. */
export function isOpenFix(run: FixRun | null | undefined): run is FixRun {
  return run !== null && run !== undefined && ["preparing", "running", "ready"].includes(run.status);
}

export function isWorking(run: FixRun | null | undefined): boolean {
  return run?.status === "preparing" || run?.status === "running";
}

/** The newest fix. Polls every second while Claude works, so the page follows it live. */
export function useLatestFix(): UseQueryResult<FixRun | null, Error> {
  return useQuery<FixRun | null>({
    queryKey: FIX_KEY,
    queryFn: api.latestFix,
    refetchInterval: (query) => (isWorking(query.state.data) ? WHILE_WORKING_MS : WHILE_IDLE_MS),
  });
}

export function useFixDiff(id: string | undefined, enabled: boolean): UseQueryResult<{ diff: string }, Error> {
  return useQuery({
    queryKey: ["fix", "diff", id],
    queryFn: () => api.fixDiff(id ?? ""),
    enabled: enabled && id !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export interface FixActions {
  start: UseMutationResult<FixRun, Error, string>;
  stop: UseMutationResult<FixRun, Error, string>;
  keep: UseMutationResult<FixRun, Error, string>;
  discard: UseMutationResult<FixRun, Error, string>;
}

function useFixMutation(run: (id: string) => Promise<FixRun>): UseMutationResult<FixRun, Error, string> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (result) => client.setQueryData(FIX_KEY, result),
    onSettled: () => {
      client.invalidateQueries({ queryKey: FIX_KEY });
      client.invalidateQueries({ queryKey: ["board"] });
    },
  });
}

export function useFixActions(): FixActions {
  return {
    start: useFixMutation(api.startFix),
    stop: useFixMutation(api.stopFix),
    keep: useFixMutation(api.keepFix),
    discard: useFixMutation(api.discardFix),
  };
}
