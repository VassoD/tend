import { type ReactElement, useEffect, useState } from "react";
import type { BoardActions } from "@/client/hooks/useBoard";
import type { Todo } from "@/shared/types";

/** Long enough to notice a slip and take it back, short enough not to linger. */
const UNDO_MS = 6000;

function isTodo(value: unknown): value is Todo {
  return typeof value === "object" && value !== null && "id" in value && "text" in value;
}

/** After you tick something off, a line at the bottom says so for a few seconds, with Undo. */
export function UndoTick({ actions }: { actions: BoardActions }): ReactElement | null {
  const { data, variables, isSuccess, submittedAt } = actions.setTodoDone;
  const [shown, setShown] = useState<Todo>();

  useEffect(() => {
    if (!isSuccess || !variables?.done || !isTodo(data) || submittedAt === 0) return;
    setShown(data);
    const timer = setTimeout(() => setShown(undefined), UNDO_MS);
    return () => clearTimeout(timer);
  }, [data, variables, isSuccess, submittedAt]);

  if (!shown) return null;
  return (
    <div className="undo-line" role="status">
      <span>
        Ticked off: <span className="undo-text">{shown.text}</span>
      </span>
      <button
        type="button"
        onClick={() => {
          actions.setTodoDone.mutate({ id: shown.id, done: false });
          setShown(undefined);
        }}
      >
        Undo
      </button>
    </div>
  );
}
