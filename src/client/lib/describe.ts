import type { Finding, InboxItem } from "@/shared/types";
import { ago, relativeDay, shortDay } from "./format";

const STALE_NOTE_DAYS = 2;
const INTERNAL_TODO_ID = /\bt-[a-f0-9]{8}\b/;
const DAY_MS = 24 * 60 * 60 * 1000;

export type Mark = "broken" | "serious" | "minor" | "todo";

export function itemKey(item: InboxItem): string {
  return item.type === "todo" ? item.todo.id : item.finding.id;
}

/** The finding behind an item: the item itself, or the finding a todo was made from. */
function findingOf(item: InboxItem): Finding | undefined {
  return item.type === "finding" ? item.finding : item.source;
}

/** What to do, as a sentence: your todo, or the review's suggested action. */
export function itemAction(item: InboxItem): string {
  if (item.type === "todo") return item.todo.text;
  return item.finding.suggestedTodo ?? item.finding.title;
}

/** Why it matters, in the review's words. Your own notes without a source need no reason. */
export function itemWhy(item: InboxItem): string | undefined {
  const finding = findingOf(item);
  if (!finding) return item.type === "finding" && item.todoText ? `About your todo: ${item.todoText}` : undefined;
  const lead = finding.title.endsWith(".") ? finding.title : `${finding.title}.`;
  // The review mentions todo ids for its own bookkeeping; they mean nothing to a reader.
  const detail = finding.detail
    .split(/(?<=\.)\s+/)
    .filter((sentence) => !INTERNAL_TODO_ID.test(sentence))
    .join(" ");
  return detail ? `${lead} ${detail}` : lead;
}

export function itemEvidence(item: InboxItem): string | undefined {
  return findingOf(item)?.evidence || undefined;
}

/**
 * The state of an item in a few words, without blame: "Broken since 30 Nov",
 * "Due in 3 days", "Noted 12 days ago". Undefined when there is nothing worth saying.
 */
export function itemState(item: InboxItem, now = Date.now()): string | undefined {
  if (item.broken && item.due) return `Broken since ${shortDay(item.due)}`;
  if (item.due) return `Due ${relativeDay(item.due, now)}`;
  if (item.type === "finding") return `Found ${ago(item.finding.firstSeenAt, now)}`;
  const days = (now - new Date(item.todo.createdAt).getTime()) / DAY_MS;
  return days >= STALE_NOTE_DAYS ? `Noted ${ago(item.todo.createdAt, now)}` : undefined;
}

/** The mark's shape: broken, serious, a smaller finding, or your own todo. */
export function itemMark(item: InboxItem): Mark {
  if (item.broken) return "broken";
  if (findingOf(item)?.severity === "high") return "serious";
  if (item.type === "finding") return "minor";
  return "todo";
}

export const MARK_MEANING: Record<Mark, string> = {
  broken: "Broken",
  serious: "Serious",
  minor: "Worth a look",
  todo: "Your todo",
};

/** Names like model ids and package versions: they should never break across lines. */
const TOKEN_PATTERN = /([a-z0-9]+(?:[-.][a-z0-9]+){2,})/gi;

export function splitTokens(text: string): { text: string; isToken: boolean }[] {
  return text
    .split(TOKEN_PATTERN)
    .filter((part) => part.length > 0)
    .map((part) => ({ text: part, isToken: /^[a-z0-9]+(?:[-.][a-z0-9]+){2,}$/i.test(part) }));
}
