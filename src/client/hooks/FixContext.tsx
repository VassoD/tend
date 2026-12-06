import { createContext, type ReactElement, type ReactNode, useContext, useEffect, useState } from "react";
import type { FixRun } from "@/shared/types";
import { type FixActions, isOpenFix, isWorking, useFixActions, useLatestFix } from "./useFix";

interface FixState {
  latest: FixRun | null | undefined;
  actions: FixActions;
  /** Starts a fix for an item and shows it. */
  fix: (itemKey: string) => void;
  /** Shows the fix view. */
  show: () => void;
  /** The f key: the first press asks, the second starts, so a stray key never starts a run. */
  press: (itemKey: string) => void;
  /** What the Fix button should say and do for one item. */
  buttonFor: (itemKey: string) => { label: string; disabled: boolean; title?: string; onClick: () => void };
}

const ARMED_MS = 4000;

const FixContext = createContext<FixState | undefined>(undefined);

export function FixProvider({ onShow, children }: { onShow: () => void; children: ReactNode }): ReactElement {
  const latest = useLatestFix().data;
  const actions = useFixActions();

  const [armed, setArmed] = useState<string>();

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(undefined), ARMED_MS);
    return () => clearTimeout(timer);
  }, [armed]);

  const fix = (itemKey: string): void => {
    setArmed(undefined);
    actions.start.mutate(itemKey, { onSuccess: onShow });
  };
  const buttonFor = (itemKey: string): ReturnType<FixState["buttonFor"]> => {
    if (isOpenFix(latest) && latest.itemKey === itemKey)
      return { label: "See the fix", disabled: false, onClick: onShow };
    if (isWorking(latest)) {
      return { label: "Fix it", disabled: true, title: "Claude is busy with another fix.", onClick: () => undefined };
    }
    const label = armed === itemKey ? "Press again to start" : "Fix it";
    return { label, disabled: actions.start.isPending, onClick: () => fix(itemKey) };
  };
  const press = (itemKey: string): void => {
    const button = buttonFor(itemKey);
    if (button.disabled) return;
    if (button.label === "See the fix" || armed === itemKey) button.onClick();
    else setArmed(itemKey);
  };

  return (
    <FixContext.Provider value={{ latest, actions, fix, show: onShow, press, buttonFor }}>
      {children}
    </FixContext.Provider>
  );
}

export function useFix(): FixState {
  const state = useContext(FixContext);
  if (!state) throw new Error("useFix must be used inside FixProvider");
  return state;
}
