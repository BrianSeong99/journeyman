/**
 * The studio: paste a repository and a brief, get milestones and tasks, fund each
 * task with an x402 payment, and watch contributors take them. Chat on the left,
 * the project board on the right.
 *
 *   npm run studio          then open http://localhost:8787/#studio
 *
 * It runs like the sandbox: the real server and escrow contract on a local chain,
 * with a stand-in for GitHub. Nothing is posted to github.com. Set
 * ANTHROPIC_API_KEY to have a model plan any brief; without it the two built-in
 * examples have full plans and other briefs get a plain split.
 */
import { serve } from "@hono/node-server";
import { privateKeyToAccount } from "viem/accounts";
import { payFetch } from "../src/client.js";
import { fromBaseUnits, toBaseUnits } from "../src/ids.js";
import { serveBoard } from "../src/static.js";
import { b64decode, HEADER_REQUIRED, type PaymentRequirements } from "../src/x402.js";
import { prBody, World } from "../sim/world.js";
import { EXAMPLES, type PlannedTask } from "../studio/examples.js";
import { issueBody, makePlan } from "../studio/plan.js";
import { KEYS, startAnvil } from "../test/helpers.js";

const PORT = Number(process.env.PORT ?? 8787);
const BASE = `http://localhost:${PORT}`;
const PACE = Number(process.env.STEP_MS ?? 1600);
const json = { "content-type": "application/json" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const say = (line: string) => console.log(`${new Date().toISOString().slice(11, 19)}  ${line}`);
/** A line shown under the office view. */
const caption = (line: string) => w.t.store.log("caption", line);

const anvil = await startAnvil(8545);
const w = await World.create(8545, Math.random, 0);
const sponsor = privateKeyToAccount(KEYS.requester);

interface Project {
  repo: string;
  brief: string;
  tasks: { issue: number; milestone: string; kind: string; size: string }[];
  agents: "idle" | "working" | "done";
}
const projects = new Map<string, Project>();
const repoName = (input: string) => {
  const m = /(?:github\.com[/:])?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(input.trim());
  if (!m) throw new Error("That doesn't look like a GitHub repository. Use a link like https://github.com/owner/name");
  return `${m[1]}/${m[2]}`.toLowerCase();
};
/** The stand-in GitHub holds one repository at a time; point it at the one being acted on. */
const inRepo = async <T>(repo: string, fn: () => Promise<T>) => {
  w.repo = repo;
  return fn();
};
const CAST = ["nyx", "rook", "moth", "halo", "quill"];

const route = (path: string, fn: (body: Record<string, unknown>) => Promise<unknown>) =>
  w.t.app.post(path, async (c) => {
    try {
      return c.json((await fn((await c.req.json().catch(() => ({}))) as Record<string, unknown>)) as object);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

w.t.app.get("/studio/examples", (c) => c.json(EXAMPLES.map(({ id, name, repo, brief }) => ({ id, name, repo, brief }))));
w.t.app.get("/studio/projects", (c) => c.json([...projects.values()]));

route("/studio/repo", async ({ repo }) => ({ repo: repoName(String(repo ?? "")) }));

route("/studio/plan", async ({ repo, brief, example }) => {
  const name = repoName(String(repo ?? ""));
  const plan = await makePlan(name, String(brief ?? ""), example ? String(example) : undefined);
  const total = plan.milestones.flatMap((m) => m.tasks).reduce((n, t) => n + toBaseUnits(t.reward), 0n);
  say(`planned ${name}: ${plan.milestones.length} milestones, ${plan.milestones.flatMap((m) => m.tasks).length} tasks (${plan.source})`);
  return { repo: name, ...plan, total: fromBaseUnits(total) };
});

/** Creates one task the way Task Market does: the issue is posted, then paid for with an x402 call. */
route("/studio/task", async ({ repo, brief, milestone, task }) => {
  const name = repoName(String(repo));
  const t = task as PlannedTask;
  return inRepo(name, async () => {
    const issue = await w.openTask(issueBody(t), t.title);
    const init = { method: "POST", headers: json, body: JSON.stringify({ repo: name, issue, amount: t.reward }) };
    const quote = await fetch(`${BASE}/fund`, init);
    const price = (b64decode(quote.headers.get(HEADER_REQUIRED)!) as { accepts: PaymentRequirements[] }).accepts[0]!;
    const paid = await payFetch(`${BASE}/fund`, init, sponsor, { maxAmount: toBaseUnits(t.reward) });
    const receipt = (await paid.json()) as { fundTx?: string; settleTx?: string; error?: string };
    if (!paid.ok) throw new Error(receipt.error ?? `funding #${issue} failed with ${paid.status}`);
    const project = projects.get(name) ?? { repo: name, brief: String(brief ?? ""), tasks: [], agents: "idle" as const };
    project.tasks.push({ issue, milestone: String(milestone), kind: t.kind, size: t.size });
    projects.set(name, project);
    say(`${name}#${issue} posted and funded with ${t.reward} USDC`);
    caption(`#${issue} is posted and funded: ${t.reward} USDC locked in escrow`);
    return { issue, title: t.title, reward: t.reward, quoteStatus: quote.status, price: { amount: price.amount, network: price.network, payTo: price.payTo }, fundTx: receipt.fundTx, settleTx: receipt.settleTx };
  });
});

/** Scripted contributors claim each funded task and open a pull request. They do not write code. */
route("/studio/agents", async ({ repo }) => {
  const name = repoName(String(repo));
  const project = projects.get(name);
  if (!project) throw new Error("No tasks have been posted for that repository yet");
  if (project.agents !== "idle") return { started: false, state: project.agents };
  project.agents = "working";
  caption("Contributors arrive and claim tasks from the board");
  void (async () => {
    for (const [i, t] of project.tasks.entries()) {
      const who = CAST[i % CAST.length]!;
      await sleep(PACE);
      await inRepo(name, () => w.comment(t.issue, who, "/claim"));
      say(`${name}#${t.issue}: ${who} claims it`);
    }
    for (const [i, t] of project.tasks.entries()) {
      const who = CAST[i % CAST.length]!;
      await sleep(PACE * 1.5);
      if (i === 0) caption("Pull requests come in. Each one waits for the maintainer to merge");
      const scope = /### Files in scope\n\n([\s\S]*?)\n\n###/.exec(w.t.github.issues.get(`${name}#${t.issue}`)?.body ?? "")?.[1]?.split("\n") ?? ["src/"];
      const files = scope.map((s) => (s.endsWith("/") ? `${s}change.ts` : s));
      const pr = await inRepo(name, () => w.openPull(who, { body: prBody({ issues: [t.issue], wallet: w.wallet(who) }), files, title: `Fix #${t.issue}` }));
      say(`${name}: pull request #${pr} by ${who} for #${t.issue}`);
    }
    project.agents = "done";
  })();
  return { started: true, contributors: [...new Set(project.tasks.map((_, i) => CAST[i % CAST.length]!))] };
});

/** You, the maintainer, merging a pull request. The merge is what releases the reward. */
route("/studio/merge", async ({ repo, pull }) => {
  const name = repoName(String(repo));
  return inRepo(name, async () => {
    if (!w.pull(Number(pull))) throw new Error(`No pull request #${pull}`);
    await w.mergePull(Number(pull));
    say(`${name}: pull request #${pull} merged`);
    caption(`Pull request #${pull} is merged, and the reward leaves escrow`);
    return { pull: Number(pull), merged: true };
  });
});

route("/studio/wallets", async () => {
  const out: Record<string, string> = { sponsor: fromBaseUnits(await w.balance(sponsor.address)), escrow: fromBaseUnits(await w.balance(w.t.escrowAddress)) };
  for (const who of CAST) out[who] = fromBaseUnits(await w.balance(w.wallet(who)));
  return out;
});

const built = serveBoard(w.t.app);
const server = serve({ fetch: w.t.app.fetch, port: PORT });
console.log(`
Studio is up${built ? "" : "  (the page is not built: run `npm run build:web`)"}.

  Open       ${BASE}/#studio
  Planner    ${process.env.ANTHROPIC_API_KEY ? `model (${process.env.STUDIO_MODEL ?? "claude-sonnet-5-5"})` : "built-in examples; set ANTHROPIC_API_KEY to plan any brief with a model"}
  GitHub     a stand-in. Nothing is posted to github.com
  Sponsor    ${sponsor.address} holds ${fromBaseUnits(await w.balance(sponsor.address))} test USDC on a local chain
`);
const stop = () => {
  server.close();
  anvil.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
