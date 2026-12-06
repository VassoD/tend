import type { ReactElement } from "react";
import { ago } from "@/client/lib/format";
import type { Todo } from "@/shared/types";

interface DoneViewProps {
  done: Todo[];
  names: Map<string, string>;
  onUndo: (id: string) => void;
}

export function DoneView({ done, names, onUndo }: DoneViewProps): ReactElement {
  return (
    <section className="done-page" aria-label="Done">
      <h1 className="page-title">What you finished</h1>
      {done.length === 0 ? (
        <p className="plate-empty">Nothing ticked off yet. It shows up here when you do.</p>
      ) : (
        <ol className="done-list">
          {done.map((todo) => (
            <li key={todo.id}>
              <button
                type="button"
                className="mark todo done"
                aria-label={`Undo: ${todo.text}`}
                title="Done: click to put it back on your list"
                onClick={() => onUndo(todo.id)}
              />
              <span className="done-text">
                {todo.text}
                {todo.doneNote && <span className="done-note">{todo.doneNote}</span>}
              </span>
              <span className="done-meta">
                {names.get(todo.project) ?? todo.project}, {ago(todo.doneAt)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
