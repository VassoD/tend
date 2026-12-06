import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp } from "./app.js";
import { Checker } from "./checker.js";
import { Fixer } from "./fixer.js";
import { watchMerges } from "./merge-watch.js";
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
watchMerges({ fixer, store, log });

/** Built assets have a content hash in their name, so they never change; the page itself must be asked for again after a rebuild. */
const ASSET_CACHE = "public, max-age=31536000, immutable";
const PAGE_CACHE = "no-cache";
const cacheFor = (filePath: string): string =>
  filePath.includes(`${path.sep}assets${path.sep}`) ? ASSET_CACHE : PAGE_CACHE;

const clientDir = path.relative(process.cwd(), path.join(ROOT, "dist", "client"));
app.use(
  "/*",
  serveStatic({ root: clientDir, onFound: (filePath, context) => context.header("Cache-Control", cacheFor(filePath)) })
);
app.get(
  "*",
  serveStatic({
    path: path.join(clientDir, "index.html"),
    onFound: (_filePath, context) => context.header("Cache-Control", PAGE_CACHE),
  })
);

serve({ fetch: app.fetch, port, hostname: HOST }, (info) => {
  log({ level: "info", message: "tend is running", url: `http://localhost:${info.port}`, data: store.dataDir });
});
