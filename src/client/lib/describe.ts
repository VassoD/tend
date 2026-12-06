import type { InboxItem } from "@/shared/types";
import { ago, relativeDay } from "./format";

export function itemKey(item: InboxItem): string {
  return item.type === "todo" ? item.todo.id : item.finding.id;
}

export function itemTitle(item: InboxItem): string {
  return item.type === "todo" ? item.todo.text : item.finding.title;
}

/** When it matters, in words: "broke 6 days ago", "due in 2 days", "added 17 days ago". */
export function itemWhen(item: InboxItem, now = Date.now()): string {
  const today = new Date(now).toLocaleDateString("en-CA");
  if (item.type === "todo") {
    if (item.todo.due)
      return item.todo.due < today
        ? `was due ${relativeDay(item.todo.due, now)}`
        : `due ${relativeDay(item.todo.due, now)}`;
    return `added ${ago(item.todo.createdAt, now)}`;
  }
  const due = item.finding.dueDate;
  if (due) return due <= today ? `broke ${relativeDay(due, now)}` : `breaks ${relativeDay(due, now)}`;
  return `found ${ago(item.finding.firstSeenAt, now)}`;
}

/** The shape that marks an item, the same on the band and in lists. */
export function itemMark(item: InboxItem): string {
  if (item.type === "todo") return "todo";
  const today = new Date().toLocaleDateString("en-CA");
  if (item.finding.dueDate && item.finding.dueDate <= today) return "broken";
  return item.finding.severity;
}
