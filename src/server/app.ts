import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { z } from "zod";
import { itemKey } from "../shared/item.js";
import { type ApiError, addTodoBody, findingBody, sendBackBody, setDoneBody, startFixBody } from "../shared/types.js";
import { buildBoard, buildInbox } from "./board.js";
import type { Checker } from "./checker.js";
import { ForbiddenError, NotFoundError, TendError, ValidationError } from "./errors.js";
import type { Fixer } from "./fixer.js";
import { recordMerges } from "./merge-watch.js";
import type { Store } from "./store.js";

/** Header the page sends on every change. A form on another site cannot set it without a CORS preflight we never answer. */
export const CLIENT_HEADER = "x-tend";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export interface AppDeps {
  store: Store;
  checker: Checker;
  fixer: Fixer;
  log?: (entry: Record<string, unknown>) => void;
}

function hostName(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

async function parseBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ValidationError("The request body must be JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new ValidationError("The request body has an unexpected shape.");
  return parsed.data;
}

export function createApp({ store, checker, fixer, log = () => undefined }: AppDeps): Hono {
  const app = new Hono();

  app.onError((error, context) => {
    const known = error instanceof TendError ? error : undefined;
    if (!known) log({ level: "error", message: "unexpected error", path: context.req.path, error: String(error) });
    const body: ApiError = {
      error: { code: known?.code ?? "INTERNAL", message: known?.message ?? "Something went wrong on the server." },
    };
    return context.json(body, (known?.status ?? 500) as ContentfulStatusCode);
  });

  // Only this machine: a page on another site cannot read or change your data,
  // even through DNS rebinding, because its Host and Origin are not local.
  app.use("/api/*", async (context, next) => {
    // The request URL is built from the Host header, so this also checks Host.
    if (!LOCAL_HOSTS.has(hostName(context.req.url) ?? "")) throw new ForbiddenError("Local requests only.");
    if (context.req.method !== "GET") {
      const origin = context.req.header("origin");
      if (origin && !LOCAL_HOSTS.has(hostName(origin) ?? "")) {
        throw new ForbiddenError("Local pages only.");
      }
      if (context.req.header(CLIENT_HEADER) !== "1") throw new ForbiddenError("Missing client header.");
    }
    await next();
  });

  app.get("/api/board", async (context) => {
    const [data, facts, review, visits] = await Promise.all([
      store.readProjects(),
      store.readFacts(),
      store.readReview(),
      store.readVisits(),
    ]);
    return context.json({ data: buildBoard(data, facts, review, checker.isRunning, visits) });
  });

  // The page calls this once when it opens, so "since you last looked" means your last visit, not the last refresh.
  app.post("/api/visit", async (context) => {
    return context.json({ data: await store.recordVisit() });
  });

  app.post("/api/todos", async (context) => {
    const body = await parseBody(context.req.raw, addTodoBody);
    const todo = await store.addTodo(body.project, body.text, body.due ? { due: body.due } : {});
    return context.json({ data: todo }, 201);
  });

  app.patch("/api/todos/:id", async (context) => {
    const body = await parseBody(context.req.raw, setDoneBody);
    return context.json({ data: await store.setTodoDone(context.req.param("id"), body.done) });
  });

  app.delete("/api/todos/:id", async (context) => {
    await store.deleteTodo(context.req.param("id"));
    return context.body(null, 204);
  });

  app.post("/api/findings/accept", async (context) => {
    const body = await parseBody(context.req.raw, findingBody);
    return context.json({ data: await store.acceptFinding(body.id) });
  });

  app.post("/api/findings/dismiss", async (context) => {
    const body = await parseBody(context.req.raw, findingBody);
    await store.dismissFinding(body.id);
    return context.body(null, 204);
  });

  app.post("/api/check", (context) => {
    const started = checker.start((ok) => log({ level: ok ? "info" : "error", message: "fact check finished", ok }));
    return context.json({ data: { started } }, started ? 202 : 409);
  });

  // Fixes: Claude works on one item in its own worktree; the page follows it and you keep or discard it.
  app.post("/api/fixes", async (context) => {
    const body = await parseBody(context.req.raw, startFixBody);
    const [data, review] = await Promise.all([store.readProjects(), store.readReview()]);
    const item = buildInbox(data, review).find((entry) => itemKey(entry) === body.itemKey);
    if (!item) throw new NotFoundError("That item is not on your list any more.");
    const project = data.projects.find((entry) => entry.slug === item.project);
    if (!project) throw new NotFoundError("That item's project is not in projects.json.");
    return context.json({ data: await fixer.start({ item, projectPath: project.path }) }, 202);
  });

  app.get("/api/fixes", (context) => context.json({ data: fixer.list() }));

  app.get("/api/fixes/:id", (context) => context.json({ data: fixer.get(context.req.param("id")) }));

  app.get("/api/fixes/:id/diff", async (context) =>
    context.json({ data: { diff: await fixer.diff(context.req.param("id")) } })
  );

  app.post("/api/fixes/:id/stop", async (context) => context.json({ data: await fixer.stop(context.req.param("id")) }));

  app.post("/api/fixes/:id/keep", async (context) => context.json({ data: await fixer.keep(context.req.param("id")) }));

  app.post("/api/fixes/:id/discard", async (context) =>
    context.json({ data: await fixer.discard(context.req.param("id")) })
  );

  app.post("/api/fixes/:id/send-back", async (context) => {
    const { instruction } = await parseBody(context.req.raw, sendBackBody);
    return context.json({ data: await fixer.sendBack(context.req.param("id"), instruction) }, 202);
  });

  app.post("/api/fixes/:id/allow", async (context) =>
    context.json({ data: await fixer.allow(context.req.param("id")) }, 202)
  );

  app.post("/api/fixes/:id/publish", async (context) => {
    const run = fixer.get(context.req.param("id"));
    const project = (await store.readProjects()).projects.find((entry) => entry.slug === run.project);
    if (!project) throw new NotFoundError("That fix's project is not in projects.json.");
    return context.json({ data: await fixer.publish(run.id, project.path) });
  });

  app.post("/api/fixes/:id/pull-request", async (context) =>
    context.json({ data: await fixer.refreshPullRequest(context.req.param("id")) })
  );

  /** Merging marks the item done right away instead of at the next check. */
  app.post("/api/fixes/:id/merge", async (context) => {
    const run = await fixer.merge(context.req.param("id"));
    await recordMerges({ fixer, store, log });
    return context.json({ data: fixer.get(run.id) });
  });

  app.post("/api/fixes/:id/open", async (context) => {
    await fixer.openInEditor(context.req.param("id"));
    return context.json({ data: { opened: true } });
  });

  return app;
}
