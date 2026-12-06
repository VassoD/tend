import { describe, expect, it } from "vitest";
import { buildBoard, buildInbox } from "@/server/board";
import type { InboxItem, Todo } from "@/shared/types";
import { finding, projectsFile } from "./helpers";

function todo(id: string, project: string, createdAt: string, overrides: Partial<Todo> = {}): Todo {
  return { id, project, text: id, done: false, createdAt, ...overrides };
}

function keys(items: InboxItem[]): string[] {
  return items.map((item) => (item.type === "todo" ? item.todo.id : item.finding.id));
}

describe("buildInbox", () => {
  it("should put high findings first, then todos oldest first, then smaller findings", () => {
    const data = projectsFile({
      todos: [todo("t-new", "alpha", "2026-12-05"), todo("t-old", "alpha", "2026-11-01")],
    });
    const review = {
      findings: [
        finding({ id: "alpha/low", project: "alpha", severity: "low" }),
        finding({ id: "alpha/high", project: "alpha", severity: "high" }),
        finding({ id: "alpha/medium", project: "alpha", severity: "medium" }),
      ],
    };
    expect(keys(buildInbox(data, review))).toEqual(["alpha/high", "t-old", "t-new", "alpha/medium", "alpha/low"]);
  });

  it("should leave out dismissed, adopted and archived-project findings", () => {
    const data = projectsFile({
      dismissed: ["alpha/dismissed"],
      todos: [todo("t-from", "alpha", "2026-12-01", { fromFinding: "alpha/adopted" })],
    });
    const review = {
      findings: [
        finding({ id: "alpha/dismissed", project: "alpha" }),
        finding({ id: "alpha/adopted", project: "alpha" }),
        finding({ id: "old/anything", project: "old" }),
        finding({ id: "alpha/kept", project: "alpha" }),
      ],
    };
    expect(keys(buildInbox(data, review))).toEqual(["t-from", "alpha/kept"]);
  });

  it("should drop a todo-done finding once that todo is no longer open", () => {
    const data = projectsFile({ todos: [todo("t-done", "alpha", "2026-12-01", { done: true })] });
    const review = {
      findings: [finding({ id: "alpha/todo-done:t-done", project: "alpha", kind: "todo-done", todoId: "t-done" })],
    };
    expect(buildInbox(data, review)).toEqual([]);
  });

  it("should quote the todo a todo-done finding is about", () => {
    const data = projectsFile({ todos: [todo("t-open", "alpha", "2026-12-01", { text: "Fix CI" })] });
    const review = { findings: [finding({ id: "alpha/td", project: "alpha", kind: "todo-done", todoId: "t-open" })] };
    const item = buildInbox(data, review).find((entry) => entry.type === "finding");
    expect(item?.type === "finding" && item.todoText).toBe("Fix CI");
  });
});

describe("buildBoard", () => {
  it("should count open todos and findings per project", () => {
    const data = projectsFile({
      todos: [todo("t-1", "alpha", "2026-12-01"), todo("t-2", "alpha", "2026-12-01", { done: true })],
    });
    const review = { findings: [finding({ id: "alpha/h", project: "alpha", severity: "high" })] };
    const board = buildBoard(data, { bySlug: {} }, review, false);
    expect(board.projects.find((project) => project.slug === "alpha")).toMatchObject({
      openTodos: 1,
      findings: 1,
      highFindings: 1,
    });
    expect(board.done.map((item) => item.id)).toEqual(["t-2"]);
  });
});
