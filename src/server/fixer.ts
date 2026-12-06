import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { itemAction, itemEvidence, itemKey, itemWhy } from "../shared/item.js";
import type { FixFile, FixRun, InboxItem } from "../shared/types.js";
import { ConflictError, NotFoundError, StorageError } from "./errors.js";
import { applyEvent, branchName, commitSubject } from "./fix-events.js";

const CLAUDE = process.env.TEND_CLAUDE ?? "claude";
/** Fixing code is worth the strongest model; the review uses a cheaper one. */
const FIX_MODEL = process.env.TEND_FIX_MODEL ?? "opus";
const FIX_TIMEOUT_MS = 20 * 60 * 1000;
const GIT_TIMEOUT_MS = 60 * 1000;
const NODE_MODULES_DEPTH = 4;
const SKIPPED_DIRS = new Set([".git", "node_modules", "dist", "build", ".next", ".venv"]);
const RUNS_DIR = "fixes";

/**
 * The only tools a fix can see. No MCP servers (mail, chat, trackers), no scheduling, notifications
 * or remote triggers: a fix reads, edits, looks things up and runs the project's checks.
 */
const AVAILABLE_TOOLS = [
  "Read",
  "Edit",
  "MultiEdit",
  "Write",
  "Glob",
  "Grep",
  "Bash",
  "WebSearch",
  "WebFetch",
  "Skill",
  "Task",
];

/** Reading, changing and running the project's own checks. Nothing that commits, pushes, installs or deletes. */
const ALLOWED_TOOLS = [
  "Read",
  "Edit",
  "MultiEdit",
  "Write",
  "Glob",
  "Grep",
  "WebSearch",
  "WebFetch",
  "Skill",
  "Task",
  "Bash(npm test:*)",
  "Bash(npm run test:*)",
  "Bash(npm run lint:*)",
  "Bash(npm run typecheck:*)",
  "Bash(npm run check:*)",
  "Bash(npm run build:*)",
  "Bash(npx tsc:*)",
  "Bash(npx vitest:*)",
  "Bash(npx jest:*)",
  "Bash(npx biome:*)",
  "Bash(npx eslint:*)",
  "Bash(pnpm test:*)",
  "Bash(yarn test:*)",
  "Bash(git diff:*)",
  "Bash(git status:*)",
  "Bash(git log:*)",
  "Bash(git show:*)",
];
const DISALLOWED_TOOLS = [
  "Bash(git push:*)",
  "Bash(git commit:*)",
  "Bash(git checkout:*)",
  "Bash(git switch:*)",
  "Bash(git reset:*)",
  "Bash(git branch:*)",
  "Bash(git worktree:*)",
  "Bash(rm:*)",
  "Bash(npm install:*)",
  "Bash(npm i:*)",
  "Bash(npm publish:*)",
  "Bash(curl:*)",
];

function prompt(item: InboxItem, worktree: string, branch: string): string {
  const why = itemWhy(item);
  const evidence = itemEvidence(item);
  return [
    "You are fixing one item from the user's morning list.",
    `You work in ${worktree}, a git worktree of their project on the new branch ${branch}. Their own checkout is untouched.`,
    "",
    `What to do: ${itemAction(item)}`,
    ...(why ? [`Why it matters: ${why}`] : []),
    ...(evidence ? [`Where: ${evidence}`] : []),
    "",
    "Before you start, write your plan as 3 to 6 lines, each starting with PLAN: and one short step in plain words,",
    'like "PLAN: Find where the old model is used". Each time you move to a step, write a line NOW: <its number>.',
    "If the plan changes, write the new PLAN lines.",
    "",
    "How to work:",
    "- Read the project's CLAUDE.md, AGENTS.md or README first and follow its rules.",
    "- Make the smallest change that fully fixes the item. Do not refactor or fix anything else.",
    "- Run the project's own checks that relate to the change (tests, typecheck, lint) if they exist and can run here.",
    "- Do not install packages, commit, push, create branches, or touch files outside this worktree.",
    "- Never write em dashes in code, comments or text.",
    "- If you cannot fix it safely, change nothing and say why.",
    "",
    "End your answer with exactly these two lines:",
    "SUMMARY: <one or two plain sentences: what you changed and how you checked it>",
    'COMMIT: <a conventional commit subject in present tense, like "fix: replace the retired Sonnet model">',
  ].join("\n");
}

async function git(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, timeout: GIT_TIMEOUT_MS, maxBuffer: 20 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(`git ${args[0]} failed: ${stderr.trim() || error.message}`));
      else resolve(stdout);
    });
  });
}

/** The worktree has no node_modules; link the main checkout's so the project's checks can run. */
async function linkNodeModules(repo: string, worktree: string): Promise<void> {
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > NODE_MODULES_DEPTH) return;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const full = path.join(dir, entry.name);
      const target = path.join(worktree, path.relative(repo, full));
      if (entry.name === "node_modules") {
        const parentExists = await fs.stat(path.dirname(target)).then(
          () => true,
          () => false
        );
        const exists = await fs.lstat(target).then(
          () => true,
          () => false
        );
        if (parentExists && !exists) await fs.symlink(full, target, "dir");
      } else if (!SKIPPED_DIRS.has(entry.name)) {
        await walk(full, depth + 1);
      }
    }
  };
  await walk(repo, 0);
}

async function defaultBranch(repo: string): Promise<string> {
  const remoteHead = await git(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], repo).catch(
    () => ""
  );
  const name = remoteHead.trim().replace(/^origin\//, "");
  if (name) {
    const exists = await git(["rev-parse", "--verify", "--quiet", name], repo).then(
      () => true,
      () => false
    );
    if (exists) return name;
  }
  return "HEAD";
}

function expandHome(file: string): string {
  return file.startsWith("~/") ? path.join(os.homedir(), file.slice(2)) : file;
}

export interface FixerOptions {
  /** Where worktrees go: outside every project, so no checkout sees them. */
  worktreeRoot?: string;
  /** The Claude Code command. Tests pass a script that replays events. */
  claude?: string;
  log?: (entry: Record<string, unknown>) => void;
}

export interface StartFix {
  item: InboxItem;
  projectPath: string;
}

/**
 * Runs one fix at a time: a worktree and a branch per fix, Claude in headless mode inside it,
 * and every event folded into a run the page can follow. Nothing is committed until you keep it.
 */
export class Fixer {
  private readonly runs = new Map<string, FixRun>();
  private readonly worktrees = new Map<string, { repo: string; path: string }>();
  private child: ChildProcess | undefined;
  private writes: Promise<unknown> = Promise.resolve();

  private readonly worktreeRoot: string;
  private readonly claude: string;
  private readonly log: (entry: Record<string, unknown>) => void;

  constructor(
    private readonly dataDir: string,
    options: FixerOptions = {}
  ) {
    this.worktreeRoot =
      options.worktreeRoot ?? process.env.TEND_WORKTREES ?? path.join(os.homedir(), ".local/share/tend/worktrees");
    this.claude = options.claude ?? CLAUDE;
    this.log = options.log ?? (() => undefined);
  }

  /** Loads earlier runs. A run that was going when the server stopped can only be interrupted now. */
  async load(): Promise<void> {
    const dir = path.join(this.dataDir, RUNS_DIR);
    const names = await fs.readdir(dir).catch(() => [] as string[]);
    for (const name of names.filter((entry) => entry.endsWith(".json"))) {
      try {
        const saved = JSON.parse(await fs.readFile(path.join(dir, name), "utf8")) as FixRun & {
          worktree?: { repo: string; path: string };
        };
        const { worktree, ...run } = saved;
        if (worktree) this.worktrees.set(run.id, worktree);
        const wasGoing = run.status === "running" || run.status === "preparing";
        this.runs.set(
          run.id,
          wasGoing ? { ...run, status: "interrupted", error: "tend stopped while Claude was working." } : run
        );
      } catch {
        this.log({ level: "warn", message: "skipped an unreadable fix run", file: name });
      }
    }
  }

  get isRunning(): boolean {
    return [...this.runs.values()].some((run) => run.status === "running" || run.status === "preparing");
  }

  /** The newest run, the one the page shows. */
  latest(): FixRun | undefined {
    return [...this.runs.values()].sort((first, second) => second.startedAt.localeCompare(first.startedAt))[0];
  }

  get(id: string): FixRun {
    const run = this.runs.get(id);
    if (!run) throw new NotFoundError("That fix does not exist.");
    return run;
  }

  async start({ item, projectPath }: StartFix): Promise<FixRun> {
    if (this.isRunning) throw new ConflictError("Claude is already fixing something. Wait for it or stop it first.");
    const id = `f-${randomBytes(4).toString("hex")}`;
    const action = itemAction(item);
    const run: FixRun = {
      id,
      itemKey: itemKey(item),
      project: item.project,
      action,
      branch: "",
      status: "preparing",
      startedAt: new Date().toISOString(),
      steps: [],
      files: [],
    };
    await this.save(run);
    this.prepareAndRun(run, item, expandHome(projectPath)).catch((error: unknown) => {
      this.update(id, { status: "failed", endedAt: new Date().toISOString(), error: (error as Error).message });
    });
    return run;
  }

  private async prepareAndRun(run: FixRun, item: InboxItem, projectPath: string): Promise<void> {
    const repo = (await git(["rev-parse", "--show-toplevel"], projectPath)).trim();
    const base = await defaultBranch(repo);
    const branches = new Set((await git(["branch", "--format=%(refname:short)"], repo)).split("\n").filter(Boolean));
    const branch = branchName(run.action, branches);
    const worktree = path.join(this.worktreeRoot, run.id);
    await fs.mkdir(this.worktreeRoot, { recursive: true });
    await git(["worktree", "add", "-b", branch, worktree, base], repo);
    this.worktrees.set(run.id, { repo, path: worktree });
    await linkNodeModules(repo, worktree);
    await this.update(run.id, { branch, status: "running" });
    this.log({ level: "info", message: "fix started", id: run.id, project: run.project, branch });

    const child = spawn(
      this.claude,
      [
        "-p",
        "--model",
        FIX_MODEL,
        "--output-format",
        "stream-json",
        "--verbose",
        "--permission-mode",
        "acceptEdits",
        "--strict-mcp-config",
        "--tools",
        AVAILABLE_TOOLS.join(","),
        "--allowedTools",
        ALLOWED_TOOLS.join(","),
        "--disallowedTools",
        DISALLOWED_TOOLS.join(","),
      ],
      { cwd: worktree, stdio: ["pipe", "pipe", "pipe"], detached: true }
    );
    this.child = child;
    child.stdin?.end(prompt(item, worktree, branch));
    const timer = setTimeout(() => {
      this.update(run.id, { error: "Claude took longer than 20 minutes, so tend stopped it." });
      this.kill();
    }, FIX_TIMEOUT_MS);

    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2000);
    });
    // Claude's result event ends the run, but the page must not say "ready" before the files are counted.
    let finishedAs: FixRun["status"] | undefined;
    const lines = createInterface({ input: child.stdout as NodeJS.ReadableStream });
    for await (const line of lines) {
      if (!line.trim()) continue;
      try {
        const event: unknown = JSON.parse(line);
        const current = this.get(run.id);
        const next = applyEvent(current, event, worktree);
        if (current.status === "running" && next.status !== "running") finishedAs = next.status;
        await this.save(finishedAs ? { ...next, status: current.status } : next);
      } catch {
        // A line that is not JSON is Claude Code talking to a terminal; nothing to show.
      }
    }
    const code = await new Promise<number | null>((resolve) => {
      if (child.exitCode !== null) resolve(child.exitCode);
      else child.on("close", resolve);
    });
    clearTimeout(timer);
    this.child = undefined;

    const files = await this.changedFiles(run.id).catch(() => []);
    const after = this.get(run.id);
    if (after.status === "running" && finishedAs && !after.error) {
      await this.update(run.id, { status: finishedAs, files });
    } else if (after.status === "running") {
      await this.update(run.id, {
        status: after.error ? "stopped" : "failed",
        endedAt: new Date().toISOString(),
        error: after.error ?? (stderr.trim() || `Claude Code stopped (exit ${code ?? "signal"}).`),
        files,
      });
    } else {
      await this.update(run.id, { files });
    }
    this.log({ level: "info", message: "fix finished", id: run.id, status: this.get(run.id).status });
  }

  private kill(): void {
    if (this.child?.pid) {
      try {
        // The whole group: Claude Code and the checks it started.
        process.kill(-this.child.pid, "SIGTERM");
      } catch {
        this.child.kill("SIGTERM");
      }
    }
  }

  async stop(id: string): Promise<FixRun> {
    const run = this.get(id);
    if (run.status !== "running" && run.status !== "preparing") return run;
    await this.update(id, { error: "You stopped it." });
    this.kill();
    return this.get(id);
  }

  private worktreeOf(id: string): { repo: string; path: string } {
    const worktree = this.worktrees.get(id);
    if (!worktree) throw new NotFoundError("This fix has no worktree any more.");
    return worktree;
  }

  /** Everything Claude changed, new files included, against the branch it started from. */
  async diff(id: string): Promise<string> {
    const { path: worktree } = this.worktreeOf(id);
    await git(["add", "-A"], worktree);
    return git(["diff", "--cached", "--no-color"], worktree);
  }

  private async changedFiles(id: string): Promise<FixFile[]> {
    const { path: worktree } = this.worktreeOf(id);
    await git(["add", "-A"], worktree);
    const numstat = await git(["diff", "--cached", "--numstat"], worktree);
    return numstat
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [added = "0", removed = "0", ...rest] = line.split("\t");
        return { path: rest.join("\t"), added: Number(added) || 0, removed: Number(removed) || 0 };
      });
  }

  /** Commits the change on its branch and removes the worktree. Pushing stays yours. */
  async keep(id: string): Promise<FixRun> {
    const run = this.get(id);
    if (run.status !== "ready") throw new ConflictError("Only a finished fix can be kept.");
    if (run.files.length === 0) throw new ConflictError("Claude changed nothing, so there is nothing to keep.");
    const { repo, path: worktree } = this.worktreeOf(id);
    await git(["add", "-A"], worktree);
    await git(["commit", "--quiet", "-m", commitSubject(run)], worktree);
    await git(["worktree", "remove", worktree], repo);
    this.worktrees.delete(id);
    return this.update(id, { status: "kept" });
  }

  /** Removes the worktree and the branch, as if the fix never happened. */
  async discard(id: string): Promise<FixRun> {
    const run = this.get(id);
    if (run.status === "running" || run.status === "preparing")
      throw new ConflictError("Stop the fix before throwing it away.");
    const worktree = this.worktrees.get(id);
    if (worktree) {
      await git(["worktree", "remove", "--force", worktree.path], worktree.repo).catch(() => undefined);
      if (run.branch && run.status !== "kept")
        await git(["branch", "-D", run.branch], worktree.repo).catch(() => undefined);
      this.worktrees.delete(id);
    }
    return this.update(id, { status: "discarded" });
  }

  private async update(id: string, changes: Partial<FixRun>): Promise<FixRun> {
    const next = { ...this.get(id), ...changes };
    await this.save(next);
    return next;
  }

  /** Every change is written, one write at a time, so the page and a restart see the same run. */
  private async save(run: FixRun): Promise<void> {
    this.runs.set(run.id, run);
    const dir = path.join(this.dataDir, RUNS_DIR);
    const worktree = this.worktrees.get(run.id);
    const body = `${JSON.stringify({ ...run, ...(worktree ? { worktree } : {}) }, null, 2)}\n`;
    const write = this.writes.then(async () => {
      await fs.mkdir(dir, { recursive: true });
      const file = path.join(dir, `${run.id}.json`);
      const temp = `${file}.tmp`;
      await fs.writeFile(temp, body, "utf8");
      await fs.rename(temp, file);
    });
    this.writes = write.catch(() => undefined);
    try {
      await write;
    } catch (error) {
      throw new StorageError(`A fix could not be saved: ${(error as Error).message}`);
    }
  }
}
