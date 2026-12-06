import { describe, expect, it } from "vitest";
import { buildAway, buildBoard, buildInbox, buildTimeline } from "@/server/board";
import { checkFindings } from "@/server/check-findings";
import type { InboxItem, Todo } from "@/shared/types";
import { finding, NOW, projectsFile } from "./helpers";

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

  it("should put what already broke first, and keep a broken test below serious findings", () => {
    const review = {
      findings: [
        finding({ id: "alpha/vulns", project: "alpha", severity: "high" }),
        finding({ id: "alpha/test-model", project: "alpha", severity: "low", dueDate: "2026-10-23" }),
        finding({ id: "alpha/model", project: "alpha", severity: "high", dueDate: "2026-11-30" }),
        finding({ id: "alpha/maybe", project: "alpha", severity: "medium", dueDate: "2026-10-16" }),
      ],
    };
    const inbox = buildInbox(projectsFile(), review, new Date(NOW));
    expect(keys(inbox)).toEqual(["alpha/model", "alpha/maybe", "alpha/vulns", "alpha/test-model"]);
    expect(inbox[0]).toMatchObject({ broken: true, due: "2026-11-30" });
  });

  it("should keep the urgency and date of the finding a todo was made from", () => {
    const data = projectsFile({
      todos: [
        todo("t-plain", "alpha", "2026-11-01"),
        todo("t-model", "alpha", "2026-12-05", { fromFinding: "alpha/model" }),
      ],
    });
    const review = {
      findings: [
        finding({ id: "alpha/vulns", project: "alpha", severity: "high" }),
        finding({ id: "alpha/model", project: "alpha", severity: "high", dueDate: "2026-11-30" }),
      ],
    };
    const inbox = buildInbox(data, review, new Date(NOW));
    expect(keys(inbox)).toEqual(["t-model", "alpha/vulns", "t-plain"]);
    expect(inbox[0]).toMatchObject({ broken: true, due: "2026-11-30", source: { id: "alpha/model" } });
  });

  it("should move a todo due within three days up to the top with high findings", () => {
    const data = projectsFile({
      todos: [
        todo("t-later", "alpha", "2026-11-01", { due: "2027-02-01" }),
        todo("t-soon", "alpha", "2026-12-05", { due: "2026-12-08" }),
      ],
    });
    const review = { findings: [finding({ id: "alpha/high", project: "alpha", severity: "high" })] };
    expect(keys(buildInbox(data, review, new Date(NOW)))).toEqual(["alpha/high", "t-soon", "t-later"]);
  });
});

describe("buildAway", () => {
  const facts = {
    bySlug: {
      alpha: {
        recentCommits: [
          { date: "2026-12-05T09:00:00Z", subject: "after" },
          { date: "2026-12-01T09:00:00Z", subject: "before" },
        ],
      },
    },
  } as unknown as Parameters<typeof buildAway>[1];

  it("should count only what happened since the previous visit", () => {
    const data = projectsFile({
      todos: [
        todo("t-recent", "alpha", "2026-11-01", { done: true, doneAt: "2026-12-04T10:00:00Z" }),
        todo("t-ancient", "alpha", "2026-11-01", { done: true, doneAt: "2026-11-20T10:00:00Z" }),
      ],
    });
    const review = {
      findings: [
        finding({ id: "alpha/new", project: "alpha", firstSeenAt: "2026-12-05T08:00:00Z" }),
        finding({ id: "alpha/known", project: "alpha", firstSeenAt: "2026-11-01T08:00:00Z" }),
      ],
    };
    const away = buildAway(data, facts, review, { previous: "2026-12-03T00:00:00Z" }, new Date(NOW));
    expect(away.since).toBe("2026-12-03T00:00:00Z");
    expect(away.newFindings.map((item) => item.id)).toEqual(["alpha/new"]);
    expect(away.doneTodos.map((item) => item.id)).toEqual(["t-recent"]);
    expect(away.moved).toEqual([{ project: "alpha", commits: 1 }]);
  });

  it("should look back a week on a first visit", () => {
    const away = buildAway(projectsFile(), facts, { findings: [] }, {}, new Date(NOW));
    expect(away.since).toBeUndefined();
    expect(away.moved).toEqual([{ project: "alpha", commits: 2 }]);
  });
});

describe("buildTimeline", () => {
  it("should mark past due dates as broken and future ones as deadlines", () => {
    const data = projectsFile({
      todos: [
        todo("t-late", "alpha", "2026-11-01", { due: "2026-12-01" }),
        todo("t-today", "alpha", "2026-11-01", { due: "2026-12-06" }),
      ],
    });
    const review = {
      findings: [
        finding({ id: "alpha/retired", project: "alpha", dueDate: "2026-11-30" }),
        finding({ id: "alpha/retires", project: "alpha", dueDate: "2027-03-01" }),
      ],
    };
    const events = buildTimeline(data, { bySlug: {} }, review, {}, new Date(NOW));
    const kinds = Object.fromEntries(events.map((event) => [event.itemKey, event.kind]));
    expect(kinds).toEqual({
      "alpha/retired": "broken",
      "t-late": "broken",
      "t-today": "deadline",
      "alpha/retires": "deadline",
    });
    expect(events.map((event) => event.at)).toEqual(["2026-11-30", "2026-12-01", "2026-12-06", "2027-03-01"]);
  });

  it("should group commits into one mark per project per day", () => {
    const facts = {
      bySlug: {
        alpha: {
          recentCommits: [
            { date: "2026-12-05T18:00:00Z", subject: "b" },
            { date: "2026-12-05T09:00:00Z", subject: "a" },
          ],
        },
      },
    } as unknown as Parameters<typeof buildTimeline>[1];
    const events = buildTimeline(projectsFile(), facts, { findings: [] }, {}, new Date(NOW));
    expect(events).toEqual([
      {
        key: "commit:alpha:2026-12-05",
        kind: "commit",
        at: "2026-12-05T18:00:00Z",
        project: "alpha",
        label: "2 commits",
      },
    ]);
  });
});

describe("checkFindings", () => {
  const failing = {
    bySlug: {
      alpha: {
        checkedAt: NOW,
        outdated: [],
        notes: [],
        recentCommits: [],
        github: {
          repo: "me/alpha",
          defaultBranch: "main",
          ci: { conclusion: "failure", workflowName: "Vercel", sha: "c".repeat(40), at: "2026-12-06T08:00:00Z" },
        },
      },
    },
  };

  it("should put a failing deploy on the default branch first, as broken, until you dismiss it", () => {
    const review = {
      findings: [finding({ id: "alpha/high", project: "alpha", severity: "high" }), ...checkFindings(failing)],
    };
    const inbox = buildInbox(projectsFile(), review, new Date(NOW));
    expect(keys(inbox)).toEqual(["alpha/ci:cccccccccccc", "alpha/high"]);
    expect(inbox[0]).toMatchObject({ broken: true, due: "2026-12-06", finding: { fixModel: "opus" } });

    const dismissed = buildInbox(projectsFile({ dismissed: ["alpha/ci:cccccccccccc"] }), review, new Date(NOW));
    expect(keys(dismissed)).toEqual(["alpha/high"]);
  });

  it("should say nothing when the latest commit passes or the facts have no commit", () => {
    const passing = structuredClone(failing);
    passing.bySlug.alpha.github.ci.conclusion = "success";
    const unknownCommit = structuredClone(failing);
    unknownCommit.bySlug.alpha.github.ci.sha = "";
    expect([...checkFindings(passing), ...checkFindings(unknownCommit)]).toEqual([]);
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
