import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NotFoundError, StorageError, ValidationError } from "@/server/errors";
import { Store } from "@/server/store";
import { finding, projectsFile, type TempData, tempData } from "./helpers";

describe("Store", () => {
  let data: TempData;
  let store: Store;

  beforeEach(async () => {
    data = await tempData();
    store = new Store(data.dir);
    await data.write("projects.json", { ...projectsFile(), keptByOtherVersions: { yes: true } });
  });

  afterEach(async () => {
    await data.cleanup();
  });

  it("should add a todo with tidied text to a known project", async () => {
    const todo = await store.addTodo("alpha", "  ship   the   fix  ");
    expect(todo).toMatchObject({ project: "alpha", text: "ship the fix", done: false });
    expect(todo.id).toMatch(/^t-[a-f0-9]{8}$/);
    expect((await store.readProjects()).todos).toHaveLength(1);
  });

  it("should keep keys it does not know when it writes", async () => {
    await store.addTodo("alpha", "anything");
    expect(await data.read("projects.json")).toHaveProperty("keptByOtherVersions", { yes: true });
  });

  it("should refuse empty text, unknown projects and bad ids", async () => {
    await expect(store.addTodo("alpha", "   ")).rejects.toBeInstanceOf(ValidationError);
    await expect(store.addTodo("nope", "text")).rejects.toBeInstanceOf(NotFoundError);
    await expect(store.setTodoDone("../../etc/passwd", true)).rejects.toBeInstanceOf(ValidationError);
    await expect(store.deleteTodo("t-00000000")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("should tick, untick and delete a todo", async () => {
    const todo = await store.addTodo("alpha", "write tests");
    expect((await store.setTodoDone(todo.id, true)).doneAt).toBeDefined();
    expect((await store.setTodoDone(todo.id, false)).doneAt).toBeUndefined();
    await store.deleteTodo(todo.id);
    expect((await store.readProjects()).todos).toHaveLength(0);
  });

  it("should not lose a todo when two changes arrive at once", async () => {
    await Promise.all(["one", "two", "three", "four"].map((text) => store.addTodo("alpha", text)));
    expect((await store.readProjects()).todos.map((todo) => todo.text).sort()).toEqual(["four", "one", "three", "two"]);
  });

  it("should turn a finding into a todo that remembers where it came from", async () => {
    await data.write("review.json", {
      findings: [finding({ id: "alpha/model:gpt-4", project: "alpha", suggestedTodo: "Move off gpt-4" })],
    });
    const todo = await store.acceptFinding("alpha/model:gpt-4");
    expect(todo).toMatchObject({ project: "alpha", text: "Move off gpt-4", fromFinding: "alpha/model:gpt-4" });
  });

  it("should tick the todo a todo-done finding points at instead of adding one", async () => {
    const todo = await store.addTodo("alpha", "fix CI");
    await data.write("review.json", {
      findings: [finding({ id: `alpha/todo-done:${todo.id}`, project: "alpha", kind: "todo-done", todoId: todo.id })],
    });
    await store.acceptFinding(`alpha/todo-done:${todo.id}`);
    const todos = (await store.readProjects()).todos;
    expect(todos).toHaveLength(1);
    expect(todos[0]?.done).toBe(true);
  });

  it("should close a merged finding as a done todo with a note, once", async () => {
    await data.write("review.json", {
      findings: [finding({ id: "alpha/model:gpt-4", project: "alpha", suggestedTodo: "Move off gpt-4" })],
    });
    await store.completeItem("alpha/model:gpt-4", "Merged: fix: move off gpt-4 (#3)");
    await store.completeItem("alpha/model:gpt-4", "Merged: fix: move off gpt-4 (#3)");
    const todos = (await store.readProjects()).todos;
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({
      text: "Move off gpt-4",
      fromFinding: "alpha/model:gpt-4",
      done: true,
      doneNote: "Merged: fix: move off gpt-4 (#3)",
    });
  });

  it("should record a dismissal once", async () => {
    await store.dismissFinding("alpha/x");
    await store.dismissFinding("alpha/x");
    expect((await store.readProjects()).dismissed).toEqual(["alpha/x"]);
  });

  it("should skip malformed findings and facts instead of failing", async () => {
    await data.write("review.json", { findings: [{ id: 1 }, finding({ id: "alpha/ok", project: "alpha" })] });
    await data.write("facts.json", {
      projects: { alpha: { checkedAt: "x", outdated: [], notes: [] }, beta: "broken" },
    });
    expect((await store.readReview()).findings.map((item) => item.id)).toEqual(["alpha/ok"]);
    expect(Object.keys((await store.readFacts()).bySlug)).toEqual(["alpha"]);
  });

  it("should start a new visit after half an hour and keep the same one before", async () => {
    await store.recordVisit(new Date("2026-12-05T08:00:00Z"));
    expect(await store.recordVisit(new Date("2026-12-05T08:20:00Z"))).toEqual({ current: "2026-12-05T08:20:00.000Z" });
    expect(await store.recordVisit(new Date("2026-12-06T09:00:00Z"))).toEqual({
      previous: "2026-12-05T08:20:00.000Z",
      current: "2026-12-06T09:00:00.000Z",
    });
    expect(await store.readVisits()).toHaveProperty("previous", "2026-12-05T08:20:00.000Z");
  });

  it("should keep the due date of a todo and of a finding it adopts", async () => {
    expect(await store.addTodo("alpha", "renew domain", { due: "2027-01-10" })).toHaveProperty("due", "2027-01-10");
    await data.write("review.json", {
      findings: [
        finding({
          id: "alpha/model",
          project: "alpha",
          suggestedTodo: "Move off the old model",
          dueDate: "2027-02-01",
        }),
      ],
    });
    expect(await store.acceptFinding("alpha/model")).toMatchObject({ fromFinding: "alpha/model", due: "2027-02-01" });
  });

  it("should say clearly when projects.json is missing", async () => {
    await expect(new Store(`${data.dir}/missing`).readProjects()).rejects.toBeInstanceOf(StorageError);
  });
});
