import type { ReactElement } from "react";

interface KeyLine {
  keys: string[];
  does: string;
}

const ON_THE_BRIEF: KeyLine[] = [
  { keys: ["j", "k"], does: "Move down and up the list" },
  { keys: ["x"], does: "Done, or take it on" },
  { keys: ["f", "f"], does: "Let Claude fix it" },
  { keys: ["n"], does: "Not today" },
  { keys: ["d"], does: "Not a problem" },
  { keys: ["⌫", "⌫"], does: "Delete the open todo" },
];

const ANYWHERE: KeyLine[] = [
  { keys: ["b"], does: "Brief" },
  { keys: ["p"], does: "Projects" },
  { keys: ["a"], does: "Write something down" },
  { keys: ["r"], does: "Check now" },
  { keys: ["Esc"], does: "Close, or leave a field" },
];

function KeyList({ title, lines }: { title: string; lines: KeyLine[] }): ReactElement {
  return (
    <section>
      <h3 className="keys-help-group">{title}</h3>
      <dl className="keys-help-list">
        {lines.map((line) => (
          <div key={line.does} className="keys-help-line">
            <dt>
              {line.keys.map((key, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a key can repeat (f f), so its place is its identity.
                <kbd key={index}>{key}</kbd>
              ))}
            </dt>
            <dd>{line.does}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Every key in one place, for the ones no button shows. Opened with ?, closed with ? or Esc. */
export function KeysHelp({ onClose }: { onClose: () => void }): ReactElement {
  return (
    <aside className="keys-help" aria-labelledby="keys-help-title">
      <div className="keys-help-head">
        <h2 id="keys-help-title" className="section-title">
          Keys
        </h2>
        <button type="button" className="link-button" onClick={onClose}>
          Close <kbd>Esc</kbd>
        </button>
      </div>
      <KeyList title="On the brief" lines={ON_THE_BRIEF} />
      <KeyList title="Anywhere" lines={ANYWHERE} />
    </aside>
  );
}
