import type { Finding, InboxItem } from "./types.js";

/** The review mentions todo ids for its own bookkeeping; they mean nothing to a reader. */
const INTERNAL_TODO_ID = /\bt-[a-f0-9]{8}\b/;

export function itemKey(item: InboxItem): string {
  return item.type === "todo" ? item.todo.id : item.finding.id;
}

/** The finding behind an item: the item itself, or the finding a todo was made from. */
export function findingOf(item: InboxItem): Finding | undefined {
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
  const detail = finding.detail
    .split(/(?<=\.)\s+/)
    .filter((sentence) => !INTERNAL_TODO_ID.test(sentence))
    .join(" ");
  return detail ? `${lead} ${detail}` : lead;
}

export function itemEvidence(item: InboxItem): string | undefined {
  return findingOf(item)?.evidence || undefined;
}
