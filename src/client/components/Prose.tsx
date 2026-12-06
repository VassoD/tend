import type { ReactElement, ReactNode } from "react";
import { splitTokens } from "@/client/lib/describe";

/** `code`, **bold** and bare links: the bits of Markdown Claude uses inside a sentence. */
const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/;

/** Code up to this long, like `tsc --noEmit`, stays on one line; longer commands may wrap. */
const SHORT_CODE_CHARS = 32;

function inline(part: string, key: number): ReactNode {
  if (part.startsWith("`") && part.endsWith("`")) {
    const code = part.slice(1, -1);
    return (
      <code key={key} className={code.length <= SHORT_CODE_CHARS ? "short" : undefined}>
        {code}
      </code>
    );
  }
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
/** Brackets and quotes that belong to the code next to them. */
const OPENS = /[([{"'\u201c\u2018]$/;
const CLOSES = /^[)\]}"'\u201d\u2019.,;:!?]+/;

export function Prose({ text }: { text: string }): ReactElement {
  // split() with a capture group puts the matched parts at the odd positions.
  const parts = text.split(INLINE);
  return (
    <>
      {parts.map((part, index) => {
        if (index % 2 === 0) {
          // A bracket before or punctuation after code moves into the code's span, so it never sits alone.
          let words = part;
          if (index > 0 && parts[index - 1]?.startsWith("`")) words = words.replace(CLOSES, "");
          if (index < parts.length - 1 && parts[index + 1]?.startsWith("`")) words = words.replace(OPENS, "");
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed sentence, never reordered
          return <Words key={index} text={words} />;
        }
        if (!part.startsWith("`")) return inline(part, index);
        const before = OPENS.exec(parts[index - 1] ?? "")?.[0] ?? "";
        const after = CLOSES.exec(parts[index + 1] ?? "")?.[0] ?? "";
        if (!before && !after) return inline(part, index);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed sentence, never reordered
          <span key={index} className="token">
            {before}
            {inline(part, index)}
            {after}
          </span>
        );
      })}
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
