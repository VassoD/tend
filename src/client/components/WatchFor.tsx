import type { ReactElement } from "react";
import { relativeDay, shortDay } from "@/client/lib/format";
import type { TimelineEvent } from "@/shared/types";
import { Mark } from "./Mark";

interface WatchForProps {
  events: TimelineEvent[];
  names: Map<string, string>;
  onPick: (itemKey: string) => void;
}

const SHOWN = 6;

/** Dates ahead: what will break, or is due, if nothing is done. */
export function WatchFor({ events, names, onPick }: WatchForProps): ReactElement {
  const ahead = events.filter((event) => event.kind === "deadline").slice(0, SHOWN);
  return (
    <section className="watch" aria-labelledby="watch-title">
      <h2 id="watch-title" className="section-title">
        Watch for
      </h2>
      {ahead.length === 0 ? (
        <p className="quiet">No dates ahead.</p>
      ) : (
        <ol>
          {ahead.map((event) => (
            <li key={event.key}>
              <button
                type="button"
                className="watch-item"
                onClick={() => event.itemKey && onPick(event.itemKey)}
                title={relativeDay(event.at)}
              >
                <span className="watch-date">
                  <Mark kind="dated" />
                  {shortDay(event.at)}
                </span>
                <span className="watch-label">{event.label}</span>
                <span className="watch-project">{names.get(event.project) ?? event.project}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
