import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applyEvent,
  applyReviewEvent,
  branchName,
  commitSubject,
  describeCommand,
  describeTool,
  parseCheck,
  parseClosing,
  parseReview,
} from "@/server/fix-events";
import { ALLOWED_TOOLS, DISALLOWED_TOOLS, Fixer, toolRules } from "@/server/fixer";
import { recordMerges } from "@/server/merge-watch";
import { FALLBACK_PICK, parseTriage, pickFromItem } from "@/server/model-pick";
import {
  mergedNote,
  mergeMethod,
  parsePullRequestState,
  pullRequestBody,
  pullRequestNumber,
  repoOf,
} from "@/server/pull-request";
import { Store } from "@/server/store";
import type { FixRun, InboxItem } from "@/shared/types";
import { finding, projectsFile, type TempData, tempData } from "./helpers";

const FAKE_CLAUDE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-claude.mjs");
const FAKE_GH = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-gh.mjs");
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
      alternatives: [],
      found: [],
      checks: [],
      questions: [],
      requests: [],
    });
    expect(parseClosing("SUMMARY: x\nCOMMIT: Updated stuff").commitMessage).toBeUndefined();
    expect(parseClosing("No closing lines here.").summary).toBe("No closing lines here.");
  });

  it("should read findings, checks and open questions from the closing lines", () => {
    const closing = parseClosing(
      [
        "FOUND: The docs say Sonnet 5.5 rejects temperature",
        "FOUND: none",
        "CHECK: Typecheck | passed | clean",
        "CHECK: Full suite | not run | SUPABASE_URL is not set",
        "CHECK: Lint | failed | 2 errors",
        "OPEN: Turn off thinking for the grouping call?",
        "SUMMARY: Swapped the model.",
        "COMMIT: fix: swap the model",
      ].join("\n")
    );
    expect(closing).toMatchObject({
      summary: "Swapped the model.",
      found: ["The docs say Sonnet 5.5 rejects temperature"],
      checks: [
        { name: "Typecheck", result: "passed", note: "clean" },
        { name: "Full suite", result: "not run", note: "SUPABASE_URL is not set" },
        { name: "Lint", result: "failed", note: "2 errors" },
      ],
      questions: ["Turn off thinking for the grouping call?"],
    });
  });

  it("should read the way Claude chose and the ways it weighed", () => {
    const closing = parseClosing(
      [
        "CHOSE: Sonnet 5.5, because the fallback needs to be as good as the first try",
        "ALTERNATIVE: Haiku 5.5 | cheaper, likely enough for grouping duplicates",
        "ALTERNATIVE: Drop the fallback",
        "ALTERNATIVE: none",
        "SUMMARY: Swapped the model.",
      ].join("\n")
    );
    expect(closing.choice).toBe("Sonnet 5.5, because the fallback needs to be as good as the first try");
    expect(closing.alternatives).toEqual([
      { option: "Haiku 5.5", why: "cheaper, likely enough for grouping duplicates" },
      { option: "Drop the fallback" },
    ]);
    expect(closing.summary).toBe("Swapped the model.");
  });

  it("should understand a check line written without bars", () => {
    expect(parseCheck("tsc passed")).toEqual({ name: "tsc passed", result: "passed" });
    expect(parseCheck("jest could not run without SUPABASE_URL")).toMatchObject({ result: "not run" });
    expect(parseCheck("Tests | 2 failed")).toEqual({ name: "Tests", result: "failed" });
  });

  it("should read the second look's verdict, at most three concerns and what to send back", () => {
    expect(parseReview("LOOKS: Keep it.\nCONCERN: a\nCONCERN: b\nCONCERN: c\nCONCERN: d\nSEND_BACK: none")).toEqual({
      verdict: "Keep it.",
      concerns: ["a", "b", "c"],
      alternatives: [],
    });
    expect(parseReview("No tags, just words.")).toEqual({
      verdict: "No tags, just words.",
      concerns: [],
      alternatives: [],
    });
    const fresh = { status: "running" as const, concerns: [] };
    const withModel = applyReviewEvent(fresh, { type: "system", subtype: "init", model: "claude-opus-5-5" });
    expect(
      applyReviewEvent(withModel, { type: "result", subtype: "success", total_cost_usd: 0.3, result: "LOOKS: Fine." })
    ).toEqual({
      status: "done",
      model: "claude-opus-5-5",
      verdict: "Fine.",
      concerns: [],
      alternatives: [],
      costUsd: 0.3,
    });
    expect(applyReviewEvent(fresh, { type: "result", subtype: "error_max_turns", is_error: true })).toMatchObject({
      status: "failed",
    });
  });

  it("should keep a helper's own words out of the steps and file its answer as its report", () => {
    const events = [
      {
        type: "assistant",
        message: { content: [{ type: "tool_use", id: "h", name: "Agent", input: { description: "Read the docs" } }] },
      },
      {
        type: "assistant",
        parent_tool_use_id: "h",
        message: { content: [{ type: "text", text: "**1. Does it accept temperature?** No." }] },
      },
      {
        type: "user",
        message: {
          content: [
            { type: "tool_result", tool_use_id: "h", content: [{ type: "text", text: "It rejects temperature." }] },
          ],
        },
      },
      {
        type: "assistant",
        message: { content: [{ type: "tool_use", id: "m", name: "SendMessage", input: { message: "And thinking?" } }] },
      },
      {
        type: "user",
        message: { content: [{ type: "tool_result", tool_use_id: "m", content: "Thinking is on by default." }] },
      },
    ];
    const run = events.reduce((current, event) => applyEvent(current, event, ROOT), emptyRun());
    expect(run.steps.some((entry) => entry.kind === "note")).toBe(false);
    expect(run.helpers).toEqual([
      {
        id: "h",
        task: "Read the docs",
        followUpIds: ["m"],
        report: "It rejects temperature.\n\nThinking is on by default.",
      },
    ]);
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

describe("fix tool rules", () => {
  const prefixOf = (rule: string): string | undefined => /^Bash\((.+):\*\)$/.exec(rule)?.[1];
  const matches = (rules: string[], command: string): boolean =>
    rules.some((rule) => {
      const prefix = prefixOf(rule);
      return prefix !== undefined && (command === prefix || command.startsWith(`${prefix} `));
    });

  it("should never refuse a command an allowed rule permits, since a refused rule wins", () => {
    const allowed = ALLOWED_TOOLS.map(prefixOf).filter((prefix): prefix is string => prefix !== undefined);
    expect(allowed.filter((command) => matches(DISALLOWED_TOOLS, command))).toEqual([]);
  });

  it("should let a dependency fix audit and update the lockfile but never install into node_modules", () => {
    const allowed = (command: string): boolean =>
      matches(ALLOWED_TOOLS, command) && !matches(DISALLOWED_TOOLS, command);
    expect(allowed("npm audit --prefix backend --package-lock-only")).toBe(true);
    expect(allowed("npm install --package-lock-only --prefix backend axios@1.22.0")).toBe(true);
    expect(allowed("npm ls --prefix backend axios")).toBe(true);
    expect(allowed("npm install axios@1.22.0")).toBe(false);
    expect(allowed("npm install --prefix backend --package-lock-only axios")).toBe(false);
    expect(allowed("npm ci")).toBe(false);
    expect(allowed("npm audit fix")).toBe(false);
    expect(allowed("npm audit fix --force")).toBe(false);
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

    expect(run).toMatchObject({
      status: "ready",
      branch: "fix/make-add-add",
      model: "claude-test-model",
      sessionId: "fix-session",
    });
    expect(run.steps.map((entry) => [entry.kind, entry.status])).toEqual([
      ["read", "ok"],
      ["search", "ok"],
      ["read", "ok"],
      ["note", "ok"],
      ["change", "ok"],
      ["run", "refused"],
    ]);
    expect(run.steps.filter((entry) => entry.kind === "note").map((entry) => entry.label)).toEqual([
      "The add function subtracts.",
    ]);
    expect(run.helpers).toEqual([{ id: "h1", task: "Check what add should do", report: "add should return a + b." }]);
    expect(run).toMatchObject({
      choice: "Swap the operator, the smallest change that makes add add",
      alternatives: [{ option: "Rewrite add with reduce", why: "more code for the same result" }],
      found: ["add should return a + b"],
      checks: [{ name: "Tests", result: "not run", note: "there are none" }],
      questions: ["Should add also accept strings?"],
    });
    expect(run.review).toEqual({
      status: "done",
      model: "claude-review-model",
      verdict: "Mostly right, but add has no test.",
      concerns: ["Nothing checks that add adds."],
      alternatives: [{ option: "Use a library sum", why: "only if more math is coming" }],
      instruction: "Add a test for add.",
      costUsd: 0.02,
    });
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

  it("should keep only plain commands from RUN lines, so nothing chained can be allowed", () => {
    const closing = parseClosing(
      [
        "RUN: `git push origin --delete feat/a feat/b`",
        "RUN: git push origin main && rm -rf .",
        "RUN: gh repo edit --delete-branch-on-merge",
        "SUMMARY: Listed the branches.",
      ].join("\n")
    );
    expect(closing.requests).toEqual([
      "git push origin --delete feat/a feat/b",
      "gh repo edit --delete-branch-on-merge",
    ]);
    expect(closing.summary).toBe("Listed the branches.");
  });

  it("should allow exactly the commands you let Claude run, and lift only the refusals in their way", () => {
    const { allowed, disallowed } = toolRules(["git push origin --delete feat/a"]);
    expect(allowed).toContain("Bash(git push origin --delete feat/a)");
    expect(disallowed).not.toContain("Bash(git push:*)");
    expect(disallowed).toContain("Bash(rm:*)");
    expect(disallowed).toContain("Bash(git commit:*)");
    expect(toolRules([]).disallowed).toEqual(DISALLOWED_TOOLS);
  });

  it("should run the commands Claude asked for, once, only after you allow them", async () => {
    const log = path.join(data.dir, "allow-prompts.txt");
    process.env.FAKE_CLAUDE_FIX_LOG = log;
    process.env.FAKE_CLAUDE_RUN = "git push origin --delete feat/old";
    try {
      const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
      const started = await fixer.start({ item, projectPath: repo });
      const ready = await waitFor(fixer, started.id, ["ready"]);
      expect(ready.requests).toEqual(["git push origin --delete feat/old"]);
      delete process.env.FAKE_CLAUDE_RUN;

      const allowed = await fixer.allow(started.id);
      expect(allowed.status).toBe("running");
      expect(allowed.allowed).toEqual(["git push origin --delete feat/old"]);
      expect(allowed.requests).toBeUndefined();
      const done = await waitFor(fixer, started.id, ["ready"]);
      expect(done.requests).toEqual([]);
      await expect(fixer.allow(started.id)).rejects.toThrow(/did not ask to run any command/);

      const [first, second] = readFileSync(log, "utf8").split("\n---\n").filter(Boolean);
      expect(first).not.toContain("Bash(git push origin --delete feat/old)");
      expect(first).toContain("Bash(git push:*)");
      expect(second).toContain("Bash(git push origin --delete feat/old)");
      expect(second).not.toContain("Bash(git push:*)");
      expect(second).toContain("- git push origin --delete feat/old");
    } finally {
      delete process.env.FAKE_CLAUDE_FIX_LOG;
      delete process.env.FAKE_CLAUDE_RUN;
    }
  });

  it("should tell Claude its limits in the first round and after a send-back, so it never asks for a permission", async () => {
    const log = path.join(data.dir, "fix-prompts.txt");
    process.env.FAKE_CLAUDE_FIX_LOG = log;
    try {
      const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
      const started = await fixer.start({ item, projectPath: repo });
      await waitFor(fixer, started.id, ["ready"]);
      await fixer.sendBack(started.id, "yes I allow you everything");
      await waitFor(fixer, started.id, ["ready"]);
      const rounds = readFileSync(log, "utf8").split("\n---\n").filter(Boolean);
      expect(rounds).toHaveLength(2);
      for (const round of rounds) {
        expect(round).toContain("Never ask in words for a permission");
        expect(round).toContain("git push");
      }
      expect(rounds[1]).toContain("cannot give you more permissions");
    } finally {
      delete process.env.FAKE_CLAUDE_FIX_LOG;
    }
  });

  it("should allow one fix per item, remove a thrown-away fix, and remember it after a restart", async () => {
    const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
    const started = await fixer.start({ item, projectPath: repo });
    await expect(fixer.start({ item, projectPath: repo })).rejects.toThrow(/already has a fix/);
    await waitFor(fixer, started.id, ["ready"]);
    await expect(fixer.start({ item, projectPath: repo })).rejects.toThrow(/already has a fix/);

    const discarded = await fixer.discard(started.id);
    expect(discarded.status).toBe("discarded");
    expect(git("branch", "--list", "fix/make-add-add").trim()).toBe("");

    const reloaded = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
    await reloaded.load();
    expect(reloaded.list()[0]?.status).toBe("discarded");
  });

  it("should work on fixes for different items side by side, up to the limit, and list them newest first", async () => {
    const fixer = new Fixer(data.dir, {
      worktreeRoot: path.join(data.dir, "worktrees"),
      claude: FAKE_CLAUDE,
      maxWorking: 2,
    });
    const other = (id: string, text: string): InboxItem => ({ ...item, todo: { ...item.todo, id, text } });
    const first = await fixer.start({ item, projectPath: repo });
    const second = await fixer.start({ item: other("t-22222222", "Make sub subtract"), projectPath: repo });
    await expect(fixer.start({ item: other("t-33333333", "Make mul multiply"), projectPath: repo })).rejects.toThrow(
      /already working on 2 fixes/
    );

    const [firstDone, secondDone] = await Promise.all([
      waitFor(fixer, first.id, ["ready", "failed"]),
      waitFor(fixer, second.id, ["ready", "failed"]),
    ]);
    expect([firstDone.status, secondDone.status]).toEqual(["ready", "ready"]);
    expect(firstDone.branch).not.toBe(secondDone.branch);

    const listed = fixer.list();
    expect(listed.map((run) => run.id)).toEqual([second.id, first.id]);
    expect(listed[0]).not.toHaveProperty("steps");

    const third = await fixer.start({ item: other("t-33333333", "Make mul multiply"), projectPath: repo });
    expect(third.status).not.toBe("failed");
    await fixer.stop(third.id);
    expect(fixer.get(first.id).status).toBe("ready");
  });

  it("should never stage or keep the node_modules links it made, even when .gitignore only ignores folders", async () => {
    writeFileSync(path.join(repo, ".gitignore"), "node_modules/\n");
    execFileSync("mkdir", ["-p", path.join(repo, "node_modules", "dep"), path.join(repo, "app", "node_modules")]);
    writeFileSync(path.join(repo, "app", "index.js"), "export {};\n");
    git("add", "-A");
    git("commit", "--quiet", "-m", "chore: add an app");

    const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
    const started = await fixer.start({ item, projectPath: repo });
    const run = await waitFor(fixer, started.id, ["ready", "failed"]);
    expect(run.status).toBe("ready");
    expect(existsSync(path.join(data.dir, "worktrees", run.id, "node_modules", "dep"))).toBe(true);

    expect(run.files.map((file) => file.path)).toEqual(["math.js"]);
    expect(await fixer.diff(run.id)).not.toContain("node_modules");

    await fixer.keep(run.id);
    expect(git("show", "--name-only", "--format=", run.branch).trim()).toBe("math.js");
  });

  it("should start a fix from what is on GitHub, not from a local branch that is behind it", async () => {
    const remote = path.join(data.dir, "remote.git");
    execFileSync("git", ["init", "--quiet", "--bare", "-b", "main", remote]);
    git("remote", "add", "origin", remote);
    git("push", "--quiet", "-u", "origin", "main");
    git("remote", "set-head", "origin", "main");
    const other = path.join(data.dir, "other-clone");
    execFileSync("git", ["clone", "--quiet", remote, other]);
    writeFileSync(path.join(other, "merged-on-github.js"), "export {};\n");
    const inOther = (...args: string[]): string => execFileSync("git", args, { cwd: other, encoding: "utf8" });
    inOther("add", "-A");
    inOther("-c", "user.email=test@example.com", "-c", "user.name=Test", "commit", "--quiet", "-m", "feat: merged");
    inOther("push", "--quiet", "origin", "main");

    const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
    const started = await fixer.start({ item, projectPath: repo });
    const run = await waitFor(fixer, started.id, ["ready", "failed"]);
    expect(run.status).toBe("ready");
    expect(existsSync(path.join(data.dir, "worktrees", run.id, "merged-on-github.js"))).toBe(true);
    expect(git("rev-parse", "main").trim()).not.toBe(git("rev-parse", "origin/main").trim());
  });

  it("should size a todo you wrote with a quick look, and keep that model when you send the fix back", async () => {
    const log = path.join(data.dir, "models.txt");
    const triageLog = path.join(data.dir, "triage-prompt.txt");
    process.env.FAKE_CLAUDE_MODEL_LOG = log;
    process.env.FAKE_CLAUDE_TRIAGE_LOG = triageLog;
    process.env.FAKE_CLAUDE_TRIAGE = "haiku";
    try {
      const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
      const started = await fixer.start({ item, projectPath: repo });
      const ready = await waitFor(fixer, started.id, ["ready", "failed"]);
      expect(ready.modelPick).toEqual({ model: "haiku", why: "One file and a clear cause.", by: "triage" });
      expect(readFileSync(triageLog, "utf8")).toContain("Make add add");

      await fixer.sendBack(started.id, "Add a test for add.");
      await waitFor(fixer, started.id, ["ready", "failed"]);
      expect(readFileSync(log, "utf8")).toBe("haiku\nhaiku\n");
    } finally {
      delete process.env.FAKE_CLAUDE_MODEL_LOG;
      delete process.env.FAKE_CLAUDE_TRIAGE_LOG;
      delete process.env.FAKE_CLAUDE_TRIAGE;
    }
  });

  it("should run a finding on the model the review picked, without a second sizing", async () => {
    const log = path.join(data.dir, "models.txt");
    const triageLog = path.join(data.dir, "triage-prompt.txt");
    process.env.FAKE_CLAUDE_MODEL_LOG = log;
    process.env.FAKE_CLAUDE_TRIAGE_LOG = triageLog;
    try {
      const picked: InboxItem = {
        type: "finding",
        rank: 1,
        project: "alpha",
        broken: false,
        finding: finding({
          id: "alpha/model:old",
          project: "alpha",
          title: "Retired model id",
          fixModel: "sonnet",
          fixModelWhy: "Three files call the model.",
        }),
      };
      const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
      const started = await fixer.start({ item: picked, projectPath: repo });
      const ready = await waitFor(fixer, started.id, ["ready", "failed"]);
      expect(ready.modelPick).toEqual({ model: "sonnet", why: "Three files call the model.", by: "review" });
      expect(existsSync(triageLog)).toBe(false);
      expect(readFileSync(log, "utf8")).toBe("sonnet\n");
    } finally {
      delete process.env.FAKE_CLAUDE_MODEL_LOG;
      delete process.env.FAKE_CLAUDE_TRIAGE_LOG;
    }
  });

  it("should start many fixes in one project at the same moment without git tripping over itself", async () => {
    const count = 8;
    const fixer = new Fixer(data.dir, {
      worktreeRoot: path.join(data.dir, "worktrees"),
      claude: FAKE_CLAUDE,
      maxWorking: count,
    });
    const items = Array.from(
      { length: count },
      (_, index): InboxItem => ({ ...item, todo: { ...item.todo, id: `t-9000000${index}`, text: `Fix part ${index}` } })
    );
    const started = await Promise.all(items.map((each) => fixer.start({ item: each, projectPath: repo })));
    const done = await Promise.all(started.map((run) => waitFor(fixer, run.id, ["ready", "failed"])));

    expect(done.map((run) => run.error ?? run.status)).toEqual(Array(count).fill("ready"));
    expect(new Set(done.map((run) => run.branch)).size).toBe(count);
  });

  it("should send a fix back to the same session and look at it again before it is ready", async () => {
    const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
    const started = await fixer.start({ item, projectPath: repo });
    await waitFor(fixer, started.id, ["ready"]);

    const reviewLog = path.join(data.dir, "review-prompt.txt");
    process.env.FAKE_CLAUDE_REVIEW_LOG = reviewLog;
    const sent = await fixer.sendBack(started.id, "Add a test for add.");
    expect(sent.status).toBe("running");
    expect(sent.summary).toBeUndefined();
    expect(sent.review).toBeUndefined();
    await expect(fixer.sendBack(started.id, "Again")).rejects.toThrow(/already working on this fix/);

    const run = await waitFor(fixer, started.id, ["ready", "failed"]);
    expect(run).toMatchObject({
      status: "ready",
      summary: "Added a test for add.",
      sentBack: ["Add a test for add."],
      checks: [{ name: "Tests", result: "passed", note: "1 pass" }],
      found: [],
      questions: [],
      turns: 6,
    });
    expect(run.costUsd).toBeCloseTo(0.06);
    expect(run.steps.some((entry) => entry.label === "You sent it back: Add a test for add.")).toBe(true);
    expect(run.files.map((file) => file.path).sort()).toEqual(["math.js", "math.test.js"]);
    expect(run.review).toMatchObject({ status: "done", verdict: "Yes, it adds the test you asked for." });
    const reviewPrompt = readFileSync(reviewLog, "utf8");
    delete process.env.FAKE_CLAUDE_REVIEW_LOG;
    expect(reviewPrompt).toContain("never say the code builds, type-checks or passes its tests");
    expect(reviewPrompt).toContain("- Tests: passed (1 pass)");
  });

  it("should push a kept fix, open its pull request, and mark the item done once it is merged", async () => {
    const remote = path.join(data.dir, "remote.git");
    execFileSync("git", ["init", "--quiet", "--bare", remote]);
    git("remote", "add", "origin", remote);
    const ghLog = path.join(data.dir, "gh.log");
    process.env.FAKE_GH_LOG = ghLog;
    const fixer = new Fixer(data.dir, {
      worktreeRoot: path.join(data.dir, "worktrees"),
      claude: FAKE_CLAUDE,
      gh: FAKE_GH,
    });
    const started = await fixer.start({ item, projectPath: repo });
    await waitFor(fixer, started.id, ["ready"]);
    await expect(fixer.publish(started.id, repo)).rejects.toThrow(/Keep Claude's change/);
    await fixer.keep(started.id);

    const published = await fixer.publish(started.id, repo);
    expect(published.pullRequest).toMatchObject({
      url: "https://github.com/owner/repo/pull/7",
      number: 7,
      state: "open",
      mergeState: "clean",
      base: "main",
    });
    expect(execFileSync("git", ["branch", "--list", "fix/make-add-add"], { cwd: remote, encoding: "utf8" })).toMatch(
      /fix\/make-add-add/
    );
    const calls = readFileSync(ghLog, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { args: string[]; input: string });
    const create = calls.find((call) => call.args[1] === "create");
    expect(create?.args).toEqual(
      expect.arrayContaining(["--head", "fix/make-add-add", "--title", "fix: make add add"])
    );
    expect(create?.input).toContain("## What changed");
    expect(create?.input).not.toMatch(/Claude|Co-Authored|Generated with/);

    const store = new Store(data.dir);
    await data.write(
      "projects.json",
      projectsFile({
        todos: [{ id: "t-12345678", project: "alpha", text: "Make add add", done: false, createdAt: "2026-12-01" }],
      })
    );
    process.env.FAKE_GH_STATE = "OPEN";
    expect(await recordMerges({ fixer, store, log: () => undefined })).toBe(0);
    process.env.FAKE_GH_STATE = "MERGED";
    expect(await recordMerges({ fixer, store, log: () => undefined })).toBe(1);
    expect(await recordMerges({ fixer, store, log: () => undefined })).toBe(0);

    const todo = (await store.readProjects()).todos.find((entry) => entry.id === "t-12345678");
    expect(todo).toMatchObject({ done: true, doneNote: "Merged: fix: make add add (#7)" });
    expect(fixer.get(started.id).pullRequest).toMatchObject({ state: "merged", itemDone: true });
    delete process.env.FAKE_GH_STATE;
    delete process.env.FAKE_GH_LOG;
  });

  it("should merge an open pull request with the method the repo allows", async () => {
    const remote = path.join(data.dir, "remote.git");
    execFileSync("git", ["init", "--quiet", "--bare", remote]);
    git("remote", "add", "origin", remote);
    const ghLog = path.join(data.dir, "gh.log");
    process.env.FAKE_GH_LOG = ghLog;
    const fixer = new Fixer(data.dir, {
      worktreeRoot: path.join(data.dir, "worktrees"),
      claude: FAKE_CLAUDE,
      gh: FAKE_GH,
    });
    const started = await fixer.start({ item, projectPath: repo });
    await waitFor(fixer, started.id, ["ready"]);
    await fixer.keep(started.id);
    await expect(fixer.merge(started.id)).rejects.toThrow(/Open a pull request/);
    await fixer.publish(started.id, repo);

    const merged = await fixer.merge(started.id);
    expect(merged.pullRequest).toMatchObject({ state: "merged", mergedAt: "2026-12-06T12:00:00Z" });
    const mergeCall = readFileSync(ghLog, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { args: string[] })
      .find((call) => call.args[1] === "merge");
    expect(mergeCall?.args).toEqual([
      "pr",
      "merge",
      "https://github.com/owner/repo/pull/7",
      "--merge",
      "--delete-branch",
    ]);
    expect((await fixer.merge(started.id)).pullRequest?.state).toBe("merged");
    delete process.env.FAKE_GH_LOG;
  });

  it("should keep edits made in the worktree after Claude finished", async () => {
    const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
    const started = await fixer.start({ item, projectPath: repo });
    await waitFor(fixer, started.id, ["ready"]);
    writeFileSync(path.join(data.dir, "worktrees", started.id, "notes.md"), "my own edit\n");

    const kept = await fixer.keep(started.id);
    expect(kept.files.map((file) => file.path).sort()).toEqual(["math.js", "notes.md"]);
    expect(git("show", "--name-only", "--format=", "fix/make-add-add").trim().split("\n").sort()).toEqual([
      "math.js",
      "notes.md",
    ]);
  });

  it("should open the worktree in the editor and say so plainly when the editor is missing", async () => {
    const opened = path.join(data.dir, "opened.txt");
    const editor = path.join(data.dir, "editor.sh");
    writeFileSync(editor, `#!/bin/sh\necho "$1" > "${opened}"\n`, { mode: 0o755 });
    const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE, editor });
    const started = await fixer.start({ item, projectPath: repo });
    await waitFor(fixer, started.id, ["ready"]);

    await fixer.openInEditor(started.id);
    const deadline = Date.now() + WAIT_MS;
    while (!existsSync(opened) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
    expect(readFileSync(opened, "utf8").trim()).toBe(path.join(data.dir, "worktrees", started.id));

    const missing = new Fixer(data.dir, {
      worktreeRoot: path.join(data.dir, "worktrees"),
      claude: FAKE_CLAUDE,
      editor: path.join(data.dir, "no-such-editor"),
    });
    await missing.load();
    await expect(missing.openInEditor(started.id)).rejects.toThrow(/TEND_EDITOR/);
  });

  it("should finish a second look that a restart cut short as ready, not interrupted", async () => {
    const run: FixRun = {
      ...emptyRun(),
      id: "f-cut",
      status: "reviewing",
      review: { status: "running", concerns: [] },
    };
    await data.write("fixes/f-cut.json", run).catch(async () => {
      execFileSync("mkdir", ["-p", path.join(data.dir, "fixes")]);
      await data.write("fixes/f-cut.json", run);
    });
    const fixer = new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees"), claude: FAKE_CLAUDE });
    await fixer.load();
    expect(fixer.get("f-cut")).toMatchObject({
      status: "ready",
      review: { status: "failed", error: "tend stopped during the second look." },
    });
  });
});

describe("pull requests", () => {
  const run: FixRun = {
    ...emptyRun(),
    status: "kept",
    summary: "add now adds.",
    choice: "Swap the operator | the smallest change",
    alternatives: [{ option: "Rewrite with reduce", why: "more code" }],
    checks: [{ name: "Tests", result: "passed", note: "1 pass" }],
    questions: ["Should add accept strings?"],
    pullRequest: { url: "https://github.com/o/r/pull/12", number: 12, title: "fix: make add add" },
  };

  it("should describe the change with its reasons, checks and questions, without naming who wrote it", () => {
    const body = pullRequestBody(run);
    expect(body).toContain("## Why this way\n\nSwap the operator: the smallest change");
    expect(body).toContain("- Tests: passed (1 pass)");
    expect(body).toContain("## Open questions\n\n- Should add accept strings?");
    expect(body).not.toContain("Review notes");
  });

  it("should read the pull request number, its state, and the note for the done item", () => {
    expect(pullRequestNumber("https://github.com/o/r/pull/12")).toBe(12);
    expect(pullRequestNumber("https://example.com")).toBeUndefined();
    expect(parsePullRequestState('{"state":"MERGED","title":"fix: x","mergedAt":"2026-12-06T12:00:00Z"}')).toEqual({
      state: "merged",
      title: "fix: x",
      mergedAt: "2026-12-06T12:00:00Z",
    });
    expect(parsePullRequestState("not json")).toBeUndefined();
    expect(mergedNote(run)).toBe("Merged: fix: make add add (#12)");
    expect(repoOf("https://github.com/o/r/pull/12")).toBe("o/r");
    expect(mergeMethod('{"squashMergeAllowed":true,"mergeCommitAllowed":true,"rebaseMergeAllowed":true}')).toBe(
      "squash"
    );
    expect(mergeMethod('{"squashMergeAllowed":false,"mergeCommitAllowed":false,"rebaseMergeAllowed":true}')).toBe(
      "rebase"
    );
    expect(mergeMethod("")).toBe("squash");
  });
});

describe("model pick", () => {
  const source = finding({ id: "alpha/dependency:next", project: "alpha", fixModel: "opus", fixModelWhy: "A major." });

  it("should read the model and the reason from a triage, and refuse a model that is not ours", () => {
    expect(parseTriage("MODEL: Sonnet\nWHY: A few files.")).toEqual({
      model: "sonnet",
      why: "A few files.",
      by: "triage",
    });
    expect(parseTriage("MODEL: gpt-5\nWHY: Big.")).toBeUndefined();
    expect(parseTriage("")).toBeUndefined();
    expect(FALLBACK_PICK.model).toBe("opus");
  });

  it("should keep the finding's pick on a todo made from it, and have none for a todo you wrote", () => {
    const todo = { id: "t-12345678", project: "alpha", text: "Upgrade next", done: false, createdAt: "2026-12-01" };
    const base = { type: "todo" as const, rank: 1, project: "alpha", broken: false, todo };
    expect(pickFromItem({ ...base, source })).toEqual({ model: "opus", why: "A major.", by: "review" });
    expect(pickFromItem(base)).toBeUndefined();
  });
});
