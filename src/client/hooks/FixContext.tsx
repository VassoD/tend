import { createContext, type ReactElement, type ReactNode, useContext, useEffect, useState } from "react";
import { isOpenFix, isWorkingFix, MAX_WORKING_FIXES } from "@/shared/fix-state";
import { itemKey } from "@/shared/item";
import type { FixSummary, InboxItem } from "@/shared/types";
import { type FixActions, useFixActions, useFixes } from "./useFix";

interface FixButton {
  label: string;
  /** The fix this item already has, which the button opens. */
  open?: FixSummary;
  disabled: boolean;
  title?: string;
  onClick: () => void;
}

interface FixState {
  /** Every fix, newest first. */
  runs: FixSummary[];
  actions: FixActions;
  /** Starts a fix for an item and shows it. */
  fix: (itemKey: string) => void;
  /** Shows one fix, or the Fix page when no id is given. */
  show: (id?: string) => void;
  /** The f key: the first press asks, the second starts, so a stray key never starts a run. */
  press: (item: InboxItem) => void;
  /** What the Fix button should say and do for one item. */
  buttonFor: (item: InboxItem) => FixButton;
}

const ARMED_MS = 4000;
const SEE_THE_FIX = "See Claude's fix";

const FixContext = createContext<FixState | undefined>(undefined);

export function FixProvider({
  onShow,
  children,
}: {
  onShow: (id?: string) => void;
  children: ReactNode;
}): ReactElement {
  const runs = useFixes().data ?? [];
  const actions = useFixActions();

  const [armed, setArmed] = useState<string>();

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(undefined), ARMED_MS);
    return () => clearTimeout(timer);
  }, [armed]);

  const fix = (itemKey: string): void => {
    setArmed(undefined);
    actions.start.mutate(itemKey, { onSuccess: (run) => onShow(run.id) });
  };
  const buttonFor = (item: InboxItem): FixButton => {
    const key = itemKey(item);
    const open = runs.find((run) => run.itemKey === key && isOpenFix(run));
    if (open) return { label: SEE_THE_FIX, open, disabled: false, onClick: () => onShow(open.id) };
    if (runs.filter(isWorkingFix).length >= MAX_WORKING_FIXES) {
      return {
        label: "Fix it",
        disabled: true,
        title: `Claude is already working on ${MAX_WORKING_FIXES} fixes. Wait for one to finish.`,
        onClick: () => undefined,
      };
    }
    const label = armed === key ? "Press again to start" : "Fix it";
    return { label, disabled: actions.start.isPending, onClick: () => fix(key) };
  };
  const press = (item: InboxItem): void => {
    const button = buttonFor(item);
    if (button.disabled) return;
    if (button.label === SEE_THE_FIX || armed === itemKey(item)) button.onClick();
    else setArmed(itemKey(item));
  };

  return (
    <FixContext.Provider value={{ runs, actions, fix, show: onShow, press, buttonFor }}>{children}</FixContext.Provider>
  );
}

export function useFix(): FixState {
  const state = useContext(FixContext);
  if (!state) throw new Error("useFix must be used inside FixProvider");
  return state;
}
