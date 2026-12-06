import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp } from "./app.js";
import { Checker } from "./checker.js";
import { Fixer } from "./fixer.js";
import { Store } from "./store.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEFAULT_PORT = 4747;
const HOST = "127.0.0.1";

function log(entry: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), ...entry })}\n`);
}

const port = Number(process.env.TEND_PORT ?? DEFAULT_PORT);
const store = new Store(process.env.TEND_DATA_DIR ?? path.join(ROOT, "data"));
const checker = new Checker(path.join(ROOT, "scripts", "review.py"));
const fixer = new Fixer(store.dataDir, { log });
await fixer.load();
const app = createApp({ store, checker, fixer, log });

const clientDir = path.relative(process.cwd(), path.join(ROOT, "dist", "client"));
app.use("/*", serveStatic({ root: clientDir }));
app.get("*", serveStatic({ path: path.join(clientDir, "index.html") }));

serve({ fetch: app.fetch, port, hostname: HOST }, (info) => {
  log({ level: "info", message: "tend is running", url: `http://localhost:${info.port}`, data: store.dataDir });
});
