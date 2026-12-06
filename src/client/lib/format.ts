const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_DAYS = 7;
const MONTH_DAYS = 30;
const YEAR_DAYS = 365;
const EVENING_HOUR = 17;
const AFTERNOON_HOUR = 12;

/** Short age for dense lists, like "4m", "3h", "12d". */
export function age(iso: string | undefined, now = Date.now()): string {
  if (!iso) return "never";
  const elapsed = now - new Date(iso).getTime();
  if (Number.isNaN(elapsed)) return "?";
  if (elapsed < HOUR_MS) return `${Math.max(1, Math.round(elapsed / MINUTE_MS))}m`;
  if (elapsed < DAY_MS) return `${Math.round(elapsed / HOUR_MS)}h`;
  const days = Math.round(elapsed / DAY_MS);
  return days < MONTH_DAYS * 2 ? `${days}d` : `${Math.round(days / MONTH_DAYS)}mo`;
}

/** "14 minutes ago", "3 hours ago", "yesterday", "5 days ago". */
export function ago(iso: string | undefined, now = Date.now()): string {
  if (!iso) return "never";
  const elapsed = now - new Date(iso).getTime();
  if (Number.isNaN(elapsed)) return "at an unknown time";
  if (elapsed < MINUTE_MS) return "just now";
  if (elapsed < HOUR_MS) return `${plural(Math.round(elapsed / MINUTE_MS), "minute")} ago`;
  if (elapsed < DAY_MS) return `${plural(Math.round(elapsed / HOUR_MS), "hour")} ago`;
  const days = Math.round(elapsed / DAY_MS);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

function startOfDay(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** For a calendar day: "today", "in 3 days", "in 4 months", "6 days ago". */
export function relativeDay(day: string, now = Date.now()): string {
  const days = Math.round((startOfDay(new Date(`${day}T12:00:00`).getTime()) - startOfDay(now)) / DAY_MS);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  const size = Math.abs(days);
  const amount =
    size < MONTH_DAYS * 2
      ? plural(size, "day")
      : size < YEAR_DAYS * 2
        ? plural(Math.round(size / MONTH_DAYS), "month")
        : plural(Math.round(size / YEAR_DAYS), "year");
  return days > 0 ? `in ${amount}` : `${amount} ago`;
}

/** "since Thursday evening", "since this morning", "since 2 December". */
export function sinceVisit(iso: string, now = Date.now()): string {
  const date = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(date.getTime())) / DAY_MS);
  const hour = date.getHours();
  const part = hour >= EVENING_HOUR ? "evening" : hour >= AFTERNOON_HOUR ? "afternoon" : "morning";
  if (days === 0) return `since this ${part}`;
  if (days === 1) return `since yesterday ${part}`;
  if (days < WEEK_DAYS) return `since ${date.toLocaleDateString("en-GB", { weekday: "long" })} ${part}`;
  return `since ${date.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`;
}

export function longDate(time = Date.now()): string {
  return new Date(time).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

export function shortDay(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function plural(count: number, word: string, many = `${word}s`): string {
  return `${count} ${count === 1 ? word : many}`;
}

const SECOND_MS = 1000;
const MINUTE_S = 60;

/** Time on a running clock: "3:18". */
/** "3 min" or "45 s": how long something took, so it does not read as a time of day. */
export function duration(fromIso: string, toMs: number): string {
  const seconds = Math.max(0, Math.round((toMs - new Date(fromIso).getTime()) / SECOND_MS));
  return seconds < MINUTE_S ? `${seconds} s` : `${Math.round(seconds / MINUTE_S)} min`;
}

export function clock(fromIso: string, toMs: number): string {
  const seconds = Math.max(0, Math.round((toMs - new Date(fromIso).getTime()) / SECOND_MS));
  return `${Math.floor(seconds / MINUTE_S)}:${String(seconds % MINUTE_S).padStart(2, "0")}`;
}
