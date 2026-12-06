import type { ReactElement } from "react";
import { MARK_MEANING, type Mark as MarkKind } from "@/client/lib/describe";

interface MarkProps {
  kind: MarkKind;
  /** When given, the mark is the box that ticks the item off. */
  onTick?: () => void;
  label?: string;
  /** A todo that is broken keeps its box, drawn in berry. */
  isBroken?: boolean;
}

/** A sprout, like the one the gardener grows: Claude is working on this. */
function Sprout(): ReactElement {
  return (
    <svg viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <path d="M7 13V6.5" />
      <path d="M7 8C7 5.5 5 4 2.5 4 2.5 6.5 4.5 8 7 8Z" />
      <path d="M7 6.5C7 4 9 2 11.5 2 11.5 4.5 9.5 6.5 7 6.5Z" />
    </svg>
  );
}

/** The same small shape everywhere an item appears, so who holds it reads before its words. */
export function Mark({ kind, onTick, label, isBroken }: MarkProps): ReactElement {
  const className = `mark ${kind}${isBroken ? " broken-todo" : ""}`;
  const meaning = MARK_MEANING[kind];
  if (onTick) {
    const text = label ?? meaning;
    return <button type="button" className={`${className} tick`} aria-label={text} title={text} onClick={onTick} />;
  }
  return (
    <span className={className} role="img" aria-label={label ?? meaning} title={label ?? meaning}>
      {kind === "working" && <Sprout />}
    </span>
  );
}
