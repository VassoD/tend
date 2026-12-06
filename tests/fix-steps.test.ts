import { describe, expect, it } from "vitest";
import { groupSteps, stageOf, touchedFiles } from "@/client/lib/fix-steps";
import { describeTool, readPlan } from "@/server/fix-events";
import type { FixRun, FixStep } from "@/shared/types";

const ROOT = "/work/tree";
let counter = 0;

function step(kind: FixStep["kind"], label: string, extra: Partial<FixStep> = {}): FixStep {
  counter += 1;
  return { id: `s${counter}`, at: "2026-12-06T10:00:00.000Z", kind, label, status: "ok", ...extra };
}

function run(steps: FixStep[], status: FixRun["status"] = "running"): FixRun {
  return {
    id: "f-1",
    itemKey: "t-12345678",
    project: "alpha",
    action: "Swap the model",
    branch: "fix/swap-the-model",
    status,
    startedAt: "2026-12-06T10:00:00.000Z",
    steps,
    files: [],
  };
}

describe("Claude's plan", () => {
  it("should read PLAN lines and tick off steps when Claude says NOW", () => {
    const plan = readPlan(
      "Here is my plan.\nPLAN: Find the old model\nPLAN: 2. Swap it\nPLAN: Run the tests",
      undefined
    );
    expect(plan).toEqual([
      { text: "Find the old model", state: "current" },
      { text: "Swap it", state: "ahead" },
      { text: "Run the tests", state: "ahead" },
    ]);
    expect(readPlan("NOW: 3", plan)?.map((item) => item.state)).toEqual(["done", "done", "current"]);
    expect(readPlan("No plan in these words.", undefined)).toBeUndefined();
  });
});

describe("tool names", () => {
  it("should name skills, helpers and MCP tools in plain words and keep paths short", () => {
    expect(describeTool("Skill", { skill: "claude-api" }, ROOT).label).toBe("Opened the claude-api guide");
    expect(describeTool("Task", { description: "Check the Sonnet 5.5 docs" }, ROOT).label).toBe(
      "Asked a helper: Check the Sonnet 5.5 docs"
    );
    expect(describeTool("mcp__teamroom__teamroom_post_note", {}, ROOT).label).toBe("teamroom: post note");
    expect(describeTool("Bash", { command: `cd ${ROOT}/api && npx tsc`, description: "Typecheck" }, ROOT).detail).toBe(
      "cd api && npx tsc"
    );
    expect(describeTool("Edit", { file_path: `${ROOT}/src/a.ts` }, ROOT)).toMatchObject({ path: "src/a.ts" });
  });
});

describe("What Claude did", () => {
  it("should put alike steps in a row on one line", () => {
    const rows = groupSteps([
      step("read", "Read src/a.ts"),
      step("read", "Read src/b.ts"),
      step("lookup", "Read platform.claude.com", { detail: "/docs/a" }),
      step("lookup", "Read platform.claude.com", { detail: "/docs/b" }),
      step("note", "Thinking."),
      step("run", "Typecheck", { detail: "npx tsc", status: "failed" }),
      step("run", "Typecheck", { detail: "npx tsc --noEmit" }),
      step("change", "Changed src/a.ts", { path: "src/a.ts" }),
      step("change", "Changed src/a.ts", { path: "src/a.ts" }),
    ]);
    expect(rows.map((row) => [row.label, row.count])).toEqual([
      ["Read a.ts and b.ts", 2],
      ["Read 2 pages on platform.claude.com", 2],
      ["Thinking.", 1],
      ["Typecheck (2 times)", 2],
      ["Changed src/a.ts (2 edits)", 2],
    ]);
    expect(rows[1]?.details).toEqual(["/docs/a", "/docs/b"]);
    expect(rows[3]).toMatchObject({ status: "failed", detail: "npx tsc --noEmit" });
  });

  it("should know the stage from the steps and list files as soon as they change", () => {
    const reading = [step("read", "Read src/a.ts")];
    const changed = [...reading, step("change", "Changed src/a.ts", { path: "src/a.ts" })];
    const checked = [...changed, step("run", "Ran npm test")];
    expect(stageOf(run(reading))).toBe("reading");
    expect(stageOf(run(changed))).toBe("changing");
    expect(stageOf(run(checked))).toBe("checking");
    expect(stageOf(run([...checked, step("change", "Changed src/b.ts", { path: "src/b.ts" })]))).toBe("changing");
    expect(stageOf(run(checked, "stopped"))).toBe("stopped");
    expect(touchedFiles(run([...changed, ...changed]))).toEqual(["src/a.ts"]);
  });
});
