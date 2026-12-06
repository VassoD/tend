import type { InboxItem } from "@/shared/types";

export function inboxItemKey(item: InboxItem): string {
  return item.type === "todo" ? item.todo.id : item.finding.id;
}
