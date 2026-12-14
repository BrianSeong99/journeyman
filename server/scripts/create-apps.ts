/**
 * Creates the GitHub Apps a live run uses as separate identities: one for the
 * Journeyman bot and one per contributing agent. You click "Create" and then
 * "Install" in your browser for each; nothing is created without you.
 *
 *   npx tsx scripts/create-apps.ts owner/repo
 *   AGENTS=nyx,rook,moth BOT=journeyman-escrow npx tsx scripts/create-apps.ts owner/repo
 *
 * Credentials are written to server/.apps/ (git-ignored, readable only by you).
 * To remove an App later: GitHub → Settings → Developer settings → GitHub Apps.
 */
import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findInstallation, type AppCredentials } from "../src/github-app.js";

const target = process.argv[2];
if (!target?.includes("/")) {
  console.error("usage: npx tsx scripts/create-apps.ts owner/repo");
  process.exit(1);
}
const [owner, repo] = target.split("/") as [string, string];
const PORT = Number(process.env.PORT ?? 8976);
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", ".apps");
mkdirSync(dir, { recursive: true });

const agents = (process.env.AGENTS ?? "nyx,rook,moth").split(",").map((s) => s.trim()).filter(Boolean);
const plan = [
  { key: "bot", name: process.env.BOT ?? "journeyman-escrow", description: "Journeyman: checks tasks, sets labels, and records funding and payouts.", permissions: { issues: "write", pull_requests: "write", contents: "read", metadata: "read" } },
  ...agents.map((name, i) => ({ key: `agent-${i + 1}`, name: `${name}-journeyman`, description: `A contributing agent in the Journeyman demo (${name}). Scripted; operated by @${owner}.`, permissions: { issues: "write", pull_requests: "write", contents: "write", metadata: "read" } })),
];

/** The page GitHub needs: a form that posts the App's manifest. It submits itself. */
export function manifestPage(app: (typeof plan)[number], base: string): string {
  const manifest = {
    name: app.name,
    url: `https://github.com/${owner}/${repo}`,
    description: app.description,
    hook_attributes: { url: `https://github.com/${owner}/${repo}`, active: false },
    redirect_url: `${base}/callback`,
    public: false,
    default_permissions: app.permissions,
    default_events: [],
  };
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return `<!doctype html><meta charset="utf-8"><title>Create ${esc(app.name)}</title>
<form id="f" method="post" action="https://github.com/settings/apps/new?state=${encodeURIComponent(app.key)}">
<input type="hidden" name="manifest" value="${esc(JSON.stringify(manifest))}">
<p>Sending you to GitHub to create <b>${esc(app.name)}</b>… <button>Continue</button></p></form>
<script>document.getElementById("f").submit()</script>`;
}

const file = (key: string) => join(dir, `${key}.json`);
const load = (key: string): AppCredentials | null => (existsSync(file(key)) ? (JSON.parse(readFileSync(file(key), "utf8")) as AppCredentials) : null);
const save = (app: AppCredentials) => {
  writeFileSync(file(app.key), JSON.stringify(app, null, 2) + "\n", { mode: 0o600 });
  chmodSync(file(app.key), 0o600);
};
const open = (url: string) => execFile(process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open", [url], () => {});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

if (process.env.PRINT_ONLY === "1") {
  for (const app of plan) console.log(`${app.key.padEnd(8)} ${app.name.padEnd(28)} ${Object.entries(app.permissions).map(([k, v]) => `${k}:${v}`).join(" ")}`);
  process.exit(0);
}

const base = `http://localhost:${PORT}`;
let created: ((app: AppCredentials) => void) | undefined;
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", base);
  const html = (body: string) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(body);
  if (url.pathname.startsWith("/start/")) {
    const app = plan.find((a) => a.key === url.pathname.slice(7));
    return app ? html(manifestPage(app, base)) : res.writeHead(404).end();
  }
  if (url.pathname === "/callback") {
    const key = url.searchParams.get("state") ?? "";
    // GitHub hands back a one-time code; exchanging it returns the App's id and private key.
    const r = await fetch(`https://api.github.com/app-manifests/${url.searchParams.get("code")}/conversions`, { method: "POST", headers: { accept: "application/vnd.github+json", "user-agent": "journeyman" } });
    if (!r.ok) return html(`<p>GitHub refused the exchange (${r.status}). Go back to the terminal and run the script again.</p>`);
    const data = (await r.json()) as { id: number; slug: string; pem: string; html_url: string };
    const app: AppCredentials = { key, id: data.id, slug: data.slug, pem: data.pem };
    save(app);
    html(`<p><b>${data.slug}</b> is created. One more click: <a href="${data.html_url}/installations/new">install it on ${owner}/${repo}</a> (choose "Only select repositories"), then return to the terminal.</p>`);
    created?.(app);
    return;
  }
  res.writeHead(404).end();
}).listen(PORT, "127.0.0.1");

for (const spec of plan) {
  let app = load(spec.key);
  if (!app) {
    console.log(`\n${spec.key}: opening your browser to create "${spec.name}". Click "Create GitHub App".`);
    console.log(`  (if nothing opens: ${base}/start/${spec.key})`);
    const done = new Promise<AppCredentials>((resolve) => (created = resolve));
    open(`${base}/start/${spec.key}`);
    app = await done;
  }
  if (!app.installationId) {
    console.log(`${spec.key}: waiting for ${app.slug} to be installed on ${owner}/${repo}…  https://github.com/apps/${app.slug}/installations/new`);
    for (;;) {
      const id = await findInstallation(app, owner, repo);
      if (id) {
        app.installationId = id;
        break;
      }
      await sleep(3000);
    }
  }
  if (!app.botUserId) {
    const r = await fetch(`https://api.github.com/users/${encodeURIComponent(`${app.slug}[bot]`)}`, { headers: { "user-agent": "journeyman" } });
    if (r.ok) app.botUserId = ((await r.json()) as { id: number }).id;
  }
  save(app);
  console.log(`${spec.key}: ready as ${app.slug}[bot]`);
}
server.close();
console.log(`\nAll ${plan.length} identities are ready in ${dir}. Next: npm run studio -- --live`);
