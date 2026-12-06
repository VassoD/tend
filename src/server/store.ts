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
import { checkFindings } from "./check-findings.js";
import { NotFoundError, StorageError, ValidationError } from "./errors.js";

export const PROJECTS_FILE = "projects.json";
export const FACTS_FILE = "facts.json";
export const REVIEW_FILE = "review.json";
export const VISITS_FILE = "visits.json";

/** A visit that starts within this time of the last one is the same sitting, not a new morning. */
const SAME_VISIT_MS = 30 * 60 * 1000;

const MAX_TODO_LENGTH = 500;
const TODO_ID_PATTERN = /^t-[a-f0-9]{8}$/;

export interface ReviewData {
  ranAt?: string;
  summary?: string;
  findings: Finding[];
}

export interface Visits {
  /** Start of the visit before this one: "since you last looked" counts from here. */
  previous?: string;
  /** Last time the page was open. */
  current?: string;
}

export interface TodoOptions {
  fromFinding?: string;
  due?: string;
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

  /** The daily review's findings, plus what the latest check found broken on its own, like a failing deploy. */
  async readReview(): Promise<ReviewData> {
    const [raw, facts] = await Promise.all([readJson(this.file(REVIEW_FILE)), this.readFacts()]);
    const parsed = reviewFileSchema.safeParse(raw ?? {});
    const fromReview = parsed.success
      ? parsed.data.findings.flatMap((value) => {
          const finding = findingSchema.safeParse(value);
          return finding.success ? [finding.data] : [];
        })
      : [];
    const findings = [...fromReview, ...checkFindings(facts)];
    return parsed.success ? { ranAt: parsed.data.ranAt, summary: parsed.data.summary, findings } : { findings };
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

  async readVisits(): Promise<Visits> {
    const raw = await readJson(this.file(VISITS_FILE));
    if (typeof raw !== "object" || raw === null) return {};
    const { previous, current } = raw as Record<string, unknown>;
    return {
      ...(typeof previous === "string" ? { previous } : {}),
      ...(typeof current === "string" ? { current } : {}),
    };
  }

  /** Called when the page opens. A new visit moves the last one into "previous". */
  async recordVisit(now = new Date()): Promise<Visits> {
    const visits = await this.readVisits();
    const lastSeen = visits.current ? new Date(visits.current).getTime() : Number.NaN;
    const isNewVisit = Number.isNaN(lastSeen) || now.getTime() - lastSeen > SAME_VISIT_MS;
    const previous = isNewVisit ? visits.current : visits.previous;
    const next: Visits = { ...(previous ? { previous } : {}), current: now.toISOString() };
    try {
      await fs.writeFile(this.file(VISITS_FILE), `${JSON.stringify(next, null, 2)}\n`, "utf8");
    } catch (error) {
      throw new StorageError(`${VISITS_FILE} cannot be written: ${(error as Error).message}`);
    }
    return next;
  }

  addTodo(project: string, text: string, options: TodoOptions = {}): Promise<Todo> {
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
        ...(options.fromFinding ? { fromFinding: options.fromFinding } : {}),
        ...(options.due ? { due: options.due } : {}),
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
      else {
        delete todo.doneAt;
        delete todo.doneNote;
      }
      return todo;
    });
  }

  /**
   * Marks an item done with a note on how: a todo is ticked, a finding becomes a done todo.
   * Calling it again only updates the note.
   */
  async completeItem(itemKey: string, note: string): Promise<Todo> {
    const finding = TODO_ID_PATTERN.test(itemKey)
      ? undefined
      : (await this.readReview()).findings.find((candidate) => candidate.id === itemKey);
    return this.update((data) => {
      const now = new Date().toISOString();
      let todo = data.todos.find((candidate) => candidate.id === itemKey || candidate.fromFinding === itemKey);
      if (!todo) {
        if (!finding) throw new NotFoundError("That item is not on your list any more.");
        todo = {
          id: `t-${randomBytes(4).toString("hex")}`,
          project: finding.project,
          text: finding.suggestedTodo ?? finding.title,
          done: false,
          createdAt: now,
          fromFinding: finding.id,
        };
        data.todos.push(todo);
      }
      if (!todo.done) todo.doneAt = now;
      todo.done = true;
      todo.doneNote = note;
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
    return this.addTodo(finding.project, finding.suggestedTodo ?? finding.title, {
      fromFinding: finding.id,
      ...(finding.dueDate ? { due: finding.dueDate } : {}),
    });
  }
}
