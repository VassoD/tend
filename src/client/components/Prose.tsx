import type { ReactElement } from "react";

/** Text from Claude or the review, with `backticked` names shown as code instead of raw backticks. */
export function Prose({ text }: { text: string }): ReactElement {
  // split() with a capture group puts the code parts at the odd positions.
  const parts = text.split(/`([^`\n]+)`/);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string, never reordered
          <code key={index}>{part}</code>
        ) : (
          part
        )
      )}
    </>
  );
}
