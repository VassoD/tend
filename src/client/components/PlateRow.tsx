import { type ReactElement, useEffect, useRef } from "react";
import type { BoardActions } from "@/client/hooks/useBoard";
import { itemMark, itemTitle, itemWhen } from "@/client/lib/describe";
import type { InboxItem } from "@/shared/types";
import { Evidence } from "./Evidence";

interface PlateRowProps {
  item: InboxItem;
  isOpen: boolean;
  isConfirmingDelete: boolean;
  actions: BoardActions;
  onOpen: () => void;
}

export function PlateRow({ item, isOpen, isConfirmingDelete, actions, onOpen }: PlateRowProps): ReactElement {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isOpen) row.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [isOpen]);

  const title = itemTitle(item);
  return (
    <li ref={row} className={isOpen ? "plate-row open" : "plate-row"}>
      <div className="plate-line">
        {item.type === "todo" ? (
          <button
            type="button"
            className="mark todo"
            aria-label={`Done: ${title}`}
            onClick={() => actions.setTodoDone.mutate({ id: item.todo.id, done: true })}
          />
        ) : (
          <span className={`mark ${itemMark(item)}`} aria-hidden="true" />
        )}
        <button type="button" className="plate-title" aria-expanded={isOpen} onClick={onOpen}>
          {title}
        </button>
        <span className={item.type === "todo" && item.todo.due ? "plate-when due" : "plate-when"}>
          {itemWhen(item)}
        </span>
      </div>

      {isOpen && (
        <div className="plate-detail">
          {item.type === "finding" && (
            <>
              {item.todoText && <p>About your todo: {item.todoText}</p>}
              {item.finding.detail && <p>{item.finding.detail}</p>}
              {item.finding.evidence && <Evidence text={item.finding.evidence} />}
            </>
          )}
          <div className="row-actions">
            {item.type === "todo" ? (
              <>
                <button type="button" onClick={() => actions.setTodoDone.mutate({ id: item.todo.id, done: true })}>
                  Done <kbd>x</kbd>
                </button>
                <button type="button" onClick={() => actions.deleteTodo.mutate(item.todo.id)}>
                  {isConfirmingDelete ? "Press ⌫ again to delete" : "Delete"} <kbd>⌫</kbd>
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => actions.acceptFinding.mutate(item.finding.id)}>
                  {item.finding.kind === "todo-done" ? "Tick the todo" : "Make it a todo"} <kbd>x</kbd>
                </button>
                <button type="button" onClick={() => actions.dismissFinding.mutate(item.finding.id)}>
                  Dismiss <kbd>d</kbd>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
