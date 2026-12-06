import {
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ApiRequestError, api } from "@/client/lib/api";
import { isWorkingFix } from "@/shared/fix-state";
import type { FixRun, FixSummary } from "@/shared/types";

const FIX_KEY = ["fix"] as const;
const LIST_KEY = ["fix", "list"] as const;
const runKey = (id: string): readonly string[] => ["fix", "run", id];
const WHILE_WORKING_MS = 1_000;
const WHILE_IDLE_MS = 20_000;
const MAX_RETRIES = 3;

/** Every fix, newest first. Polls every second while any of them works, so the list follows them live. */
export function useFixes(): UseQueryResult<FixSummary[], Error> {
  return useQuery<FixSummary[]>({
    queryKey: LIST_KEY,
    queryFn: api.fixes,
    refetchInterval: (query) => (query.state.data?.some(isWorkingFix) ? WHILE_WORKING_MS : WHILE_IDLE_MS),
  });
}

/** One fix with its steps. Polls every second while Claude works on it. */
export function useFixRun(id: string | undefined): UseQueryResult<FixRun, Error> {
  return useQuery<FixRun>({
    queryKey: runKey(id ?? ""),
    queryFn: () => api.fix(id ?? ""),
    enabled: id !== undefined,
    // A fix that is gone stays gone: asking again only delays saying so.
    retry: (count, error) => !(error instanceof ApiRequestError && error.code === "NOT_FOUND") && count < MAX_RETRIES,
    refetchInterval: (query) => (isWorkingFix(query.state.data) ? WHILE_WORKING_MS : WHILE_IDLE_MS),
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
  sendBack: UseMutationResult<FixRun, Error, { id: string; instruction: string }>;
  allow: UseMutationResult<FixRun, Error, string>;
  open: UseMutationResult<{ opened: boolean }, Error, string>;
  publish: UseMutationResult<FixRun, Error, string>;
  refreshPullRequest: UseMutationResult<FixRun, Error, string>;
  merge: UseMutationResult<FixRun, Error, string>;
}

function useFixMutation<Input>(run: (input: Input) => Promise<FixRun>): UseMutationResult<FixRun, Error, Input> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (result) => client.setQueryData(runKey(result.id), result),
    onSettled: () => {
      client.invalidateQueries({ queryKey: FIX_KEY });
      client.invalidateQueries({ queryKey: ["board"] });
    },
  });
}

/** The fix a mutation was about, so one fix's error never shows on another fix's page. */
function fixIdOf(variables: unknown): string | undefined {
  if (typeof variables === "string") return variables;
  if (typeof variables === "object" && variables !== null && "id" in variables) return String(variables.id);
  return undefined;
}

/** The last thing that went wrong with this fix, if anything did. */
export function fixError(actions: FixActions, id: string): Error | undefined {
  return Object.values(actions).find((mutation) => mutation.isError && fixIdOf(mutation.variables) === id)?.error;
}

export function useFixActions(): FixActions {
  return {
    start: useFixMutation(api.startFix),
    stop: useFixMutation(api.stopFix),
    keep: useFixMutation(api.keepFix),
    discard: useFixMutation(api.discardFix),
    sendBack: useFixMutation(({ id, instruction }: { id: string; instruction: string }) =>
      api.sendBackFix(id, instruction)
    ),
    allow: useFixMutation(api.allowFix),
    open: useMutation({ mutationFn: api.openFix }),
    publish: useFixMutation(api.publishFix),
    refreshPullRequest: useFixMutation(api.refreshPullRequest),
    merge: useFixMutation(api.mergeFix),
  };
}
