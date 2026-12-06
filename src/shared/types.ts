import { z } from "zod";

export const PROJECT_STATUSES = ["active", "paused", "archived"] as const;
export const SEVERITIES = ["high", "medium", "low"] as const;
/** The models a fix can run on, smallest first: Claude Code's aliases for the latest of each. */
export const FIX_MODELS = ["haiku", "sonnet", "opus"] as const;

export const projectSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]{1,60}$/),
  name: z.string().min(1),
  path: z.string().min(1),
  status: z.enum(PROJECT_STATUSES).catch("active"),
  note: z.string().optional(),
});

/** A calendar day, YYYY-MM-DD. */
export const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const day = z.string().regex(dayPattern);

export const todoSchema = z.object({
  id: z.string(),
  project: z.string(),
  text: z.string(),
  done: z.boolean().catch(false),
  createdAt: z.string(),
  doneAt: z.string().optional(),
  fromFinding: z.string().optional(),
  /** The day it must be done by, if it has one. */
  due: day.optional().catch(undefined),
  /** How it got done, when tend closed it: "Merged: fix: replace the retired Sonnet (#12)". */
  doneNote: z.string().optional(),
});

/** data/projects.json: yours. Only the server writes it, never the review. */
export const projectsFileSchema = z.object({
  projects: z.array(projectSchema).catch([]),
  todos: z.array(todoSchema).catch([]),
  dismissed: z.array(z.string()).catch([]),
});

export const findingSchema = z.object({
  id: z.string(),
  project: z.string(),
  severity: z.enum(SEVERITIES),
  kind: z.string().catch("other"),
  title: z.string(),
  detail: z.string().catch(""),
  evidence: z.string().catch(""),
  suggestedTodo: z.string().nullable().catch(null),
  todoId: z.string().nullable().catch(null),
  firstSeenAt: z.string().catch(""),
  /** When it breaks or broke: a shutdown, an end of life. Missing when the review found no date. */
  dueDate: day.nullable().catch(null),
  /** The model whoever found it thinks the fix needs, from Haiku for a mechanical change to Opus for an unknown cause. */
  fixModel: z.enum(FIX_MODELS).optional().catch(undefined),
  /** Why that model, in one sentence. */
  fixModelWhy: z.string().optional().catch(undefined),
});

/** data/review.json: written by scripts/review.py. */
export const reviewFileSchema = z.object({
  ranAt: z.string().optional(),
  summary: z.string().optional(),
  findings: z.array(z.unknown()).catch([]),
});

const outdatedSchema = z.object({
  dir: z.string(),
  name: z.string(),
  current: z.string().nullable().catch(null),
  latest: z.string(),
  major: z.boolean(),
});

const commitSchema = z.object({ date: z.string(), subject: z.string() });

export const factsSchema = z.object({
  checkedAt: z.string(),
  error: z.string().optional(),
  branch: z.string().optional(),
  lastCommit: z.object({ date: z.string(), subject: z.string() }).optional(),
  uncommitted: z.number().optional(),
  github: z
    .object({
      repo: z.string(),
      defaultBranch: z.string().nullable().optional(),
      /** What GitHub shows on the default branch's latest commit: commit statuses (Vercel) and check runs. */
      ci: z
        .object({
          conclusion: z.string(),
          workflowName: z.string(),
          url: z.string(),
          at: z.string(),
          sha: z.string(),
          subject: z.string(),
          failing: z.array(z.string()),
        })
        .partial()
        .optional(),
      openPullRequests: z.number().optional(),
      myPullRequests: z
        .array(z.object({ number: z.number(), title: z.string(), url: z.string(), isDraft: z.boolean() }))
        .optional(),
    })
    .optional(),
  outdated: z.array(outdatedSchema).catch([]),
  vulnerabilities: z
    .object({ critical: z.number(), high: z.number(), moderate: z.number(), low: z.number() })
    .optional(),
  notes: z.array(z.string()).catch([]),
  /** Commits of the last weeks, newest first. Older facts files have plain strings here, which are skipped. */
  recentCommits: z
    .array(z.unknown())
    .catch([])
    .transform((entries) =>
      entries.flatMap((entry) => {
        const commit = commitSchema.safeParse(entry);
        return commit.success ? [commit.data] : [];
      })
    ),
});

/** data/facts.json: written by scripts/review.py. */
export const factsFileSchema = z.object({
  checkedAt: z.string().optional(),
  projects: z.record(z.string(), z.unknown()).catch({}),
});

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export type Severity = (typeof SEVERITIES)[number];
export type FixModel = (typeof FIX_MODELS)[number];
export type Project = z.infer<typeof projectSchema>;
export type Todo = z.infer<typeof todoSchema>;
export type ProjectsFile = z.infer<typeof projectsFileSchema>;
export type Finding = z.infer<typeof findingSchema>;
export type Facts = z.infer<typeof factsSchema>;

/** One line of the inbox: something that needs you, from your todos or from the review. */
interface InboxBase {
  rank: number;
  project: string;
  /** Something outside your control already stopped working, like a retired model. */
  broken: boolean;
  /** The date that matters: a todo's own date, or the date of what it came from. */
  due?: string;
}

export type InboxItem =
  | (InboxBase & { type: "finding"; finding: Finding; todoText?: string })
  /** `source` is the finding a todo was made from, so the todo keeps its urgency and its reasons. */
  | (InboxBase & { type: "todo"; todo: Todo; source?: Finding });

/** What happened while you were away, since your previous visit. */
export interface Away {
  since?: string;
  newFindings: Finding[];
  doneTodos: Todo[];
  /** Projects that got commits, with how many. */
  moved: { project: string; commits: number }[];
}

export type TimelineKind = "commit" | "finding" | "done" | "broken" | "deadline";

/** A mark on the time band: the past since your last visit, today, and dated deadlines ahead. */
export interface TimelineEvent {
  key: string;
  kind: TimelineKind;
  /** ISO time for past events, YYYY-MM-DD for deadlines. */
  at: string;
  project: string;
  label: string;
  /** The inbox item it belongs to, so clicking it opens that item. */
  itemKey?: string;
}

export interface ProjectRow extends Project {
  facts?: Facts;
  openTodos: number;
  findings: number;
  highFindings: number;
}

export interface Board {
  projects: ProjectRow[];
  inbox: InboxItem[];
  done: Todo[];
  away: Away;
  timeline: TimelineEvent[];
  checkedAt?: string;
  reviewedAt?: string;
  summary?: string;
  checking: boolean;
}

export interface ApiError {
  error: { code: string; message: string };
}

export const addTodoBody = z.object({
  project: z.string().regex(/^[a-z0-9-]{1,60}$/),
  text: z.string(),
  due: day.optional(),
});
export const setDoneBody = z.object({ done: z.boolean() });
export const findingBody = z.object({ id: z.string().regex(/^[a-z0-9-]{1,60}\/[a-z0-9:._-]{1,120}$/) });

/** What a step of a fix did, as the page shows it. */
export type FixStepKind = "read" | "search" | "change" | "run" | "lookup" | "note";

export interface FixStep {
  id: string;
  at: string;
  kind: FixStepKind;
  /** "Read src/routes/rag.ts", "Ran npm test". */
  label: string;
  /** For notes: Claude's own words. For commands: the command itself. For lookups: the page. */
  detail?: string;
  /** The file a change touched, relative to the project. */
  path?: string;
  status: "running" | "ok" | "failed" | "refused";
}

/** One line of the plan Claude writes before it starts, ticked off as it says where it is. */
export interface FixPlanItem {
  text: string;
  state: "done" | "current" | "ahead";
}

export const FIX_STATUSES = [
  "preparing",
  "running",
  "reviewing",
  "ready",
  "failed",
  "stopped",
  "interrupted",
  "kept",
  "discarded",
] as const;
export type FixStatus = (typeof FIX_STATUSES)[number];

export interface FixFile {
  path: string;
  added: number;
  removed: number;
}

/** A check Claude ran or could not run, as it reported it: "Typecheck | passed | clean". */
export interface FixCheck {
  name: string;
  result: "passed" | "failed" | "not run";
  note?: string;
}

/** Another way the fix could have been done, and why it was not, or when it would be better. */
export interface FixAlternative {
  option: string;
  why?: string;
}

/** A helper Claude sent to look something up, and what it reported back. */
export interface FixHelper {
  id: string;
  task: string;
  report?: string;
  /** Later questions Claude sent the same helper; their answers join the report. */
  followUpIds?: string[];
}

/** The second look: a separate Claude that reads only the diff, not the reasoning behind it. */
export interface FixReview {
  status: "running" | "done" | "failed";
  /** One sentence: would it keep the change as it is, and why. */
  verdict?: string;
  concerns: string[];
  /** A simpler or cheaper way it thinks would do the job. */
  alternatives?: FixAlternative[];
  /** What it would tell the author to fix first, ready to send back. */
  instruction?: string;
  model?: string;
  costUsd?: number;
  error?: string;
}

/** The pull request for a kept fix, as GitHub last reported it. */
export interface FixPullRequest {
  url: string;
  number?: number;
  title?: string;
  state?: "open" | "merged" | "closed";
  /** Whether GitHub would merge it now, as of the last look. */
  mergeState?: "clean" | "blocked" | "behind" | "conflicts" | "failing" | "draft" | "unknown";
  /** The branch it merges into. */
  base?: string;
  mergedAt?: string;
  /** tend marked the item done after the merge. */
  itemDone?: boolean;
}

/** Which model a fix runs on, why, and who decided. */
export interface ModelPick {
  model: FixModel;
  why: string;
  /** "review": the daily review that found it. "check": tend's own check. "triage": Haiku sized it at the start. */
  by: "review" | "check" | "triage" | "fallback";
}

/** One attempt by Claude to fix one item, in its own git worktree and branch. */
export interface FixRun {
  id: string;
  itemKey: string;
  project: string;
  action: string;
  branch: string;
  status: FixStatus;
  startedAt: string;
  endedAt?: string;
  /** The model Claude Code reported, like claude-sonnet-5-5. */
  model?: string;
  /** The model picked for this task before it started, and why. */
  modelPick?: ModelPick;
  steps: FixStep[];
  plan?: FixPlanItem[];
  files: FixFile[];
  /** Claude's closing words: what it changed and how it checked. */
  summary?: string;
  /** The way Claude picked, and why. */
  choice?: string;
  /** The ways Claude weighed and did not pick. */
  alternatives?: FixAlternative[];
  /** What Claude or its helpers learned that the change depends on. */
  found?: string[];
  checks?: FixCheck[];
  /** Questions Claude thinks you should decide before keeping it. */
  questions?: string[];
  /** Commands tend refuses that Claude asks you to let it run, exactly as it will run them. */
  requests?: string[];
  /** The commands you let Claude run, oldest first. */
  allowed?: string[];
  helpers?: FixHelper[];
  review?: FixReview;
  /** Claude Code's session, so a fix can be sent back to the same conversation. */
  sessionId?: string;
  /** What you asked for each time you sent it back, oldest first. */
  sentBack?: string[];
  /** The pull request opened for the kept branch. */
  pullRequest?: FixPullRequest;
  commitMessage?: string;
  costUsd?: number;
  turns?: number;
  error?: string;
}

/** A fix as the list on the Fix page needs it: everything but the step log and the long findings. */
export type FixSummary = Omit<FixRun, "steps" | "plan" | "helpers" | "found">;

export const startFixBody = z.object({
  itemKey: z.string().regex(/^(t-[a-f0-9]{8}|[a-z0-9-]{1,60}\/[a-z0-9:._-]{1,120})$/),
});

export const SEND_BACK_MAX_CHARS = 2000;
export const sendBackBody = z.object({ instruction: z.string().trim().min(1).max(SEND_BACK_MAX_CHARS) });
