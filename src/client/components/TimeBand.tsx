import type { ReactElement } from "react";
import { shortDay } from "@/client/lib/format";
import { assignLanes, bandScale, monthTicks, PAST_SHARE } from "@/client/lib/timeline";
import type { TimelineEvent } from "@/shared/types";

interface TimeBandProps {
  events: TimelineEvent[];
  since: string | undefined;
  names: Map<string, string>;
  onPick: (itemKey: string) => void;
}

const LABEL_CHARS = 34;
const FIRST_LOOK_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Past this point a label would run off the right edge, so it hangs to the left of its mark instead. */
const FLIP_AFTER = 0.82;

function shorten(text: string): string {
  return text.length > LABEL_CHARS ? `${text.slice(0, LABEL_CHARS - 1)}…` : text;
}

function percent(x: number): string {
  return `${(x * 100).toFixed(2)}%`;
}

/**
 * The page's one bold element: your last visit on the left, today where the line drops into
 * the brief, and what breaks later on the right.
 */
export function TimeBand({ events, since, names, onPick }: TimeBandProps): ReactElement {
  const now = Date.now();
  const start = since ?? new Date(now - FIRST_LOOK_DAYS * DAY_MS).toISOString();
  const scale = bandScale(events, start, now);
  const past = events.filter((event) => event.kind === "commit" || event.kind === "finding" || event.kind === "done");
  const ahead = events
    .filter((event) => event.kind === "broken" || event.kind === "deadline")
    .map((event) => ({ event, x: event.kind === "broken" ? PAST_SHARE : scale.x(event.at) }));
  const lanes = assignLanes(ahead.map((entry) => entry.x));
  const describe = (event: TimelineEvent): string => `${names.get(event.project) ?? event.project}: ${event.label}`;

  return (
    <section className="band" aria-label="Time: since your last visit, today, and what breaks later">
      <div className="band-past" style={{ width: percent(PAST_SHARE) }} />
      <p className="band-edge">{since ? "Last visit" : "A week ago"}</p>
      {monthTicks(scale).map((tick) => (
        <span key={tick.label} className="band-month" style={{ left: percent(tick.x) }}>
          {tick.label}
        </span>
      ))}
      <div className="band-axis" />
      <div className="band-today" style={{ left: percent(PAST_SHARE) }}>
        <span>Today</span>
      </div>

      {past.map((event) => (
        <span
          key={event.key}
          className={`band-mark ${event.kind}`}
          style={{ left: percent(scale.x(event.at)) }}
          title={describe(event)}
        />
      ))}

      {ahead.map(({ event, x }, index) => {
        const lane = lanes[index] ?? -1;
        const pick = (): void => {
          if (event.itemKey) onPick(event.itemKey);
        };
        return (
          <div key={event.key}>
            <button
              type="button"
              className={`band-mark ${event.kind}`}
              style={{ left: percent(x) }}
              title={describe(event)}
              aria-label={`${event.kind === "broken" ? "Broken" : "Due"} ${shortDay(event.at)}: ${describe(event)}`}
              onClick={pick}
            />
            {lane >= 0 && (
              <button
                type="button"
                className={`band-label lane-${lane} ${event.kind}${x > FLIP_AFTER ? " flip" : ""}`}
                style={{ left: percent(x) }}
                onClick={pick}
                tabIndex={-1}
              >
                <span className="band-date">{event.kind === "broken" ? "broken" : shortDay(event.at)}</span>
                {shorten(event.label)}
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}
