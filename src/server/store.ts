import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  type Facts,
  type Finding,
  factsFileSchema,
  factsSchema,
  findingSchema,
  type ProjectsFile,
  projectsFileSchema,
  reviewFileSchema,
  type Todo,
} from "../shared/types.js";
import { NotFoundError, StorageError, ValidationError } from "./errors.js";

export const PROJECTS_FILE = "projects.json";
export const FACTS_FILE = "facts.json";
export const REVIEW_FILE = "review.json";

const MAX_TODO_LENGTH = 500;
const TODO_ID_PATTERN = /^t-[a-f0-9]{8}$/;

export interface ReviewData {
  ranAt?: string;
  summary?: string;
  findings: Finding[];
}

export interface FactsData {
  checkedAt?: string;
  bySlug: Record<string, Facts>;
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new StorageError(`${path.basename(file)} cannot be read: ${(error as Error).message}`);
  }
}

/**
 * Reads and writes the data folder. Your projects and todos are only written here,
 * one change at a time; facts and review findings are only read (scripts/review.py writes them).
 */
export class Store {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly dataDir: string) {}

  private file(name: string): string {
    return path.join(this.dataDir, name);
  }

  async readProjects(): Promise<ProjectsFile> {
    return (await this.readProjectsWithRaw()).data;
  }

  /** The raw object too, so keys this version does not know survive a write. */
  private async readProjectsWithRaw(): Promise<{ raw: Record<string, unknown>; data: ProjectsFile }> {
    const raw = await readJson(this.file(PROJECTS_FILE));
    if (raw === undefined) throw new StorageError(`No ${PROJECTS_FILE} in ${this.dataDir}`);
    const parsed = projectsFileSchema.safeParse(raw);
    if (!parsed.success) throw new StorageError(`${PROJECTS_FILE} has an unexpected shape`);
    return { raw: raw as Record<string, unknown>, data: parsed.data };
  }

  async readFacts(): Promise<FactsData> {
    const parsed = factsFileSchema.safeParse((await readJson(this.file(FACTS_FILE))) ?? {});
    if (!parsed.success) return { bySlug: {} };
    const bySlug: Record<string, Facts> = {};
    for (const [slug, value] of Object.entries(parsed.data.projects)) {
      const facts = factsSchema.safeParse(value);
      if (facts.success) bySlug[slug] = facts.data;
    }
    return { checkedAt: parsed.data.checkedAt, bySlug };
  }

  async readReview(): Promise<ReviewData> {
    const parsed = reviewFileSchema.safeParse((await readJson(this.file(REVIEW_FILE))) ?? {});
    if (!parsed.success) return { findings: [] };
    const findings = parsed.data.findings.flatMap((value) => {
      const finding = findingSchema.safeParse(value);
      return finding.success ? [finding.data] : [];
    });
    return { ranAt: parsed.data.ranAt, summary: parsed.data.summary, findings };
  }

  /** Runs changes one after another, so two clicks never overwrite each other. */
  private update<T>(change: (data: ProjectsFile) => T): Promise<T> {
    const next = this.queue.then(async () => {
      const { raw, data } = await this.readProjectsWithRaw();
      const result = change(data);
      const temporary = this.file(`.${PROJECTS_FILE}.${process.pid}.tmp`);
      try {
        await fs.writeFile(temporary, `${JSON.stringify({ ...raw, ...data }, null, 2)}\n`, "utf8");
        await fs.rename(temporary, this.file(PROJECTS_FILE));
      } catch (error) {
        throw new StorageError(`${PROJECTS_FILE} cannot be written: ${(error as Error).message}`);
      }
      return result;
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  addTodo(project: string, text: string, fromFinding?: string): Promise<Todo> {
    const cleaned = text.replace(/\s+/g, " ").trim();
    if (cleaned.length === 0) return Promise.reject(new ValidationError("A todo needs some text."));
    if (cleaned.length > MAX_TODO_LENGTH) {
      return Promise.reject(new ValidationError(`A todo is at most ${MAX_TODO_LENGTH} characters.`));
    }
    return this.update((data) => {
      if (!data.projects.some((candidate) => candidate.slug === project)) {
        throw new NotFoundError(`No project called ${project}.`);
      }
      const todo: Todo = {
        id: `t-${randomBytes(4).toString("hex")}`,
        project,
        text: cleaned,
        done: false,
        createdAt: new Date().toISOString(),
        ...(fromFinding ? { fromFinding } : {}),
      };
      data.todos.push(todo);
      return todo;
    });
  }

  setTodoDone(todoId: string, done: boolean): Promise<Todo> {
    if (!TODO_ID_PATTERN.test(todoId)) return Promise.reject(new ValidationError("Not a todo id."));
    return this.update((data) => {
      const todo = data.todos.find((candidate) => candidate.id === todoId);
      if (!todo) throw new NotFoundError("That todo no longer exists.");
      todo.done = done;
      if (done) todo.doneAt = new Date().toISOString();
      else delete todo.doneAt;
      return todo;
    });
  }

  deleteTodo(todoId: string): Promise<void> {
    if (!TODO_ID_PATTERN.test(todoId)) return Promise.reject(new ValidationError("Not a todo id."));
    return this.update((data) => {
      const kept = data.todos.filter((todo) => todo.id !== todoId);
      if (kept.length === data.todos.length) throw new NotFoundError("That todo no longer exists.");
      data.todos = kept;
    });
  }

  dismissFinding(findingId: string): Promise<void> {
    return this.update((data) => {
      if (!data.dismissed.includes(findingId)) data.dismissed.push(findingId);
    });
  }

  /** Makes a finding one of your todos, or ticks the todo the review says is done. */
  async acceptFinding(findingId: string): Promise<Todo> {
    const { findings } = await this.readReview();
    const finding = findings.find((candidate) => candidate.id === findingId);
    if (!finding) throw new NotFoundError("That finding is no longer in the review.");
    if (finding.kind === "todo-done" && finding.todoId) return this.setTodoDone(finding.todoId, true);
    return this.addTodo(finding.project, finding.suggestedTodo ?? finding.title, finding.id);
  }
}
