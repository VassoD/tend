import type { ReactElement } from "react";
import type { BoardActions } from "@/client/hooks/useBoard";
import { itemKey } from "@/client/lib/describe";
import type { InboxItem } from "@/shared/types";
import { Row } from "./Row";

interface EverythingProps {
  groups: [string, InboxItem[]][];
  names: Map<string, string>;
  openGroups: Set<string>;
  openKey: string | undefined;
  confirmingDelete: string | null;
  actions: BoardActions;
  onToggleGroup: (project: string) => void;
  onOpen: (key: string) => void;
}

/** The rest of the plate, folded by project so it does not shout over the handover. */
export function Everything({
  groups,
  names,
  openGroups,
  openKey,
  confirmingDelete,
  actions,
  onToggleGroup,
  onOpen,
}: EverythingProps): ReactElement | null {
  if (groups.length === 0) return null;
  return (
    <section className="everything" aria-labelledby="everything-title">
      <h2 id="everything-title" className="section-title">
        Everything else
      </h2>
      <ul className="groups">
        {groups.map(([project, items]) => {
          const isOpen = openGroups.has(project);
          return (
            <li key={project} className={isOpen ? "group open" : "group"}>
              <button
                type="button"
                className="group-toggle"
                aria-expanded={isOpen}
                onClick={() => onToggleGroup(project)}
              >
                <span className="group-chevron" aria-hidden="true" />
                {names.get(project) ?? project}
                <span className="figure">{items.length}</span>
              </button>
              {isOpen && (
                <ol className="rows">
                  {items.map((item) => {
                    const key = itemKey(item);
                    return (
                      <Row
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
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
