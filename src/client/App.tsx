import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isWorkingFix } from "@/shared/fix-state";
import type { InboxItem } from "@/shared/types";
import { AddTodo } from "./components/AddTodo";
import { AwayLine } from "./components/AwayLine";
import { ClaudeAtWork } from "./components/ClaudeAtWork";
import { DoneView } from "./components/DoneView";
import { Everything } from "./components/Everything";
import { FirstThing } from "./components/FirstThing";
import { FixView } from "./components/FixView";
import { Garden } from "./components/Garden";
import { KeysHelp } from "./components/KeysHelp";
import { Masthead } from "./components/Masthead";
import { ProjectsView } from "./components/ProjectsView";
import { Row } from "./components/Row";
import { UndoTick } from "./components/UndoTick";
import { WaitingForYou } from "./components/WaitingForYou";
import { WatchFor } from "./components/WatchFor";
import { useFix } from "./hooks/FixContext";
import { useBoard, useBoardActions, useRecordVisit } from "./hooks/useBoard";
import { useKeys } from "./hooks/useKeys";
import { useNotToday } from "./hooks/useSnooze";
import { itemKey } from "./lib/describe";
import { isWaitingForYou } from "./lib/fix-standing";
import { sinceVisit } from "./lib/format";

export type View = "brief" | "projects" | "done" | "fix";

const VIEWS: View[] = ["brief", "projects", "done", "fix"];

interface Route {
  view: View;
  /** The fix the Fix page shows, from #fix/<id>. */
  fixId?: string;
}

function routeFromHash(): Route {
  const [head = "", fixId] = window.location.hash.slice(1).split("/");
  const view = VIEWS.find((candidate) => candidate === head) ?? "brief";
  return view === "fix" && fixId ? { view, fixId } : { view };
}

/** The view lives in the address (#projects, #fix/f-1), so it can be bookmarked and the back button works. */
function useHashRoute(): [Route, (view: View) => void] {
  const [route, setRoute] = useState<Route>(routeFromHash);
  useEffect(() => {
    const follow = (): void => setRoute(routeFromHash());
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  const setView = useCallback((next: View): void => {
    window.location.hash = next === "brief" ? "" : next;
    setRoute({ view: next });
  }, []);
  return [route, setView];
}

/** How many items follow the first one in the handover before the rest is folded away. */
const THEN_COUNT = 4;

function groupByProject(items: InboxItem[]): [string, InboxItem[]][] {
  const groups = new Map<string, InboxItem[]>();
  for (const item of items) groups.set(item.project, [...(groups.get(item.project) ?? []), item]);
  return [...groups.entries()];
}

export function App(): ReactElement {
  useRecordVisit();
  const board = useBoard();
  const actions = useBoardActions();
  const fix = useFix();
  const { isPutOff, putOff } = useNotToday();
  const [route, setView] = useHashRoute();
  const view = route.view;
  const [openKey, setOpenKey] = useState<string | undefined>(undefined);
  const [toggledGroups, setToggledGroups] = useState<Set<string>>(new Set());
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [isShowingKeys, setIsShowingKeys] = useState(false);
  const addInput = useRef<HTMLInputElement>(null);

  const projects = board.data?.projects ?? [];
  const names = useMemo(() => new Map(projects.map((project) => [project.slug, project.name])), [projects]);
  const name = (slug: string): string => names.get(slug) ?? slug;
  // An item whose fix waits for you moves up to "Waiting for you", so it is not on the list twice.
  const waitingRuns = fix.runs.filter(isWaitingForYou);
  const waitingKeys = new Set(waitingRuns.map((run) => run.itemKey));
  const inbox = (board.data?.inbox ?? []).filter((item) => !waitingKeys.has(itemKey(item)));
  // The first thing is for you: an item Claude is already fixing waits in "Then" with its sprout.
  const workingKeys = new Set(fix.runs.filter(isWorkingFix).map((run) => run.itemKey));
  const first = inbox.find((item) => !isPutOff(itemKey(item)) && !workingKeys.has(itemKey(item)));
  const others = inbox.filter((item) => item !== first);
  const then = others.slice(0, THEN_COUNT);
  const groups = groupByProject(others.slice(THEN_COUNT));
  const groupOf = new Map(groups.flatMap(([project, items]) => items.map((item) => [itemKey(item), project])));
  // A group opens when you open it, or when the keyboard moves onto one of its items.
  const openGroups = new Set(toggledGroups);
  const openGroup = openKey ? groupOf.get(openKey) : undefined;
  if (openGroup) openGroups.add(openGroup);

  const keys = [...then, ...groups.flatMap(([, items]) => items)].map(itemKey);
  const open = others.find((item) => itemKey(item) === openKey);
  /** Keys act on the open item, or on the first thing when nothing is open. */
  const target = open ?? first;

  const openItem = (key: string | undefined): void => {
    setConfirmingDelete(null);
    setView("brief");
    setOpenKey((current) => (current === key ? undefined : key));
  };
  const pick = (key: string): void => {
    if (first && itemKey(first) === key) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setConfirmingDelete(null);
    setView("brief");
    setOpenKey(key);
  };
  const toggleGroup = (project: string): void => {
    setToggledGroups((current) => {
      const next = new Set(current);
      if (next.has(project)) next.delete(project);
      else next.add(project);
      return next;
    });
    if (openGroup === project) setOpenKey(undefined);
  };
  const move = (step: number): void => {
    const index = openKey ? keys.indexOf(openKey) : -1;
    const next = keys[Math.max(0, Math.min(keys.length - 1, index + step))];
    setConfirmingDelete(null);
    setOpenKey(next);
  };

  /** Item keys act on the Brief's items, so they only work where those items are on screen. */
  const onBrief = (handler: () => void) => (): void => {
    if (view === "brief") handler();
  };

  useKeys({
    j: onBrief(() => move(1)),
    ArrowDown: onBrief(() => move(1)),
    k: onBrief(() => move(-1)),
    ArrowUp: onBrief(() => move(-1)),
    x: onBrief(() => {
      if (!target) return;
      if (target.type === "todo") actions.setTodoDone.mutate({ id: target.todo.id, done: true });
      else actions.acceptFinding.mutate(target.finding.id);
    }),
    d: onBrief(() => {
      if (target?.type === "finding") actions.dismissFinding.mutate(target.finding.id);
    }),
    n: onBrief(() => {
      if (first) putOff(itemKey(first));
    }),
    Backspace: onBrief(() => {
      if (open?.type !== "todo") return;
      if (confirmingDelete === open.todo.id) {
        actions.deleteTodo.mutate(open.todo.id);
        setConfirmingDelete(null);
      } else {
        setConfirmingDelete(open.todo.id);
      }
    }),
    a: () => {
      setView("brief");
      requestAnimationFrame(() => addInput.current?.focus());
    },
    b: () => setView("brief"),
    p: () => setView("projects"),
    r: () => actions.check.mutate(undefined),
    f: onBrief(() => {
      if (target) fix.press(target);
    }),
    "?": () => setIsShowingKeys((current) => !current),
    Escape: () => {
      if (isShowingKeys) {
        setIsShowingKeys(false);
        return;
      }
      setConfirmingDelete(null);
      const focused = document.activeElement;
      if (focused instanceof HTMLInputElement || focused instanceof HTMLSelectElement) focused.blur();
      else setOpenKey(undefined);
    },
  });

  const failure = Object.values(actions).find((mutation) => mutation.isError)?.error;
  const since = board.data?.away.since;

  return (
    <div className="page">
      <Masthead board={board.data} view={view} onView={setView} onCheck={() => actions.check.mutate(undefined)} />
      {board.isError && <p className="problem">{board.error.message}</p>}
      {failure && <p className="problem">That change was not saved: {failure.message}</p>}
      {board.isPending && <p className="loading">Reading your projects…</p>}

      {board.data && view === "brief" && (
        <div className="sheet">
          <div className="note">
            <p className="note-heading">{since ? `Handover, ${sinceVisit(since)}` : "Handover for the past week"}</p>
            {waitingRuns.length > 0 && <WaitingForYou runs={waitingRuns} nameOf={name} />}
            <FirstThing
              item={first}
              projectName={first ? name(first.project) : ""}
              actions={actions}
              onPutOff={() => first && putOff(itemKey(first))}
              isClaudeOnTheRest={!first && others.length > 0}
            />
            {then.length > 0 && (
              <section className="then" aria-labelledby="then-title">
                <h2 id="then-title" className="section-title">
                  Then
                </h2>
                <ol className="rows">
                  {then.map((item) => {
                    const key = itemKey(item);
                    return (
                      <Row
                        key={key}
                        item={item}
                        projectName={name(item.project)}
                        isOpen={key === openKey}
                        isConfirmingDelete={item.type === "todo" && confirmingDelete === item.todo.id}
                        actions={actions}
                        onOpen={() => openItem(key)}
                      />
                    );
                  })}
                </ol>
              </section>
            )}
            <AwayLine away={board.data.away} names={names} />
            <Everything
              groups={groups}
              names={names}
              openGroups={openGroups}
              openKey={openKey}
              confirmingDelete={confirmingDelete}
              actions={actions}
              onToggleGroup={toggleGroup}
              onOpen={openItem}
            />
          </div>
          <aside className="margin" aria-label="Write it down, dates ahead and Claude at work">
            <AddTodo
              projects={projects}
              inputRef={addInput}
              onAdd={(project, text, due) => actions.addTodo.mutateAsync({ project, text, ...(due ? { due } : {}) })}
            />
            <WatchFor events={board.data.timeline} names={names} onPick={pick} />
            <ClaudeAtWork nameOf={name} />
          </aside>
        </div>
      )}
      {board.data && view === "projects" && <ProjectsView projects={projects} items={board.data.inbox} />}
      {view === "fix" && <FixView names={names} selectedId={route.fixId} />}
      {board.data && view === "done" && (
        <DoneView
          done={board.data.done}
          names={names}
          onUndo={(id) => actions.setTodoDone.mutate({ id, done: false })}
        />
      )}

      <UndoTick actions={actions} />
      <footer className="page-footer">
        {board.data && <Garden done={board.data.done} names={names} />}
        <button
          type="button"
          className="link-button keys-toggle"
          aria-expanded={isShowingKeys}
          onClick={() => setIsShowingKeys((current) => !current)}
        >
          Keys <kbd>?</kbd>
        </button>
      </footer>
      {isShowingKeys && <KeysHelp onClose={() => setIsShowingKeys(false)} />}
    </div>
  );
}
