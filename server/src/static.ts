import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { Hono } from "hono";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

/** Serves the built board (web/dist) from the same port as the API, if it exists. */
export function serveBoard(app: Hono, dist = fileURLToPath(new URL("../../web/dist", import.meta.url))) {
  if (!existsSync(join(dist, "index.html"))) return false;
  app.get("*", (c) => {
    const requested = normalize(join(dist, c.req.path));
    const file = requested.startsWith(dist) && existsSync(requested) && statSync(requested).isFile() ? requested : join(dist, "index.html");
    return c.body(readFileSync(file), 200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
  });
  return true;
}
