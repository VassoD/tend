import { createContext, type ReactElement, type ReactNode, useContext } from "react";
import type { FixRun } from "@/shared/types";
import { type FixActions, isOpenFix, isWorking, useFixActions, useLatestFix } from "./useFix";

interface FixState {
  latest: FixRun | null | undefined;
  actions: FixActions;
  /** Starts a fix for an item and shows it. */
  fix: (itemKey: string) => void;
  /** Shows the fix view. */
  show: () => void;
  /** What the Fix button should say and do for one item. */
  buttonFor: (itemKey: string) => { label: string; disabled: boolean; title?: string; onClick: () => void };
}

const FixContext = createContext<FixState | undefined>(undefined);

export function FixProvider({ onShow, children }: { onShow: () => void; children: ReactNode }): ReactElement {
  const latest = useLatestFix().data;
  const actions = useFixActions();

  const fix = (itemKey: string): void => {
    actions.start.mutate(itemKey, { onSuccess: onShow });
  };
  const buttonFor = (itemKey: string): ReturnType<FixState["buttonFor"]> => {
    if (isOpenFix(latest) && latest.itemKey === itemKey)
      return { label: "See the fix", disabled: false, onClick: onShow };
    if (isWorking(latest)) {
      return { label: "Fix it", disabled: true, title: "Claude is busy with another fix.", onClick: () => undefined };
    }
    return { label: "Fix it", disabled: actions.start.isPending, onClick: () => fix(itemKey) };
  };

  return (
    <FixContext.Provider value={{ latest, actions, fix, show: onShow, buttonFor }}>{children}</FixContext.Provider>
  );
}

export function useFix(): FixState {
  const state = useContext(FixContext);
  if (!state) throw new Error("useFix must be used inside FixProvider");
  return state;
}
