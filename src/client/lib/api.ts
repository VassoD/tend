import type { ApiError, Board, FixRun, FixSummary, Todo } from "@/shared/types";

const REQUEST_TIMEOUT_MS = 15_000;

export class ApiRequestError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

function isApiError(value: unknown): value is ApiError {
  return typeof value === "object" && value !== null && "error" in value;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(path, {
      method,
      signal: controller.signal,
      headers: { "content-type": "application/json", "x-tend": "1" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 204) return undefined as T;
    const payload: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      if (isApiError(payload)) throw new ApiRequestError(payload.error.code, payload.error.message);
      throw new ApiRequestError("HTTP", `The server answered ${response.status}.`);
    }
    return (payload as { data: T }).data;
  } catch (error) {
    if (error instanceof ApiRequestError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiRequestError("TIMEOUT", "The server took too long to answer.");
    }
    throw new ApiRequestError("NETWORK", "tend's server is not answering. Is it running?");
  } finally {
    clearTimeout(timeout);
  }
}

export const api = {
  board: (): Promise<Board> => request("GET", "/api/board"),
  addTodo: (project: string, text: string, due?: string): Promise<Todo> =>
    request("POST", "/api/todos", { project, text, ...(due ? { due } : {}) }),
  visit: (): Promise<{ previous?: string; current: string }> => request("POST", "/api/visit"),
  setTodoDone: (id: string, done: boolean): Promise<Todo> => request("PATCH", `/api/todos/${id}`, { done }),
  deleteTodo: (id: string): Promise<void> => request("DELETE", `/api/todos/${id}`),
  acceptFinding: (id: string): Promise<Todo> => request("POST", "/api/findings/accept", { id }),
  dismissFinding: (id: string): Promise<void> => request("POST", "/api/findings/dismiss", { id }),
  check: (): Promise<{ started: boolean }> => request("POST", "/api/check"),
  fixes: (): Promise<FixSummary[]> => request("GET", "/api/fixes"),
  fix: (id: string): Promise<FixRun> => request("GET", `/api/fixes/${id}`),
  startFix: (itemKey: string): Promise<FixRun> => request("POST", "/api/fixes", { itemKey }),
  fixDiff: (id: string): Promise<{ diff: string }> => request("GET", `/api/fixes/${id}/diff`),
  stopFix: (id: string): Promise<FixRun> => request("POST", `/api/fixes/${id}/stop`),
  keepFix: (id: string): Promise<FixRun> => request("POST", `/api/fixes/${id}/keep`),
  discardFix: (id: string): Promise<FixRun> => request("POST", `/api/fixes/${id}/discard`),
  sendBackFix: (id: string, instruction: string): Promise<FixRun> =>
    request("POST", `/api/fixes/${id}/send-back`, { instruction }),
  allowFix: (id: string): Promise<FixRun> => request("POST", `/api/fixes/${id}/allow`),
  openFix: (id: string): Promise<{ opened: boolean }> => request("POST", `/api/fixes/${id}/open`),
  publishFix: (id: string): Promise<FixRun> => request("POST", `/api/fixes/${id}/publish`),
  refreshPullRequest: (id: string): Promise<FixRun> => request("POST", `/api/fixes/${id}/pull-request`),
  mergeFix: (id: string): Promise<FixRun> => request("POST", `/api/fixes/${id}/merge`),
};
