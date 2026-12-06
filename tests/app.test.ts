import path from "node:path";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CLIENT_HEADER, createApp } from "@/server/app";
import { Checker } from "@/server/checker";
import { Fixer } from "@/server/fixer";
import { Store } from "@/server/store";
import { projectsFile, type TempData, tempData } from "./helpers";

const LOCAL = "http://localhost:4747";
const CHANGE_HEADERS = { "content-type": "application/json", [CLIENT_HEADER]: "1" };

describe("API", () => {
  let data: TempData;
  let app: Hono;

  beforeEach(async () => {
    data = await tempData();
    await data.write("projects.json", projectsFile());
    app = createApp({
      store: new Store(data.dir),
      checker: new Checker("/nonexistent/review.py"),
      fixer: new Fixer(data.dir, { worktreeRoot: path.join(data.dir, "worktrees") }),
    });
  });

  afterEach(async () => {
    await data.cleanup();
  });

  it("should serve the board to a local page", async () => {
    const response = await app.request(`${LOCAL}/api/board`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { projects: unknown[]; inbox: unknown[] } };
    expect(body.data.projects).toHaveLength(3);
  });

  it("should record a visit only from the page", async () => {
    expect((await app.request(`${LOCAL}/api/visit`, { method: "POST" })).status).toBe(403);
    const response = await app.request(`${LOCAL}/api/visit`, { method: "POST", headers: CHANGE_HEADERS });
    expect(response.status).toBe(200);
    expect(await data.read("visits.json")).toHaveProperty("current");
  });

  it("should start a fix only from the page and only for an item on the list", async () => {
    const body = JSON.stringify({ itemKey: "t-00000000" });
    expect((await app.request(`${LOCAL}/api/fixes`, { method: "POST", body })).status).toBe(403);
    const missing = await app.request(`${LOCAL}/api/fixes`, { method: "POST", headers: CHANGE_HEADERS, body });
    expect(missing.status).toBe(404);
    const fixes = (await (await app.request(`${LOCAL}/api/fixes`)).json()) as { data: unknown };
    expect(fixes.data).toEqual([]);
    expect((await app.request(`${LOCAL}/api/fixes/f-missing`)).status).toBe(404);
  });

  it("should refuse a request whose Host is not this machine (DNS rebinding)", async () => {
    const response = await app.request("http://evil.example/api/board");
    expect(response.status).toBe(403);
  });

  it("should refuse a change without the client header (cross-site form)", async () => {
    const response = await app.request(`${LOCAL}/api/todos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project: "alpha", text: "x" }),
    });
    expect(response.status).toBe(403);
  });

  it("should refuse a change from another site's origin", async () => {
    const response = await app.request(`${LOCAL}/api/todos`, {
      method: "POST",
      headers: { ...CHANGE_HEADERS, origin: "https://evil.example" },
      body: JSON.stringify({ project: "alpha", text: "x" }),
    });
    expect(response.status).toBe(403);
  });

  it("should add, tick and delete a todo", async () => {
    const added = await app.request(`${LOCAL}/api/todos`, {
      method: "POST",
      headers: { ...CHANGE_HEADERS, origin: "http://localhost:5173" },
      body: JSON.stringify({ project: "alpha", text: "check the API" }),
    });
    expect(added.status).toBe(201);
    const { data: todo } = (await added.json()) as { data: { id: string } };

    const ticked = await app.request(`${LOCAL}/api/todos/${todo.id}`, {
      method: "PATCH",
      headers: CHANGE_HEADERS,
      body: JSON.stringify({ done: true }),
    });
    expect(ticked.status).toBe(200);

    const deleted = await app.request(`${LOCAL}/api/todos/${todo.id}`, { method: "DELETE", headers: CHANGE_HEADERS });
    expect(deleted.status).toBe(204);
  });

  it("should answer bad input with a coded error and no internals", async () => {
    const response = await app.request(`${LOCAL}/api/todos`, {
      method: "POST",
      headers: CHANGE_HEADERS,
      body: JSON.stringify({ project: "../alpha", text: "x" }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "INVALID_INPUT", message: expect.any(String) } });
  });

  it("should report a missing projects.json as a storage error", async () => {
    await data.cleanup();
    const response = await app.request(`${LOCAL}/api/board`);
    expect(response.status).toBe(500);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("STORAGE");
  });
});
