import { findingOf } from "@/shared/item";
import type { InboxItem } from "@/shared/types";
import { ago, relativeDay, shortDay } from "./format";

export { itemAction, itemEvidence, itemKey, itemWhy } from "@/shared/item";

const STALE_NOTE_DAYS = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Who holds an item, as one small shape. Round marks are what tend noticed, the square is yours to tick,
 * the sprout is Claude at work, the dotted ring waits for you, the tick is done.
 */
export type Mark = "broken" | "serious" | "minor" | "todo" | "working" | "waiting" | "done" | "dated";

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

/** The mark's shape: your todo is always a box to tick; what tend noticed is round, berry when broken. */
export function itemMark(item: InboxItem): Mark {
  if (item.type === "todo") return "todo";
  if (item.broken) return "broken";
  if (findingOf(item)?.severity === "high") return "serious";
  return "minor";
}

export const MARK_MEANING: Record<Mark, string> = {
  broken: "tend noticed it: broken",
  serious: "tend noticed it: serious",
  minor: "tend noticed it: worth a look",
  todo: "Your todo: click to tick it off",
  working: "Claude is working on it",
  waiting: "Claude's fix is waiting for you",
  done: "Done",
  dated: "A date ahead",
};

/** Names like model ids and package versions: they should never break across lines. */
const TOKEN_PATTERN = /([\^~]?[a-z0-9]+(?:[-.][a-z0-9]+){2,})/gi;

export function splitTokens(text: string): { text: string; isToken: boolean }[] {
  return text
    .split(TOKEN_PATTERN)
    .filter((part) => part.length > 0)
    .map((part) => ({ text: part, isToken: /^[\^~]?[a-z0-9]+(?:[-.][a-z0-9]+){2,}$/i.test(part) }));
}
