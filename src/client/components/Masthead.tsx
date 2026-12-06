import type { ReactElement } from "react";
import type { View } from "@/client/App";
import { useFix } from "@/client/hooks/FixContext";
import { isWorking } from "@/client/hooks/useFix";
import { ago, longDate } from "@/client/lib/format";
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
  const { latest } = useFix();
  const views = latest ? [...VIEWS, { key: "fix" as const, label: "Fix", shortcut: "" }] : VIEWS;
  return (
    <header className="masthead">
      <p className="wordmark">tend</p>
      <p className="date">{longDate()}</p>
      <nav className="views" aria-label="Views">
        {views.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`view${tab.key === view ? " on" : ""}${tab.key === "fix" && isWorking(latest) ? " working" : ""}`}
            aria-current={tab.key === view ? "page" : undefined}
            onClick={() => onView(tab.key)}
          >
            {tab.label}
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
