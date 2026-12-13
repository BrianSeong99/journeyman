/**
 * A sandbox for the tutorial: the real server and contract on a local chain, with a
 * stand-in GitHub you drive from a second terminal. Nothing leaves your machine.
 *
 *   npm run sandbox                       start it (leave it running); board on http://localhost:8787
 *
 * In another terminal:
 *
 *   npm run sandbox -- issue "Fix the flaky test"     post a task; prints its number
 *   npm run sandbox -- price 1 0.01                   ask what funding #1 costs: shows the 402
 *   npm run sandbox -- fund 1 0.01                    pay it (x402) from the sponsor's wallet
 *   npm run sandbox -- claim 1 ada                    ada comments /claim on #1
 *   npm run sandbox -- pr 1 ada                       ada opens a pull request for #1
 *   npm run sandbox -- merge 2                        the maintainer merges pull request #2
 *   npm run sandbox -- close 1                        close #1 as not planned (refunds)
 *   npm run sandbox -- status                         issues, money and wallets
 *   npm run sandbox -- comments 1                     what the bot wrote on #1
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import { privateKeyToAccount } from "viem/accounts";
import { payFetch } from "../src/client.js";
import { fromBaseUnits, toBaseUnits } from "../src/ids.js";
import { serveBoard } from "../src/static.js";
import { b64decode, HEADER_REQUIRED } from "../src/x402.js";
import { prBody, taskBody, World } from "../sim/world.js";
import { KEYS, startAnvil } from "../test/helpers.js";

const PORT = Number(process.env.PORT ?? 8787);
const BASE = process.env.SANDBOX_URL ?? `http://localhost:${PORT}`;
const REPO = "sandbox/hello";
const json = { "content-type": "application/json" };
const [command = "start", ...rest] = process.argv.slice(2);
const root = new URL("../../", import.meta.url).pathname;

if (command === "start") await start();
else await client(command, rest);

// ---- the sandbox itself ------------------------------------------------------
async function start() {
  if (!existsSync(`${root}contracts/out/IssueEscrow.sol/IssueEscrow.json`)) execFileSync("forge", ["build"], { cwd: `${root}contracts`, stdio: "inherit" });
  if (!existsSync(`${root}web/dist/index.html`)) execFileSync("npm", ["run", "build:web"], { cwd: root, stdio: "inherit" });

  const anvil = await startAnvil(8545);
  const w = await World.create(8545, Math.random, 0);
  w.repo = REPO;
  const sponsor = privateKeyToAccount(KEYS.requester);
  const say = (line: string) => console.log(`${new Date().toISOString().slice(11, 19)}  ${line}`);

  /** Actions a second terminal can ask for. Each does what a person would do on GitHub. */
  const actions: Record<string, (a: Record<string, string>) => Promise<unknown>> = {
    issue: async ({ title }) => {
      const n = await w.openTask(taskBody(), title || "Make the failing test pass");
      say(`issue #${n} opened and labelled bounty: ${w.issue(n).title}`);
      return { issue: n, title: w.issue(n).title, next: `npm run sandbox -- price ${n} 0.01` };
    },
    claim: async ({ issue, who = "ada" }) => {
      const result = await w.comment(Number(issue), who, "/claim");
      say(`#${issue}: ${who} says /claim → ${result}`);
      return { issue: Number(issue), who, result };
    },
    pr: async ({ issue, who = "ada", wallet }) => {
      const to = wallet || w.wallet(who);
      const n = await w.openPull(who, { body: prBody({ issues: [Number(issue)], wallet: to }), title: `Fix #${issue}` });
      say(`pull request #${n} by ${who} for #${issue}, payout to ${to}`);
      return { pull: n, issue: Number(issue), who, payout: to, next: `npm run sandbox -- merge ${n}` };
    },
    merge: async ({ pull }) => {
      const pr = w.pull(Number(pull));
      if (!pr) throw new Error(`no pull request #${pull}`);
      await w.mergePull(Number(pull));
      say(`pull request #${pull} merged`);
      return { pull: Number(pull), merged: true };
    },
    close: async ({ issue }) => {
      await w.closeIssue(Number(issue), "not_planned");
      say(`#${issue} closed as not planned`);
      return { issue: Number(issue), closed: "not_planned" };
    },
    comments: async ({ issue }) => w.botComments(Number(issue)).map((c) => ({ author: c.author, body: c.body })),
    status: async () => {
      const issues = [...w.t.github.issues.entries()].map(([key, i]) => {
        const n = Number(key.split("#")[1]);
        const record = w.record(n);
        return { issue: n, title: i.title, state: i.state, labels: i.labels.join(", "), reward: record ? `${record.amount} USDC` : "-", paidTo: record?.paidTo ?? "-" };
      });
      const wallets: Record<string, string> = { sponsor: fromBaseUnits(await w.balance(sponsor.address)), escrow: fromBaseUnits(await w.balance(w.t.escrowAddress)) };
      for (const pr of w.t.github.pulls.values()) wallets[pr.author] = fromBaseUnits(await w.balance(w.wallet(pr.author)));
      return { repo: REPO, issues, usdc: wallets, escrowContract: w.t.escrowAddress };
    },
  };

  w.t.app.post("/sandbox/:action", async (c) => {
    const run = actions[c.req.param("action")];
    if (!run) return c.json({ error: `unknown action. Try: ${Object.keys(actions).join(", ")}` }, 404);
    try {
      return c.json((await run((await c.req.json().catch(() => ({}))) as Record<string, string>)) as object);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });
  serveBoard(w.t.app);
  const server = serve({ fetch: w.t.app.fetch, port: PORT, hostname: "127.0.0.1" });

  const first = (await actions.issue!({ title: "Make the failing test pass" })) as { issue: number };
  console.log(`
Sandbox is up. Leave this running and use a second terminal.

  Board            ${BASE}            (add #board for the plain view)
  Repository       ${REPO} (a stand-in for GitHub; nothing is posted anywhere)
  Issue            #${first.issue}, labelled bounty, not funded yet
  Sponsor wallet   ${sponsor.address}  holds ${fromBaseUnits(await w.balance(sponsor.address))} test USDC
  Escrow contract  ${w.t.escrowAddress}  on a local chain (http://127.0.0.1:8545)

Next:  npm run sandbox -- price ${first.issue} 0.01
`);
  const stop = () => {
    server.close();
    anvil.kill();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

// ---- the second terminal -----------------------------------------------------
async function client(cmd: string, args: string[]) {
  const show = (value: unknown) => console.log(JSON.stringify(value, null, 2));
  const act = async (action: string, body: Record<string, string | undefined>) => {
    const res = await fetch(`${BASE}/sandbox/${action}`, { method: "POST", headers: json, body: JSON.stringify(body) }).catch(() => null);
    if (!res) (console.error(`No sandbox on ${BASE}. Start it first with: npm run sandbox`), process.exit(1));
    const out = await res.json();
    if (cmd === "status") {
      const s = out as { issues: object[]; usdc: Record<string, string>; escrowContract?: string };
      console.table(s.issues);
      console.table(s.usdc);
      console.log(`Escrow contract  ${s.escrowContract ?? "-"}`);
    } else if (cmd === "comments") {
      for (const c of out as { author: string; body: string }[]) console.log(`\n--- ${c.author}\n${c.body.replace(/<!--.*?-->/g, "").trim()}`);
    } else show(out);
    process.exit(res.ok ? 0 : 1);
  };
  const fundInit = (issue: string, amount: string) => ({ method: "POST", headers: json, body: JSON.stringify({ repo: REPO, issue: Number(issue), amount }) });

  switch (cmd) {
    case "price": {
      const [issue = "1", amount = "0.01"] = args;
      const res = await fetch(`${BASE}/fund`, fundInit(issue, amount));
      console.log(`POST /fund  →  ${res.status} ${res.statusText}`);
      const header = res.headers.get(HEADER_REQUIRED);
      if (!header) return show(await res.json());
      console.log(`${HEADER_REQUIRED} header, decoded:`);
      return show(b64decode(header));
    }
    case "fund": {
      const [issue = "1", amount = "0.01"] = args;
      const sponsor = privateKeyToAccount((process.env.SPONSOR_PRIVATE_KEY as `0x${string}` | undefined) ?? KEYS.requester);
      const res = await payFetch(`${BASE}/fund`, fundInit(issue, amount), sponsor, { maxAmount: toBaseUnits(process.env.MAX_USDC ?? amount) });
      console.log(`POST /fund, signed and retried  →  ${res.status} ${res.statusText}`);
      show(await res.json());
      return process.exit(res.ok ? 0 : 1);
    }
    case "issue":
      return act("issue", { title: args.join(" ") });
    case "claim":
      return act("claim", { issue: args[0], who: args[1] });
    case "pr":
      return act("pr", { issue: args[0], who: args[1], wallet: args[2] });
    case "merge":
      return act("merge", { pull: args[0] });
    case "close":
      return act("close", { issue: args[0] });
    case "comments":
      return act("comments", { issue: args[0] ?? "1" });
    case "status":
      return act("status", {});
    default:
      console.error("commands: issue, price, fund, claim, pr, merge, close, status, comments  (no command starts the sandbox)");
      process.exit(1);
  }
}
