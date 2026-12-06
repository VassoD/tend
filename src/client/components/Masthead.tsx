import type { ReactElement } from "react";
import type { View } from "@/client/App";
import { useFix } from "@/client/hooks/FixContext";
import { isWaitingForYou } from "@/client/lib/fix-standing";
import { ago, longDate } from "@/client/lib/format";
import { isWorkingFix } from "@/shared/fix-state";
import type { Board } from "@/shared/types";
import { Mark } from "./Mark";

interface MastheadProps {
  board: Board | undefined;
  view: View;
  onView: (view: View) => void;
  onCheck: () => void;
}

const VIEWS: { key: View; label: string; shortcut: string }[] = [
  { key: "brief", label: "Brief", shortcut: "b" },
  { key: "projects", label: "Projects", shortcut: "p" },
  { key: "done", label: "Done", shortcut: "" },
];

export function Masthead({ board, view, onView, onCheck }: MastheadProps): ReactElement {
  const { runs } = useFix();
  const views = runs.length > 0 ? [...VIEWS, { key: "fix" as const, label: "Fixes", shortcut: "" }] : VIEWS;
  const waiting = runs.filter(isWaitingForYou).length;
  const working = runs.filter(isWorkingFix).length;
  // A fix that waits for you outranks Claude at work: only one of them needs you.
  const fixesMark =
    waiting > 0 ? (
      <Mark kind="waiting" label={waiting === 1 ? "A fix waits for you" : `${waiting} fixes wait for you`} />
    ) : working > 0 ? (
      <Mark kind="working" label="Claude is working on a fix" />
    ) : null;
  return (
    <header className="masthead">
      <p className="wordmark">tend</p>
      <p className="date">{longDate()}</p>
      <nav className="views" aria-label="Views">
        {views.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`view${tab.key === view ? " on" : ""}`}
            aria-current={tab.key === view ? "page" : undefined}
            aria-keyshortcuts={tab.shortcut || undefined}
            onClick={() => onView(tab.key)}
          >
            {tab.label}
            {tab.key === "fix" && fixesMark}
            {tab.shortcut && <kbd>{tab.shortcut}</kbd>}
          </button>
        ))}
      </nav>
      <p className="freshness">
        {board?.checking ? "Checking your projects…" : `Checked ${ago(board?.checkedAt)}`}
        <button type="button" onClick={onCheck} disabled={board?.checking}>
          Check now <kbd>r</kbd>
        </button>
      </p>
    </header>
  );
}
