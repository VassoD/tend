import { findingOf } from "@/shared/item";
import type { InboxItem } from "@/shared/types";
import { ago, relativeDay, shortDay } from "./format";

export { itemAction, itemEvidence, itemKey, itemWhy } from "@/shared/item";

const STALE_NOTE_DAYS = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

export type Mark = "broken" | "serious" | "minor" | "todo";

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
