import type { ReactElement, ReactNode } from "react";
import { useFix } from "@/client/hooks/FixContext";
import type { BoardActions } from "@/client/hooks/useBoard";
import { itemKey } from "@/client/lib/describe";
import type { InboxItem } from "@/shared/types";

interface ItemActionsProps {
  item: InboxItem;
  actions: BoardActions;
  isPrimary?: boolean;
  isConfirmingDelete?: boolean;
  children?: ReactNode;
}

/**
 * One vocabulary for every item. A finding is "taken on" (it becomes your todo and keeps its
 * place), a todo is "done", and either can be handed to Claude with "Fix it". Extra buttons,
 * like "Not today", come in as children.
 */
export function ItemActions({
  item,
  actions,
  isPrimary,
  isConfirmingDelete,
  children,
}: ItemActionsProps): ReactElement {
  const main = isPrimary ? "primary" : undefined;
  const fix = useFix().buttonFor(itemKey(item));
  return (
    <div className="item-actions">
      {item.type === "todo" ? (
        <button
          type="button"
          className={main}
          onClick={() => actions.setTodoDone.mutate({ id: item.todo.id, done: true })}
        >
          Done <kbd>x</kbd>
        </button>
      ) : (
        <button type="button" className={main} onClick={() => actions.acceptFinding.mutate(item.finding.id)}>
          {item.finding.kind === "todo-done" ? "Tick the todo" : "Take it on"} <kbd>x</kbd>
        </button>
      )}
      <button type="button" className="fix-button" disabled={fix.disabled} title={fix.title} onClick={fix.onClick}>
        {fix.label} <kbd>f</kbd>
      </button>
      {children}
      {item.type === "finding" ? (
        <button type="button" onClick={() => actions.dismissFinding.mutate(item.finding.id)}>
          Not a problem <kbd>d</kbd>
        </button>
      ) : (
        !isPrimary && (
          <button type="button" onClick={() => actions.deleteTodo.mutate(item.todo.id)}>
            {isConfirmingDelete ? "Press ⌫ again to delete" : "Delete"} <kbd>⌫</kbd>
          </button>
        )
      )}
    </div>
  );
}
