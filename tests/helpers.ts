import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Finding, ProjectsFile } from "@/shared/types";

export const NOW = "2026-12-06T10:00:00.000Z";

export function finding(overrides: Partial<Finding> & Pick<Finding, "id" | "project">): Finding {
  return {
    severity: "medium",
    kind: "dependency",
    title: "Something to look at",
    detail: "",
    evidence: "",
    suggestedTodo: null,
    todoId: null,
    firstSeenAt: NOW,
    dueDate: null,
    ...overrides,
  };
}

export function projectsFile(overrides: Partial<ProjectsFile> = {}): ProjectsFile {
  return {
    projects: [
      { slug: "alpha", name: "Alpha", path: "~/alpha", status: "active" },
      { slug: "beta", name: "Beta", path: "~/beta", status: "paused" },
      { slug: "old", name: "Old", path: "~/old", status: "archived" },
    ],
    todos: [],
    dismissed: [],
    ...overrides,
  };
}

export interface TempData {
  dir: string;
  write: (name: string, value: unknown) => Promise<void>;
  read: (name: string) => Promise<Record<string, unknown>>;
  cleanup: () => Promise<void>;
}

export async function tempData(): Promise<TempData> {
  const dir = await mkdtemp(path.join(tmpdir(), "tend-test-"));
  return {
    dir,
    write: (name, value) => writeFile(path.join(dir, name), JSON.stringify(value)),
    read: async (name) => JSON.parse(await readFile(path.join(dir, name), "utf8")) as Record<string, unknown>,
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}
