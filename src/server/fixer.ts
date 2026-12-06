import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { isOpenFix, isWorkingFix, MAX_WORKING_FIXES } from "../shared/fix-state.js";
import { itemAction, itemEvidence, itemKey, itemWhy } from "../shared/item.js";
import type { FixFile, FixReview, FixRun, FixStep, FixSummary, InboxItem } from "../shared/types.js";
import { ConflictError, EditorError, NotFoundError, PublishError, StorageError } from "./errors.js";
import { applyEvent, applyReviewEvent, branchName, commitSubject } from "./fix-events.js";
import { FALLBACK_PICK, pickModel } from "./model-pick.js";
import {
  mergeMethod,
  PULL_REQUEST_FIELDS,
  parsePullRequestState,
  pullRequestBody,
  pullRequestNumber,
  repoOf,
} from "./pull-request.js";

const CLAUDE = process.env.TEND_CLAUDE ?? "claude";
/** The second look catches what the fixer missed, whichever model fixed it, so it gets the strongest by default. */
const REVIEW_MODEL = process.env.TEND_REVIEW_MODEL ?? "opus";
/** A command that opens a folder in your editor. */
const EDITOR = process.env.TEND_EDITOR ?? "code";
const GH = process.env.TEND_GH ?? "gh";
const PUBLISH_TIMEOUT_MS = 2 * 60 * 1000;
const FIX_TIMEOUT_MS = 20 * 60 * 1000;
const REVIEW_TIMEOUT_MS = 10 * 60 * 1000;
/** The diff goes into the second look's prompt up to this size; it can read the rest itself. */
const REVIEW_DIFF_CHARS = 60_000;
const GIT_TIMEOUT_MS = 60 * 1000;
const NODE_MODULES_DEPTH = 4;
const NODE_MODULES = "node_modules";
const SKIPPED_DIRS = new Set([".git", NODE_MODULES, "dist", "build", ".next", ".venv"]);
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

/**
 * Reading, changing and running the project's own checks. Nothing that commits, pushes, installs or deletes.
 * A dependency fix may audit and update package.json and the lockfile, never node_modules: the worktree's is a link
 * to the user's own checkout. Anything not listed is refused, so a plain npm install or npm ci never runs.
 */
export const ALLOWED_TOOLS = [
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
  "Bash(npm audit:*)",
  "Bash(npm ls:*)",
  "Bash(npm view:*)",
  "Bash(npm explain:*)",
  "Bash(npm outdated:*)",
  "Bash(npm install --package-lock-only:*)",
];
/** Refused even when an allowed rule would match. A rule here beats any allowed rule, so none may cover one. */
export const DISALLOWED_TOOLS = [
  "Bash(git push:*)",
  "Bash(git commit:*)",
  "Bash(git checkout:*)",
  "Bash(git switch:*)",
  "Bash(git reset:*)",
  "Bash(git branch:*)",
  "Bash(git worktree:*)",
  "Bash(rm:*)",
  "Bash(npm audit fix:*)",
  "Bash(npm ci:*)",
  "Bash(npm publish:*)",
  "Bash(curl:*)",
];

/** The second look reads and looks things up; it never changes a file. */
const REVIEW_TOOLS = ["Read", "Glob", "Grep", "Bash", "WebSearch", "WebFetch"];
const REVIEW_ALLOWED_TOOLS = [
  "Read",
  "Glob",
  "Grep",
  "WebSearch",
  "WebFetch",
  "Bash(git diff:*)",
  "Bash(git show:*)",
  "Bash(git log:*)",
  "Bash(git status:*)",
];

/** How every fix round ends, so the page can show each finding, check and question on its own line. */
const CLOSING_RULES = [
  "End your answer with these lines, in this order:",
  'CHOSE: <the way you picked, in a few words, like "claude-sonnet-5-5"> | <why, in one plain sentence>',
  "ALTERNATIVE: <another way you weighed> | <why you did not pick it, or when it would be the better choice>",
  "  (one ALTERNATIVE line for each, at most 3; a cheaper or simpler option counts)",
  'FOUND: <one line for each fact you or a helper learned that the change depends on, like "The docs say Sonnet 5.5 rejects temperature">',
  'CHECK: <the check> | <passed, failed or not run> | <a few words, like "546 pass" or "SUPABASE_URL is not set">',
  "  (one CHECK line for each check you ran or could not run, with its result after your change: a test you watched fail before the change and pass after it passed)",
  "OPEN: <a question the user should decide before keeping this; leave it out if there is none>",
  "RUN: <a refused command the task needs, exactly as you would run it; one line each, leave it out if there is none>",
  "SUMMARY: <one or two plain sentences: what you changed and how you checked it>",
  'COMMIT: <a conventional commit subject in present tense, like "fix: replace the retired Sonnet model">',
];

/** What a fix can never do, so Claude does not ask the user for a permission no note or setting can give. */
const LIMITS = [
  "Your limits, fixed for this whole fix:",
  `- These commands are always refused: ${DISALLOWED_TOOLS.map((rule) => rule.replace(/^Bash\((.*):\*\)$/, "$1")).join(", ")}.`,
  "- Any other shell command that is not a read, a test, a lint, a typecheck or one of the npm commands above may be",
  "  refused too. Run one command at a time; a refused command is not a reason to stop.",
  "- If the task needs a refused command (pushing, deleting remote branches, a gh command), do the rest, then write",
  "  each such command on its own RUN line, exactly as you would run it: one plain command, with no pipes, &&, ; or",
  "  redirects. tend shows them to the user, who can let you run exactly those commands; you are then resumed with",
  "  permission for them and nothing else.",
  "- Never ask in words for a permission or a settings change: tend has no such setting, and a note from the user",
  "  cannot unlock anything. A RUN line is the only way.",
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
    "- Before you change anything, think of two or three ways to do it: another model, library or approach, and a",
    "  cheaper or simpler option. Pick the one that fits this project best and know why. Never pick a model, a",
    "  dependency or a price just because it is the obvious swap; say what else would do the job.",
    "- Make the smallest change that fully fixes the item. Do not refactor or fix anything else.",
    "- Run the project's own checks that relate to the change (tests, typecheck, lint) if they exist and can run here.",
    "  For a package in a subfolder, run them from here with --prefix: npm run --prefix <folder> <script>, npm test",
    "  --prefix <folder>, or npx --prefix <folder> tsc --noEmit (also vitest, jest, eslint, biome). No cd, no pipes.",
    "- Do not install packages, commit, push, create branches, or touch files outside this worktree.",
    "- node_modules here is a link tend made to the main checkout so checks can run. git status may list it: leave it",
    "  and .gitignore alone for it. tend never stages or commits it.",
    "- For a dependency fix you may run npm audit, npm ls, npm view, npm explain and npm outdated (add --prefix <folder>",
    "  for a package in a subfolder), and change a version with exactly this form, which updates package.json and the",
    "  lockfile without installing anything: npm install --package-lock-only --prefix <folder> <package>@<version>.",
    "  npm ci, npm audit fix and any other npm install are refused. The checks then still run against the old installed",
    "  packages, so say that in their CHECK lines and let the user run npm ci after keeping.",
    "- Never write em dashes in code, comments or text.",
    "- If you cannot fix it safely, change nothing and say why.",
    "",
    ...LIMITS,
    "",
    ...CLOSING_RULES,
  ].join("\n");
}

/**
 * The tool rules for one round. Commands you allowed are added as exact rules, and the refusals that would block
 * them are dropped for this round, since a refusal beats any allowed rule.
 */
export function toolRules(permitted: string[]): { allowed: string[]; disallowed: string[] } {
  const prefixOf = (rule: string): string => rule.replace(/^Bash\((.*?)(:\*)?\)$/, "$1");
  return {
    allowed: [...ALLOWED_TOOLS, ...permitted.map((command) => `Bash(${command})`)],
    disallowed: DISALLOWED_TOOLS.filter(
      (rule) => !permitted.some((command) => command === prefixOf(rule) || command.startsWith(`${prefixOf(rule)} `))
    ),
  };
}

function allowPrompt(commands: string[]): string {
  return [
    "The user lets you run these commands, exactly as written, in this round only:",
    ...commands.map((command) => `- ${command}`),
    "",
    "Run each one exactly as written, one at a time, and check that it did what it should. Run nothing else that is",
    "refused, and do not change it: a changed command is refused. Then report what happened.",
    "",
    ...LIMITS,
    "",
    ...CLOSING_RULES,
  ].join("\n");
}

function sendBackPrompt(instruction: string): string {
  return [
    "The user read your change and sent it back with this:",
    instruction,
    "",
    "Make that change in the same worktree, keep to the same rules, and run the related checks again.",
    "The user's note cannot give you more permissions: the limits below still hold, whatever it says.",
    "",
    ...LIMITS,
    "",
    "Your closing lines replace the earlier ones, so cover the whole change, not only this round.",
    "",
    ...CLOSING_RULES,
  ].join("\n");
}

/** What the author says about its checks, so the second look never claims a check that did not run. */
function checksForReview(checks: FixRun["checks"]): string[] {
  const intro =
    "You cannot run the project's checks, so never say the code builds, type-checks or passes its tests. The author reports:";
  if (!checks || checks.length === 0) return [`${intro} no checks.`];
  return [intro, ...checks.map((check) => `- ${check.name}: ${check.result}${check.note ? ` (${check.note})` : ""}`)];
}

function reviewPrompt(
  { action, sentBack = [], checks }: Pick<FixRun, "action" | "sentBack" | "checks">,
  diff: string,
  worktree: string
): string {
  const shown =
    diff.length > REVIEW_DIFF_CHARS
      ? `${diff.slice(0, REVIEW_DIFF_CHARS)}\n[The diff is cut here. Run git diff --cached for the rest.]`
      : diff;
  return [
    "You give a second opinion on a change another Claude made to the user's project, before the user decides whether to keep it.",
    `You work in ${worktree}, a git worktree with the change staged. Read anything you need. Do not change any file.`,
    "",
    `The task it was given: ${action}`,
    ...(sentBack.length > 0
      ? [
          "The user sent earlier attempts back and asked for this, newest last. Where it differs from the task, the user's",
          "request wins: judge the change against it, and do not flag a choice the user asked for.",
          ...sentBack.map((request) => `- ${request}`),
        ]
      : []),
    "",
    ...checksForReview(checks),
    "When a check failed or did not run and that matters for keeping the change, say so.",
    "The author can only read, edit, look things up, run the project's checks and lint, npm audit, npm ls, npm view,",
    "npm explain, npm outdated and npm install --package-lock-only. It cannot install packages (npm ci, npm install),",
    "run any other command or ask anyone for approval. Never ask it to in SEND_BACK; when something can only be",
    "checked by installing or running another command, say so in a CONCERN for the user instead.",
    "",
    "The change:",
    "```diff",
    shown,
    "```",
    "",
    "Look for real problems the change adds or leaves behind: wrong behaviour, an API used the wrong way, a case that",
    "now breaks, a limit that no longer fits, a check that could not have caught the problem. When a claim about a",
    "library or an API matters, check it against its documentation. Ignore style and anything outside the task.",
    "Never write em dashes.",
    "Also ask whether a simpler or cheaper way would do the job, like a smaller model, an existing helper or fewer",
    "changes, and say when it would be the better choice.",
    "",
    "End your answer with these lines:",
    "LOOKS: <one plain sentence: would you keep it as it is, and why>",
    "CONCERN: <one line for each real problem, most important first, at most 3; leave these out if there are none>",
    "ALTERNATIVE: <a simpler or cheaper way> | <why, and when it would be better>  (leave it out if there is none)",
    "SEND_BACK: <if a concern should be fixed before keeping, what you would tell the author, in one or two sentences>",
  ].join("\n");
}

/** Runs a command with optional input on stdin; the error carries the command's own words. */
async function runCommand(command: string, args: string[], cwd: string, input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { cwd, timeout: PUBLISH_TIMEOUT_MS }, (error, stdout, stderr) => {
      if (!error) resolve(stdout);
      else if ((error as NodeJS.ErrnoException).code === "ENOENT") reject(new Error(`${command} is not installed`));
      else reject(new Error(stderr.trim().split("\n")[0] || `${command} ${args[0] ?? ""} stopped without saying why`));
    });
    child.stdin?.end(input ?? "");
  });
}

function numberOf(url: string): { number?: number } {
  const number = pullRequestNumber(url);
  return number === undefined ? {} : { number };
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
      if (entry.name === NODE_MODULES) {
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

/**
 * Stages Claude's change for the diff, the file counts and the commit. The node_modules links tend made are left
 * out: a .gitignore line like "node_modules/" only matches folders, so git would otherwise take a link as a change.
 */
async function stageChange(worktree: string): Promise<void> {
  await git(["add", "-A"], worktree);
  const added = (await git(["diff", "--cached", "--name-only", "--diff-filter=A", "-z"], worktree))
    .split("\0")
    .filter((file) => path.basename(file) === NODE_MODULES);
  const links: string[] = [];
  for (const file of added) {
    const stat = await fs.lstat(path.join(worktree, file)).catch(() => undefined);
    if (stat?.isSymbolicLink()) links.push(file);
  }
  if (links.length > 0) await git(["reset", "--quiet", "--", ...links], worktree);
}

/** Removes the node_modules links tend made, so git sees nothing left over and lets the worktree go. */
async function unlinkNodeModules(worktree: string): Promise<void> {
  const untracked = (await git(["ls-files", "--others", "--exclude-standard", "-z"], worktree))
    .split("\0")
    .filter((file) => path.basename(file) === NODE_MODULES);
  for (const file of untracked) {
    const full = path.join(worktree, file);
    const stat = await fs.lstat(full).catch(() => undefined);
    if (stat?.isSymbolicLink()) await fs.unlink(full);
  }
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

/**
 * Where a fix starts: the default branch as it is on GitHub, fetched first, so a fix for something merged there
 * (a deploy that broke) sees that code even when your checkout is behind. Your own branch when there is no remote.
 */
async function startingPoint(repo: string): Promise<string> {
  const name = await defaultBranch(repo);
  if (name === "HEAD") return name;
  await git(["fetch", "--quiet", "origin", name], repo).catch(() => undefined);
  const remote = `origin/${name}`;
  const fetched = await git(["rev-parse", "--verify", "--quiet", remote], repo).then(
    () => true,
    () => false
  );
  return fetched ? remote : name;
}

/** A run that was going when tend stopped: the fix is interrupted, a second look just did not finish. */
function afterRestart(run: FixRun): FixRun {
  if (run.status === "reviewing") {
    return {
      ...run,
      status: "ready",
      review: { ...(run.review ?? { concerns: [] }), status: "failed", error: "tend stopped during the second look." },
    };
  }
  if (run.status === "running" || run.status === "preparing") {
    return { ...run, status: "interrupted", error: "tend stopped while Claude was working." };
  }
  return run;
}

function expandHome(file: string): string {
  return file.startsWith("~/") ? path.join(os.homedir(), file.slice(2)) : file;
}

export interface FixerOptions {
  /** Where worktrees go: outside every project, so no checkout sees them. */
  worktreeRoot?: string;
  /** The Claude Code command. Tests pass a script that replays events. */
  claude?: string;
  /** The command that opens a folder in your editor. */
  editor?: string;
  /** The GitHub CLI. Tests pass a script that records what it was asked. */
  gh?: string;
  /** How many fixes may work at once. */
  maxWorking?: number;
  log?: (entry: Record<string, unknown>) => void;
}

interface ClaudeRun {
  /** The fix this process belongs to, so stopping one fix never stops another. */
  id: string;
  worktree: string;
  args: string[];
  input: string;
  timeoutMs: number;
  onTimeout: () => Promise<unknown>;
  onEvent: (event: unknown) => Promise<void>;
}

export interface StartFix {
  item: InboxItem;
  projectPath: string;
}

/**
 * Runs a few fixes side by side, one per item: a worktree, a branch and a Claude process per fix,
 * and every event folded into a run the page can follow. Nothing is committed until you keep it.
 */
export class Fixer {
  private readonly runs = new Map<string, FixRun>();
  private readonly worktrees = new Map<string, { repo: string; path: string }>();
  private readonly children = new Map<string, ChildProcess>();
  private readonly maxWorking: number;
  private writes: Promise<unknown> = Promise.resolve();

  private readonly worktreeRoot: string;
  private readonly claude: string;
  private readonly editor: string;
  private readonly gh: string;
  private readonly publishing = new Set<string>();
  private readonly merging = new Set<string>();
  private readonly log: (entry: Record<string, unknown>) => void;

  constructor(
    private readonly dataDir: string,
    options: FixerOptions = {}
  ) {
    this.worktreeRoot =
      options.worktreeRoot ?? process.env.TEND_WORKTREES ?? path.join(os.homedir(), ".local/share/tend/worktrees");
    this.claude = options.claude ?? CLAUDE;
    this.editor = options.editor ?? EDITOR;
    this.gh = options.gh ?? GH;
    this.maxWorking = options.maxWorking ?? MAX_WORKING_FIXES;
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
        this.runs.set(run.id, afterRestart(run));
      } catch {
        this.log({ level: "warn", message: "skipped an unreadable fix run", file: name });
      }
    }
  }

  get isRunning(): boolean {
    return this.workingCount > 0;
  }

  private get workingCount(): number {
    return [...this.runs.values()].filter((run) => isWorkingFix(run)).length;
  }

  private ensureRoom(): void {
    if (this.workingCount >= this.maxWorking) {
      throw new ConflictError(
        `Claude is already working on ${this.workingCount} fixes. Wait for one to finish or stop one first.`
      );
    }
  }

  /** Every fix, newest first, without its step log: enough for the list on the Fix page. */
  list(): FixSummary[] {
    return [...this.runs.values()]
      .sort((first, second) => second.startedAt.localeCompare(first.startedAt))
      .map(({ steps, plan, helpers, found, ...summary }) => summary);
  }

  get(id: string): FixRun {
    const run = this.runs.get(id);
    if (!run) throw new NotFoundError("That fix does not exist.");
    return run;
  }

  async start({ item, projectPath }: StartFix): Promise<FixRun> {
    const key = itemKey(item);
    if ([...this.runs.values()].some((other) => other.itemKey === key && isOpenFix(other))) {
      throw new ConflictError("This item already has a fix. Open it from the Fix page.");
    }
    this.ensureRoom();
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
    const [base, modelPick] = await Promise.all([startingPoint(repo), pickModel(this.claude, item, repo)]);
    await this.update(run.id, { modelPick });
    const branches = new Set((await git(["branch", "--format=%(refname:short)"], repo)).split("\n").filter(Boolean));
    const branch = branchName(run.action, branches);
    const worktree = path.join(this.worktreeRoot, run.id);
    await fs.mkdir(this.worktreeRoot, { recursive: true });
    await git(["worktree", "add", "--no-track", "-b", branch, worktree, base], repo);
    this.worktrees.set(run.id, { repo, path: worktree });
    await linkNodeModules(repo, worktree);
    await this.update(run.id, { branch, status: "running" });
    this.log({
      level: "info",
      message: "fix started",
      id: run.id,
      project: run.project,
      branch,
      model: modelPick.model,
    });
    await this.fixRound(run.id, worktree, [], prompt(item, worktree, branch));
  }

  /** Claude Code headless in the worktree, each event handed on as it comes. Resolves when it exits. */
  private async runClaude({ id, worktree, args, input, timeoutMs, onTimeout, onEvent }: ClaudeRun): Promise<{
    code: number | null;
    stderr: string;
  }> {
    const child = spawn(this.claude, ["-p", "--output-format", "stream-json", "--verbose", ...args], {
      cwd: worktree,
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
    });
    this.children.set(id, child);
    let stderr = "";
    child.on("error", (error) => {
      stderr = `tend could not start Claude Code: ${error.message}`;
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2000);
    });
    child.stdin?.end(input);
    const timer = setTimeout(() => {
      onTimeout().finally(() => this.kill(id));
    }, timeoutMs);

    const lines = createInterface({ input: child.stdout as NodeJS.ReadableStream });
    for await (const line of lines) {
      if (!line.trim()) continue;
      let event: unknown;
      try {
        event = JSON.parse(line);
      } catch {
        // A line that is not JSON is Claude Code talking to a terminal; nothing to show.
        continue;
      }
      await onEvent(event).catch((error: unknown) =>
        this.log({ level: "warn", message: "a fix event was not saved", error: String(error) })
      );
    }
    const code = await new Promise<number | null>((resolve) => {
      if (child.exitCode !== null) resolve(child.exitCode);
      else child.on("close", resolve);
    });
    clearTimeout(timer);
    this.children.delete(id);
    return { code, stderr };
  }

  /** One round of fixing, the first or one you sent back, then the second look if anything changed. */
  private async fixRound(
    id: string,
    worktree: string,
    extraArgs: string[],
    input: string,
    permitted: string[] = []
  ): Promise<void> {
    const { allowed, disallowed } = toolRules(permitted);
    // Claude's result event ends the round, but the page must not move on before the files are counted.
    let finishedAs: FixRun["status"] | undefined;
    const { code, stderr } = await this.runClaude({
      id,
      worktree,
      args: [
        ...extraArgs,
        "--model",
        this.get(id).modelPick?.model ?? FALLBACK_PICK.model,
        "--permission-mode",
        "acceptEdits",
        "--strict-mcp-config",
        "--tools",
        AVAILABLE_TOOLS.join(","),
        "--allowedTools",
        allowed.join(","),
        "--disallowedTools",
        disallowed.join(","),
      ],
      input,
      timeoutMs: FIX_TIMEOUT_MS,
      onTimeout: () => this.update(id, { error: "Claude took longer than 20 minutes, so tend stopped it." }),
      onEvent: async (event) => {
        const current = this.get(id);
        const next = applyEvent(current, event, worktree);
        if (current.status === "running" && next.status !== "running") finishedAs = next.status;
        await this.save(finishedAs ? { ...next, status: current.status } : next);
      },
    });

    const files = await this.changedFiles(id).catch(() => []);
    const after = this.get(id);
    if (after.status === "running" && finishedAs === "ready" && !after.error && files.length > 0) {
      await this.update(id, { status: "reviewing", files, review: { status: "running", concerns: [] } });
      await this.secondLook(id, worktree);
    } else if (after.status === "running" && finishedAs && !after.error) {
      await this.update(id, { status: finishedAs, files });
    } else if (after.status === "running") {
      await this.update(id, {
        status: after.error ? "stopped" : "failed",
        endedAt: new Date().toISOString(),
        error: after.error ?? (stderr.trim() || `Claude Code stopped (exit ${code ?? "signal"}).`),
        files,
      });
    } else {
      await this.update(id, { files });
    }
    this.log({ level: "info", message: "fix finished", id, status: this.get(id).status });
  }

  /** A separate Claude reads only the diff, not the fixer's reasoning, so it is not talked into agreeing. */
  private async secondLook(id: string, worktree: string): Promise<void> {
    const diff = await this.diff(id).catch(() => "");
    const { code, stderr } = await this.runClaude({
      id,
      worktree,
      args: [
        "--model",
        REVIEW_MODEL,
        "--strict-mcp-config",
        "--tools",
        REVIEW_TOOLS.join(","),
        "--allowedTools",
        REVIEW_ALLOWED_TOOLS.join(","),
        "--disallowedTools",
        DISALLOWED_TOOLS.join(","),
      ],
      input: reviewPrompt(this.get(id), diff, worktree),
      timeoutMs: REVIEW_TIMEOUT_MS,
      onTimeout: () =>
        this.updateReview(id, { error: "The second look took longer than 10 minutes, so tend stopped it." }),
      onEvent: async (event) => {
        await this.update(id, { review: applyReviewEvent(this.reviewOf(id), event) });
      },
    });
    const review = this.reviewOf(id);
    if (review.status !== "done") {
      await this.updateReview(id, {
        status: "failed",
        error: review.error ?? (stderr.trim() || `The second look stopped (exit ${code ?? "signal"}).`),
      });
    }
    await this.update(id, { status: "ready" });
  }

  private reviewOf(id: string): FixReview {
    return this.get(id).review ?? { status: "running", concerns: [] };
  }

  private async updateReview(id: string, changes: Partial<FixReview>): Promise<FixRun> {
    return this.update(id, { review: { ...this.reviewOf(id), ...changes } });
  }

  /** Back to the same Claude session in the same worktree, with what you want changed. */
  async sendBack(id: string, instruction: string): Promise<FixRun> {
    const run = this.get(id);
    if (isWorkingFix(run)) throw new ConflictError("Claude is already working on this fix.");
    this.ensureRoom();
    if (run.status !== "ready") throw new ConflictError("Only a finished fix can be sent back.");
    if (!run.sessionId) {
      throw new ConflictError("This fix has no Claude session to go back to. Throw it away and start again.");
    }
    return this.resume(run, {
      note: { id: `sent-back-${run.steps.length}`, label: `You sent it back: ${instruction}` },
      changes: { sentBack: [...(run.sentBack ?? []), instruction] },
      input: sendBackPrompt(instruction),
    });
  }

  /**
   * Lets Claude run the refused commands it asked for in its RUN lines, exactly as written and for one round only.
   * The commands come from the run itself, never from the request, so nothing else can be slipped in.
   */
  async allow(id: string): Promise<FixRun> {
    const run = this.get(id);
    if (isWorkingFix(run)) throw new ConflictError("Claude is already working on this fix.");
    this.ensureRoom();
    if (run.status !== "ready") throw new ConflictError("Only a finished fix can run more commands.");
    const commands = run.requests ?? [];
    if (commands.length === 0) throw new ConflictError("Claude did not ask to run any command.");
    if (!run.sessionId) {
      throw new ConflictError("This fix has no Claude session to go back to. Throw it away and start again.");
    }
    return this.resume(run, {
      note: { id: `allowed-${run.steps.length}`, label: `You let Claude run: ${commands.join("; ")}` },
      changes: { allowed: [...(run.allowed ?? []), ...commands] },
      input: allowPrompt(commands),
      permitted: commands,
    });
  }

  /** Another round in the same Claude session and worktree: after a send-back, or with commands you allowed. */
  private async resume(
    run: FixRun,
    round: { note: Pick<FixStep, "id" | "label">; changes: Partial<FixRun>; input: string; permitted?: string[] }
  ): Promise<FixRun> {
    const { id } = run;
    if (!run.sessionId) throw new ConflictError("This fix has no Claude session to go back to.");
    const { path: worktree } = this.worktreeOf(id);
    const note: FixStep = { ...round.note, at: new Date().toISOString(), kind: "note", status: "ok" };
    const { summary, choice, alternatives, found, checks, questions, requests, review, endedAt, error, ...kept } = run;
    const next: FixRun = { ...kept, ...round.changes, status: "running", steps: [...run.steps, note] };
    await this.save(next);
    this.log({ level: "info", message: round.permitted ? "fix allowed to run commands" : "fix sent back", id });
    this.fixRound(id, worktree, ["--resume", run.sessionId], round.input, round.permitted).catch((failure: unknown) => {
      this.update(id, { status: "failed", endedAt: new Date().toISOString(), error: (failure as Error).message });
    });
    return next;
  }

  /** Opens the worktree in your editor, so you read the change with your own tools. */
  async openInEditor(id: string): Promise<void> {
    const { path: worktree } = this.worktreeOf(id);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(this.editor, [worktree], { detached: true, stdio: "ignore" });
      child.once("error", () =>
        reject(
          new EditorError(
            `tend could not start "${this.editor}". Set TEND_EDITOR to the command that opens a folder in your editor.`
          )
        )
      );
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
  }

  private kill(id: string): void {
    const child = this.children.get(id);
    if (child?.pid) {
      try {
        // The whole group: Claude Code and the checks it started.
        process.kill(-child.pid, "SIGTERM");
      } catch {
        child.kill("SIGTERM");
      }
    }
  }

  async stop(id: string): Promise<FixRun> {
    const run = this.get(id);
    if (run.status === "reviewing") {
      await this.updateReview(id, { error: "You skipped the second look." });
      this.kill(id);
      return this.get(id);
    }
    if (run.status !== "running" && run.status !== "preparing") return run;
    await this.update(id, { error: "You stopped it." });
    this.kill(id);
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
    await stageChange(worktree);
    return git(["diff", "--cached", "--no-color"], worktree);
  }

  private async changedFiles(id: string): Promise<FixFile[]> {
    const { path: worktree } = this.worktreeOf(id);
    await stageChange(worktree);
    const numstat = await git(["diff", "--cached", "--numstat"], worktree);
    return numstat
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [added = "0", removed = "0", ...rest] = line.split("\t");
        return { path: rest.join("\t"), added: Number(added) || 0, removed: Number(removed) || 0 };
      });
  }

  /**
   * Commits the change on its branch and removes the worktree. Pushing stays yours.
   * The files are counted again first: edits you made in your editor are part of what you keep.
   */
  async keep(id: string): Promise<FixRun> {
    const run = this.get(id);
    if (run.status !== "ready") throw new ConflictError("Only a finished fix can be kept.");
    const { repo, path: worktree } = this.worktreeOf(id);
    const files = await this.changedFiles(id);
    if (files.length === 0) throw new ConflictError("Nothing changed, so there is nothing to keep.");
    await git(["commit", "--quiet", "-m", commitSubject(run)], worktree);
    await unlinkNodeModules(worktree);
    await git(["worktree", "remove", worktree], repo);
    this.worktrees.delete(id);
    return this.update(id, { status: "kept", files });
  }

  /** Pushes a kept branch and opens its pull request, or finds the one already open. */
  async publish(id: string, projectPath: string): Promise<FixRun> {
    const run = this.get(id);
    if (run.pullRequest) return run;
    if (run.status !== "kept") throw new ConflictError("Keep Claude's change before you push it.");
    if (this.publishing.has(id)) throw new ConflictError("tend is already pushing this fix.");
    this.publishing.add(id);
    try {
      const repo = (await git(["rev-parse", "--show-toplevel"], expandHome(projectPath))).trim();
      const hasBranch = await git(["rev-parse", "--verify", "--quiet", run.branch], repo).then(
        () => true,
        () => false
      );
      if (!hasBranch) throw new ConflictError(`The branch ${run.branch} is not in ${projectPath} any more.`);
      await runCommand("git", ["push", "--set-upstream", "origin", run.branch], repo).catch((error: Error) => {
        throw new PublishError(`git push did not work: ${error.message}`);
      });
      const url = await this.pullRequestUrl(run, repo);
      this.log({ level: "info", message: "pull request opened", id, project: run.project, url });
      const opened = await this.update(id, { pullRequest: { url, ...numberOf(url), state: "open" } });
      return await this.readPullRequest(opened);
    } finally {
      this.publishing.delete(id);
    }
  }

  /**
   * Asks GitHub about every pull request tend opened that is not settled yet.
   * Returns the merged ones whose item is not marked done yet, so a failed write is tried again next time.
   */
  async mergedPullRequests(): Promise<FixRun[]> {
    const merged: FixRun[] = [];
    for (const run of [...this.runs.values()]) {
      const pullRequest = run.pullRequest;
      if (!pullRequest || pullRequest.itemDone || pullRequest.state === "closed") continue;
      if (pullRequest.state === "merged") {
        merged.push(run);
        continue;
      }
      const next = await this.readPullRequest(run);
      if (next.pullRequest?.state === "merged") merged.push(next);
    }
    return merged;
  }

  /** Asks GitHub again about one fix's pull request, so the page shows whether it can be merged now. */
  async refreshPullRequest(id: string): Promise<FixRun> {
    const run = this.get(id);
    if (!run.pullRequest || run.pullRequest.state === "merged" || run.pullRequest.state === "closed") return run;
    return this.readPullRequest(run);
  }

  /** Merges the pull request on GitHub with the method the repo allows, and deletes its branch there. */
  async merge(id: string): Promise<FixRun> {
    const pullRequest = this.get(id).pullRequest;
    if (!pullRequest) throw new ConflictError("Open a pull request before you merge it.");
    if (pullRequest.state === "merged") return this.get(id);
    if (pullRequest.state === "closed") throw new ConflictError("That pull request was closed on GitHub.");
    if (this.merging.has(id)) throw new ConflictError("tend is already merging this pull request.");
    this.merging.add(id);
    try {
      const repo = repoOf(pullRequest.url);
      const settings = repo
        ? await runCommand(
            this.gh,
            ["repo", "view", repo, "--json", "squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed"],
            os.homedir()
          ).catch(() => "")
        : "";
      const method = mergeMethod(settings);
      await runCommand(this.gh, ["pr", "merge", pullRequest.url, `--${method}`, "--delete-branch"], os.homedir()).catch(
        (error: Error) => {
          throw new PublishError(`GitHub did not merge it: ${error.message}`);
        }
      );
      this.log({ level: "info", message: "pull request merged", id, url: pullRequest.url, method });
      const after = await this.readPullRequest(this.get(id));
      const latest = after.pullRequest ?? pullRequest;
      return latest.state === "merged" ? after : this.update(id, { pullRequest: { ...latest, state: "merged" } });
    } finally {
      this.merging.delete(id);
    }
  }

  private async readPullRequest(run: FixRun): Promise<FixRun> {
    const pullRequest = run.pullRequest;
    if (!pullRequest) return run;
    const output = await runCommand(
      this.gh,
      ["pr", "view", pullRequest.url, "--json", PULL_REQUEST_FIELDS],
      os.homedir()
    ).catch((error: Error) => {
      this.log({ level: "warn", message: "could not read a pull request", id: run.id, error: error.message });
      return "";
    });
    const latest = parsePullRequestState(output);
    return latest ? this.update(run.id, { pullRequest: { ...pullRequest, ...latest } }) : run;
  }

  /** Remembers that the item of a merged fix is marked done, so it is not done twice. */
  async markItemDone(id: string): Promise<FixRun> {
    const run = this.get(id);
    if (!run.pullRequest) return run;
    return this.update(id, { pullRequest: { ...run.pullRequest, itemDone: true } });
  }

  private async pullRequestUrl(run: FixRun, repo: string): Promise<string> {
    const existing = await runCommand(this.gh, ["pr", "view", run.branch, "--json", "url", "--jq", ".url"], repo)
      .then((output) => output.trim())
      .catch(() => "");
    if (existing) return existing;
    const base = await defaultBranch(repo);
    const args = ["pr", "create", "--head", run.branch, "--title", commitSubject(run), "--body-file", "-"];
    const output = await runCommand(
      this.gh,
      base === "HEAD" ? args : [...args, "--base", base],
      repo,
      pullRequestBody(run)
    ).catch((error: Error) => {
      throw new PublishError(
        error.message.includes("not installed")
          ? "tend could not run gh. Install the GitHub CLI and run gh auth login, then try again."
          : `The branch is pushed, but gh could not open the pull request: ${error.message}`
      );
    });
    const url = output.trim().split("\n").pop() ?? "";
    if (!url.startsWith("http")) throw new PublishError("gh opened the pull request but did not say where.");
    return url;
  }

  /** Removes the worktree and the branch, as if the fix never happened. */
  async discard(id: string): Promise<FixRun> {
    const run = this.get(id);
    if (isWorkingFix(run)) throw new ConflictError("Stop the fix before throwing it away.");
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
