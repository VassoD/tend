import type { ReactElement } from "react";
import { splitTokens } from "@/client/lib/describe";

/** An item's action as the page's one large sentence, with model ids kept whole when it wraps. */
export function ActionTitle({
  text,
  className = "action",
  as: Tag = "h1",
}: {
  text: string;
  className?: string;
  /** A span where the sentence is not the page's title, like a row in the fix list. */
  as?: "h1" | "span";
}): ReactElement {
  return (
    <Tag className={className}>
      {splitTokens(text).map((part, index) =>
        part.isToken ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed sentence, never reordered
          <span key={index} className="token">
            {part.text}
          </span>
        ) : (
          part.text
        )
      )}
    </Tag>
  );
}
