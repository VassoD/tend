import type { TimelineEvent } from "@/shared/types";

/** Share of the band given to the past, left of today. The page's two columns use the same split. */
export const PAST_SHARE = 0.3;
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_HORIZON_DAYS = 60;
const MAX_HORIZON_DAYS = 400;
const HORIZON_MARGIN = 1.12;
/** Two deadline labels closer than this (as a share of the band) go on different lines. */
const LABEL_GAP = 0.17;
export const MAX_LABEL_LANES = 3;

export interface BandScale {
  startMs: number;
  nowMs: number;
  horizonMs: number;
  /** Position of a time on the band, from 0 (left edge) to 1 (right edge). */
  x: (at: string) => number;
}

function toMs(at: string): number {
  // Deadlines are calendar days: place them at noon so "today" sits just before them.
  return new Date(at.length === 10 ? `${at}T12:00:00` : at).getTime();
}

/**
 * The past runs linearly from your last visit to now. The future is compressed (square root),
 * so a deadline next week and one next spring both fit and stay in order.
 */
export function bandScale(events: TimelineEvent[], startIso: string, nowMs: number): BandScale {
  const startMs = Math.min(new Date(startIso).getTime(), nowMs - DAY_MS);
  const latest = Math.max(nowMs, ...events.map((event) => toMs(event.at)));
  const horizonMs = Math.min(
    nowMs + MAX_HORIZON_DAYS * DAY_MS,
    Math.max(nowMs + MIN_HORIZON_DAYS * DAY_MS, nowMs + (latest - nowMs) * HORIZON_MARGIN)
  );
  const x = (at: string): number => {
    const time = toMs(at);
    if (Number.isNaN(time)) return PAST_SHARE;
    if (time <= nowMs) return PAST_SHARE * Math.max(0, (time - startMs) / (nowMs - startMs));
    return PAST_SHARE + (1 - PAST_SHARE) * Math.sqrt(Math.min(1, (time - nowMs) / (horizonMs - nowMs)));
  };
  return { startMs, nowMs, horizonMs, x };
}

/** The first day of each month between now and the horizon, for the axis. */
export function monthTicks(scale: BandScale): { label: string; x: number }[] {
  const ticks: { label: string; x: number }[] = [];
  const cursor = new Date(scale.nowMs);
  cursor.setDate(1);
  cursor.setMonth(cursor.getMonth() + 1);
  let lastYear = new Date(scale.nowMs).getFullYear();
  while (cursor.getTime() < scale.horizonMs) {
    const year = cursor.getFullYear();
    const month = cursor.toLocaleDateString("en-GB", { month: "short" });
    ticks.push({ label: year !== lastYear ? `${month} ${year}` : month, x: scale.x(cursor.toISOString()) });
    lastYear = year;
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return ticks;
}

/** Puts each label on the first line where it does not run into the previous one. Labels with no room get -1. */
export function assignLanes(positions: number[]): number[] {
  const laneEnds: number[] = [];
  return positions.map((x) => {
    const lane = laneEnds.findIndex((end) => x - end >= LABEL_GAP);
    if (lane !== -1) {
      laneEnds[lane] = x;
      return lane;
    }
    if (laneEnds.length < MAX_LABEL_LANES) {
      laneEnds.push(x);
      return laneEnds.length - 1;
    }
    return -1;
  });
}
