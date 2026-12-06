import type { ReactElement, RefObject } from "react";
import type { BoardActions } from "@/client/hooks/useBoard";
import { inboxItemKey } from "@/client/lib/inbox";
import type { InboxItem, ProjectRow } from "@/shared/types";
import { AddTodo } from "./AddTodo";
import { InboxRow } from "./InboxRow";

interface InboxViewProps {
  items: InboxItem[];
  selectedKey: string | undefined;
  confirmingDelete: string | null;
  names: Map<string, string>;
  summary: string | undefined;
  projects: ProjectRow[];
  filter: string | null;
  addInput: RefObject<HTMLInputElement | null>;
  actions: BoardActions;
  onSelect: (index: number) => void;
}

export function InboxView({
  items,
  selectedKey,
  confirmingDelete,
  names,
  summary,
  projects,
  filter,
  addInput,
  actions,
  onSelect,
}: InboxViewProps): ReactElement {
  const heading = filter === null ? "Everything that needs you" : (names.get(filter) ?? filter);
  return (
    <section className="inbox" aria-label="Inbox">
      <h1 className="view-title">{heading}</h1>
      {summary && <p className="summary">{summary}</p>}
      <AddTodo
        projects={projects}
        defaultProject={filter}
        inputRef={addInput}
        onAdd={(project, text) => actions.addTodo.mutateAsync({ project, text })}
      />
      {items.length === 0 ? (
        <p className="empty">Nothing needs you here. Enjoy it.</p>
      ) : (
        <ol className="rows">
          {items.map((item, index) => {
            const key = inboxItemKey(item);
            return (
              <InboxRow
                key={key}
                item={item}
                projectName={names.get(item.project) ?? item.project}
                showProject={filter === null}
                isSelected={key === selectedKey}
                isConfirmingDelete={item.type === "todo" && confirmingDelete === item.todo.id}
                actions={actions}
                onSelect={() => onSelect(index)}
              />
            );
          })}
        </ol>
      )}
    </section>
  );
}
