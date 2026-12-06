import { type ReactElement, useEffect, useRef } from "react";
import { useFix } from "@/client/hooks/FixContext";
import type { BoardActions } from "@/client/hooks/useBoard";
import { itemAction, itemEvidence, itemMark, itemState, itemWhy } from "@/client/lib/describe";
import { isWorkingFix } from "@/shared/fix-state";
import type { InboxItem } from "@/shared/types";
import { ActionTitle } from "./ActionTitle";
import { Evidence } from "./Evidence";
import { ItemActions } from "./ItemActions";
import { Mark } from "./Mark";

interface RowProps {
  item: InboxItem;
  /** Shown in "Then", where items from different projects sit together. */
  projectName?: string;
  isOpen: boolean;
  isConfirmingDelete: boolean;
  actions: BoardActions;
  onOpen: () => void;
}

export function Row({ item, projectName, isOpen, isConfirmingDelete, actions, onOpen }: RowProps): ReactElement {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isOpen) row.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [isOpen]);

  const openFix = useFix().buttonFor(item).open;
  const isClaudeOnIt = isWorkingFix(openFix);
  const mark = itemMark(item);
  const action = itemAction(item);
  const state = isClaudeOnIt ? "Claude is working on it" : itemState(item);
  const meta = [state, projectName].filter(Boolean).join(", ");
  const why = itemWhy(item);
  const evidence = itemEvidence(item);

  return (
    <li ref={row} className={isOpen ? "row open" : "row"}>
      {isClaudeOnIt ? (
        <Mark kind="working" />
      ) : item.type === "todo" ? (
        <Mark
          kind={mark}
          isBroken={item.broken}
          label={`Tick it off: ${action}`}
          onTick={() => actions.setTodoDone.mutate({ id: item.todo.id, done: true })}
        />
      ) : (
        <Mark kind={mark} />
      )}
      <button type="button" className="row-text" aria-expanded={isOpen} onClick={onOpen}>
        <ActionTitle text={action} className="row-action" as="span" />
        {meta && <span className={`row-meta${item.broken && !isClaudeOnIt ? " broken" : ""}`}>{meta}</span>}
      </button>
      {isOpen && (
        <div className="row-detail">
          {why && <p className="why small">{why}</p>}
          {evidence && <Evidence text={evidence} />}
          <ItemActions item={item} actions={actions} isConfirmingDelete={isConfirmingDelete} />
        </div>
      )}
    </li>
  );
}
