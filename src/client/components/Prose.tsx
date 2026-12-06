import type { ReactElement, ReactNode } from "react";
import { splitTokens } from "@/client/lib/describe";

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
  return <Words key={key} text={part} />;
}

/** Plain words, with model ids like gemini-3.5-flash kept whole when the line wraps. */
function Words({ text }: { text: string }): ReactElement {
  return (
    <>
      {splitTokens(text).map((piece, index) =>
        piece.isToken ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one fixed sentence, never reordered
          <span key={index} className="token">
            {piece.text}
          </span>
        ) : (
          piece.text
        )
      )}
    </>
  );
}

/** One line of text from Claude or the review, with its code, bold and links shown as such. */
export function Prose({ text }: { text: string }): ReactElement {
  // split() with a capture group puts the matched parts at the odd positions.
  return (
    <>
      {text.split(INLINE).map((part, index) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed sentence, never reordered
        index % 2 === 1 ? inline(part, index) : <Words key={index} text={part} />
      )}
    </>
  );
}

const LIST_LINE = /^\s*[-*]\s+/;
const HEADING_LINE = /^\s*#{1,6}\s+/;

type MarkdownPiece = { kind: "list"; lines: string[] } | { kind: "heading" | "paragraph"; text: string };

/** Headings, "- " lists and paragraphs, line by line, so a heading followed by a list reads as both. */
function piecesOf(block: string): MarkdownPiece[] {
  const pieces: MarkdownPiece[] = [];
  for (const line of block.split("\n").filter((candidate) => candidate.trim())) {
    const last = pieces[pieces.length - 1];
    if (HEADING_LINE.test(line)) pieces.push({ kind: "heading", text: line.replace(HEADING_LINE, "") });
    else if (LIST_LINE.test(line)) {
      const item = line.replace(LIST_LINE, "");
      if (last?.kind === "list") last.lines.push(item);
      else pieces.push({ kind: "list", lines: [item] });
    } else if (last?.kind === "paragraph") last.text = `${last.text} ${line.trim()}`;
    else pieces.push({ kind: "paragraph", text: line.trim() });
  }
  return pieces;
}

/** Paragraphs, headings and "- " lists, for Claude's longer notes. */
export function Markdown({ text }: { text: string }): ReactElement {
  const pieces = text.split(/\n\s*\n/).flatMap(piecesOf);
  return (
    <>
      {pieces.map((piece, index) =>
        piece.kind === "list" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one fixed note, never reordered
          <ul key={index}>
            {piece.lines.map((line, lineIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines of one fixed list
              <li key={lineIndex}>
                <Prose text={line} />
              </li>
            ))}
          </ul>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one fixed note, never reordered
          <p key={index} className={piece.kind === "heading" ? "md-heading" : undefined}>
            <Prose text={piece.text} />
          </p>
        )
      )}
    </>
  );
}
