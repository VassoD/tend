import type { ReactElement } from "react";
import type { BoardActions } from "@/client/hooks/useBoard";
import { itemTitle, itemWhen } from "@/client/lib/describe";
import type { InboxItem } from "@/shared/types";
import { Evidence } from "./Evidence";

interface OneThingProps {
  item: InboxItem | undefined;
  projectName: string;
  actions: BoardActions;
  onPutOff: () => void;
}

/** The one thing to do today, hanging from the "today" line of the band. */
export function OneThing({ item, projectName, actions, onPutOff }: OneThingProps): ReactElement {
  if (!item) {
    return (
      <section className="one-thing calm">
        <h1 className="headline">Nothing needs you today.</h1>
        <p className="lede">Your plate is empty. Add something below if you have it in your head.</p>
      </section>
    );
  }
  const finding = item.type === "finding" ? item.finding : undefined;
  return (
    <section className="one-thing" aria-label="The one thing for today">
      <p className="one-meta">
        {projectName}, {itemWhen(item)}
      </p>
      <h1 className="headline">{itemTitle(item)}</h1>
      {item.type === "finding" && item.todoText && <p className="lede">About your todo: {item.todoText}</p>}
      {finding?.detail && <p className="lede">{finding.detail}</p>}
      {finding?.evidence && <Evidence text={finding.evidence} />}
      <div className="one-actions">
        {item.type === "todo" ? (
          <button
            type="button"
            className="primary"
            onClick={() => actions.setTodoDone.mutate({ id: item.todo.id, done: true })}
          >
            Done <kbd>x</kbd>
          </button>
        ) : (
          <button type="button" className="primary" onClick={() => actions.acceptFinding.mutate(item.finding.id)}>
            {item.finding.kind === "todo-done" ? "Tick the todo" : "Make it a todo"} <kbd>x</kbd>
          </button>
        )}
        <button type="button" onClick={onPutOff}>
          Not today <kbd>n</kbd>
        </button>
        {item.type === "finding" && (
          <button type="button" onClick={() => actions.dismissFinding.mutate(item.finding.id)}>
            Dismiss <kbd>d</kbd>
          </button>
        )}
      </div>
    </section>
  );
}
