import type { ReactElement } from "react";
import { age } from "@/client/lib/format";
import type { Todo } from "@/shared/types";

interface DoneViewProps {
  done: Todo[];
  names: Map<string, string>;
  onUndo: (id: string) => void;
}

export function DoneView({ done, names, onUndo }: DoneViewProps): ReactElement {
  return (
    <section aria-label="Done">
      <h1 className="view-title">Recently done</h1>
      {done.length === 0 ? (
        <p className="empty">Nothing ticked yet.</p>
      ) : (
        <ol className="rows">
          {done.map((todo) => (
            <li key={todo.id} className="row done">
              <div className="row-line">
                <button
                  type="button"
                  className="mark todo checked"
                  aria-label={`Undo: ${todo.text}`}
                  onClick={() => onUndo(todo.id)}
                />
                <span className="project-tag">{names.get(todo.project) ?? todo.project}</span>
                <span className="row-title">{todo.text}</span>
                <span className="row-age">{age(todo.doneAt)}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
