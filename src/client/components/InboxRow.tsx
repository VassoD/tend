import { type ReactElement, useEffect, useRef } from "react";
import type { BoardActions } from "@/client/hooks/useBoard";
import { age } from "@/client/lib/format";
import type { InboxItem } from "@/shared/types";

interface InboxRowProps {
  item: InboxItem;
  projectName: string;
  showProject: boolean;
  isSelected: boolean;
  isConfirmingDelete: boolean;
  actions: BoardActions;
  onSelect: () => void;
}

const URL_PATTERN = /(https?:\/\/[^\s;,]+)/g;

/** Evidence often holds links: make them clickable, keep the rest as text. */
function Evidence({ text }: { text: string }): ReactElement {
  return (
    <p className="evidence">
      {/* split() with a capture group puts the URLs at the odd positions */}
      {text.split(URL_PATTERN).map((part, index) =>
        index % 2 === 1 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string, never reordered
          <a key={index} href={part} target="_blank" rel="noreferrer">
            {part}
          </a>
        ) : (
          part
        )
      )}
    </p>
  );
}

export function InboxRow({
  item,
  projectName,
  showProject,
  isSelected,
  isConfirmingDelete,
  actions,
  onSelect,
}: InboxRowProps): ReactElement {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isSelected) row.current?.scrollIntoView({ block: "nearest" });
  }, [isSelected]);

  const isTodo = item.type === "todo";
  const title = isTodo ? item.todo.text : item.finding.title;
  const when = isTodo ? item.todo.createdAt : item.finding.firstSeenAt;
  const mark = isTodo ? "todo" : item.finding.severity;
  const markLabel = isTodo ? "Your todo" : `${item.finding.severity} finding from the review`;

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: rows are reached with j/k, the page-wide keys
    <li
      ref={row}
      className={isSelected ? "row on" : "row"}
      onClick={onSelect}
      aria-current={isSelected ? "true" : undefined}
    >
      <div className="row-line">
        {isTodo ? (
          <button
            type="button"
            className="mark todo"
            aria-label={`Mark done: ${title}`}
            onClick={(event) => {
              event.stopPropagation();
              actions.setTodoDone.mutate({ id: item.todo.id, done: true });
            }}
          />
        ) : (
          <span className={`mark ${mark}`} role="img" aria-label={markLabel} />
        )}
        {showProject && <span className="project-tag">{projectName}</span>}
        <span className="row-title">{title}</span>
        <span className="row-age" title={when}>
          {age(when)}
        </span>
      </div>

      {isSelected && (
        <div className="row-detail">
          {item.type === "finding" && (
            <>
              {item.todoText && <p className="quoted">Your todo: {item.todoText}</p>}
              {item.finding.detail && <p>{item.finding.detail}</p>}
              {item.finding.evidence && <Evidence text={item.finding.evidence} />}
              <div className="row-actions">
                <button type="button" onClick={() => actions.acceptFinding.mutate(item.finding.id)}>
                  {item.finding.kind === "todo-done" ? "Tick the todo" : "Make it a todo"} <kbd>x</kbd>
                </button>
                <button type="button" className="ghost" onClick={() => actions.dismissFinding.mutate(item.finding.id)}>
                  Dismiss <kbd>d</kbd>
                </button>
              </div>
            </>
          )}
          {item.type === "todo" && (
            <div className="row-actions">
              <button type="button" onClick={() => actions.setTodoDone.mutate({ id: item.todo.id, done: true })}>
                Done <kbd>x</kbd>
              </button>
              <button type="button" className="ghost" onClick={() => actions.deleteTodo.mutate(item.todo.id)}>
                {isConfirmingDelete ? "Press ⌫ again to delete" : "Delete"} <kbd>⌫</kbd>
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
