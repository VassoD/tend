import { type ReactElement, useMemo, useRef, useState } from "react";
import { DoneView } from "./components/DoneView";
import { Header } from "./components/Header";
import { InboxView } from "./components/InboxView";
import { KeyHints } from "./components/KeyHints";
import { ProjectsView } from "./components/ProjectsView";
import { Sidebar } from "./components/Sidebar";
import { useBoard, useBoardActions } from "./hooks/useBoard";
import { useKeys } from "./hooks/useKeys";
import { inboxItemKey } from "./lib/inbox";

export type View = "inbox" | "projects" | "done";

export function App(): ReactElement {
  const board = useBoard();
  const actions = useBoardActions();
  const [view, setView] = useState<View>("inbox");
  const [filter, setFilter] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const addInput = useRef<HTMLInputElement>(null);

  const projects = board.data?.projects ?? [];
  const names = useMemo(() => new Map(projects.map((project) => [project.slug, project.name])), [projects]);
  const items = useMemo(
    () => (board.data?.inbox ?? []).filter((item) => filter === null || item.project === filter),
    [board.data, filter]
  );
  const current = items[Math.min(selected, items.length - 1)];

  const move = (step: number): void => {
    setConfirmingDelete(null);
    setSelected((index) => Math.max(0, Math.min(items.length - 1, Math.min(index, items.length - 1) + step)));
  };
  const chooseFilter = (slug: string | null): void => {
    setFilter(slug);
    setSelected(0);
    setView("inbox");
  };
  const complete = (): void => {
    if (!current) return;
    if (current.type === "todo") actions.setTodoDone.mutate({ id: current.todo.id, done: true });
    else actions.acceptFinding.mutate(current.finding.id);
  };
  const dismiss = (): void => {
    if (current?.type === "finding") actions.dismissFinding.mutate(current.finding.id);
  };
  const remove = (): void => {
    if (current?.type !== "todo") return;
    if (confirmingDelete === current.todo.id) {
      actions.deleteTodo.mutate(current.todo.id);
      setConfirmingDelete(null);
    } else {
      setConfirmingDelete(current.todo.id);
    }
  };

  useKeys({
    j: () => move(1),
    ArrowDown: () => move(1),
    k: () => move(-1),
    ArrowUp: () => move(-1),
    x: complete,
    d: dismiss,
    Backspace: remove,
    a: () => {
      setView("inbox");
      requestAnimationFrame(() => addInput.current?.focus());
    },
    i: () => setView("inbox"),
    p: () => setView("projects"),
    r: () => actions.check.mutate(undefined),
    Escape: () => {
      setConfirmingDelete(null);
      const focused = document.activeElement;
      if (focused instanceof HTMLInputElement || focused instanceof HTMLSelectElement) focused.blur();
      else setFilter(null);
    },
  });

  const failure = Object.values(actions).find((mutation) => mutation.isError)?.error;

  return (
    <div className="shell">
      <Header board={board.data} onCheck={() => actions.check.mutate(undefined)} view={view} onView={setView} />
      {board.isError && <p className="banner">{board.error.message}</p>}
      {failure && <p className="banner">{failure.message}</p>}
      <div className="layout">
        <Sidebar projects={projects} filter={filter} onFilter={chooseFilter} />
        <main className="main">
          {board.isPending && <p className="empty">Loading…</p>}
          {board.data && view === "inbox" && (
            <InboxView
              items={items}
              selectedKey={current ? inboxItemKey(current) : undefined}
              confirmingDelete={confirmingDelete}
              names={names}
              summary={filter === null ? board.data.summary : undefined}
              projects={projects}
              filter={filter}
              addInput={addInput}
              actions={actions}
              onSelect={(index) => {
                setConfirmingDelete(null);
                setSelected(index);
              }}
            />
          )}
          {board.data && view === "projects" && <ProjectsView projects={projects} onOpen={chooseFilter} />}
          {board.data && view === "done" && (
            <DoneView
              done={board.data.done}
              names={names}
              onUndo={(id) => actions.setTodoDone.mutate({ id, done: false })}
            />
          )}
          <KeyHints />
        </main>
      </div>
    </div>
  );
}
