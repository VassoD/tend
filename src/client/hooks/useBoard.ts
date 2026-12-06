import {
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "@/client/lib/api";
import type { Board } from "@/shared/types";

const BOARD_KEY = ["board"] as const;
const REFRESH_MS = 30_000;
const REFRESH_WHILE_CHECKING_MS = 3_000;

export function useBoard(): UseQueryResult<Board, Error> {
  return useQuery<Board>({
    queryKey: BOARD_KEY,
    queryFn: api.board,
    refetchInterval: (query) => (query.state.data?.checking ? REFRESH_WHILE_CHECKING_MS : REFRESH_MS),
    refetchOnWindowFocus: true,
  });
}

/** Every change refreshes the board afterwards, so the inbox always shows what is on disk. */
function useBoardMutation<TArgs>(run: (args: TArgs) => Promise<unknown>): UseMutationResult<unknown, Error, TArgs> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSettled: () => client.invalidateQueries({ queryKey: BOARD_KEY }),
  });
}

export interface BoardActions {
  addTodo: UseMutationResult<unknown, Error, { project: string; text: string; due?: string }>;
  setTodoDone: UseMutationResult<unknown, Error, { id: string; done: boolean }>;
  deleteTodo: UseMutationResult<unknown, Error, string>;
  acceptFinding: UseMutationResult<unknown, Error, string>;
  dismissFinding: UseMutationResult<unknown, Error, string>;
  check: UseMutationResult<unknown, Error, undefined>;
}

export function useBoardActions(): BoardActions {
  return {
    addTodo: useBoardMutation((args: { project: string; text: string; due?: string }) =>
      api.addTodo(args.project, args.text, args.due)
    ),
    setTodoDone: useBoardMutation((args: { id: string; done: boolean }) => api.setTodoDone(args.id, args.done)),
    deleteTodo: useBoardMutation((id: string) => api.deleteTodo(id)),
    acceptFinding: useBoardMutation((id: string) => api.acceptFinding(id)),
    dismissFinding: useBoardMutation((id: string) => api.dismissFinding(id)),
    check: useBoardMutation((_: undefined) => api.check()),
  };
}

/** Records this visit once per page load, then refreshes the board so "while you were away" is right. */
export function useRecordVisit(): void {
  const client = useQueryClient();
  const recorded = useRef(false);
  useEffect(() => {
    if (recorded.current) return;
    recorded.current = true;
    api
      .visit()
      .then(() => client.invalidateQueries({ queryKey: BOARD_KEY }))
      .catch(() => undefined);
  }, [client]);
}
