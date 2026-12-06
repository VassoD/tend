import type { ReactElement } from "react";
import type { Stage } from "@/client/lib/fix-steps";

/** The footer's gardener is off duty: no fix to stand over, just the week's garden. */
export type Pose = Stage | "resting";

const SAYS: Record<Pose, string> = {
  resting: "Resting by the garden",
  preparing: "Getting a copy of the project ready",
  reading: "Reading",
  changing: "Changing the code",
  checking: "Checking the change",
  reviewing: "Waiting for a second look",
  ready: "Done, waiting for you",
  stopped: "Stopped",
};

function Face({ stage }: { stage: Pose }): ReactElement {
  if (stage === "stopped")
    return (
      <g className="g-line">
        <path d="M28 29.5h2.4M33.6 29.5H36" />
        <path d="M30 33.6h4" />
      </g>
    );
  if (stage === "reading" || stage === "reviewing")
    return (
      <g className="g-line">
        <path d="M28 30.4q1.2 1 2.4 0M33.6 30.4q1.2 1 2.4 0" />
        <path d="M30.4 33.6q1.6 1 3.2 0" />
      </g>
    );
  return (
    <g>
      <circle className="g-eye" cx="29.2" cy="29.6" r="1.1" />
      <circle className="g-eye" cx="34.8" cy="29.6" r="1.1" />
      <path className="g-line" d={stage === "ready" ? "M29 32.8q3 3 6 0" : "M30 33.2q2 1.6 4 0"} />
    </g>
  );
}

function Sprout({ grown }: { grown: boolean }): ReactElement {
  return (
    <g className="g-sprout">
      <path className="g-stem" d={grown ? "M66 76V61" : "M66 76v-7"} />
      <path
        className="g-leaf"
        d={
          grown
            ? "M66 68q-6-1-7-6q6 0 7 6zM66 65q6-1 7-6q-6 0-7 6z"
            : "M66 71q-4-1-5-4q4 0 5 4zM66 70q4-1 5-4q-4 0-5 4z"
        }
      />
      {grown && <circle className="g-bloom" cx="66" cy="59" r="3.2" />}
    </g>
  );
}

/** What the gardener holds: a book to read, a trowel to change, a can to check, a wave when done. */
function Hands({ stage }: { stage: Pose }): ReactElement {
  switch (stage) {
    case "reading":
    case "reviewing":
      return (
        <g>
          <path className="g-line g-arm" d="M26 42q-3 6 0 8M38 42q3 6 0 8" />
          <path className="g-paper" d="M23 47l9 2.6 9-2.6v8.4l-9 2.6-9-2.6z" />
          <path className="g-line" d="M32 49.6v8.4M25.5 50.5l4 1.1M25.5 53l4 1.1M34.5 51.6l4-1.1M34.5 54.1l4-1.1" />
        </g>
      );
    case "changing":
      return (
        <g>
          <path className="g-line g-arm" d="M26 42q-3 7-1 13" />
          <g className="g-dig">
            <path className="g-line g-arm" d="M38 42q8 7 11 15" />
            <path className="g-line" d="M49 57l3 4" />
            <path className="g-tool" d="M51 60l7 7-3.5 2.5-5.5-7.5z" />
          </g>
          <path className="g-soil" d="M50 76q8-7 17 0z" />
        </g>
      );
    case "checking":
      return (
        <g>
          <path className="g-line g-arm" d="M26 42q-3 7-1 13M38 42q5 4 7 6" />
          <path className="g-paper" d="M44 46h12v9a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z" />
          <path className="g-line" d="M46 46q4-6 8 0M56 49l7-6" />
          <g className="g-drops">
            <circle className="g-drop" cx="64.5" cy="47" r="1" />
            <circle className="g-drop" cx="65.5" cy="52" r="1" />
            <circle className="g-drop" cx="64.5" cy="57" r="1" />
          </g>
          <Sprout grown={false} />
        </g>
      );
    case "ready":
      return (
        <g>
          <path className="g-line g-arm" d="M26 42q-3 7-1 13" />
          <g className="g-wave">
            <path className="g-line g-arm" d="M38 42q7-4 9-12" />
            <circle className="g-paper" cx="47.4" cy="28.4" r="2.2" />
          </g>
          <Sprout grown />
        </g>
      );
    case "preparing":
      return (
        <g>
          <path className="g-line g-arm" d="M26 42q-2 7 2 11M38 42q2 7-2 11" />
          <path className="g-basket" d="M24 53h16l-2.4 8H26.4z" />
          <path className="g-line" d="M27 56h10M28 58.5h8" />
        </g>
      );
    default:
      return <path className="g-line g-arm" d="M26 42q-3 7-1 13M38 42q3 7 1 13" />;
  }
}

/** tend's gardener, who shows where Claude is. Drawn for tend; not a copy of anyone's mascot. */
export function Gardener({ stage, isWorking }: { stage: Pose; isWorking: boolean }): ReactElement {
  return (
    <svg
      className={`gardener ${stage}${isWorking ? " working" : ""}`}
      viewBox="0 0 80 80"
      role="img"
      aria-label={`The gardener: ${SAYS[stage]}`}
    >
      <g className="g-body">
        <path className="g-line g-legs" d="M28 60v12M36 60v12M25 73h4M35 73h4" />
        <path className="g-smock" d="M23 58q-1-14 3-19q6-3 12 0q4 5 3 19q-9 3-18 0z" />
        <path className="g-paper" d="M28 50h8v3.6q-4 2-8 0z" />
        <circle className="g-paper" cx="32" cy="29" r="8.5" />
        <Face stage={stage} />
        <path className="g-hat" d="M18 23q14-4.6 28 0q-14 3.6-28 0zM24.6 21.6q.6-8.4 7.4-8.4t7.4 8.4" />
        <path className="g-band" d="M25 20h14" />
        <Hands stage={stage} />
      </g>
    </svg>
  );
}
