import type { ReactElement } from "react";
import type { View } from "@/client/App";
import { age } from "@/client/lib/format";
import type { Board } from "@/shared/types";

interface HeaderProps {
  board: Board | undefined;
  view: View;
  onView: (view: View) => void;
  onCheck: () => void;
}

const VIEWS: { key: View; label: string; shortcut: string }[] = [
  { key: "inbox", label: "Inbox", shortcut: "i" },
  { key: "projects", label: "Projects", shortcut: "p" },
  { key: "done", label: "Done", shortcut: "" },
];

export function Header({ board, view, onView, onCheck }: HeaderProps): ReactElement {
  const high = board?.inbox.filter((item) => item.type === "finding" && item.finding.severity === "high").length ?? 0;
  return (
    <header className="header">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true" />
        <span className="wordmark">tend</span>
        {board && (
          <span className="tally">
            {board.inbox.length} {board.inbox.length === 1 ? "thing needs" : "things need"} you
            {high > 0 && <strong className="urgent"> · {high} urgent</strong>}
          </span>
        )}
      </div>
      <nav className="tabs" aria-label="Views">
        {VIEWS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={tab.key === view ? "tab on" : "tab"}
            aria-current={tab.key === view ? "page" : undefined}
            onClick={() => onView(tab.key)}
          >
            {tab.label}
            {tab.shortcut && <kbd>{tab.shortcut}</kbd>}
          </button>
        ))}
      </nav>
      <div className="freshness">
        <span>checked {age(board?.checkedAt)}</span>
        <span>reviewed {age(board?.reviewedAt)}</span>
        <button type="button" className="ghost" onClick={onCheck} disabled={board?.checking}>
          {board?.checking ? "Checking…" : "Check now"}
          {!board?.checking && <kbd>r</kbd>}
        </button>
      </div>
    </header>
  );
}
