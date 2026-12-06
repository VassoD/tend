import type { ReactElement } from "react";

const URL_PATTERN = /(https?:\/\/[^\s;,]+)/;

/** Where a finding comes from. Links open; file paths and commits stay plain text. */
export function Evidence({ text }: { text: string }): ReactElement {
  // split() with a capture group puts the URLs at the odd positions.
  const parts = text.split(URL_PATTERN);
  return (
    <p className="evidence">
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string, never reordered
          <a key={index} href={part} target="_blank" rel="noreferrer">
            {new URL(part).hostname.replace(/^www\./, "")}
          </a>
        ) : (
          part
        )
      )}
    </p>
  );
}
