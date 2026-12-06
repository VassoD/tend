const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTH_DAYS = 30;

/** Short age, like "4m", "3h", "12d", "2mo". */
export function age(iso: string | undefined, now = Date.now()): string {
  if (!iso) return "never";
  const elapsed = now - new Date(iso).getTime();
  if (Number.isNaN(elapsed)) return "?";
  if (elapsed < HOUR_MS) return `${Math.max(1, Math.round(elapsed / MINUTE_MS))}m`;
  if (elapsed < DAY_MS) return `${Math.round(elapsed / HOUR_MS)}h`;
  const days = Math.round(elapsed / DAY_MS);
  return days < MONTH_DAYS * 2 ? `${days}d` : `${Math.round(days / MONTH_DAYS)}mo`;
}

export function plural(count: number, word: string, many = `${word}s`): string {
  return `${count} ${count === 1 ? word : many}`;
}
