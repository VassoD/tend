import type { ReactElement, RefObject } from "react";
import type { BoardActions } from "@/client/hooks/useBoard";
import { itemKey } from "@/client/lib/describe";
import type { InboxItem, ProjectRow } from "@/shared/types";
import { AddTodo } from "./AddTodo";
import { PlateRow } from "./PlateRow";

interface PlateProps {
  items: InboxItem[];
  projects: ProjectRow[];
  names: Map<string, string>;
  openKey: string | undefined;
  confirmingDelete: string | null;
  addInput: RefObject<HTMLInputElement | null>;
  actions: BoardActions;
  onOpen: (key: string) => void;
}

/** Everything else, grouped by project in order of urgency: the first group holds the most urgent item. */
export function Plate({
  items,
  projects,
  names,
  openKey,
  confirmingDelete,
  addInput,
  actions,
  onOpen,
}: PlateProps): ReactElement {
  const groups = new Map<string, InboxItem[]>();
  for (const item of items) groups.set(item.project, [...(groups.get(item.project) ?? []), item]);

  return (
    <section className="plate" aria-label="On your plate">
      <h2 className="column-title">On your plate</h2>
      <AddTodo
        projects={projects}
        inputRef={addInput}
        onAdd={(project, text, due) => actions.addTodo.mutateAsync({ project, text, ...(due ? { due } : {}) })}
      />
      {items.length === 0 && <p className="plate-empty">Nothing else. The one thing above is all there is.</p>}
      {[...groups.entries()].map(([project, entries]) => (
        <div key={project} className="plate-group">
          <h3 className="plate-project">
            {names.get(project) ?? project}
            <span className="figure">{entries.length}</span>
          </h3>
          <ol>
            {entries.map((item) => {
              const key = itemKey(item);
              return (
                <PlateRow
                  key={key}
                  item={item}
                  isOpen={key === openKey}
                  isConfirmingDelete={item.type === "todo" && confirmingDelete === item.todo.id}
                  actions={actions}
                  onOpen={() => onOpen(key)}
                />
              );
            })}
          </ol>
        </div>
      ))}
    </section>
  );
}
