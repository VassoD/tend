import { z } from "zod";

export const PROJECT_STATUSES = ["active", "paused", "archived"] as const;
export const SEVERITIES = ["high", "medium", "low"] as const;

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
      ci: z.object({ conclusion: z.string(), workflowName: z.string(), url: z.string() }).partial().optional(),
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
  model?: string;
  steps: FixStep[];
  plan?: FixPlanItem[];
  files: FixFile[];
  /** Claude's closing words: what it changed and how it checked. */
  summary?: string;
  commitMessage?: string;
  costUsd?: number;
  turns?: number;
  error?: string;
}

export const startFixBody = z.object({
  itemKey: z.string().regex(/^(t-[a-f0-9]{8}|[a-z0-9-]{1,60}\/[a-z0-9:._-]{1,120})$/),
});
