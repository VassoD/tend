import type { ReactElement } from "react";
import type { View } from "@/client/App";
import { useFix } from "@/client/hooks/FixContext";
import { ago, longDate } from "@/client/lib/format";
import { isWorkingFix } from "@/shared/fix-state";
import type { Board } from "@/shared/types";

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
  const anyWorking = runs.some(isWorkingFix);
  return (
    <header className="masthead">
      <p className="wordmark">tend</p>
      <p className="date">{longDate()}</p>
      <nav className="views" aria-label="Views">
        {views.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`view${tab.key === view ? " on" : ""}${tab.key === "fix" && anyWorking ? " working" : ""}`}
            aria-current={tab.key === view ? "page" : undefined}
            aria-keyshortcuts={tab.shortcut || undefined}
            onClick={() => onView(tab.key)}
          >
            {tab.label}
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
