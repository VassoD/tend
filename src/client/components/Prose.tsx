import type { ReactElement, ReactNode } from "react";

/** `code`, **bold** and bare links: the bits of Markdown Claude uses inside a sentence. */
const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/;

function inline(part: string, key: number): ReactNode {
  if (part.startsWith("`") && part.endsWith("`")) return <code key={key}>{part.slice(1, -1)}</code>;
  if (part.startsWith("**") && part.endsWith("**"))
    return (
      <strong key={key}>
        <Prose text={part.slice(2, -2)} />
      </strong>
    );
  if (/^https?:\/\//.test(part))
    return (
      <a key={key} href={part} target="_blank" rel="noreferrer">
        {part.replace(/^https?:\/\/(www\.)?/, "")}
      </a>
    );
  return part;
}

/** One line of text from Claude or the review, with its code, bold and links shown as such. */
export function Prose({ text }: { text: string }): ReactElement {
  // split() with a capture group puts the matched parts at the odd positions.
  return <>{text.split(INLINE).map((part, index) => (index % 2 === 1 ? inline(part, index) : part))}</>;
}

/** Paragraphs and "- " lists, for Claude's longer notes. */
export function Markdown({ text }: { text: string }): ReactElement {
  const blocks = text.split(/\n\s*\n/).filter((block) => block.trim());
  return (
    <>
      {blocks.map((block, index) => {
        const lines = block.split("\n").filter((line) => line.trim());
        const isList = lines.every((line) => /^\s*[-*]\s+/.test(line));
        return isList ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks of one fixed note, never reordered
          <ul key={index}>
            {lines.map((line, lineIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines of one fixed block
              <li key={lineIndex}>
                <Prose text={line.replace(/^\s*[-*]\s+/, "")} />
              </li>
            ))}
          </ul>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks of one fixed note, never reordered
          <p key={index}>
            <Prose text={lines.join(" ")} />
          </p>
        );
      })}
    </>
  );
}
