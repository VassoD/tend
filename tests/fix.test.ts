import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applyEvent,
  branchName,
  commitSubject,
  describeCommand,
  describeTool,
  parseClosing,
} from "@/server/fix-events";
import { Fixer } from "@/server/fixer";
import type { FixRun, InboxItem } from "@/shared/types";
import { type TempData, tempData } from "./helpers";

const FAKE_CLAUDE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-claude.mjs");
const ROOT = "/work/tree";
const WAIT_MS = 10_000;

function emptyRun(): FixRun {
  return {
    id: "f-1",
    itemKey: "t-12345678",
    project: "alpha",
    action: "Make add add",
    branch: "fix/make-add-add",
    status: "running",
    startedAt: "2026-12-06T10:00:00.000Z",
    steps: [],
    files: [],
  };
}

describe("fix events", () => {
  it("should describe tool calls in plain words with paths relative to the worktree", () => {
    expect(describeTool("Read", { file_path: `${ROOT}/src/app.ts` }, ROOT)).toEqual({
      kind: "read",
      label: "Read src/app.ts",
    });
    expect(describeTool("Bash", { command: "npm test\n--watch", description: "Run the tests" }, ROOT)).toEqual({
      kind: "run",
      label: "Run the tests",
      detail: "npm test",
    });
    expect(describeTool("Bash", { command: "npm test" }, ROOT)).toEqual({
      kind: "run",
      label: "Ran npm test",
      detail: "npm test",
    });
    expect(describeTool("Glob", { pattern: "{CLAUDE.md,README.md,package.json}" }, ROOT).label).toBe(
      "Looked for CLAUDE.md, README.md or package.json"
    );
    expect(describeTool("Glob", { pattern: "src/**/*.ts" }, ROOT).label).toBe("Looked for files like src/**/*.ts");
    expect(describeTool("WebFetch", { url: "https://www.docs.example.com/x" }, ROOT).label).toBe(
      "Read docs.example.com"
    );
  });

  it("should say what a chained shell command does instead of showing the pipeline", () => {
    expect(
      describeCommand(
        "ls; cat CLAUDE.md AGENTS.md README.md 2>/dev/null | head -50; grep -rn daysUntil --include=*.js ."
      )
    ).toEqual({
      kind: "read",
      label: "Listed files, read CLAUDE.md, AGENTS.md and README.md, searched for daysUntil",
    });
    expect(describeCommand("cat days.js package.json; npm test 2>&1 | tail -30")).toEqual({
      kind: "run",
      label: "Read days.js and package.json, ran npm test",
    });
    expect(describeCommand('npm test 2>&1 | grep -E "^# (pass|fail)"').label).toBe("Ran npm test");
    expect(describeCommand("git diff --stat")).toEqual({ kind: "read", label: "Looked at git diff" });
    expect(describeCommand("git push origin main").label).toBe("Ran git push");
  });

  it("should read the closing lines and refuse a commit subject that is not conventional", () => {
    expect(parseClosing("Done.\nSUMMARY: Swapped the model.\nCOMMIT: fix: swap the model")).toEqual({
      summary: "Swapped the model.",
      commitMessage: "fix: swap the model",
    });
    expect(parseClosing("SUMMARY: x\nCOMMIT: Updated stuff").commitMessage).toBeUndefined();
    expect(parseClosing("No closing lines here.").summary).toBe("No closing lines here.");
  });

  it("should write commit subjects without em dashes and fall back to the action", () => {
    expect(commitSubject({ action: "Replace the model", commitMessage: "fix: swap — model" })).toBe("fix: swap, model");
    expect(commitSubject({ action: "Replace the model" })).toBe("fix: replace the model");
  });

  it("should name branches from the action and never reuse one", () => {
    const action = "Replace claude-sonnet-4-5-20250929 with claude-sonnet-5-5 in intelply-backend";
    expect(branchName(action, new Set())).toBe("fix/replace-claude-sonnet-4-5-20250929-with");
    expect(branchName("Fix the CI", new Set(["fix/the-ci", "fix/the-ci-2"]))).toBe("fix/the-ci-3");
  });

  it("should turn a stream into steps, mark refusals and finish with the summary", () => {
    const events = [
      { type: "system", subtype: "init", model: "claude-opus-5-5" },
      {
        type: "assistant",
        message: { content: [{ type: "tool_use", id: "a", name: "Read", input: { file_path: `${ROOT}/x.ts` } }] },
      },
      {
        type: "assistant",
        message: { content: [{ type: "tool_use", id: "b", name: "Bash", input: { command: "git push" } }] },
      },
      {
        type: "user",
        message: {
          content: [
            { type: "tool_result", tool_use_id: "a", content: "file text" },
            { type: "tool_result", tool_use_id: "b", is_error: true, content: "This command requires approval" },
          ],
        },
      },
      { type: "assistant", message: { content: [{ type: "thinking", thinking: "hidden" }] } },
      { type: "something_new", payload: 1 },
      {
        type: "result",
        subtype: "success",
        total_cost_usd: 0.4,
        num_turns: 7,
        result: "SUMMARY: Done.\nCOMMIT: fix: x",
      },
    ];
    const run = events.reduce((current, event) => applyEvent(current, event, ROOT), emptyRun());
    expect(run.model).toBe("claude-opus-5-5");
    expect(run.steps.map((entry) => [entry.label, entry.status])).toEqual([
      ["Read x.ts", "ok"],
      ["Ran git push", "refused"],
    ]);
    expect(run).toMatchObject({ status: "ready", summary: "Done.", commitMessage: "fix: x", costUsd: 0.4, turns: 7 });
  });
});

describe("Fixer", () => {
  let data: TempData;
  let repo: string;

  const item: InboxItem = {
    type: "todo",
    rank: 2,
    project: "alpha",
    broken: false,
    todo: { id: "t-12345678", project: "alpha", text: "Make add add", done: false, createdAt: "2026-12-01" },
  };

  const git = (...args: string[]): string => execFileSync("git", args, { cwd: repo, encoding: "utf8" });

  async function waitFor(fixer: Fixer, id: string, statuses: string[]): Promise<FixRun> {
    const deadline = Date.now() + WAIT_MS;
    while (Date.now() < deadline) {
      const run = fixer.get(id);
      if (statuses.includes(run.status)) return run;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`fix ${id} stayed ${fixer.get(id).status}: ${fixer.get(id).error ?? ""}`);
  }

  beforeEach(async () => {
    data = await tempData();
    repo = path.join(data.dir, "repo");
    execFileSync("mkdir", ["-p", repo]);
    git("init", "--quiet", "-b", "main");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test");
    writeFileSync(path.join(repo, "math.js"), "export const add = (a, b) => a - b;\n");
    git("add", "-A");
    git("commit", "--quiet", "-m", "chore: start");
  });

  afterEach(async () => {
    await data.cleanup();
  });

  it("should fix in a worktree, show what changed, and commit on its branch only when kept", async () => {
    const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
    const started = await fixer.start({ item, projectPath: repo });
    const run = await waitFor(fixer, started.id, ["ready", "failed"]);

    expect(run).toMatchObject({ status: "ready", branch: "fix/make-add-add", model: "claude-test-model" });
    expect(run.steps.map((entry) => [entry.kind, entry.status])).toEqual([
      ["read", "ok"],
      ["note", "ok"],
      ["change", "ok"],
      ["run", "refused"],
    ]);
    expect(run.steps.find((entry) => entry.kind === "note")?.label).toBe("The add function subtracts.");
    expect(run.plan).toEqual([
      { text: "Read math.js", state: "done" },
      { text: "Fix add", state: "done" },
    ]);
    expect(run.files).toEqual([{ path: "math.js", added: 1, removed: 1 }]);
    expect(await fixer.diff(run.id)).toContain("+export const add = (a, b) => a + b;");
    expect(readFileSync(path.join(repo, "math.js"), "utf8")).toContain("a - b");

    const kept = await fixer.keep(run.id);
    expect(kept.status).toBe("kept");
    expect(git("log", "-1", "--format=%s", "fix/make-add-add").trim()).toBe("fix: make add add");
    expect(git("log", "-1", "--format=%s", "main").trim()).toBe("chore: start");
    expect(existsSync(path.join(data.dir, "worktrees", run.id))).toBe(false);
  });

  it("should allow one fix at a time, remove a thrown-away fix, and remember it after a restart", async () => {
    const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
    const started = await fixer.start({ item, projectPath: repo });
    await expect(fixer.start({ item, projectPath: repo })).rejects.toThrow(/already fixing/);
    await waitFor(fixer, started.id, ["ready"]);

    const discarded = await fixer.discard(started.id);
    expect(discarded.status).toBe("discarded");
    expect(git("branch", "--list", "fix/make-add-add").trim()).toBe("");

    const reloaded = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
    await reloaded.load();
    expect(reloaded.latest()?.status).toBe("discarded");
  });
});
