import type { ReactElement } from "react";
import type { FixModel, FixRun, ModelPick } from "@/shared/types";

const MODEL_NAME: Record<FixModel, string> = { haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" };

const PICKED_BY: Record<ModelPick["by"], string> = {
  review: "Picked by the daily review.",
  check: "Picked by tend's check.",
  triage: "Picked by a quick look from Haiku.",
  fallback: "Picked by tend.",
};

/** Which model the fix runs on and why, picked before it started. The exact id Claude Code reported is on hover. */
export function ModelFact({ run }: { run: FixRun }): ReactElement | null {
  const pick = run.modelPick;
  if (!pick && !run.model && run.status !== "preparing") return null;
  return (
    <div>
      <dt>Model</dt>
      <dd title={run.model}>
        {pick ? MODEL_NAME[pick.model] : (run.model ?? "being picked")}
        {pick && (
          <span className="model-why">
            {pick.why} {PICKED_BY[pick.by]}
          </span>
        )}
      </dd>
    </div>
  );
}
