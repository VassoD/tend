import type { ReactElement } from "react";
import { MARK_MEANING, type Mark as MarkKind } from "@/client/lib/describe";

interface MarkProps {
  kind: MarkKind;
  /** When given, the mark is the button that ticks the item off. */
  onTick?: () => void;
  label?: string;
}

/** The same small shape everywhere an item appears, so its state reads before its words. */
export function Mark({ kind, onTick, label }: MarkProps): ReactElement {
  if (onTick) {
    return (
      <button
        type="button"
        className={`mark ${kind} tick`}
        aria-label={label ?? `Done (${MARK_MEANING[kind]})`}
        onClick={onTick}
      />
    );
  }
  return <span className={`mark ${kind}`} role="img" aria-label={MARK_MEANING[kind]} />;
}
