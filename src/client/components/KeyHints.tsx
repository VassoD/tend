import type { ReactElement } from "react";

const HINTS: [string, string][] = [
  ["j k", "move"],
  ["x", "done / accept"],
  ["d", "dismiss"],
  ["⌫⌫", "delete"],
  ["a", "add"],
  ["r", "check now"],
  ["esc", "all projects"],
];

export function KeyHints(): ReactElement {
  return (
    <footer className="hints">
      {HINTS.map(([key, label]) => (
        <span key={key}>
          <kbd>{key}</kbd> {label}
        </span>
      ))}
    </footer>
  );
}
