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

export const todoSchema = z.object({
  id: z.string(),
  project: z.string(),
  text: z.string(),
  done: z.boolean().catch(false),
  createdAt: z.string(),
  doneAt: z.string().optional(),
  fromFinding: z.string().optional(),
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
export type InboxItem =
  | { type: "finding"; rank: number; project: string; finding: Finding; todoText?: string }
  | { type: "todo"; rank: number; project: string; todo: Todo };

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
  checkedAt?: string;
  reviewedAt?: string;
  summary?: string;
  checking: boolean;
}

export interface ApiError {
  error: { code: string; message: string };
}

export const addTodoBody = z.object({ project: z.string().regex(/^[a-z0-9-]{1,60}$/), text: z.string() });
export const setDoneBody = z.object({ done: z.boolean() });
export const findingBody = z.object({ id: z.string().regex(/^[a-z0-9-]{1,60}\/[a-z0-9:._-]{1,120}$/) });
