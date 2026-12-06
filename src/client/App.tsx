import { type ReactElement, useMemo, useRef, useState } from "react";
import { Away } from "./components/Away";
import { DoneView } from "./components/DoneView";
import { Masthead } from "./components/Masthead";
import { OneThing } from "./components/OneThing";
import { Plate } from "./components/Plate";
import { ProjectsView } from "./components/ProjectsView";
import { TimeBand } from "./components/TimeBand";
import { useBoard, useBoardActions, useRecordVisit } from "./hooks/useBoard";
import { useKeys } from "./hooks/useKeys";
import { useNotToday } from "./hooks/useSnooze";
import { itemKey } from "./lib/describe";

export type View = "brief" | "projects" | "done";

export function App(): ReactElement {
  useRecordVisit();
  const board = useBoard();
  const actions = useBoardActions();
  const { isPutOff, putOff } = useNotToday();
  const [view, setView] = useState<View>("brief");
  const [openKey, setOpenKey] = useState<string | undefined>(undefined);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const addInput = useRef<HTMLInputElement>(null);

  const projects = board.data?.projects ?? [];
  const names = useMemo(() => new Map(projects.map((project) => [project.slug, project.name])), [projects]);
  const inbox = board.data?.inbox ?? [];
  const first = inbox.find((item) => !isPutOff(itemKey(item)));
  const plate = inbox.filter((item) => item !== first);
  const keys = plate.map(itemKey);
  const open = plate.find((item) => itemKey(item) === openKey);

  const openItem = (key: string | undefined): void => {
    setConfirmingDelete(null);
    setView("brief");
    setOpenKey((current) => (current === key ? undefined : key));
  };
  /** From the band or the away column: the one thing is already open, anything else opens in the plate. */
  const pick = (key: string): void => {
    if (first && itemKey(first) === key) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setConfirmingDelete(null);
    setView("brief");
    setOpenKey(key);
  };
  const move = (step: number): void => {
    const index = openKey ? keys.indexOf(openKey) : -1;
    const next = keys[Math.max(0, Math.min(keys.length - 1, index + step))];
    setConfirmingDelete(null);
    setOpenKey(next);
  };
  /** Keys act on the open plate item, or on the one thing when nothing is open. */
  const target = open ?? first;

  useKeys({
    j: () => move(1),
    ArrowDown: () => move(1),
    k: () => move(-1),
    ArrowUp: () => move(-1),
    x: () => {
      if (!target) return;
      if (target.type === "todo") actions.setTodoDone.mutate({ id: target.todo.id, done: true });
      else actions.acceptFinding.mutate(target.finding.id);
    },
    d: () => {
      if (target?.type === "finding") actions.dismissFinding.mutate(target.finding.id);
    },
    n: () => {
      if (first) putOff(itemKey(first));
    },
    Backspace: () => {
      if (open?.type !== "todo") return;
      if (confirmingDelete === open.todo.id) {
        actions.deleteTodo.mutate(open.todo.id);
        setConfirmingDelete(null);
      } else {
        setConfirmingDelete(open.todo.id);
      }
    },
    a: () => {
      setView("brief");
      requestAnimationFrame(() => addInput.current?.focus());
    },
    b: () => setView("brief"),
    p: () => setView("projects"),
    r: () => actions.check.mutate(undefined),
    Escape: () => {
      setConfirmingDelete(null);
      const focused = document.activeElement;
      if (focused instanceof HTMLInputElement || focused instanceof HTMLSelectElement) focused.blur();
      else setOpenKey(undefined);
    },
  });

  const failure = Object.values(actions).find((mutation) => mutation.isError)?.error;

  return (
    <div className="page">
      <Masthead board={board.data} view={view} onView={setView} onCheck={() => actions.check.mutate(undefined)} />
      {board.isError && <p className="problem">{board.error.message}</p>}
      {failure && <p className="problem">That change was not saved: {failure.message}</p>}
      {board.isPending && <p className="loading">Reading your projects…</p>}

      {board.data && view === "brief" && (
        <>
          <TimeBand events={board.data.timeline} since={board.data.away.since} names={names} onPick={pick} />
          <div className="columns">
            <Away away={board.data.away} names={names} onPick={pick} />
            <div className="today">
              <OneThing
                item={first}
                projectName={first ? (names.get(first.project) ?? first.project) : ""}
                actions={actions}
                onPutOff={() => first && putOff(itemKey(first))}
              />
              <Plate
                items={plate}
                projects={projects}
                names={names}
                openKey={openKey}
                confirmingDelete={confirmingDelete}
                addInput={addInput}
                actions={actions}
                onOpen={openItem}
              />
            </div>
          </div>
        </>
      )}
      {board.data && view === "projects" && <ProjectsView projects={projects} />}
      {board.data && view === "done" && (
        <DoneView
          done={board.data.done}
          names={names}
          onUndo={(id) => actions.setTodoDone.mutate({ id, done: false })}
        />
      )}

      <p className="keys">
        <kbd>j</kbd> <kbd>k</kbd> move, <kbd>x</kbd> do, <kbd>n</kbd> not today, <kbd>d</kbd> dismiss, <kbd>a</kbd> add,{" "}
        <kbd>r</kbd> check now
      </p>
    </div>
  );
}
